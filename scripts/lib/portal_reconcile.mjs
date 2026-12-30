import {historyRequest,readSession,planSession} from './history_recovery.mjs';
import {stockDay,iso} from './portal_hub.mjs';
import {database} from './kis_market.mjs';
import {buildSectorMcapDailyRows} from './sector_mcap_daily.mjs';
import fs from 'node:fs';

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

export async function reconcile(env,date,raw,backup){
  const existing=await readSession(env,date);
  const {inserts,matched}=planSession(date,existing,raw);
  const bars=stockDay(raw,date);
  const changes=capChanges(existing,bars);
  if(existing.length<2000||matched<existing.length*.70||inserts.length>50||
    existing.filter(r=>bars.get(r.ticker)?.close===Number(r.close)).length<.995*existing.length)
    throw Error('Untrusted session');
  if(!changes.length&&!inserts.length)return syncSectorCaps(env,date,existing);
  console.log(date,'inserts',inserts.length,'caps',changes.length);
  if(backup)backup(existing);
  const headers={'Content-Type':'application/json'};
  if(inserts.length)await historyRequest(env,'on_conflict=ticker,trade_date',{method:'POST',
    headers:{...headers,Prefer:'resolution=ignore-duplicates'},body:JSON.stringify(inserts)});
  await patchCaps(env,iso(date),changes);
  const after=await readSession(env,date);
  const saved=new Map(after.map(r=>[r.ticker,r]));
  const changed=new Map(changes.map(c=>[c.ticker,c.cap]));
  for(const r of [...existing,...inserts]){
    const row=saved.get(r.ticker);
    if(!row||Object.keys(r).some(k=>row[k]!==((k==='mcap_won'?changed.get(r.ticker):undefined)??r[k])))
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
