import {readPriceSeed,extendPrices,publicFx} from './lib/public_prices.mjs';
// Public inputs only. Existing market DB is used for a read-only comparison, never as a fallback.
import {publicCharts} from './lib/portal_charts.mjs';
import fs from 'node:fs';
import {query,readDay} from './lib/portal_api.mjs';
import {gzipSync,gunzipSync} from 'node:zlib';

import {database} from './lib/kis_market.mjs';
import {chartSnapshot,indexHistory,iso} from './lib/portal_hub.mjs';

const env=process.env, host='https://www.investingmap.kr';

const live=process.argv.includes('--publish');
let db;
let stage='configuration';
function check(ok,reason){if(!ok) throw Error(reason);}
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
  let prior,previousFx;
  if(live){
    const current=await fetch(host+'/public/market.json',{redirect:'error'});
    if(current.ok){
      const {date:prev,chartsVersion,fx}=await current.json();
      previousFx=fx;
      check(date>=prev,'Older data');
      if(chartsVersion===4&&date===prev&&!process.argv.includes('--refresh')&&!process.argv.includes('--force'))return;
    }
  }
  // Keep OHLC, market cap and turnover for the rolling chart windows.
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
    if(i<indices.length-5&&saved?.length>=2000&&(i<indices.length-51||saved[0].length>=9)){
      days[i]=new Map(saved.map(([code,close,prev,high,low,cap,open,turnover,volume])=>[code,{close,prev,high,low,cap,open,turnover,volume}]));
    }else{
      stage="stock "+key;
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
  const chartsPath='/public/charts.json';
  const seed=JSON.parse(gunzipSync(fs.readFileSync('scripts/portal_years.json.gz')));
  if(live){
    const old=await fetch(host+chartsPath,{redirect:'error'});
    if(old.ok){
      prior=await old.json();
      check(prior.source===data.source,'Invalid calendar source');
      Object.assign(seed,prior.calendar);
    }else check(old.status===503,'Chart storage unavailable');
  }
  const charts=publicCharts(data,indices,days,seed);
  check(Object.values(charts.candles).filter(b=>b.length===21&&b.at(-1).o>0).length>500&&
    Object.keys(charts.quotes).length>1500,'Incomplete volatility data');
  check(Object.values(data.stocks).filter(s=>s.activity[50]).length>500,'Incomplete activity windows');
  // The home scatter and industry distributions must use the same observations.
  data.rangeQuotes=Object.fromEntries(Object.keys(data.stocks)
    .filter(code=>charts.quotes[code])
    .map(code=>{
      const {mcap,rangeVol5}=charts.quotes[code];
      return [code,{mcap,rangeVol5}];
    }));
  check(Object.keys(data.rangeQuotes).length>500,'Incomplete public range coverage');
  charts.priceTail=extendPrices(readPriceSeed(),data,indices,days,prior);
  data.fx=await publicFx(previousFx);
  data.chartsVersion=4;
  const chartBody=JSON.stringify(charts);
  const body=JSON.stringify(data);
  console.log('Verified chart inputs',data.points.length,body.length);
  if(!live)return;
  stage='publish';
  check(env.SITE_CHECK_TOKEN,'Missing publish token');
  const history=Object.fromEntries(indices.map(({date},i)=>[date,
    Array.from(days[i],([code,r])=>i>=indices.length-51?[code,r.close,r.prev,r.high,r.low,r.cap,r.open,r.turnover,r.volume]:[code,r.close,r.prev])]));
  const encoded=gzipSync(JSON.stringify(history)).toString('base64');
  const result=await fetch(host+'/_private/publish',{method:'POST',redirect:'error',
    headers:{'X-Site-Check':env.SITE_CHECK_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({'/public/market.json':body,[chartsPath]:chartBody,[archivePath]:JSON.stringify(encoded)})});
  check(result.ok,'Publish rejected');
  const read=await fetch(host+'/public/market.json',{redirect:'error'});
  check(read.ok&&await read.text()===body,'Readback failed');
  const chartRead=await fetch(host+chartsPath,{redirect:'error'});
  check(chartRead.ok&&await chartRead.text()===chartBody,'Chart readback failed');
  console.log('Verified published portal charts');
}
run().catch(e=>{
  // Never print URLs, server payloads, or exceptions containing a credential.
  const safe=/^(HTTP \d+|[A-Za-z ]{1,50})$/.test(e.message)?e.message:'request failed';
  console.error(stage,safe);process.exitCode=1;
});
