// Bundled with the shared views. Only public snapshots may reach the network.
const $=id=>document.getElementById(id);
const sector=document.body.dataset.sector;
const params=new URLSearchParams(location.search);
const ko=()=>document.documentElement.lang!=='en';
const cap=v=>v>=1e12?(v/1e12).toFixed(2)+'조원':Math.round(v/1e8).toLocaleString()+'억원';
const pct=v=>Number.isFinite(v)?(v>0?'+':'')+v.toFixed(2)+'%':'—';
const request=path=>window.fetch(path,{credentials:'omit',redirect:'error'});
const publicSession={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
let data,hub,stocks,tab='heatmap';
try{document.documentElement.dataset.theme=localStorage.getItem('im_theme')==='light'?'light':'dark';}catch{}
function login(){
  const next=sector?location.pathname+'?tab='+tab:'/';
  location.assign('/login?next='+encodeURIComponent(next));
}
document.querySelectorAll('[data-login]').forEach(b=>b.onclick=login);
function detail(ticker){
  const s=data?.stocks[ticker];
  if(!s)return;
  const modal=document.createElement('dialog');
  modal.id='public-detail';
  const close=document.createElement('button');
  close.textContent='×';close.style.float='right';close.onclick=()=>modal.close();
  const heading=document.createElement('h3');
  heading.textContent=s.name+' · '+ticker;
  const info=document.createElement('p');
  const series=s.closes.slice(-201).filter(v=>v>0);
  info.textContent=data.date+' 종가 '+series.at(-1).toLocaleString()+'원 · '+cap(s.cap)+' · 최근 '+series.length+'거래일';
  modal.append(close,heading,info);
  const svg=d3.select(modal).append('svg').attr('viewBox','0 0 520 205');
  const y=d3.scaleLinear().domain(d3.extent(series)).nice().range([175,10]);
  const x=d3.scaleLinear().domain([0,series.length-1]).range([65,506]);
  svg.append('g').attr('transform','translate(62,0)').call(d3.axisLeft(y).ticks(5));
  svg.append('path').attr('d',d3.line().x((_,i)=>x(i)).y(y)(series)).attr('fill','none').attr('stroke','#58a6ff').attr('stroke-width',2);
  for(const i of [0,series.length-1])svg.append('text').attr('x',x(i)).attr('y',198).attr('text-anchor',i?'end':'start').attr('fill','currentColor').text(data.sessions.at(i-series.length));
  const full=document.createElement('button');full.textContent='상세 차트 · 로그인';full.onclick=login;
  modal.append(full);document.body.append(modal);modal.onclose=()=>modal.remove();modal.showModal();
}
window.InvestingMapCandleModal={open:c=>detail(c?.ticker||c)};
function company(ticker,sectorId){
  const s=data.stocks[ticker],close=s.closes.at(-1);
  const meta=catalog[sectorId].companies.find(c=>c.ticker===ticker);
  const [chain,semType,products,partners]=meta?.info||[];
  const ret=n=>s.closes.at(-1-n)>0?(close/s.closes.at(-1-n)-1)*100:null;
  return {ticker,sectorId,chain,semType,products,partners,name:s.name,nameEn:meta?.nameEn||s.name,
    market:s.market,mcapWon:s.cap,turnoverWon:s.turnoverWon,quoteLast:close,chg1dPct:ret(1),
    ret5dPct:ret(5),ret20dPct:ret(20),ret50dPct:ret(50),ret120dPct:ret(120),ret200dPct:ret(200),
    ...s.strength,...s.box};
}
const ready=request('/public/market.json').then(r=>r.json()).then(snapshot=>{
  if(snapshot.source!=='data.go.kr/15094808+15094807')throw Error('Invalid public source');
  data=snapshot;
  hub={sectors:{},meta:{totalCompanies:Object.keys(data.stocks).length}};
  const unique=new Map();
  for(const [id,codes] of Object.entries(data.membership)){
    const companies=codes.filter(t=>data.stocks[t]).map(t=>company(t,id));
    hub.sectors[id]={meta:catalog[id].meta,companies};
    for(const c of companies)if(!unique.has(c.ticker))unique.set(c.ticker,c);
  }
  stocks=[...unique.values()];
  window.InvestingMapMarketRs=data.marketRs;
  $('quotes-asof').textContent=data.date+' 종가 · 공공데이터';
}).catch(err=>{
  $('quotes-asof').textContent='공개 종가 갱신 대기 중';throw err;
});
function top(key,rows=stocks){
  return rows.filter(c=>Number.isFinite(c[key])).sort((a,b)=>b[key]-a[key]).slice(0,20).map((c,i)=>({...c,rank:i+1}));
}
function publicModel(url){
  const weight=url.searchParams.get('weighting')==='equal'?'equal':'cap';
  const mode=data.modes[weight],n=parseInt(url.searchParams.get('horizon'))||20;
  const base={weighting:weight,asOf:data.date,tradeDate:data.date,anchorDd:data.date.replaceAll('-',''),regularSession:false};
  const series=values=>values.map((v,i)=>({t:data.sessions.at(i-values.length),v}));
  switch(url.pathname){
    case '/data/hub_index.json':return hub;
    case '/data/search_index.json':return Object.values(hub.sectors).flatMap(s=>s.companies.map(c=>({t:c.ticker,k:c.name,e:c.nameEn,m:c.mcapWon,s:c.sectorId})));
    case '/data/hub_sector_returns.json':return base;
    case '/data/hub_volatility_snapshot.json':return {quotes:Object.fromEntries(data.points.map(p=>[p.code,{mcap:p.cap,rangeVol5:p.range/100}]))};
    case '/api/hub_sector_rankings':return {...base,...mode,sectors:mode.rows.map(r=>({id:r.id,...catalog[r.id].meta}))};
    case '/api/hub_sectors':return {...base,sectors:Object.fromEntries(mode.rows.map(r=>[r.id,{mcapWon:r.cap,listingCount:r.count,
      ...Object.fromEntries([1,5,20,50,120,200].map((p,i)=>['return'+p+'dPct',r.returns[i]]))}]))};
    case '/api/hub_sector_trend':
    case '/api/hub_trend':{
      const sectors=mode.rows.map(r=>({sector:r.id,name:r.name,series:series(n===1?[100+r.returns[0]]:r.lines[n]||[])}));
      const indices=Object.entries(data.indices).map(([code,a])=>({code,series:series(a.slice(n===1?-1:-n-1).map(v=>100*v/a.at(-n-1)))}));
      const trends=Object.fromEntries(sectors.map(s=>[s.sector,s.series.map(p=>({...p,v:p.v-100}))]));
      return {...base,horizon:n+'d',sectors,indices,trends};
    }
    case '/api/hub_rs_top10':return {...base,top10:top('rs')};
    case '/api/hub_movers':return {...base,mcapTop10:top('mcapWon'),gainers1dTop10:top('chg1dPct'),gainers5dTop10:top('ret5dPct'),
      turnoverTop10:top('turnoverWon'),turnover5dTop10:top('turnoverWon',stocks.map(c=>({...c,turnoverWon:data.stocks[c.ticker].activity?.[5]?.turnover})))};
    default:return {};
  }
}
async function publicData(path){
  const url=new URL(path,location.href);
  if(url.origin!==location.origin)throw Error('External source');
  if(url.pathname==='/public/charts.json')return request(url.pathname);
  const graph=url.pathname.match(/^\/(?:data\/netmap|public\/network)\/(\w+)\.json$/);
  if(graph)return request('/public/network/'+graph[1]+'.json');
  await ready;
  return Response.json(publicModel(url));
}
