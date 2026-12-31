import {setTimeout as sleep} from 'node:timers/promises';
import {stockDay,iso} from './portal_hub.mjs';
import {normalizeKrxCode} from '../../functions/lib/krx_code.mjs';

export async function historyRequest(env,query,options={}){
  const key=env.SUPABASE_SERVICE_ROLE_KEY;
  const url=env.SUPABASE_URL.replace(/\/$/,'')+'/rest/v1/stock_price_history?'+query;
  for(let attempt=0;attempt<5;attempt++){
    try{
      const response=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(45000),
        headers:{apikey:key,Authorization:'Bearer '+key, ...options.headers}});
      if(response.ok)return response;
      const code=String((await response.json().catch(()=>({}))).code||'').replace(/[^A-Z0-9]/gi,'').slice(0,16);
      const e=Error('History HTTP '+response.status+' '+code);
      e.permanent=response.status<500&&response.status!==429;
      throw e;
    }catch(e){
      if(attempt===4||e.permanent)throw e;
      await sleep(1000*2**attempt);
    }
  }
}

export async function readSession(env,date){
  const rows=[];
  for(let offset=0;offset<6000;offset+=1000){
    const res=await historyRequest(env,'trade_date=eq.'+iso(date)+'&order=ticker&limit=1000&offset='+offset);
    const page=await res.json();
    rows.push(...page);
    if(page.length<1000){
      if(new Set(rows.map(r=>r.ticker)).size!==rows.length||rows.some(r=>r.trade_date!==iso(date)))throw Error('History page mismatch');
      return rows;
    }
  }
  throw Error('Unexpected session size');
}

export function planSession(date,existing,raw){
  // On 2023-01-25 the portal reports inconsistent caps for 785 stocks.
  // All 2,536 overlapping DB caps equal same-day close times listed shares.
  if(date==='20230125')raw=raw.map(r=>({...r,mrktTotAmt:Number(r.clpr)*Number(r.lstgStCnt)}));
  const bars=stockDay(raw,date);
  if(bars.size<2000||!bars.has('005930'))throw Error('Incomplete portal session');
  const records=new Map(existing.map(r=>[r.ticker,r]));
  const inserts=[],updates=[],conflicts=[],extras=[],reasons={};
  let matched=0;
  for(const row of raw){
    const code=normalizeKrxCode(row.srtnCd);
    const bar=bars.get(code);
    if(!bar)continue;
    const {close,cap,high,low,turnover}=bar;
    if([row.trqu,row.trPrc].some(v=>v==null||String(v).trim()===''))throw Error('Missing trading totals');
    const open=Number(row.mkp),volume=Number(row.trqu);
    if(![open,high,low,volume,turnover].every(x=>Number.isSafeInteger(x)&&x>=0)||
       (turnover>0&&!volume)||((open||high||low)&&(!open||!low||high<low)))throw Error('Invalid daily bar '+code);
    const old=records.get(code);
    if(!old){
      inserts.push({ticker:code,trade_date:iso(date),open:open||null,high:high||null,low:low||null,
        close,volume,mcap_won:cap,turnover_won:turnover,source:'backfill'});
      const reason=row.mrktCtg==='KONEX'?'KONEX':/[A-Z]/.test(code)?'alpha':row.mrktCtg;
      reasons[reason]=(reasons[reason]||0)+1;
      continue;
    }
    if(old.turnover_won===null&&Number(old.close)===close)updates.push({ticker:code,trade_date:iso(date),close,turnover_won:turnover});
    if(Number(old.close)!==close||old.mcap_won!=null&&Number(old.mcap_won)!==cap||
       old.volume!=null&&Number(old.volume)!==volume||
       old.turnover_won!=null&&Number(old.turnover_won)!==turnover){
      conflicts.push(code);continue;
    }
    matched++;

  }
  for(const r of existing)if(!bars.has(r.ticker))extras.push(r.ticker);
  return {inserts,updates,conflicts,extras,reasons,matched};
}

// PostgREST merges only supplied columns. The required close is copied from the
// existing row and checked against the same-date portal bar before the write.
export async function repairSession(env,d,raw,backup){
  const before=await readSession(env,d);
  const initial=planSession(d,backup,raw);
  const restored=new Map(initial.updates.map(r=>[r.ticker,r.turnover_won]));
  const allowed=new Map([...backup,...initial.inserts].map(r=>[r.ticker,r]));
  const currentCodes=new Set(before.map(r=>r.ticker));
  if(backup.some(r=>!currentCodes.has(r.ticker)))throw Error('Row removed since backup');
  for(const row of before){
    const original=allowed.get(row.ticker);
    if(!original||Object.keys(original).some(k=>original[k]!==row[k]&&
       !(k==='turnover_won'&&original[k]===null&&restored.get(row.ticker)===row[k])))
      throw Error('Database changed since backup');
  }
  const {inserts,updates,matched}=planSession(d,before,raw);
  if(before.length&&matched<Math.min(10,before.length)&&!updates.length)
    throw Error('Insufficient common data');
  if(!inserts.length&&!updates.length)return {inserted:0,updated:0};
  const write=async(rows,resolution)=>{
    if(!rows.length)return;
    await historyRequest(env,'on_conflict=ticker,trade_date',{method:'POST',headers:{
      'Content-Type':'application/json',Prefer:'return=minimal,resolution='+resolution+'-duplicates',
    },body:JSON.stringify(rows)});
  };
  await write(inserts,'ignore');
  await write(updates,'merge');
  const after=new Map((await readSession(env,d)).map(r=>[r.ticker,r]));
  const changed=new Map(updates.map(r=>[r.ticker,r.turnover_won]));
  for(const row of [...before,...inserts]){
    const current=after.get(row.ticker);
    const expected=changed.has(row.ticker)?{...row,turnover_won:changed.get(row.ticker)}:row;
    if(!current||Object.keys(expected).some(k=>expected[k]!==current[k]))throw Error('Readback mismatch '+row.ticker);
  }
  return {inserted:inserts.length,updated:updates.length};
}
