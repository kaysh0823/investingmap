import { kstDateParts,kstYmdDash } from '../../functions/lib/krx_session.mjs';
import { fetchMarketDay,historyFieldsFromKrxRow } from '../../functions/lib/krx_yoy.mjs';
import { dailyOhlcFieldsToKrxRow } from '../../functions/lib/krx_daily_ohlc.mjs';
import { combine,database } from './kis_market.mjs';

export async function sessionBars(env,api,date,tickers,live,slot) {
  const db=database(env);
  const {hour,minute}=kstDateParts(new Date());
  const hm=hour*100+minute;
  if(date!==kstYmdDash())return new Map();
  if(live) {
    const map=await api.quotes(tickers,date);
    const end=kstDateParts(new Date());
    if(end.hour*100+end.minute>=1530)throw Error('Live collection crossed auction boundary');
    return map;
  }
  if(slot==='intraday'||hm<1535)return new Map();
  const early=hm<1600;
  const prior=(await db.read('stock_price_history?ticker=eq.005930&trade_date=lt.'+date+
    '&trade_date=gte.'+new Date(Date.now()-30*86400000).toISOString().slice(0,10)+'&select=trade_date&order=trade_date.desc'))[0];
  if(!prior)throw Error('No anchor for KIS universe');
  const history=d=>db.read('stock_price_history?trade_date=eq.'+d+'&order=ticker');
  const prev=await history(prior.trade_date);
  if(prev.length<2000)throw Error('Incomplete previous universe');
  const current=new Map((await history(date)).map(x=>[x.ticker,x]));
  const symbols=[...new Set([...prev.map(x=>x.ticker),...tickers,...current.keys()])];
  const batch=await api.quotes(symbols,date);
  const end=kstDateParts(new Date());
  if(early && end.hour>=16)throw Error('Close window elapsed');
  const result=new Map();
  for(const old of prev){
    const t=old.ticker,q=batch.get(t),stored=current.get(t);
    if(stored?.source==='apihub'){result.set(t,stored);continue}
    if(!q){
      if(stored?.source?.startsWith('kis_')) result.set(t,stored);
      continue;
    }
    if(early){
      const anchor=stored?.source?.startsWith('kis_')?stored:old;
      const shares=Math.round(anchor.mcap_won/anchor.close);
      if(!(shares>0))continue;
      result.set(t,{...q,mcap_won:shares*q.close,source:'kis_close'});
    }else if(stored?.source?.startsWith('kis_')){
      // Late prices can contain after-hours prints. Only use cumulative totals.
      result.set(t,{...combine(stored,q),source:hm>=2100?'kis_final':stored.source});
    }
  }
  // Official daily rows are also used to pick up listings absent from yesterday's universe.
  if(!early && env.KRX_AUTH_KEY){
    try {
      const market=await fetchMarketDay(env.KRX_AUTH_KEY,date.replaceAll('-',''));
      for(const [ticker,raw] of market){
        const bar=historyFieldsFromKrxRow(raw);
        if(bar?.mcap_won>0)result.set(ticker,{...bar,source:'apihub'});
      }
    }catch{console.warn('::warning::Official daily cross-check unavailable')}
  }
  if(!early && result.size && result.size<prev.length) {
    // A delayed runner may miss 15:35. Never substitute a late last for the close.
    console.warn('KIS closing coverage',result.size,prev.length);
  }
  if(!early && current.size && [...current].some(([ticker,row])=>row.source==='kis_close' && !result.has(ticker)))
    throw Error('Missing regular close bars from late reconciliation');
  if(result.size<prev.length*.98 || tickers.filter(t=>result.has(t)).length<tickers.length*.98)
    throw Error('Insufficient confirmed closing bars. Retain previous history.');
  // Use the same session's KIS base, never the after-hours last price.
  for(const [ticker,bar] of result){
    const base=batch.get(ticker)?.base;
    if(base>0)bar.base=base;
  }
  return result;
}

export function overlayQuotes(quotes,bars,live,date){
  const asOf=new Date().toISOString();
  for(const [ticker,bar] of bars){
    if(live && !bar.base)continue;
    const q=quotes[ticker] ??= {};
    Object.assign(q,{open:bar.open,high:bar.high,low:bar.low,volume:bar.volume,
      turnoverWon:bar.turnover_won,tradeDate:date});
    if(bar.mcap_won>0) q.mcapWon=bar.mcap_won;
    else if(live && q.mcapWon>0 && q.last>0)q.mcapWon=Math.round(q.mcapWon/q.last)*bar.close;
    if(live)Object.assign(q,{last:bar.close,overMarket:false,marketSessionType:'regularMarket',
      regularQuote:{last:bar.close,prevClose:bar.base,asOf,regularSession:true,tradeDate:date,source:'kis'}});
    else {
      q.krxCloseToday=bar.close;
      q.kisClose=true;
      if(bar.base>0){
        Object.assign(q,{last:bar.close,overMarket:false,marketSessionType:'regularMarket',
          regularQuote:{last:bar.close,prevClose:bar.base,asOf:date+'T15:30:00+09:00',
            regularSession:true,tradeDate:date,source:'kis'}});
      }
    }
  }
}

export async function saveSession(env,bars,date){
  const rows=[],byCode=new Map();
  for(const [ticker,b] of bars){
    if(typeof ticker!=='string'||!/^[0-9A-Z]{6}$/.test(ticker))throw Error('Invalid KIS history ticker');
    const {open,high,low,close,volume,turnover_won,mcap_won,source}=b;
    rows.push({ticker,trade_date:date,open,high,low,close,volume,turnover_won,mcap_won,source});
    byCode.set(ticker,dailyOhlcFieldsToKrxRow({...b,list_shrs:Math.round(mcap_won/close)}));
  }
  if(!rows.length)return {pending:true,conflicts:0};
  await database(env).put('stock_price_history',rows);
  return {byCode,pending:false,upserted:rows.length,conflicts:0};
}
