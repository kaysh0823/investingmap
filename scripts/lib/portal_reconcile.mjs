import {historyRequest,readSession,planSession} from './history_recovery.mjs';
import {stockDay,iso} from './portal_hub.mjs';
import {legacyAliases} from './legacy_aliases.mjs';
import {database} from './kis_market.mjs';
import {buildSectorMcapDailyRows} from './sector_mcap_daily.mjs';
import fs from 'node:fs';
import {sumTurnover5dByTicker} from '../../functions/lib/hub_dashboard_core.mjs';

// Keep each day's original membership and tie order, including delisted securities.
export function turnoverRanks(ranks,history,days){
  const updates=[];
  for(const date of new Set(ranks.map(r=>r.trade_date))){
    for(const metric of ['turnover','turnover5d']){
      const original=ranks.filter(r=>r.trade_date===date&&r.metric===metric).sort((a,b)=>a.rank-b.rank);
      if(!original.length)continue;
      const count=metric==='turnover'?1:5;
      const window=days.filter(d=>d<=date).slice(-count);
      if(window.length!==count||window.at(-1)!==date)throw Error('Missing turnover sessions');
      const sums=sumTurnover5dByTicker(history,window);
      const next=original.map(r=>({...r,value:sums.get(r.ticker)?.sum}));
      if(next.some(r=>!Number.isSafeInteger(r.value)||r.value<=0))throw Error('Incomplete ranked turnover');
      next.sort((a,b)=>b.value-a.value).forEach((r,i)=>{
        if(r.rank!==i+1||original[i].value!==r.value)updates.push({...r,rank:i+1});
      });
    }
  }
  return updates;
}

export async function syncTurnoverRanks(env,days,backup){
  const db=database(env);
  const dates=days.slice(4);
  const query='hub_rank_daily?trade_date=in.('+dates.join(',')+')&metric=in.(turnover,turnover5d)&order=trade_date,metric,rank';
  const ranks=await db.read(query);
  if(!ranks.length)return;
  const history=[];
  for(const day of days){
    const bars=await db.read('stock_price_history?trade_date=eq.'+day+'&select=ticker,trade_date,turnover_won&order=ticker');
    if(bars.length<2000)throw Error('Short turnover history');
    history.push(...bars);
  }
  const updates=turnoverRanks(ranks,history,days);
  if(!updates.length)return;
  if(backup)backup(ranks);
  await db.put('hub_rank_daily',updates);
  const saved=await db.read(query);
  if(saved.length!==ranks.length||turnoverRanks(saved,history,days).length)throw Error('Rank readback mismatch');
  console.log('Verified turnover ranks',updates.length);
}

export async function syncSectorCaps(env,date,rows){
  const db=database(env);
  const hub=JSON.parse(fs.readFileSync(new URL('../../data/hub_index.json',import.meta.url)));
  const sums=buildSectorMcapDailyRows(hub,new Map(rows.map(r=>[r.ticker,r.mcap_won])),iso(date));
  const diff=async()=>{
    const current=await db.read('sector_mcap_daily?trade_date=eq.'+iso(date)+'&order=sector_id');
    return sums.filter(s=>!current.some(r=>r.sector_id===s.sector_id&&Number(r.mcap_sum)===s.mcap_sum));
  };
  const pending=await diff();
  if(!pending.length)return;
  await db.put('sector_mcap_daily',pending);
  if((await diff()).length)throw Error('Sector readback mismatch');
  console.log(date,'verified sectors',pending.length);
}

export function capChanges(existing,bars){
  return existing.flatMap(row=>{
    const b=bars.get(row.ticker);
    if(!b || Number(row.close)!==b.close || Number(row.mcap_won)===b.cap)return [];
    if(!Number.isSafeInteger(b.cap)||b.cap<=0||b.cap!==b.close*b.shares)throw Error('Invalid market cap');
    return [{ticker:row.ticker,close:b.close,old:row.mcap_won,cap:b.cap}];
  });
}

export function tradingChanges(existing,bars){
  const changes=new Map();
  for(const row of existing){
    const bar=bars.get(row.ticker);
    if(!bar||bar.close!==Number(row.close))continue;
    const {volume,turnover}=bar;
    if(![volume,turnover].every(n=>Number.isSafeInteger(n)&&n>=0)||
       (volume===0)!==(turnover===0))throw Error('Invalid trading totals');
    const fields={};
    if(row.volume!==volume)fields.volume=volume;
    if(row.turnover_won!==turnover)fields.turnover_won=turnover;
    if(Object.keys(fields).length)changes.set(row.ticker,fields);
  }
  return changes;
}

export async function reconcile(env,date,raw,backup){
  const existing=await readSession(env,date);
  const {inserts,matched}=planSession(date,existing,raw);
  const bars=stockDay(raw,date);
  const aliases=legacyAliases(bars);
  if(existing.some(r=>aliases.has(r.ticker)))throw Error('Unexpected legacy numeric ticker');
  const pending=tradingChanges(existing,bars);
  const changes=capChanges(existing,bars);
  for(const {ticker,cap} of changes)pending.set(ticker,{...pending.get(ticker),mcap_won:cap});
  if(existing.length<2000||matched<existing.length*.70||inserts.length>50||
    existing.filter(r=>bars.get(r.ticker)?.close===Number(r.close)).length<.995*existing.length)
    throw Error('Untrusted session');
  if(!pending.size&&!inserts.length)return syncSectorCaps(env,date,existing);
  console.log(date,'inserts',inserts.length,'caps',changes.length,'updated stocks',pending.size);
  if(backup)backup(existing);
  const headers={'Content-Type':'application/json'};
  if(inserts.length)await historyRequest(env,'on_conflict=ticker,trade_date',{method:'POST',
    headers:{...headers,Prefer:'resolution=ignore-duplicates'},body:JSON.stringify(inserts)});
  const queue=existing.filter(r=>pending.has(r.ticker));
  const filter=v=>v==null?'is.null':'eq.'+v;
  let index=0;
  await Promise.all(Array.from({length:6},async()=>{
    while(index<queue.length){
      const r=queue[index++],fields=pending.get(r.ticker);
      const guard=Object.keys(fields).map(k=>'&'+k+'='+filter(r[k])).join('');
      await historyRequest(env,'trade_date=eq.'+iso(date)+'&ticker=eq.'+encodeURIComponent(r.ticker)+
        '&close=eq.'+r.close+guard,{method:'PATCH',headers,body:JSON.stringify(fields)});
    }
  }));
  const after=await readSession(env,date);
  const saved=new Map(after.map(r=>[r.ticker,r]));
  for(const r of [...existing,...inserts]){
    const row=saved.get(r.ticker);
    const expected={...r,...pending.get(r.ticker)};
    if(!row||Object.keys(expected).some(k=>row[k]!==expected[k]))
      throw Error('Reconciliation readback mismatch');
  }
  console.log(date,'verified',after.length);
  await syncSectorCaps(env,date,after);
}

async function patchCaps(env,day,changes,filter=''){
  let next=0;
  await Promise.all(Array.from({length:6},async()=>{
    while(next<changes.length){
      const {ticker,close,old,cap}=changes[next++];
      await historyRequest(env,'trade_date=eq.'+day+'&ticker=eq.'+encodeURIComponent(ticker)+
        '&close=eq.'+close+'&mcap_won='+(old==null?'is.null':'eq.'+old)+filter,
        {method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({mcap_won:cap})});
    }
  }));
}

// Reuse today's detail responses. Never use a later after-hours price.
export async function applyListedShares(env,day,bars,shares){
  const current=bars.filter(b=>['kis_close','kis_final'].includes(b.source)&&shares.has(b.ticker));
  const values=new Map(current.map(b=>{
    const n=shares.get(b.ticker);
    return [b.ticker,{close:Number(b.close),shares:n,cap:n*Number(b.close)}];
  }));
  const changes=capChanges(current,values);
  if(!changes.length)return;
  await patchCaps(env,day,changes,'&source=in.(kis_close,kis_final)');
  const date=day.replaceAll('-','');
  const after=await readSession(env,date);
  if(capChanges(after.filter(b=>['kis_close','kis_final'].includes(b.source)),values).length)
    throw Error('Listed share update incomplete');
  await syncSectorCaps(env,date,after);
}
