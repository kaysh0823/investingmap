import {calendarYear,publicCharts} from './lib/portal_charts.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {timingSafeEqual} from 'node:crypto';
import {chartSnapshot,indexHistory,stockDay} from './lib/portal_hub.mjs';
import {onRequest} from '../functions/_middleware.js';
import {files,portalPath} from '../functions/lib/private_assets.mjs';
crypto.subtle.timingSafeEqual??=timingSafeEqual;
const hub=JSON.parse(readFileSync('data/hub_index.json','utf8'));
const dates=Array.from({length:275},(_,i)=>new Date(Date.UTC(2024,0,1+i*1.5)).toISOString().slice(0,10).replaceAll('-',''));
const indices=indexHistory(dates.flatMap((basDt,i)=>['코스피','코스닥'].map(idxNm=>({basDt,idxNm,clpr:100+i}))));
const tickers=[...new Set(Object.values(hub.sectors).flatMap(s=>s.companies.map(c=>c.ticker)))];
function row(basDt,srtnCd,i) {
  const clpr=100+i;
  return {basDt,srtnCd,itmsNm:'공개종목',mrktCtg:'KOSPI',clpr,vs:1,hipr:clpr+1,lopr:clpr-1,
    lstgStCnt:100,mrktTotAmt:100*clpr,trPrc:200};
}
function fixture(){
  const days=dates.map((date,i)=>stockDay(tickers.map(code=>row(date,code,i)),date));
  return chartSnapshot(hub,indices,days);
}
test('all 29 sectors, four panels, 12 months and both weightings use only portal prices',()=>{
  const data=fixture();
  for(const m of Object.values(data.modes)){
    assert.equal(m.rows.length,29);
    for(const r of m.rows){
      assert.equal(r.cap,r.count*37400);
      assert.equal(r.lines[200].length,201);
      assert.equal(r.lines[5][0],100);
      assert.equal(r.returns[1],1.36);
      assert.equal(r.lines[5].at(-1),101.36);
    }
    for(const p of ['daily','weekly','monthly']) assert.equal(m[p].length,12);
    assert.equal(m.daily[0].returns.length,29);
  }
  assert.equal(data.universe,tickers.length);
  assert.equal(data.points.length,tickers.length);
  const sample=data.stocks[tickers[0]];
  assert.equal(sample.box.high50d,375);
  assert.ok(Math.abs(sample.box.low50d-324)<1e-6);
  assert.equal(sample.turnoverWon,200);
  for(const n of [5,10,20,50]){
    assert.equal(sample.activity[n].turnover,n*200);
    assert.equal(sample.activity[n].returnPct,Math.round((374/(374-n)-1)*10000)/100);
  }
  assert.ok(Number.isFinite(data.marketRs.kospiRs20));
  assert.equal(data.points[0].range,1.6);
  assert.equal(data.points[0].turnover,1000);
  assert.ok(data.points.every(p=>p.name==='공개종목'&&p.cap===37400));
  assert.doesNotMatch(JSON.stringify(data),/mcapWon|foreign|institution|SITE_CHECK/);
});
test('incomplete, wrong-date and inconsistent data fail closed',()=>{
  assert.throws(()=>indexHistory([{basDt:dates[0],idxNm:'코스피',clpr:100}]));
  const bar=row(dates[0],'005930',0);
  assert.throws(()=>stockDay([bar],dates[1]));
  assert.throws(()=>stockDay([{...bar,mrktTotAmt:2}],dates[0]));
  assert.throws(()=>stockDay([bar,bar],dates[0]));
  assert.throws(()=>chartSnapshot(hub,[],[]));
});
test('only the exact public snapshot is served without credentials, never a private fallback',async()=>{
  const env={PRIVATE_DB:{prepare:()=>({bind:key=>({all:async()=>{
    assert.equal(key,portalPath);
    return {results:[]};
  }})})}};
  const visit=path=>onRequest({request:new Request('https://example.org'+path),env});
  assert.equal((await visit(portalPath)).status,503);
  assert.equal((await visit('/_private/portal-history')).status,404);
  for(const name of [...files,'/public/market.json/','/api/hub_sectors','/js/hub_dashboard.js']){
    assert.equal((await visit(name)).status,401);
  }
  const html=await (await visit('/')).text();
  for(const id of ['pulse','trend','rank','scatter']) assert.ok(html.includes('id="'+id+'"'));
  const script=readFileSync('js/public_portal.js','utf8');
  assert.doesNotMatch(script,/\/api\/|\/data\/|innerHTML|localStorage/);
});

test('public readback and authenticated archive stay separate after chunked publishing',async()=>{
  const rows=new Map();
  const env={SITE_CHECK_TOKEN:'machine',PRIVATE_DB:{
    prepare(sql){return {bind(name,part,payload,version){
      return {
        apply(){
          if(sql.startsWith('DELETE'))rows.set(name,[]);
          else rows.get(name)[part]={payload};
        },
        async all(){return {results:rows.get(name)??[]};}
      };
    }};},
    async batch(actions){actions.forEach(a=>a.apply());}
  }};
  const auth={'X-Site-Check':'machine'};
  const visit=(url,options={})=>onRequest({request:new Request('https://example.org'+url,options),env});
  const archive='/_private/portal-history';
  const market=JSON.stringify(fixture());
  const history=JSON.stringify('internal'.repeat(41000));
  const charts=JSON.stringify({source:JSON.parse(market).source,candles:{},quotes:{},calendar:{}});
  const body=JSON.stringify({[portalPath]:market,[archive]:history,'/public/charts.json':charts});
  assert.equal((await visit('/_private/publish',{method:'POST',body})).status,404);
  assert.equal((await visit('/_private/publish',{method:'POST',headers:auth,body})).status,204);
  assert.equal(await (await visit(portalPath)).text(),market);
  assert.equal(await (await visit('/public/charts.json')).text(),charts);
  assert.equal((await visit(archive)).status,404);
  assert.equal(await (await visit(archive,{headers:auth})).text(),history);
});

test('retain KONEX in the same all-market comparison as stored KRX history',()=>{
  const bar={...row(dates[0],'0061P0',0),mrktCtg:'KONEX'};
  const market=stockDay([bar,row(dates[0],'005930',0)],dates[0]);
  assert.equal(market.size,2);
  assert.equal(market.get('0061P0').cap,10000);
});
test('public heatmap opens first and preserves market-cap area across periods',async()=>{
  const {parseHTML}=await import('linkedom');
  const {runInNewContext}=await import('node:vm');
  const {publicHub}=await import('../functions/lib/public_hub.mjs');
  const {document}=parseHTML(publicHub('/'));
  const element=id=>document.getElementById(id);
  const map=element('sector-map');
  Object.defineProperties(map,{clientWidth:{value:980},clientHeight:{value:480}});
  const data=fixture();
  const script=readFileSync('js/public_portal.js','utf8');
  runInNewContext(script,{document,URLSearchParams,matchMedia:()=>({matches:false}),window:{addEventListener(){}},fetch:async()=>({ok:true,json:async()=>data})});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(element('views').firstElementChild.textContent,'히트맵');
  assert.equal(map.children.length,29);
  assert.equal(element('industry-choice').querySelectorAll('option').length,29);
  assert.equal(element('shortcuts').children.length,8);
  const geometry=()=>Array.from(map.children,b=>[b.style.left,b.style.top,b.style.width,b.style.height].map(parseFloat));
  const initial=geometry();
  const caps=data.modes.cap.rows.map(r=>r.cap).sort((a,b)=>b-a);
  const total=caps.reduce((a,b)=>a+b,0);
  initial.forEach(([, ,w,h],i)=>assert.ok(Math.abs(w*h/(980*480)-caps[i]/total)<1e-9));
  map.firstElementChild.onclick();
  for(const [i,n] of [1,5,20,50,120,200].entries()){
    element('map-period').children[i].onclick();
    assert.ok(element('map-info').textContent.includes(n+'일 '));
    assert.deepEqual(geometry(),initial);
  }
  element('weights').lastElementChild.onclick();
  assert.deepEqual(geometry(),initial);
  element('map-period').children[2].onclick();
  const tile=map.firstElementChild;
  Object.defineProperty(element('legend'),'clientHeight',{value:700});
  element('trend').getContext=()=>new Proxy({},{get:()=>()=>{}});
  element('views').children[2].onclick();
  const values=element('legend').querySelectorAll('button b');
  assert.equal(values.length,29);
  for(const value of values){
    assert.equal(value.textContent,tile.querySelector('strong').textContent);
    assert.equal(value.style.background,tile.style.background);
    assert.equal(value.style.color,tile.style.color);
  }
});

test('public heatmap, performance and ranking cells use the signed-in return palette and contrast curve',async()=>{
  const {runInNewContext}=await import('node:vm');
  const source=readFileSync('js/public_portal.js','utf8');
  const chart=readFileSync('js/map_heatmap.js','utf8');
  const {mapColor:color,heat}=runInNewContext(source.slice(source.indexOf('  function heat('),source.indexOf('  let mapDays'))+';({mapColor,heat})');
  const missing={style:{}};
  heat(missing,null);
  assert.deepEqual(missing.style,{});
  const palette=JSON.parse(chart.match(/var CHG_RANGE = (\[.*\])/)[1].replaceAll("'",'"'));
  const exponent=Number(chart.match(/var CONTRAST_EXP = ([\d.]+)/)[1]);
  const clip=Number(chart.match(/clip: (\d+)/)[1]);
  for(const v of [-50,-15,-9,-1,0,0.1,2,5,14,15,100]){
    const x=3+3*Math.sign(v)*Math.min(1,Math.abs(v)/clip)**exponent;
    const a=Math.floor(x),b=Math.ceil(x);
    const channels=[1,3,5].map(i=>Math.round(
      parseInt(palette[a].slice(i,i+2),16)*(1-x+a)+parseInt(palette[b].slice(i,i+2),16)*(x-a)));
    const cell={style:{}};
    heat(cell,v);
    assert.deepEqual(cell.style,{...color(v)});
    assert.equal(color(v).background,'rgb('+channels.join(', ')+')');
  }
});
test('all public industry routes select their own membership and keep private maps behind login',async()=>{
  const {parseHTML}=await import('linkedom');
  const {runInNewContext}=await import('node:vm');
  const visit=path=>onRequest({request:new Request('https://example.org'+path),env:{}});
  const root=parseHTML(await (await visit('/')).text()).document;
  const data=fixture(),seen=new Set();
  const script=readFileSync('js/public_portal.js','utf8');
  for(const link of root.querySelectorAll('#maps a')){
    const path=link.getAttribute('href');
    const response=await visit(path);
    assert.equal(response.status,200);
    const {document}=parseHTML(await response.text());
    const id=document.body.dataset.sector;
    seen.add(id);
    assert.ok(hub.sectors[id],path);
    assert.equal(document.querySelector('[name=next]').getAttribute('value'),path+'?tab=heatmap');
    const map=document.getElementById('sector-map');
    Object.defineProperties(map,{clientWidth:{value:980},clientHeight:{value:480}});
    runInNewContext(script,{document,URLSearchParams,window:{addEventListener(){}},fetch:async url=>{
      assert.equal(url,portalPath);
      return {ok:true,json:async()=>({...data})};
    }});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(map.children.length,data.membership[id].length,path);
    assert.ok(document.getElementById('weights').hidden);
    assert.match(map.firstElementChild.title,/종가 374원/);
  }
  assert.equal(seen.size,29);
  assert.equal((await visit('/auto/korea_auto_map.inline.js')).status,401);
  assert.equal((await visit('/api/quotes')).status,401);
});

test('only reviewed chart assets and projected network routes are public',async()=>{
  const {publicNetworks,publicScripts,destination}=await import('../functions/lib/public_hub.mjs');
  assert.equal(publicNetworks.size,29);
  const env={ASSETS:{fetch:async req=>new Response('ok',{headers:{
    'content-type':req.url.endsWith('.json')?'application/json':'text/javascript'
  }})}};
  const visit=path=>onRequest({request:new Request('https://example.org'+path),env});
  for(const path of [...publicScripts,...publicNetworks])assert.equal((await visit(path)).status,200,path);
  for(const path of ['/api/supply_matrix','/api/volatility_candles','/api/ticker_perf_calendar','/api/sector_perf_calendar','/data/hub_volatility_snapshot.json','/data/netmap/auto.json','/data/hub_valuation_snapshot.json','/js/live_quotes.js','/public/network/unknown.json']){
    assert.equal((await visit(path)).status,401,path);
  }
  for(const tab of ['valuation','momentum','netmap','volatility','volatility-candles','perfcalendar','supply-matrix']){
    const path='/auto/korea_auto_map?tab='+tab;
    assert.equal(destination(path),path);
  }
  assert.equal(destination('/auto/korea_auto_map?tab=bad'),'/auto/korea_auto_map?tab=heatmap');
});

test('portal history uses trading-day bases, latest share basis and no private candles',()=>{
  const indices=Array.from({length:25},(_,i)=>({
    date:i?'202601'+String(i).padStart(2,'0'):'20251230',KOSPI:100+i,KOSDAQ:200+i
  }));
  const days=indices.map((_,i)=>{
    const factor=i<12?2:1;
    const bar={open:(99+i)*factor,high:(101+i)*factor,low:(98+i)*factor,
      close:(100+i)*factor,prev:(99+i)*factor,cap:10000};
    return new Map([['005930',bar],...(i>21?[['000660',bar]]:[])]);
  });
  const line=calendarYear(2026,indices,days,['005930','000660']);
  assert.equal(line.rows['005930'].values.at(-1),124);
  assert.equal(line.rows['000660'].base,'2026-01-22');
  assert.equal(line.rows['000660'].values[21],100);
  const data={stocks:{'005930':{},'000660':{}},date:'2026-01-24'};
  const result=publicCharts(data,indices,days,{2022:line,2023:line,2024:line,2025:line});
  assert.equal(result.candles['005930'].length,21);
  assert.equal(result.candles['005930'][0].o,103);
  assert.equal(result.quotes['005930'].rangeVol5,0.05645);
  assert.ok(result.quotes['005930'].rangeVol5Sma20>0);
  assert.equal(result.candles['000660'].length,3);
  assert.equal(result.quotes['000660'],undefined);
  days.at(-2).get('005930').low=null;
  const missing=publicCharts(data,indices,days,result.calendar);
  assert.equal(missing.quotes['005930'],undefined);
  assert.equal(missing.candles['005930'].at(-2).l,null);
});
