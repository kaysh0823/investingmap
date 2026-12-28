import {adjustedBars,range52,extendPrices,readPriceSeed} from './lib/public_prices.mjs';
import {gunzipSync} from 'node:zlib';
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
  env.ASSETS={fetch:async()=>new Response('missing',{status:404})};
  assert.equal((await visit('/')).status,503);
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
test('public layouts reuse the signed-in menu and remove private quotes before serving',async()=>{
  const {layout}=await import('./lib/public_layout.mjs');
  const {parseHTML}=await import('linkedom');
  const home=layout(readFileSync('index.html','utf8')).html;
  for(const id of ['hub-sector-pulse','hub-sector-returns','hub-sector-trend','hub-sector-rankings','hub-range-scatter'])
    assert.ok(home.includes('id="'+id+'"'));
  assert.ok(home.indexOf('id="hub-sector-pulse"') < home.indexOf('id="hub-sector-returns"'));
  assert.ok(home.indexOf('id="hub-sector-returns"') < home.indexOf('id="hub-sector-trend"'));
  assert.doesNotMatch(home,/industry-picker|shortcuts|live_quotes|onload=/);
  for(const [id,{meta}] of Object.entries(hub.sectors)){
    const raw=readFileSync(meta.map,'utf8');
    const slug=meta.map.split('/korea_')[1].replace('_map.html','');
    const {html}=layout(raw,id,slug);
    const env={ASSETS:{fetch:async req=>{
      assert.equal(new URL(req.url).pathname,'/public/layout/'+slug+'.txt');
      return new Response(html);
    }}};
    const r=await onRequest({env,request:new Request('https://example.org/'+meta.map+'?tab=momentum')});
    assert.equal(r.status,200);
    const {document}=parseHTML(await r.text());
    assert.equal(document.body.dataset.sector,id);
    if(id==='bio')assert.ok(document.querySelector('#bio-filters .bio-options'));
    const tabs=d=>[...d.querySelectorAll('.tab-btn')].map(b=>[b.id,b.textContent]);
    assert.deepEqual(tabs(document),tabs(parseHTML(raw).document));
    assert.equal(document.querySelectorAll('#table-body tr,script:not([src]),[onclick]').length,0);
    assert.doesNotMatch(html,/koreanCompanies|live_quotes|hub_return_refs|api\/quotes/);
  }
});

test('listing labels agree across the hub, search and network; all active biotech profiles are bilingual',async()=>{
  const {default:JSON5}=await import('json5');
  const search=JSON.parse(readFileSync('data/search_index.json','utf8'));
  for(const [sector,ticker,name,nameEn] of [
    ['auto','381970','KG모빌리티플랫폼','KG Mobility Platform'],
    ['bio','000640','동아제약','Dong-A Pharmaceutical'],
    ['bio','086450','DK센텔리안','DK Centellian']
  ]){
    const company=hub.sectors[sector].companies.find(c=>c.ticker===ticker);
    const node=JSON.parse(readFileSync('data/netmap/'+sector+'.json','utf8')).nodes.find(c=>c.ticker===ticker);
    const hit=search.find(c=>c.t===ticker);
    for(const pair of [[company.name,company.nameEn],[node.nameKo,node.nameEn],[hit.k,hit.e]])
      assert.deepEqual(pair,[name,nameEn]);
  }
  const profiles=file=>JSON5.parse(readFileSync(file,'utf8').split('const bioProfiles = ')[1].split(/;\s*\r?\n/)[0]);
  const source=profiles('bio/bio_inline_tail.js');
  assert.deepEqual(source,profiles('bio/korea_bio_map.inline.js'));
  for(const {ticker} of hub.sectors.bio.companies){
    assert.equal(source[ticker]?.length,4,ticker);
    assert.ok(source[ticker].every(v=>v.trim()),ticker);
  }
});

test('only reviewed chart assets and projected network routes are public',async()=>{
  const {publicNetworks,publicScripts,destination}=await import('../functions/lib/public_hub.mjs');
  assert.equal(publicNetworks.size,29);
  const env={ASSETS:{fetch:async req=>new Response('ok',{headers:{
    'content-type':req.url.endsWith('.json')?'application/json':'text/javascript'
  }})}};
  const visit=path=>onRequest({request:new Request('https://example.org'+path),env});
  for(const path of [...publicScripts,...publicNetworks])assert.equal((await visit(path)).status,200,path);
  for(const path of ['/api/supply_matrix','/api/volatility_candles','/api/ticker_perf_calendar','/api/sector_perf_calendar','/data/hub_volatility_snapshot.json','/data/hub_volatility_snapshot.json?basis=common','/data/netmap/auto.json','/data/hub_valuation_snapshot.json','/js/live_quotes.js','/public/network/unknown.json']){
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

test('public candles adjust the older OHLC without inventing a traded price or changing volume',()=>{
  const bars=adjustedBars([
    ['2024-01-01',500,600,400,500,10,500],
    ['2026-01-02',90,110,80,100,42,500],
    ['2026-01-05',50,56,45,55,30,50],
    ['2026-01-06',0,0,0,55,0,55],
  ]);
  assert.deepEqual(bars[1],{t:'2026-01-02',o:45,h:55,l:40,c:50,v:42});
  assert.equal(bars[3].h,null);
  assert.deepEqual(range52(bars,'2026-01-06'),[56,40]);
  assert.equal(range52([bars[3]],'2026-01-06'),null);
});
test('daily refresh appends and replaces sessions, preserving history beyond the 51 recent days',()=>{
  const code='005930',seed={date:'2026-01-01',rows:{[code]:[['2026-01-01',99,101,96,100,90,99]]}};
  const data={date:'2026-03-01',stocks:{[code]:{}}};
  const indices=Array.from({length:60},(_,i)=>({date:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10).replaceAll('-','')}));
  const days=indices.map(()=>new Map([[code,{open:100,high:110,low:98,close:100,prev:100,volume:91}]]));
  const prior={date:'2026-01-20',priceTail:extendPrices(seed,data,indices.slice(0,20),days)};
  const decode=s=>JSON.parse(gunzipSync(Buffer.from(s,'base64')))[code];
  const tail=extendPrices(seed,data,indices,days,prior);
  assert.equal(decode(tail).length,59);
  assert.deepEqual(data.stocks[code].range52,[110,96]);
  days.at(-1).get(code).volume=92;
  const revised=decode(extendPrices(seed,data,indices,days,{date:data.date,priceTail:tail}));
  assert.equal(revised.length,59);
  assert.equal(revised.at(-1)[5],92);
  assert.throws(()=>extendPrices(seed,data,indices,days),/newer seed/);
});
test('seed contains public numerical bars and no private payload fields',()=>{
  const {rows,date}=readPriceSeed();
  assert.ok(Object.keys(rows).length>=600);
  assert.ok(rows['005930'].length>=1250);
  for(const [ticker,series] of Object.entries(rows)){
    assert.match(ticker,/^[A-Z0-9]{6}$/);
    assert.ok(series.every(([day,...values],i)=>day<=date&&(!i||day>series[i-1][0])&&
      values.length===6&&values.every(Number.isFinite)&&values[3]>0&&values[4]>=0));
  }
});
test('public price and information paths are narrow and keep financial APIs private',async()=>{
  const env={ASSETS:{fetch:async r=>new Response(new URL(r.url).pathname,{headers:{'content-type':r.url.endsWith('.json')?'application/json':'text/plain'}})}};
  const visit=path=>onRequest({request:new Request('https://example.org'+path),env});
  for(const name of ['privacy','editorial-policy','faq','about','authors','disclaimer']){
    for(const ext of ['','.html'])assert.equal(await (await visit('/'+name+ext)).text(),'/public/layout/info-'+name+'.txt');
  }
  assert.equal((await visit('/public/prices/0061P0.json')).status,200);
  for(const path of ['/public/prices/all.json','/public/prices/005930.json.txt','/public/layout/home.txt','/api/ticker_ohlc','/api/fx','/about/private'])
    assert.equal((await visit(path)).status,401);
});

test('published closes must agree across daily snapshots',async()=>{
  const {assertClosingSession}=await import('./lib/closing_session.mjs');
  const docs={};
  for(const name of ['return_refs','rs_snapshot','volatility_snapshot','bb_score','valuation_snapshot','sector_returns']){
    docs['/data/hub_'+name+'.json']=JSON.stringify(name==='sector_returns'?{refsRecentDd:'2026-12-28'}:{recentDd:'20261228'});
  }
  assert.equal(assertClosingSession(docs),'20261228');
  for(const key of Object.keys(docs)){
    assert.throws(()=>assertClosingSession({...docs,[key]:JSON.stringify({recentDd:'20261224',refsRecentDd:'20261224'})}));
  }
});

test('5D distribution requires adjusted range, 20 valid closes, band width and cap',async()=>{
  const {volatilityQuote}=await import('../lib/volatility_quote.mjs');
  const closes=Array.from({length:24},(_,i)=>100+i);
  const sample={closes,highs:closes.map(c=>c+1),lows:closes.map(c=>c-1),mcap:1000};
  assert.equal(volatilityQuote(sample).rangeVol5,Math.round(6/123*1e5)/1e5);
  for(const change of [{closes:closes.slice(-19)},{closes:closes.map(()=>10)},{mcap:0},{lows:closes.map(()=>null)}])
    assert.equal(volatilityQuote({...sample,...change}),null);
});

test('signed chart shares the same session only, raw data is preserved',async()=>{
  const {privateAsset,chartsPath}=await import('../functions/lib/private_assets.mjs');
  const path='/data/hub_volatility_snapshot.json';
  const original={recentDd:'20261228',quotes:{privateOnly:{rangeVol5:.12}}};
  const portal={date:'2026-12-28',source:'data.go.kr/15094808+15094807',
    quotes:Object.fromEntries(Array.from({length:1600},(_,i)=>[i,{rangeVol5:i/1e4}]))};
  const env={PRIVATE_DB:{prepare:()=>({bind:name=>({all:async()=>({
    results:[{payload:JSON.stringify(name===chartsPath?portal:original),version:'1'}]})})})}};
  const read=async suffix=>(await privateAsset(env,new Request('https://example.org'+path+suffix))).json();
  assert.deepEqual((await read('?basis=common')).quotes,portal.quotes);
  assert.deepEqual(await read(''),original);
  portal.date='2026-12-24';
  assert.deepEqual(await read('?basis=common'),original);
});

test('signed and public RS score mapped receipts and investment companies on the same history',async t=>{
  const {buildRsSnapshotFromHistory}=await import('../functions/lib/krx_rs_from_history.mjs');
  const {loadListedShareMeta3557}=await import('../lib/krx_data_sources.mjs');
  const codes=['950160','950210','094800'];
  const data=fixture();
  const sessions=data.sessions;
  t.mock.method(globalThis,'fetch',async url=>{
    const q=new URL(url).searchParams;
    const offset=Number(q.get('offset'));
    let rows=[];
    switch(q.get('select')){
      case 'trade_date': rows=sessions.map(trade_date=>({trade_date})).reverse();break;
      case 'ticker,close,mcap_won': rows=tickers.map(ticker=>({ticker,close:374,mcap_won:37400}));break;
      case 'ticker,trade_date,close,mcap_won':
        rows=q.get('ticker').slice(4,-1).split(',').flatMap(ticker=>
          sessions.map((trade_date,i)=>({ticker,trade_date,close:100+i,mcap_won:100*(100+i)})));break;
      case 'trade_date,index_code,close':
        rows=sessions.flatMap((trade_date,i)=>['KOSPI','KOSDAQ'].map(index_code=>({trade_date,index_code,close:100+i})));break;
    }
    return Response.json(rows.slice(offset,offset+Number(q.get('limit'))));
  });
  const signed=await buildRsSnapshotFromHistory({url:'https://test.invalid',anonKey:'test'},{
    listingMeta:loadListedShareMeta3557('data'),sectorGroups:hub.sectors
  });
  for(const code of codes){
    assert.ok(Number.isFinite(signed.quotes[code]?.rs),code);
    assert.equal(signed.quotes[code].rs,data.stocks[code].strength.rs);
  }
});

test('ranking history follows shared sessions only and preserves signed live and later prices',async()=>{
  const {alignRankingHistory}=await import('../functions/lib/ranking_basis.mjs');
  const market=fixture();
  for(const weighting of ['cap','equal']){
    const sectors=market.modes[weighting].rows;
    const payload={weighting,sectors};
    for(const period of ['daily','weekly','monthly']){
      payload[period]=[{date:'2099-01-01',returns:[]},...market.modes[weighting][period].map(r=>({...r,returns:[]}))];
    }
    alignRankingHistory(payload,market,market.date);
    for(const period of ['daily','weekly','monthly']){
      assert.deepEqual(payload[period][0].returns,[]);
      assert.deepEqual(payload[period][1].returns,[]);
      assert.deepEqual(payload[period].slice(2),market.modes[weighting][period].slice(1));
    }
  }
});
