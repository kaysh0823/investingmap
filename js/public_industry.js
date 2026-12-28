  const extraTabs=[[6,'모멘텀','momentum'],[7,'밸류에이션','valuation'],[8,'네트워크맵','netmap'],
    [9,'변동성 캔들','volatility-candles'],[10,'변동성 분포','volatility'],[11,'퍼포먼스 캘린더','perfcalendar'],[12,'거래대금','supply-matrix']];
  let chartRequest;
  function calendarAdapter(calendar,companies){
    function line(year,ticker){
      const {rows,dates}=calendar[year],r=rows[ticker];
      const points=(r?.values||[]).flatMap((v,i)=>Number.isFinite(v)?[{t:dates[i],v}]:[]);
      return {year,points,baseDate:r?.base,baseMode:r?.base<dates[0]?'prior_year_end':'first_available'};
    }
    return {
      stock:ticker=>({ticker,years:Object.keys(calendar).map(Number).sort((a,b)=>b-a).map(y=>line(y,ticker))}),
      sector(year){
        const sums=new Map();
        const members=companies.map(c=>{
          const points=line(year,c.ticker).points,shares=c.mcapWon/c.quoteLast;
          for(const {t,v} of points){
            const sum=sums.get(t)||{total:0,weight:0};
            sum.total+=v*shares;sum.weight+=shares;sums.set(t,sum);
          }
          return {...c,points};
        }).filter(c=>c.points.length);
        const sectorAvg=[...sums].sort(([a],[b])=>a.localeCompare(b)).map(([t,s])=>({t,v:s.total/s.weight}));
        const indices={KOSPI:line(year,'KOSPI').points,KOSDAQ:line(year,'KOSDAQ').points};
        return {year,members,sectorAvg,indices};
      }
    };
  }
  async function historical(key,opts,url){
    const status=$('tab-'+key);
    let message=status.querySelector('.chart-status');
    if(!message){message=document.createElement('p');message.className='chart-status';status.prepend(message);}
    message.textContent='공개 시세를 불러오는 중입니다.';
    try{
      chartRequest??=fetch('/public/charts.json',{credentials:'omit',redirect:'error'}).then(async r=>{
        if(!r.ok)throw Error();
        const charts=await r.json();
        if(charts.date!==data.date||charts.source!==data.source)throw Error();
        return charts;
      });
      const charts=await chartRequest;
      if(!status.classList.contains('active'))return;
      if(key==='volatility-candles'){
        const graph=await fetch(url,{credentials:'omit',redirect:'error'}).then(r=>r.json()).catch(()=>null);
        if(!status.classList.contains('active'))return;
        const chains=new Map(graph?.nodes.map(n=>[n.ticker,graph.chains[n.chain]])||[]);
        for(const c of opts.companies)c.chain=c.chain||chains.get(c.ticker)||'기타';
        window.InvestingMapVolatilityCandles.render({...opts,publicBars:charts.candles});
      }else if(key==='volatility'){
        window.InvestingMapVolatility.render({...opts,publicSnapshot:{quotes:charts.quotes,recentDd:data.date.replaceAll('-','')}});
      }else{
        window.InvestingMapPerfCalendar.render({...opts,sectorId:sector,publicYear:Number(data.date.slice(0,4)),labels:{subtitle:'전년 말 종가 = 100 · 신규 상장 종목은 첫 거래일 기준'},
          publicCalendar:calendarAdapter(charts.calendar,opts.companies)});
      }
      message.remove();
    }catch(err){
      chartRequest=null;
      message.textContent='공개 차트를 불러오지 못했습니다. 잠시 후 탭을 다시 선택해 주세요.';
      console.warn('공개 차트',err);
    }
  }
  function analysis(){
    const key=extraTabs[view-6][2];
    const container=key==='volatility-candles'?$('mm-volatility'):$(key+'-root');
    const onSelect=c=>detail(c.ticker);
    const opts={container,publicOnly:true,companies,lang,legend:$(key+'-legend'),onSelect};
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
    if(view>=9)return historical(key,opts,url);
    if(view===6){
      if(!data.marketRs){container.textContent='공개 고가·저가 갱신 대기 중';return;}
      window.InvestingMapMomentum.render({...opts,indices:{...market,sectors:{[sector]:market.sectors[sector]}}});
    }else if(view===7){
      fetch(url,{credentials:'omit',redirect:'error'}).then(r=>r.ok?r.json():null).catch(()=>null).then(graph=>{
        if(view!==7)return;
        const chains=new Map(graph?.nodes.map(n=>[n.ticker,graph.chains[n.chain]])||[]);
        for(const c of companies)c.chain=c.chain||chains.get(c.ticker)||'기타';
        const quotes={};
        for(const [ticker,s] of Object.entries(data.stocks)){
          const [fyDate,group,eps,equity]=dart.rows[ticker]||[];
          const close=s.closes.at(-1);
          quotes[ticker]={cap:s.cap,fyDate,group,epsFy:eps,
            perFy:close>0&&eps>0?close/eps:null,
            pbrFy:s.cap>0&&equity>0?s.cap/equity:null};
        }
        $('valuation-hint').textContent=data.date+' 종가 · '+dart.year+' 사업연도 공시 기준';
        window.InvestingMapValuation.render({...opts,publicSnapshot:{quotes},
          labels:{legend:'크기 = 기본주당이익(미제공 시 최소 크기) · 색상 = 시장 대비 RS · 점선 = 공개 지도 전체 종목의 25·50·75 백분위',
            naDeficit:'N/A',metricPbr:'PBR FY (추정)',legendPer:'가로축 = 선택한 지표 · 로그 눈금'}});
      });
    }else{
      window.InvestingMapNetmap.render({...opts,dataUrl:url,side:$('netmap-side'),panel:$('netmap-panel'),
        labels:{title:'네트워크맵',search:'기업 검색',scopeAll:'국내 + 해외',scopeDomestic:'국내만',fit:'화면 맞춤',
          reset:'초기화',noData:'관계 데이터가 없습니다.',failed:'관계망을 불러오지 못했습니다.',loading:'불러오는 중…',
          source:'출처',guideDomestic:'● 국내 · 크기는 시총, 색은 시장 대비 RS',guideGlobal:'■ 해외 · 크기는 연결 수, 색은 국가',
          footerHint:'기업을 선택하면 관계별 출처를 볼 수 있습니다.',panelFilters:'필터·범례',sectionSearch:'검색',
          sectionTypes:'관계 유형',sectionScope:'표시 범위',sectionCountries:'국가',sectionGuide:'범례',close:'닫기',
          asOfLabel:'관계 기준일',nodesLabel:'기업',edgesLabel:'관계',types:{supply:'공급',equity:'지분',partner:'협력',peer:'경쟁',distribution:'유통'}}});
    }
  }
  let companies=[],view=0,lang=params.get('lang')||localStorage.getItem('im_lang')||'ko';
  const filters=new Set();
  let marketFilter='',sort='mcapWon',direction=-1;
  const enTabs=['Heatmap','Momentum','Supply matrix','Volatility candles','Volatility','Performance calendar','Valuation','Network map','Companies & filters'];
  const buttons=[...document.querySelectorAll('.tab-btn')];
  const koTabs=buttons.map(b=>b.textContent);
  function labels(){
    document.documentElement.lang=lang;
    const en=lang==='en';
    buttons.forEach((b,i)=>b.textContent=en?enTabs[i]:koTabs[i]);
    $('lang-toggle').textContent=en?'🇰🇷 한국어':'🇺🇸 English';
    $('theme-toggle').textContent=document.documentElement.dataset.theme==='light'?'🌙':'☀️';
    $('badge-total').textContent=en?companies.length+' listings':'상장사 '+companies.length+'개';
    $('badge-market').textContent=['KOSPI','KOSDAQ'].map(m=>m+' '+companies.filter(c=>c.market===m).length).join(' · ');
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
      b.textContent=v||(lang==='ko'?'전체':'All');
      b.onclick=()=>{change(v);table();};
      return b;
    }));
  }
  function table(){
    chips('chain-chips',companies.map(c=>c.chain),v=>v?filters.has(v):!filters.size,
      v=>!v?filters.clear():filters.has(v)?filters.delete(v):filters.add(v));
    chips('market-chips',companies.map(c=>c.market),v=>v===marketFilter,v=>marketFilter=v);
    const query=$('search-input').value.trim().toLowerCase();
    const rows=companies.filter(c=>(!filters.size||filters.has(c.chain))&&(!marketFilter||c.market===marketFilter)&&
      [c.name,c.nameEn,c.ticker,c.products].join(' ').toLowerCase().includes(query));
    rows.sort((a,b)=>direction*String(a[sort]).localeCompare(String(b[sort]),'ko',{numeric:true}));
    if(typeof rows.find(c=>Number.isFinite(c[sort]))?.[sort]==='number')
      rows.sort((a,b)=>Number(a[sort]==null)-Number(b[sort]==null)||direction*(a[sort]-b[sort]));
    $('show-count').textContent=rows.length;
    $('table-body').replaceChildren(...rows.map(c=>{
      const tr=document.createElement('tr');
      tr.dataset.ticker=c.ticker;
      tr.onclick=()=>detail(c.ticker);
      const values=[lang==='en'?c.nameEn:c.name,c.ticker,'',c.quoteLast.toLocaleString(),
        ...[c.chg1dPct,c.ret20dPct,c.ret50dPct,c.ret120dPct,c.ret200dPct].map(pct),
        '—','—','—',c.rs==null?'—':c.rs.toFixed(1),cap(c.mcapWon),'로그인','로그인',c.market,c.chain,c.semType,c.products,c.partners];
      values.forEach((v,i)=>{
        const td=document.createElement('td');tr.append(td);td.textContent=v||'—';
        if(i===0||i===1||i===16||i===17){
          const span=document.createElement('span');span.textContent=td.textContent;
          span.className=({0:'company-name',1:'ticker',16:'market-badge '+c.market.toLowerCase(),17:'chain-tag'})[i];
          td.replaceChildren(span);
        }else if(i===2){
          td.className='spark-cell';td.replaceChildren();
          const a=data.stocks[c.ticker].closes.slice(-20).filter(n=>n>0);
          const y=d3.scaleLinear().domain(d3.extent(a)).range([20,2]);
          d3.select(td).append('svg').attr('viewBox','0 0 56 22').attr('width',56).attr('height',22)
            .append('path').attr('d',d3.line().x((_,j)=>j*2.8).y(y)(a)).attr('stroke',a.at(-1)>=a[0]?'#35b779':'#e35b58').attr('fill','none');
        }else if(i===14||i===15){
          td.className='fin-cell';td.onclick=e=>{e.stopPropagation();login();};
        }else if(i===13)td.className='mcap-cell';
        else if(i<13){
          td.className='quote-cell';
          if(i>=4&&i<=8)td.style.color=parseFloat(v)>0?'#35b779':parseFloat(v)<0?'#e35b58':'';
          if(i>=9&&i<=11)td.title='공개 52주 고가·저가 이력 부족';
        }
      });
      return tr;
    }));
    InvestingMapMobileTable.sync($('main-table'));
  }
  function show(key){
    if(!$('tab-'+key))key='heatmap';
    tab=key;
    for(const b of buttons)b.classList.toggle('active',b.id==='tab-btn-'+key);
    document.querySelectorAll('.tab-content').forEach(e=>e.classList.toggle('active',e.id==='tab-'+key));
    document.body.classList.toggle('im-tab-table',key==='table');
    view=extraTabs.find(t=>t[2]===key)?.[0]||0;
    InvestingMapTabState.onTabChange(key);
    if(key==='table')table();
    else if(key==='heatmap')InvestingMapHeatmap.render({container:$('heatmap-root'),legend:$('heatmap-legend'),companies,lang,
      formatMcap:c=>cap(c.mcapWon),chainLabel:c=>c,onSelect:c=>detail(c.ticker)});
    else if(view)analysis();
  }
  ready.then(async()=>{
    companies=hub.sectors[sector].companies;
    if(companies.some(c=>!c.chain)){
      const graph=await fetch('/public/network/'+document.body.dataset.network+'.json').then(r=>r.json()).catch(()=>null);
      for(const c of companies)if(!c.chain)c.chain=graph?.chains[graph.nodes.find(n=>n.ticker===c.ticker)?.chain]||'기타';
    }
    labels();
    $('theme-toggle').onclick=()=>{
      const theme=document.documentElement.dataset.theme==='light'?'dark':'light';
      document.documentElement.dataset.theme=theme;localStorage.setItem('im_theme',theme);
      labels();show(tab);
    };
    $('lang-toggle').onclick=()=>{
      lang=lang==='ko'?'en':'ko';localStorage.setItem('im_lang',lang);
      labels();show(tab);
    };
    $('search-input').oninput=table;
    for(const th of document.querySelectorAll('th[data-sort]'))th.onclick=()=>{
      const key=th.dataset.sort;
      if(['per','pbr'].includes(key))return login();
      direction=sort===key?-direction:-1;sort=key;table();
    };
    for(const b of buttons)b.onclick=()=>show(b.id.slice(8));
    InvestingMapTabState.applyInitialTab(show);
  });
