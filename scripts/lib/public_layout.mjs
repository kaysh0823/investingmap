import fs from 'node:fs';
import {join} from 'node:path';
import {parseHTML} from 'linkedom';

// Copy layout and styles, never the map's inline company arrays or prerendered prices.
export function layout(source,id='',slug=''){
  const {document:d}=parseHTML(source);
  const styles=[...d.head.querySelectorAll('style')].map(e=>e.outerHTML).join('\n');
  const body=d.body;
  const selectors=id?'.header,.tabs,.tab-content,#map-editorial,#im-trust-footer':'.site-header,.hub-main,#im-trust-footer';
  for(const e of [...body.children])if(!e.matches(selectors))e.remove();
  const meta={};
  if(id){
    const table=d.querySelector('#table-body');
    for(const row of table.querySelectorAll('tr[data-ticker]')){
      const cells=row.querySelectorAll('td');
      if(cells.length===21)meta[row.dataset.ticker]=[17,18,19,20].map(i=>cells[i].textContent.trim());
    }
    table.replaceChildren();
    for(const e of body.querySelectorAll('#table-cards,#quotes-asof,#chain-chips,#market-chips'))e.replaceChildren();
    for(const th of body.querySelectorAll('#main-table th')){
      const sort=th.getAttribute('onclick')?.match(/sortTable\('([\w]+)'\)/);
      if(sort)th.dataset.sort=sort[1];
    }
    if(body.querySelectorAll('.tab-btn').length!==9)throw Error('Unexpected tab layout '+id);
    d.querySelector('#supply-matrix-root').insertAdjacentHTML('beforebegin','<p class="public-note">공개 종가 기준 · 누적 거래대금과 수익률 비교 <button class="lang-toggle" data-login>외국인·기관 순매수 보기</button></p>');
    d.querySelector('#valuation-hint').textContent='공개 종가와 사업보고서 기준';
    d.querySelector('#th-last').textContent='종가';
  }
  for(const e of body.querySelectorAll('script,iframe,form,noscript,object,embed,template,link,style,.im-seo-snapshot-note'))e.remove();
  for(const e of [body,...body.querySelectorAll('*')]){
    for(const attr of [...e.attributes]){
      if(/^on|^src|^action/i.test(attr.name))e.removeAttribute(attr.name);
    }
  }
  body.dataset.sector=id;
  body.dataset.network=slug;
  const actions=body.querySelector('.header-actions');
  actions.insertAdjacentHTML('afterbegin','<button class="lang-toggle" data-login>로그인</button>');
  if(!id)actions.insertAdjacentHTML('afterbegin','<small id="quotes-asof"></small>');
  body.insertAdjacentHTML('beforeend','<p class="public-note">출처 · 금융위원회 <a href="https://www.data.go.kr/data/15094808/openapi.do">주식시세정보</a> 및 <a href="https://www.data.go.kr/data/15094807/openapi.do">지수시세정보</a> (한국거래소 제공) · 공공누리 제1유형 · Investing Map 가공</p>');
  if(id)d.querySelector('#valuation-hint').insertAdjacentHTML('afterend','<p class="public-note">출처 · <a href="https://opendart.fss.or.kr/disclosureinfo/fnltt/dwld/main.do">금융감독원 전자공시 사업보고서</a> · 연결 우선, 없으면 별도 · PER = 종가 ÷ 기본주당이익 · 추정 PBR = 보통주 시가총액 ÷ 지배주주 자본(별도는 자본총계) · 주식분할과 우선주 등으로 거래소 수치와 다를 수 있습니다. 분모가 0 이하이거나 자료가 없으면 미표시합니다.</p>');
  const title=d.title.replace(/[<>&]/g,'');
  const html=`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
  ${styles}<style>.public-note{margin:12px 3%;font-size:13px;color:var(--text-muted,#90a1b4)}.public-note a{color:inherit}
  #quotes-asof{font-size:11px;color:var(--text-muted,#91a4b9)}.header-actions{flex-wrap:wrap}
  #public-detail{max-width:min(90vw,590px);width:100%;background:var(--surface,#161b22);color:var(--text,#e6edf3);border:1px solid #465465;border-radius:14px;padding:20px}
  #public-detail::backdrop{background:#0009}#public-detail svg{width:100%;height:auto}#public-detail button{margin:3px;cursor:pointer}</style>
  ${id?'<link rel="stylesheet" href="/js/map_supply_matrix.css">':''}
  <script defer src="/js/d3.v7.min.js"></script><script defer src="/public/layout/${id?'map':'home'}.js"></script>
  </head>${body.outerHTML}</html>`;
  return {html,meta};
}

export function buildLayouts(repo,out){
  const read=name=>fs.readFileSync(join(repo,name),'utf8');
  const write=(name,data)=>fs.writeFileSync(join(out,'public/layout',name),data);
  fs.mkdirSync(join(out,'public/layout'),{recursive:true});
  const sectors=JSON.parse(read('data/hub_index.json')).sectors;
  const catalog={};
  for(const [id,sector] of Object.entries(sectors)){
    const {ko,en,shortKo,shortEn,icon,map}=sector.meta;
    const slug=map.split('/korea_')[1].replace('_map.html','');
    const shell=layout(read(map),id,slug);
    write(slug+'.txt',shell.html);
    catalog[id]={meta:{ko,en,shortKo,shortEn,icon,map},companies:sector.companies.map(({ticker,nameEn})=>({ticker,nameEn,info:shell.meta[ticker]}))};
  }
  const dart=JSON.parse(read('scripts/lib/public_dart.json'));
  const index=read('index.html');
  write('home.txt',layout(index).html);
  const labels=[...parseHTML(index).document.querySelectorAll("script")].find(s=>s.textContent.includes('function applyLang()')).textContent;
  // Scope the shared renderers' data requests and session caches to public inputs only.
  const shared=['map_tab_state','map_tab_search','desktop_sidebar_nav','global_bottom_nav','global_search'];
  const bundle=(names,tail)=>`(function(){
    const catalog=${JSON.stringify(catalog)};
    ${read('js/public_portal.js')}
    (function(fetch,sessionStorage){
      ${names.map(name=>read('js/'+name+'.js')).join('\n;\n')}
      ${tail}
    })(publicData,publicSession);
  })();`;
  write('home.js',bundle(['sector_weighting','hub_dashboard','hub_range_scatter','hub_trend_chart','hub_sector_rankings','im_collapsible',...shared],
    labels.replace("imInitialLang('en')","imInitialLang('ko')")+
    "\ndocument.getElementById('theme-toggle').onclick=toggleTheme;document.getElementById('lang-toggle').onclick=toggleLang;"));
  write('map.js',bundle([...shared,'sector_nav','map_mobile_table','map_mobile_ux','map_heatmap','turnover_radius','rs_color_scale','map_momentum','map_supply_matrix','map_volatility_candles','map_volatility','map_perfcalendar_years','map_perfcalendar','map_valuation','map_netmap'], 'const dart='+JSON.stringify(dart)+';\n'+read('js/public_industry.js')));
}
