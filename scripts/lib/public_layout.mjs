import {calendarLine} from '../../functions/lib/calendar_basis.mjs';
import JSON5 from 'json5';
import {readPriceSeed,adjustedBars,range52} from './public_prices.mjs';
import fs from 'node:fs';
import {join} from 'node:path';
import {parseHTML} from 'linkedom';

// Copy layout and styles, never the map's inline company arrays or prerendered prices.
export function layout(source,id='',slug=''){
  const {document:d}=parseHTML(source);
  const styles=[...d.head.querySelectorAll('style')].map(e=>e.outerHTML).join('\n');
  const body=d.body;
  const selectors=id?'.header,.tabs,.tab-content,#bio-filters,#map-editorial,#im-trust-footer,#im-seo-related':'.site-header,.hub-main,#im-trust-footer';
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
    d.querySelector('#th-last').textContent='현재가';
  }
  for(const e of body.querySelectorAll('script,iframe,form,noscript,object,embed,template,link,style,.im-seo-snapshot-note'))e.remove();
  for(const e of [body,...body.querySelectorAll('*')]){
    for(const attr of [...e.attributes]){
      if(/^on|^src|^action/i.test(attr.name))e.removeAttribute(attr.name);
    }
  }
  body.dataset.publicPrices='1';
  body.dataset.sector=id;
  body.dataset.network=slug;
  const actions=body.querySelector('.header-actions');
  actions.insertAdjacentHTML('afterbegin','<button class="lang-toggle" data-login>로그인</button>');
  if(!id)actions.insertAdjacentHTML('afterbegin','<small id="quotes-asof"></small>');
  body.insertAdjacentHTML('beforeend','<p class="public-note">출처 · 금융위원회 <a href="https://www.data.go.kr/data/15094808/openapi.do">주식시세정보</a> 및 <a href="https://www.data.go.kr/data/15094807/openapi.do">지수시세정보</a> (한국거래소 제공) · 공공누리 제1유형 · Investing Map 가공</p>');
  body.querySelector('p.public-note:last-child').id='public-source';
  const title=d.title.replace(/[<>&]/g,'');
  const html=`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
  ${styles}<style>.public-note{margin:12px 3%;font-size:13px;color:var(--text-muted,#90a1b4)}.public-note a{color:inherit}
  #quotes-asof{font-size:11px;color:var(--text-muted,#91a4b9)}.header-actions{flex-wrap:wrap}
  </style>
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
  const catalog={},translations={};
  const holdings=new Map(JSON.parse(read('data/holdings_migration.json')).rows.map(({company})=>[company.ticker,company]));
  const prices=readPriceSeed();
  fs.mkdirSync(join(out,'public/prices'),{recursive:true});
  const ranges={};
  for(const [code,rows] of Object.entries(prices.rows)){
    if(!/^[A-Z0-9]{6}$/.test(code))throw Error('Invalid public ticker');
    fs.writeFileSync(join(out,'public/prices',code+'.json'),JSON.stringify(rows));
    ranges[code]=range52(adjustedBars(rows.slice(-275)),prices.date);
  }
  write('lwc.js','/*\n'+read('node_modules/lightweight-charts/LICENSE')+'\n*/\n'+read('node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.js'));
  const info={};
  for(const name of ['about','privacy','faq','authors','editorial-policy','disclaimer']){
    const {document:d}=parseHTML(read(name+'.html'));
    const script=[...d.querySelectorAll('script')].find(el=>el.textContent.includes('function toggleTheme()'));
    info[name]=script.textContent;
    for(const e of d.querySelectorAll('script,iframe,form,object,embed,noscript,link'))e.remove();
    for(const e of d.querySelectorAll('*'))for(const a of [...e.attributes])if(/^on|^src/i.test(a.name))e.removeAttribute(a.name);
    d.body.dataset.info=name;
    d.body.insertAdjacentHTML('beforeend','<script src="/public/layout/info.js"></script>');
    write('info-'+name+'.txt',d.toString());
  }

  for(const [id,sector] of Object.entries(sectors)){
    const {ko,en,shortKo,shortEn,icon,map}=sector.meta;
    const slug=map.split('/korea_')[1].replace('_map.html','');
    const html=read(map);
    const shell=layout(html,id,slug);
    const source=slug==='bio'?read('bio/korea_bio_map.inline.js'):html;
    const literal=name=>JSON5.parse(source.split('const '+name+' = ')[1].split(/;\s*\r?\n/)[0]);
    const labels=literal('T');
    if(id==='robot')for(const lang of ['ko','en']){
      for(const field of ['thLast','th52High','th52Lo','thPosition']){
        if(!labels[lang][field])throw Error('Missing robot column '+lang+' '+field);
      }
    }
    translations[id]=labels;
    const members=literal('koreanCompanies'),colors=literal('CHAIN_COLORS');
    // The signed biotech table applies the reviewed profiles and ordered
    // therapy/technology tags after the static HTML has been generated.
    if(id==='bio'){
      labels.bioGroups=[literal('bioAreas'),literal('bioTech')];
      const tags=labels.bioGroups.flat();
      const profiles=literal('bioProfiles');
      for(const c of members){
        const profile=profiles[c.ticker];
        if(!Array.isArray(profile)||profile.length!==4||profile.some(v=>!v?.trim()))
          throw Error('Missing bilingual biotech profile: '+c.ticker);
        [c.semType,c.semTypeEn,c.products,c.productsEn]=profile;
        const matches=tags.filter(tag=>tag[2].split(' ').includes(c.ticker));
        if(matches.length){
          c.semType=matches.map(tag=>tag[0]).join(' · ');
          c.semTypeEn=matches.map(tag=>tag[1]).join(' · ');
        }
        const info=shell.meta[c.ticker]??=[c.chain,'','',''];
        info[1]=c.semType;
        info[2]=c.products;
      }
    }
    if(id==='holdings')for(const {ticker} of sector.companies){
      const profile=holdings.get(ticker);
      if(profile&&!members.some(c=>c.ticker===ticker)){
        members.push({...profile,partners:[]});
        shell.meta[ticker]=[profile.chain,profile.semType,profile.products,''];
      }
    }
    const peers=new Map([...members,...literal('globalCompanies')].map(p=>[p.id,p]));
    const details=new Map(members.map(({ticker,chain,semTypeEn,productsEn,crossSectors,relations,partners})=>{
      const tags=(partners||[]).map(ref=>{
        const key=typeof ref==='string'?ref:ref.id;
        const peer=peers.get(key);
        return {name:peer?.name||key,nameEn:peer?.nameEn,region:peer?.region||'kr',
          label:ref.edgeLabel,labelEn:ref.edgeLabelEn,weight:ref.weight};
      });
      return [ticker,{semTypeEn,productsEn,tags,color:colors[chain],
        crossSectors:crossSectors?.map(({sectorId,labelKo,labelEn,shortKo,shortEn,map})=>({sectorId,labelKo,labelEn,shortKo,shortEn,map})),
        relations:relations?.map(({relationId,type,label,chip,chipEn,ticker,name,nameEn,sector,map})=>
          ({relationId,type,label,chip,chipEn,ticker,name,nameEn,sector,map}))}];
    }));
    write(slug+'.txt',shell.html);
    catalog[id]={meta:{ko,en,shortKo,shortEn,icon,map},companies:sector.companies.map(({ticker,nameEn})=>({ticker,nameEn,info:shell.meta[ticker],...details.get(ticker)}))};
  }
  const dart=JSON.parse(read('scripts/lib/public_dart.json'));
  const index=read('index.html');
  write('home.txt',layout(index).html);
  const labels=[...parseHTML(index).document.querySelectorAll("script")].find(s=>s.textContent.includes('function applyLang()')).textContent;
  // Scope the shared renderers' data requests and session caches to public inputs only.
  const shared=['candle_modal','geo_footer','map_tab_state','map_tab_search','desktop_sidebar_nav','global_bottom_nav','global_search'];
  const bundle=(names,tail)=>`(function(){
    const catalog=${JSON.stringify(catalog)};
    ${adjustedBars.toString()}
    ${calendarLine.toString()}
    ${read('js/public_portal.js')}
    (function(fetch,sessionStorage){
      if(typeof imInitialLang==='function')document.documentElement.lang=imInitialLang('ko');
      ${names.map(name=>read('js/'+name+'.js')).join('\n;\n')}
      ${tail}
    })(publicData,publicSession);
  })();`;
  write('info.js',bundle(['geo_footer','global_search','desktop_sidebar_nav','global_bottom_nav'],'\n'+Object.entries(info).map(([name,code])=>"if(document.body.dataset.info==='"+name+"'){(function(){\n"+code+"\ndocument.getElementById('theme-toggle').onclick=toggleTheme;document.getElementById('lang-toggle').onclick=toggleLang;})();}").join('\n')));
  write('home.js',bundle(['sector_weighting','hub_dashboard','hub_range_scatter','hub_trend_chart','hub_sector_rankings','im_collapsible',...shared],
    labels.replace("imInitialLang('en')","imInitialLang('ko')")+
    "\ndocument.getElementById('theme-toggle').onclick=toggleTheme;document.getElementById('lang-toggle').onclick=toggleLang;"));
  write('map.js',bundle(['fiscal_basis',...shared,'sector_editorial_data','map_editorial','map_i18n','map_cross_sector','map_filter_ux','sector_nav','map_mobile_table','map_mobile_ux','map_heatmap','turnover_radius','rs_color_scale','map_momentum','map_supply_matrix','map_volatility_candles','map_volatility','map_perfcalendar_years','map_perfcalendar','map_valuation','map_netmap'], 'const translations='+JSON.stringify(translations)+',seedRanges='+JSON.stringify({date:prices.date,ranges})+',dart='+JSON.stringify(dart)+';\n'+read('js/public_industry.js')));
}
