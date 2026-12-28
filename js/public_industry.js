  const extraTabs=[[6,'모멘텀','momentum'],[7,'밸류에이션','valuation'],[8,'네트워크맵','netmap'],
    [9,'변동성 캔들','volatility-candles'],[10,'변동성 분포','volatility'],[11,'퍼포먼스 캘린더','perfcalendar'],[12,'거래대금','supply-matrix']];

  function calendarAdapter(calendar,companies){
    const line=(year,ticker)=>calendarLine(calendar,year,ticker);
    return {
      stock:ticker=>({ticker,years:Object.keys(calendar).map(Number).sort((a,b)=>b-a).map(y=>line(y,ticker))}),
      sector(year){
        const sums=new Map(),sampleDates=new Set(calendar[year].dates);
        const members=companies.map(c=>{
          const points=line(year,c.ticker).points,shares=c.mcapWon/c.quoteLast;
          for(const {t,v} of points){
            if(!sampleDates.has(t))continue;
            const sum=sums.get(t)||{total:0,weight:0};
            sum.total+=v*shares;sum.weight+=shares;sums.set(t,sum);
          }
          return {...c,points};
        }).filter(c=>c.points.length);
        const sectorAvg=[...sums].sort(([a],[b])=>a.localeCompare(b)).map(([t,s])=>({t,v:Math.round(s.total/s.weight*1e4)/1e4}));
        const indices={KOSPI:line(year,'KOSPI').points,KOSDAQ:line(year,'KOSDAQ').points};
        return {year,members,sectorAvg,indices};
      }
    };
  }
  async function historical(key,opts){
    const status=$('tab-'+key);
    let message=status.querySelector('.chart-status');
    if(!message){message=document.createElement('p');message.className='chart-status';status.prepend(message);}
    message.textContent=lang==='en'?'Loading public charts…':'공개 시세를 불러오는 중입니다.';
    try{
      const charts=await loadCharts();
      if(!status.classList.contains('active')||lang!==opts.lang)return;
      if(key==='volatility-candles'){
        window.InvestingMapVolatilityCandles.render({...opts,publicBars:charts.candles});
      }else if(key==='volatility'){
        window.InvestingMapVolatility.render({...opts,publicSnapshot:{quotes:charts.quotes,recentDd:data.date.replaceAll('-','')}});
      }else{
        window.InvestingMapPerfCalendar.render({...opts,sectorId:sector,publicYear:Number(data.date.slice(0,4)),
          publicCalendar:calendarAdapter(charts.calendar,opts.companies)});
      }
      message.remove();
    }catch(err){
      chartRequest=null;
      message.textContent=lang==='en'?'Unable to load charts. Please retry.':'공개 차트를 불러오지 못했습니다. 잠시 후 탭을 다시 선택해 주세요.';
      console.warn('공개 차트',err);
    }
  }
  const bioSelected=[new Set(),new Set()];
  const matchesBio=c=>bioSelected.every(group=>!group.size||
    [...group].some(tag=>tag[2].split(' ').includes(c.ticker)));
  function renderBioTags(){
    const panel=$('bio-filters');
    if(!panel)return;
    panel.hidden=tab==='netmap'||tab==='supply-matrix';
    const en=lang==='en',groups=translations.bio.bioGroups;
    const label=tag=>tag[en?1:0];
    const chosen=bioSelected.flatMap(set=>Array.from(set,label));
    const matches=chosen.length?companies.filter(matchesBio):[];
    panel.querySelector('.bio-heading').textContent=(en?'Therapeutic areas & technologies':'치료 분야 · 기술 태그')
      +(chosen.length?'  ·  '+chosen.join(', ')+' ('+matches.length+')':'');
    const options=panel.querySelector('.bio-options');
    options.replaceChildren();
    function button(parent,text,fn){
      const b=document.createElement('button');
      b.type='button';b.textContent=text;parent.append(b);
      b.onclick=()=>{
        const index=[...options.querySelectorAll('button')].indexOf(b);
        fn();show(tab);options.querySelectorAll('button')[index]?.focus({preventScroll:true});
      };
      return b;
    }
    groups.forEach((tags,i)=>{
      const row=document.createElement('div'),title=document.createElement('strong');
      title.textContent=i?(en?'Technology':'기술'):(en?'Therapeutic area':'치료 분야');
      row.setAttribute('role','group');row.setAttribute('aria-label',title.textContent);
      row.append(title);options.append(row);
      const set=bioSelected[i];
      for(const tag of tags)button(row,label(tag),()=>{if(!set.delete(tag))set.add(tag)})
        .setAttribute('aria-pressed',String(set.has(tag)));
    });
    const reset=document.createElement('div');options.append(reset);
    button(reset,en?'Reset tags':'태그 초기화',()=>bioSelected.forEach(set=>set.clear()));
    reset.append(en?'Any within each group, both groups combined.':'그룹 안에서는 하나 이상, 두 그룹은 모두 일치하는 기업을 표시합니다.');
    if(chosen.length&&!matches.length)reset.append(en?' No matches.':' 일치하는 기업이 없습니다.');
    let style=$('bio-tile-highlights');
    if(!style){style=document.createElement('style');style.id='bio-tile-highlights';document.head.append(style);}
    const selectors=matches.filter(c=>/^[A-Z0-9]{6}$/.test(c.ticker)).map(c=>'[data-ticker="'+c.ticker+'"]');
    style.textContent=selectors.length?'#heatmap-root .hm-tile:is('+selectors.join(',')+') > rect:first-of-type{stroke:#ffdf40;stroke-width:4px;outline:1px solid #172033;outline-offset:-4px}':'';
  }
  function analysis(){
    const key=extraTabs[view-6][2];
    const container=key==='volatility-candles'?$('mm-volatility'):$(key+'-root');
    const onSelect=c=>detail(c.ticker);
    const pool=view===12||view===8?companies:companies.filter(matchesBio);
    const localized=lang==='en'&&view!==12?pool.map(c=>({...c,chain:chainName(c.chain)})):pool;
    const opts={container,publicOnly:true,companies:localized,lang,legend:$(key+'-legend'),onSelect};
    const url='/public/network/'+document.body.dataset.network+'.json';
    const market=data.marketRs||{};
    window.InvestingMapMarketRs=market;
    if(!window.d3){container.textContent='차트 라이브러리를 불러오지 못했습니다.';return;}
    if(view===12){
      const activity={};
      for(const c of companies){
        const stock=data.stocks[c.ticker],point=data.points.find(p=>p.code===c.ticker);
        activity[c.ticker]=stock.activity||(point?{5:{turnover:point.turnover,returnPct:point.gain}}:{});
      }
      return window.InvestingMapSupplyMatrix.render({...opts,activity,asOf:data.date});
    }
    if(view>=9)return historical(key,opts);
    if(view===6){
      if(!data.marketRs){container.textContent='공개 고가·저가 갱신 대기 중';return;}
      window.InvestingMapMomentum.render({...opts,indices:{...market,sectors:{[sector]:market.sectors[sector]}}});
    }else if(view===7){
      $('valuation-hint').textContent=lang==='en'?data.date+' close · FY '+dart.year:data.date+' 종가 · '+dart.year+' 사업연도 공시 기준';
      window.InvestingMapValuation.render({...opts,publicSnapshot:{quotes}});
    }else{
      window.InvestingMapNetmap.render({...opts,dataUrl:url,side:$('netmap-side'),panel:$('netmap-panel'),
        labels:networkLabels()});
    }
  }
  function networkLabels(){
    const t=translations[sector][lang],labels={};
    for(const [key,value] of Object.entries(t))if(key.startsWith('netmap'))
      labels[key[6].toLowerCase()+key.slice(7)]=value;
    const group=(prefix,keys)=>Object.fromEntries(keys.map(k=>[k,t[prefix+k[0].toUpperCase()+k.slice(1)]]));
    const countries=['us','tw','jp','cn','eu','other'];
    return {...labels,asOfLabel:t.netmapAsOf,nodesLabel:t.netmapNodes,edgesLabel:t.netmapEdges,
      types:group('netmapType',['supply','equity','partner','peer','distribution']),
      countries:group('netmapCountry',countries),countryNames:group('netmapCountryName',countries)};
  }
  const quotes={};
  function enrich(){
    for(const [ticker,s] of Object.entries(data.stocks)){
      quotes[ticker]=fiscalQuote(dart,ticker,s.closes.at(-1),s.cap);
    }
    for(const c of companies){
      const s=data.stocks[c.ticker],q=quotes[c.ticker];
      const [hi,lo]=s.range52||(seedRanges.date===data.date&&seedRanges.ranges[c.ticker])||[];
      const meta=catalog[sector].companies.find(m=>m.ticker===c.ticker);
      Object.assign(c,{...meta,per:q.perFy,pbr:q.pbrFy,quoteHi52:hi,quoteLo52:lo,
        quotePosition:hi>lo?Math.min(100,Math.max(0,(c.quoteLast-lo)*100/(hi-lo))):null});
    }
  }
  function marketCap(won) {
    if (!(won>0)) return '—';
    if (lang!=='en') return cap(won);
    const rate=data.fx?.rate;
    return rate>500 && rate<5000 ? '~$'+(won/rate/1e9).toFixed(2)+'B' : (won/1e9).toFixed(2)+'B KRW';
  }
  const chainName=v=>lang==='en'&&v==='기타'?'Other':InvestingMapI18n.chainDisplayLabel(v,translations[sector][lang]);
  let companies=[],view=0,lang=params.get('lang')||localStorage.getItem('im_lang')||'ko';
  if(!['ko','en'].includes(lang))lang='ko';
  const filters=new Set();
  let marketFilter='',sort='quotePosition',direction=-1;
  const enTabs=['🔥 Sector heatmap','📊 Momentum matrix','📊 Supply matrix','📊 Volatility measurement','📉 Volatility Distribution','📅 Performance Calendar','⚖️ Valuation','🕸️ Network map','📋 Companies & filters'];
  const buttons=[...document.querySelectorAll('.tab-btn')];
  const koTabs=buttons.map(b=>b.textContent);
  koTabs[3]='📊 변동성 측정';
  function labels(){
    document.documentElement.lang=lang;
    const en=lang==='en',t=translations[sector][lang];
    document.title=t.title;
    InvestingMapEditorial.render(lang);
    window.InvestingMapGeoFooter?.apply(lang);
    const texts={'momentum-hint':en?'RS × price position · Size = daily turnover · Color = daily change':t.momentumHint,'heatmap-hint':t.heatmapHint,'volatility-hint':t.volatilityHint,
      'perfcalendar-hint':en?'Previous year-end close = 100':'전년말 종가=100 기준 연중 수익률',
      'hdr-title':t.title,'hdr-subtitle':t.subtitle,'fl-chain-label':t.flChain,
      'fl-market-label':t.flMarket,'table-note':t.note,'th-name':t.thName,'th-ticker':t.thTicker,
      'th-spark':en?'Chart':'차트','th-last':t.thLast || (en?'Last':'현재가'),'th-52hi':t.th52High,'th-52lo':t.th52Lo,
      'th-position':t.thPosition,'th-mcap':en?(data.fx?.rate>500&&data.fx.rate<5000?'Market cap (~$B)':'Market cap (KRW B)'):'시가총액','th-market':t.thMarket,
      'th-chain':t.thChain,'th-semtype':t.thSemType,'th-products':t.thProducts,'th-partners':t.thPartners,
      'th-per':'PER FY','th-pbr':en?'PBR FY (est.)':'PBR FY (추정)'};
    for(const n of [1,20,50,120,200])texts[n===1?'th-chg1d':'th-ret'+n+'d']=n+(en?'D':'일');
    for(const [id,label] of Object.entries(texts))if($(id)&&label)$(id).textContent=label;
    $('search-input').placeholder=t.searchPlaceholder;
    $('result-label').replaceChildren(t.resultLabel,$('show-count'),t.resultUnit);
    buttons.forEach((b,i)=>b.textContent=((i===0 && t.tabHeatmap) || (i===8 && t.tabTable) || (en?enTabs[i]:koTabs[i])).replaceAll("&amp;", "&"));
    $('lang-toggle').textContent=en?'🇰🇷한국어':'🇺🇸English';
    $('theme-toggle').textContent=document.documentElement.dataset.theme==='light'?'🌙':'☀️';
    const badgeText=(pattern)=>pattern.replace(/<\/?span>/g,'');
    $('badge-total').textContent=badgeText(t.badgeTotal).replace(/\d+/,String(companies.length));
    $('badge-market').textContent=badgeText(t.badgeMarket).replace(/(KOSPI|KOSDAQ) \d+/g,
      (_,m)=>m+' '+companies.filter(c=>c.market===m).length);
    InvestingMapSectorNav.render(sector,lang);
    InvestingMapDesktopSidebar.render(lang);
    InvestingMapGlobalBottomNav.render(lang);
    InvestingMapMobileUx.notifyLangApplied();
  }
  function chips(id,values,active,change){
    if(!$(id))return;
    $(id).replaceChildren(...['',...new Set(values.filter(Boolean))].map(v=>{
      const b=document.createElement('button');
      b.type='button';b.className='filter-chip'+(active(v)?' active':'');
      b.textContent=(v&&id==='chain-chips'?chainName(v):v)||(lang==='ko'?'전체':'All');
      b.onclick=()=>{change(v);table();};
      return b;
    }));
  }
  function table(){
    chips('chain-chips',companies.map(c=>c.chain),v=>v?filters.has(v):!filters.size,
      v=>!v?filters.clear():filters.has(v)?filters.delete(v):filters.add(v));
    chips('market-chips',companies.map(c=>c.market),v=>v===marketFilter,v=>marketFilter=v);
    const query=$('search-input').value.trim().toLowerCase();
    const rows=companies.filter(c=>matchesBio(c)&&(!filters.size||filters.has(c.chain))&&(!marketFilter||c.market===marketFilter)&&
      [c.name,c.nameEn,c.ticker,c.products,c.productsEn,c.semType,c.semTypeEn,c.chain,chainName(c.chain),c.partners].join(' ').toLowerCase().includes(query));
    rows.sort((a,b)=>{
      const x=a[sort],y=b[sort];
      if(x==null||y==null)return Number(x==null)-Number(y==null);
      return direction*(typeof x==='number'?x-y:String(x).localeCompare(String(y),lang,{numeric:true}));
    });
    for(const th of document.querySelectorAll('th[data-sort]')){
      const active=th.dataset.sort===sort;
      th.classList.toggle('sort-asc',active&&direction===1);
      th.classList.toggle('sort-desc',active&&direction===-1);
      th.setAttribute('aria-sort',active?(direction>0?'ascending':'descending'):'none');
    }
    $('show-count').textContent=rows.length;
    $('table-body').replaceChildren(...rows.map(c=>{
      const tr=document.createElement('tr');
      tr.dataset.ticker=c.ticker;
      const en=lang==='en',fmt=v=>v==null?'—':v.toLocaleString('en-US',{maximumFractionDigits:2});
      const safe=v=>{const el=document.createElement('span');el.textContent=v||'';return el.innerHTML;};
      const values=[lang==='en'?c.nameEn:c.name,c.ticker,'',c.quoteLast.toLocaleString(),
        ...[c.chg1dPct,c.ret20dPct,c.ret50dPct,c.ret120dPct,c.ret200dPct].map(pct),
        fmt(c.quoteHi52),fmt(c.quoteLo52),c.quotePosition==null?'—':c.quotePosition.toFixed(1)+'%',c.rs==null?'—':c.rs.toFixed(1),marketCap(c.mcapWon),c.per?.toFixed(2),c.pbr?.toFixed(2),c.market,chainName(c.chain),en?c.semTypeEn||c.semType:c.semType,en?c.productsEn||c.products:c.products,c.partners];
      values.forEach((v,i)=>{
        const td=document.createElement('td');tr.append(td);td.textContent=v||'—';
        if(i===0){
          const sub=en?c.name:c.nameEn;
          td.innerHTML=InvestingMapCrossSector.nameCellHtml(c,safe(v),sub&&sub!==v?'<div class="company-name-sub">'+safe(sub)+'</div>':'',lang);
        }else if(i===20&&c.tags){
          const list=document.createElement('div');list.className='partners-list';
          for(const tag of c.tags.slice(0,6)){
            const pill=document.createElement('span');pill.className='partner-tag '+tag.region;
            pill.textContent=en?tag.nameEn||tag.name:tag.name;
            const label=en?tag.labelEn||tag.label:tag.label||tag.labelEn;
            if(label||Number.isFinite(tag.weight)){
              const hint=document.createElement('span');
              hint.className='partner-edge-hint';
              hint.textContent=(label||'')+(Number.isFinite(tag.weight)?' · ~'+Math.round(tag.weight*100)+'%':'');
              pill.append(hint);
            }
            list.append(pill);
          }
          if(c.tags.length>6){
            const more=document.createElement('span');
            more.className='partner-tag';
            more.textContent='+'+(c.tags.length-6);
            list.append(more);
          }
          td.replaceChildren(list);
        }else if(i===19)td.className='products-cell';
        else if(i===18)td.style.cssText='font-size:12px;color:var(--text-muted)';
        else if(i===1||i===16||i===17){
          const span=document.createElement('span');span.textContent=td.textContent;
          span.className=({0:'company-name',1:'ticker',16:'market-badge '+c.market.toLowerCase(),17:'chain-tag'})[i];
          if(i===17&&/^#[0-9a-f]{6}$/i.test(c.color))Object.assign(span.style,{background:c.color+'22',color:c.color,border:'1px solid '+c.color+'55'});
          td.replaceChildren(span);
        }else if(i===2){
          td.className='spark-cell';td.replaceChildren();
          const a=data.stocks[c.ticker].closes.slice(-20).filter(n=>n>0);
          const y=d3.scaleLinear().domain(d3.extent(a)).range([20,2]);
          d3.select(td).append('svg').attr('viewBox','0 0 56 22').attr('width',56).attr('height',22)
            .append('path').attr('d',d3.line().x((_,j)=>j*2.8).y(y)(a)).attr('stroke',a.at(-1)>=a[0]?'#35b779':'#e35b58').attr('fill','none');
        }else if(i===14||i===15){
          td.className='fin-cell';td.title=i===14?'PER FY '+dart.year:(en?'Estimated PBR ':'추정 PBR ')+dart.year;
        }else if(i===13)td.className='mcap-cell';
        else if(i<13){
          td.className='quote-cell';
          if(i>=4&&i<=8)td.style.color=parseFloat(v)>0?'#35b779':parseFloat(v)<0?'#e35b58':'';
          if(i>=9&&i<=11&&v==='—')td.title=en?'Insufficient price history':'공개 52주 고가·저가 이력 부족';
        }
      });
      return tr;
    }));
    InvestingMapMobileTable.sync($('main-table'));
  }
  function show(key){
    if(!$('tab-'+key))key='heatmap';
    tab=key;
    renderBioTags();
    for(const b of buttons)b.classList.toggle('active',b.id==='tab-btn-'+key);
    document.querySelectorAll('.tab-content').forEach(e=>e.classList.toggle('active',e.id==='tab-'+key));
    document.body.classList.toggle('im-tab-table',key==='table');
    view=extraTabs.find(t=>t[2]===key)?.[0]||0;
    InvestingMapTabState.onTabChange(key);
    if(key==='table')table();
    else if(key==='heatmap')InvestingMapHeatmap.render({container:$('heatmap-root'),legend:$('heatmap-legend'),companies,lang,
      formatMcap:c=>marketCap(c.mcapWon),chainLabel:chainName,onSelect:c=>detail(c.ticker)});
    else if(view)analysis();
  }
  ready.then(async()=>{
    companies=hub.sectors[sector].companies;
    enrich();
    if(companies.some(c=>!c.chain)){
      const graph=await fetch('/public/network/'+document.body.dataset.network+'.json').then(r=>r.json()).catch(()=>null);
      for(const c of companies)if(!c.chain)c.chain=graph?.chains[graph.nodes.find(n=>n.ticker===c.ticker)?.chain]||'기타';
    }
    labels();table();
    $('theme-toggle').onclick=()=>{
      const theme=document.documentElement.dataset.theme==='light'?'dark':'light';
      document.documentElement.dataset.theme=theme;localStorage.setItem('im_theme',theme);
      labels();show(tab);
    };
    $('lang-toggle').onclick=()=>{
      lang=lang==='ko'?'en':'ko';localStorage.setItem('im_lang',lang);
      const url=new URL(location.href);url.searchParams.set('lang',lang);history.replaceState(null,'',url);
      labels();show(tab);
    };
    $('search-input').oninput=table;
    for(const th of document.querySelectorAll('th[data-sort]'))th.onclick=()=>{
      const key=th.dataset.sort;
      direction=sort===key?-direction:1;sort=key;table();
    };
    for(const b of buttons)b.onclick=()=>show(b.id.slice(8));
    InvestingMapTabState.applyInitialTab(show);
  });
