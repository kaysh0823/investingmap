import {readFileSync} from 'node:fs';
import { kstYmdDash, kstDateParts } from '../functions/lib/krx_session.mjs';
import { client, database, flowRows, number, topics } from './lib/kis_market.mjs';
import {pendingFlows} from './lib/investor_keys.mjs';
import {applyListedShares} from './lib/portal_reconcile.mjs';

const mode=process.argv[2];
const db=database(process.env);
const today=kstYmdDash();
// A delayed closing job may run after midnight. Use the guarded history tip.
let valuationDay=today;
if(mode==='valuation' && process.argv.includes('--from-refs')){
  const tip=JSON.parse(readFileSync(new URL('../data/hub_return_refs.json',import.meta.url),'utf8')).recentDd;
  if(!/^\d{8}$/.test(tip))throw Error('Missing valuation session');
  valuationDay=tip.slice(0,4)+'-'+tip.slice(4,6)+'-'+tip.slice(6);
  if(valuationDay>today)throw Error('Future valuation session');
}
const date=mode==='flow' ? (await db.read('stock_price_history?ticker=eq.005930&select=trade_date&trade_date=gte.'+
  new Date(Date.now()-10*86400000).toISOString().slice(0,10)+'&order=trade_date.desc'))[0]?.trade_date : mode==='valuation' ? valuationDay : today;
if(!date)throw Error('Missing KIS anchor');
const {hour,minute}=kstDateParts(new Date());
if(mode==='foreign' && hour*100+minute<1535){
  console.log('Foreign snapshot not due'); process.exit(0);
}
const bars=await db.read('stock_price_history?trade_date=eq.'+date+'&order=ticker');
if(!bars.length){
  if(mode==='valuation' && process.argv.includes('--from-refs'))throw Error('Missing guarded close');
  console.log('No new trading session; retaining prior data');
  process.exit(0);
}
if(bars.length<2000)throw Error('Incomplete history');
const round=n=>Math.round(n*100)/100;

if(mode==='valuation'){
  // Preserve the FY basis: KIS EPS/BPS use a different accounting convention.
  const days=await db.read('stock_valuation_daily?ticker=eq.005930&trade_date=lt.'+date+
    '&select=trade_date&order=trade_date.desc');
  if(!days.length)throw Error('Missing previous FY data');
  const prior=await db.read('stock_valuation_daily?trade_date=eq.'+days[0].trade_date+'&order=ticker');
  const byCode=new Map(prior.map(x=>[x.ticker,x]));
  const rows=[];
  for(const {ticker,close} of bars){
    const prev=byCode.get(ticker);
    if(!prev || !(close>0))continue;
    const {eps,bps,dps}=prev;
    const anchor=prev.source.startsWith('fy@')?prev.source:'fy@'+prev.trade_date;
    rows.push({ticker,trade_date:date,close,eps,bps,dps,source:anchor,
      per:eps>0?round(close/eps):null,pbr:bps>0?round(close/bps):null,
      dvd_yld:dps!=null?round(dps/close*100):null});
  }
  if(rows.length<prior.length*.95)throw Error('FY coverage below threshold');
  // Reruns update only derived rows, never replace historical KRX values.
  const existing=await db.read('stock_valuation_daily?trade_date=eq.'+date+'&select=ticker,source&order=ticker');
  const locked=new Set(existing.filter(x=>!x.source.startsWith('fy@')).map(x=>x.ticker));
  await db.put('stock_valuation_daily',rows.filter(x=>!locked.has(x.ticker)));
  console.log('Repriced FY rows',rows.length);
}else if(mode==='flow'||mode==='foreign'){
  const rows=[];
  const pending=async()=>pendingFlows(bars,await db.read('stock_investor_net?trade_date=eq.'+date+
    '&select=ticker,invst_tp_cd,net_val&order=ticker,invst_tp_cd'),Object.keys(topics));
  let missing=0;
  const covered=async()=>new Set((await db.read(
    'stock_foreign_ratio?trade_date=eq.'+date+'&select=ticker&hold_ratio=not.is.null&order=ticker'
  )).map(x=>x.ticker));
  const saved=mode==='foreign'?await covered():new Set();
  const active=mode==='foreign'?bars.filter(b=>!saved.has(b.ticker)):await pending();
  if(mode==='flow'&&!active.length){console.log('Dated flow coverage complete',date);process.exit(0)}
  if(mode==='foreign' && !active.length){console.log('Foreign coverage complete',saved.size);process.exit(0)}
  const api=client(process.env);
  let written=0;
  const listed=new Map();
  for(const {ticker} of active){
    if(mode==='foreign' && kstYmdDash()!==date)throw Error('Collection crossed midnight');
    if(mode==='flow'){
      const row=await api.flow(ticker,date);
      if(!row){missing++;continue}
      rows.push(...flowRows(row,ticker,date));
      if(rows.length>=400){
        await db.put('stock_investor_net',rows,true);
        written+=rows.length;
        rows.length=0;
        console.log('Investor checkpoint',written);
      }
    }else{
      const q=await api.detail(ticker);
      const shares=number(q?.lstn_stcn),held=number(q?.frgn_hldn_qty);
      if(Number.isSafeInteger(shares)&&shares>0)listed.set(ticker,shares);
      if(!(shares>0)||held==null||held<0||held>shares){missing++;continue}
      rows.push({ticker,trade_date:date,hold_ratio:round(100*held/shares)});
      if(rows.length===100){
        if(kstYmdDash()!==date)throw Error('Collection crossed midnight');
        await applyListedShares(process.env,date,bars,listed);
        listed.clear();
        await db.put('stock_foreign_ratio',rows,true);
        written+=rows.length;
        rows.length=0;
        console.log('Foreign checkpoint',written);
      }
    }
  }
  if(mode==='foreign' && kstYmdDash()!==date)throw Error('Collection crossed midnight');
  if(mode==='foreign')await applyListedShares(process.env,date,bars,listed);
  await db.put(mode==='foreign'?'stock_foreign_ratio':'stock_investor_net',rows,true);
  if(mode==='flow'){
    const gaps=await pending();
    if(gaps.length)throw Error('Investor coverage incomplete: '+gaps.length);
  }
  if(mode==='foreign'){
    const confirmed=await covered();
    const gaps=bars.filter(b=>!confirmed.has(b.ticker)).length;
    if(gaps)throw Error('Foreign coverage incomplete: '+gaps);
  }
  console.log(mode,'rows',written+rows.length,'missing',missing);
  if(missing)console.warn('::warning::Missing observations: '+missing);
}else throw Error('Unknown KIS job');
