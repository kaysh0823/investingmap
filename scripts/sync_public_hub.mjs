// Public inputs only. Existing market DB is used for a read-only comparison, never as a fallback.
import fs from 'node:fs';
import path from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {setTimeout as sleep} from 'node:timers/promises';
import {database} from './lib/kis_market.mjs';
import {chartSnapshot,endpoints,indexHistory,iso,stockDay} from './lib/portal_hub.mjs';

const env=process.env, host='https://www.investingmap.kr';
const cache=env.PORTAL_CACHE_DIR;
const live=process.argv.includes('--publish');
let db;
let stage='configuration';
function check(ok,reason){if(!ok) throw Error(reason);}
async function page(kind,params) {
  const url=new URL('https://apis.data.go.kr/1160100/'+endpoints[kind]);
  const key=env.DATA_GO_KR_KEY.trim();
  url.search=new URLSearchParams({...params,serviceKey:key.includes('%')?decodeURIComponent(key):key,resultType:'json'});
  for(let attempt=0;attempt<4;attempt++) {
    await sleep(attempt?2500*attempt:450);
    try{
      const r=await fetch(url,{signal:AbortSignal.timeout(55000),redirect:'error'});
      if(!r.ok) throw Error('HTTP '+r.status);
      const text=await r.text();
      if(!text.trim().startsWith('{')) throw Error('Unexpected portal response');
      const {header,body}=JSON.parse(text).response;
      if(!['00','0','0000'].includes(String(header.resultCode))) throw Error('Portal response rejected');
      return body;
    }catch(e){if(attempt===3)throw e;}
  }
}
async function query(kind,params) {
  const rows=[];
  for(let pageNo=1;pageNo<=50;pageNo++){
    const body=await page(kind,{...params,pageNo,numOfRows:4000});
    const items=body.items?.item;
    if(items)rows.push(...(Array.isArray(items)?items:[items]));
    if(rows.length===Number(body.totalCount))return rows;
    check(items&&rows.length<Number(body.totalCount),'Incomplete page');
  }
  throw Error('Excess pages');
}

async function readDay(date,fresh){
  stage='stock '+date;
  const file=cache&&path.join(cache,date+'.json.gz');
  if(!fresh&&file&&fs.existsSync(file)){
    const rows=JSON.parse(gunzipSync(fs.readFileSync(file)));
    return stockDay(rows,date);
  }
  const rows=await query('stock',{basDt:date});
  const bars=stockDay(rows,date);
  check(bars.size>=2000&&bars.has('005930'),'Incomplete universe');
  if(file){
    fs.mkdirSync(cache,{recursive:true});
    fs.writeFileSync(file+'.tmp',gzipSync(JSON.stringify(rows)));
    fs.renameSync(file+'.tmp',file);
  }
  return bars;
}
async function compare(index,day){
  stage='compare '+index.date;
  const date=iso(index.date);
  const idx=await db.read('market_index_daily?trade_date=eq.'+date+'&select=index_code,close');
  check(['KOSPI','KOSDAQ'].every(k=>idx.some(r=>r.index_code===k&&Number(r.close)===index[k])),'Index mismatch');
  const rows=await db.read('stock_price_history?trade_date=eq.'+date+'&select=ticker,close,high,low,mcap_won,turnover_won&order=ticker');
  const matches={close:0,high:0,low:0,cap:0,turnover:0};
  let common=0,noTrade=0;
  for(const r of rows){
    const v=day.get(r.ticker);
    if(!v) continue;
    common++;
    const inactive=v.turnover===0 && Number(r.turnover_won)===0 && r.turnover_won!=null &&
      v.high===0 && v.low===0 && r.high==null && r.low==null;
    if(inactive)noTrade++;
    for(const k of Object.keys(matches)){
      const existing=r[({cap:'mcap_won',turnover:'turnover_won'})[k]||k];
      if(existing!=null && v[k]===Number(existing))matches[k]++;
    }
  }
  console.log('Comparison',date,{common,portal:day.size,existing:rows.length,noTrade,matches});
  check(common>=2000&&common>=.97*rows.length&&common>=.97*day.size&&matches.close>=.995*common&&
    matches.cap>=.97*common&&matches.high>=.99*(common-noTrade)&&matches.low>=.99*(common-noTrade)&&matches.turnover>=.95*common,'Comparison threshold');
}
async function run(){
  check(env.DATA_GO_KR_KEY?.trim(),'Missing API key');
  db=database(env);
  stage='index';
  const beginBasDt=new Date(Date.now()-480*86400000).toISOString().slice(0,10).replaceAll('-','');
  const rows=[];
  for(const idxNm of ['코스피','코스닥']) rows.push(...await query('index',{idxNm,beginBasDt}));
  const indices=indexHistory(rows).slice(-275);
  check(indices.length>=265,'Short history');
  const date=iso(indices.at(-1).date);
  console.log('Portal date',date);
  if(live){
    const current=await fetch(host+'/public/market.json',{redirect:'error'});
    if(current.ok){
      const prev=(await current.json()).date;
      check(date>=prev,'Older data');
      if(date===prev&&!process.argv.includes('--refresh')&&!process.argv.includes('--force'))return;
    }
  }
  // Save only the portal close and reference price needed to link past sessions.
  // The most recent five sessions always come from the API, including high/low/turnover.
  let archive={};
  const archivePath='/_private/portal-history';
  if(live&&!process.argv.includes('--force')){
    check(env.SITE_CHECK_TOKEN,'Missing publish token');
    const r=await fetch(host+archivePath,{headers:{'X-Site-Check':env.SITE_CHECK_TOKEN},redirect:'error'});
    if(r.ok){
      const compressed=await r.json();
      archive=JSON.parse(gunzipSync(Buffer.from(compressed,'base64')));
    }else check(r.status===503,'Archive unavailable');
  }
  const days=[];
  for(let i=indices.length-1;i>=0;i--){
    const recent=i>=indices.length-2;
    const key=indices[i].date;
    const saved=archive[key];
    if(i<indices.length-5&&saved?.length>=2000){
      days[i]=new Map(saved.map(([code,close,prev])=>[code,{close,prev}]));
    }else{
      days[i]=await readDay(key,i>=indices.length-5);
    }
    if(recent) await compare(indices[i],days[i]);
    if((indices.length-i)%50===0)console.log('Sessions loaded',indices.length-i);
  }
  stage='charts';
  const hub=JSON.parse(fs.readFileSync('data/hub_index.json','utf8'));
  const data=chartSnapshot(hub,indices,days);
  check(data.points.length>500&&Object.values(data.modes).every(m=>m.rows.length===29&&
    m.rows.every(r=>r.returns.every(Number.isFinite))&&m.monthly.length===12),'Incomplete charts');
  const body=JSON.stringify(data);
  console.log('Verified chart inputs',data.points.length,body.length);
  if(!live)return;
  stage='publish';
  check(env.SITE_CHECK_TOKEN,'Missing publish token');
  const history=Object.fromEntries(indices.map(({date},i)=>[date,
    Array.from(days[i],([code,r])=>[code,r.close,r.prev])]));
  const encoded=gzipSync(JSON.stringify(history)).toString('base64');
  const result=await fetch(host+'/_private/publish',{method:'POST',redirect:'error',
    headers:{'X-Site-Check':env.SITE_CHECK_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({'/public/market.json':body,[archivePath]:JSON.stringify(encoded)})});
  check(result.ok,'Publish rejected');
  const read=await fetch(host+'/public/market.json',{redirect:'error'});
  check(read.ok&&await read.text()===body,'Readback failed');
  console.log('Verified published portal charts');
}
run().catch(e=>{
  // Never print URLs, server payloads, or exceptions containing a credential.
  const safe=/^(HTTP \d+|[A-Za-z ]{1,50})$/.test(e.message)?e.message:'request failed';
  console.error(stage,safe);process.exitCode=1;
});
