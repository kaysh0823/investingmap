// This view has exactly one source. A private endpoint must never be a fallback.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const fmt = n => Number.isFinite(n) ? (n>0?'+':'')+n.toFixed(2)+'%' : '—';
  const periods=[1,5,20,50,120,200];
  let data,weight='cap',period=20,ranking='daily',sort=0,order=-1,highlight='all';
  const sector=document.body.dataset.sector;
  let industry;
  const mode=()=>industry||data.modes[weight];

  function stockView(){
    const codes=data.membership[sector];
    const metrics=new Map(data.points.map(p=>[p.code,p]));
    const rows=codes.filter(id=>data.stocks[id]).map(id=>{
      const {name,cap,closes}=data.stocks[id];
      const returns=periods.map(n=>closes.at(-1-n)>0?(closes.at(-1)/closes.at(-1-n)-1)*100:null);
      const p=metrics.get(id);
      return {id,name,cap,closes,returns,values:[...returns,closes.at(-1),cap,p?.rs,p?.range,p?.turnover]};
    });
    if(!rows.length)throw Error('No public closes');
    data.points=data.points.filter(p=>codes.includes(p.code));
    data.universe=codes.length;
    const result={rows};
    // Use exactly the same period ends as the hub, including the current partial week/month.
    for(const key of ['daily','weekly','monthly']){
      result[key]=data.modes.cap[key].map(({date})=>{
        const end=data.sessions.indexOf(date);
        let start=end-1;
        if(key==='monthly')while(start>=0&&data.sessions[start].slice(0,7)===date.slice(0,7))start--;
        if(key==='weekly'){
          const monday=new Date(date+'T00:00:00Z');
          monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
          while(start>=0&&data.sessions[start]>=monday.toISOString().slice(0,10))start--;
        }
        const returns=rows.filter(r=>r.closes[start]>0&&r.closes[end]>0)
          .map(({id,closes})=>({id,value:(closes[end]/closes[start]-1)*100}))
          .sort((a,b)=>b.value-a.value||a.id.localeCompare(b.id));
        return {date,returns};
      });
    }
    return result;
  }

  function controls(id,options,selected,change){
    const root=$(id);
    root.replaceChildren();
    for(const [value,label] of options){
      const b=document.createElement('button');
      b.textContent=label;
      b.setAttribute('aria-pressed',String(selected===value));
      b.onclick=()=>{controls(id,options,value,change);change(value);};
      root.append(b);
    }
  }
  function table(id,labels){
    const t=document.createElement('table');
    t.className=id;
    const row=t.createTHead().insertRow();
    for(const label of labels){
      const th=document.createElement('th');
      th.textContent=label;
      row.append(th);
    }
    $(id).replaceChildren(t);
    return t.createTBody();
  }
  function heat(cell,v){
    if(!Number.isFinite(v))return;
    Object.assign(cell.style,mapColor(v));
  }
  // Match map_heatmap.js without loading private scripts or D3 on the public page.
  const mapPalette=['#c62828','#e53935','#8e3a3a','#2a2e38','#2e7d32','#43a047','#00c853'];
  function mapColor(value){
    const v=Number.isFinite(value)?value:0;
    const pos=3+3*Math.sign(v)*Math.pow(Math.min(1,Math.abs(v)/15),0.55);
    const i=Math.min(5,Math.floor(pos));
    const rgb=[1,3,5].map(offset=>{
      const channel=j=>parseInt(mapPalette[j].slice(offset,offset+2),16);
      return Math.round(channel(i)+(channel(i+1)-channel(i))*(pos-i));
    });
    const [r,g,b]=rgb.map(c=>c/255).map(c=>c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4);
    return {background:'rgb('+rgb.join(', ')+')',color:0.2126*r+0.7152*g+0.0722*b>0.42?'#161b22':'#f0f3f6'};
  }
  let mapDays=1, pinned=null;
  // Bisect the longer side near half the total cap. Returns never affect geometry.
  function splitMap(rows,x,y,w,h,place){
    if(rows.length===1){place(rows[0],x,y,w,h);return;}
    const total=rows.reduce((sum,r)=>sum+r.cap,0);
    let cut=1,part=rows[0].cap;
    while(cut<rows.length-1 && part+rows[cut].cap/2<total/2) part+=rows[cut++].cap;
    const vertical=w>=h, size=(vertical?w:h)*part/total;
    splitMap(rows.slice(0,cut),x,y,vertical?size:w,vertical?h:size,place);
    splitMap(rows.slice(cut),vertical?x+size:x,vertical?y:y+size,vertical?w-size:w,vertical?h:h-size,place);
  }
  function sectorMap(){
    const root=$('sector-map'),info=$('map-info');
    root.replaceChildren();
    const rows=mode().rows.filter(r=>r.cap>0).sort((a,b)=>b.cap-a.cap);
    if(!rows.length){info.textContent='섹터 시가총액 갱신 대기 중';return;}
    const hint=industry?'종목을 선택하면 종가와 수익률을 확인할 수 있습니다.':'섹터를 선택하면 시가총액과 수익률을 확인할 수 있습니다.';
    let details=hint;
    const idx=periods.indexOf(mapDays);
    splitMap(rows,0,0,root.clientWidth,root.clientHeight,(r,x,y,w,h)=>{
      const tile=document.createElement('button'),name=document.createElement('b'),pct=document.createElement('strong');
      const v=r.returns[idx];
      const cap=(r.cap/1e12).toLocaleString('ko-KR',{maximumFractionDigits:2});
      const label=industry?r.name+' ('+r.id+') · 종가 '+r.closes.at(-1).toLocaleString('ko-KR')+'원 · 시총 '+cap+'조원 · '+mapDays+'일 '+fmt(v):r.name+' · 시총 '+cap+'조원 · '+mapDays+'일 '+fmt(v)+' · '+r.count+'종목';
      const font=Math.max(9,Math.min(25,Math.sqrt(w*h)/8,h/3,w/4));
      Object.assign(tile.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px',...mapColor(v),fontSize:font+'px'});
      name.textContent=r.name;
      pct.textContent=fmt(v);
      tile.append(name);
      if(h>font*2.6 && w>font*3.5)tile.append(pct);
      tile.title=label;
      tile.setAttribute('aria-label',label);
      tile.setAttribute('aria-pressed',String(pinned===r.id));
      if(pinned===r.id)details=label;
      tile.onpointerenter=tile.onfocus=()=>{info.textContent=label;};
      tile.onpointerleave=tile.onblur=()=>{info.textContent=details;};
      tile.onclick=()=>{
        pinned=pinned===r.id?null:r.id;
        if(!sector&&pinned){
          const option=$('industry-choice').querySelector('[data-id="'+pinned+'"]');
          if(option){option.selected=true;shortcuts();}
        }
        for(const b of root.children)b.setAttribute('aria-pressed',String(b===tile && pinned!==null));
        info.textContent=details=pinned===null?hint:label;
      };
      root.append(tile);
    });
    info.textContent=details;
  }
  function choose(id){
    selected.add(id);legendPage=0;
    view=2;render();
  }
  function pulse(){
    const query=industry?$('stock-search').value.trim().toLowerCase():'';
    const stocks=mode().rows.filter(s=>!query||(s.name+' '+s.id).toLowerCase().includes(query));
    const labels=periods.map(n=>n+'일');
    if(industry)labels.push('종가(원)','시총','RS','5일 변동폭','5일 거래대금');
    const [rows,cols]=page('pulse',stocks.length,labels.length);
    const body=table('pulse',[industry?'종목':'섹터',...labels.map((n,i)=>n+(sort===i?(order<0?' ↓':' ↑'):'')).slice(...cols)]);
    const head=body.parentElement.tHead.rows[0];
    labels.slice(...cols).forEach((_,i)=>{
      const cell=head.cells[i+1],button=document.createElement('button');
      button.className='sort';button.textContent=cell.textContent;
      button.onclick=()=>{const key=i+cols[0];order=sort===key?-order:-1;sort=key;pages.pulse[0]=0;pulse();};
      cell.replaceChildren(button);
    });
    const value=s=>(s.values||s.returns)[sort];
    stocks.sort((a,b)=>Number(value(a)==null)-Number(value(b)==null)||order*(value(a)-value(b)));
    if(!stocks.length)body.insertRow().insertCell().textContent='검색 결과 없음';
    for(const s of stocks.slice(...rows)){
      const row=body.insertRow(),b=document.createElement('button');
      b.className='sort';b.textContent=s.name;b.title=s.id;b.onclick=()=>choose(s.id);
      row.insertCell().append(b);
      (s.values||s.returns).slice(...cols).forEach((v,i)=>{
        const cell=row.insertCell(),key=labels[cols[0]+i];
        if(!Number.isFinite(v)){cell.textContent='—';return;}
        if(key==='시총'||key==='5일 거래대금')cell.textContent=cap(v);
        else if(key==='종가(원)'||key==='RS')cell.textContent=v.toLocaleString('ko-KR');
        else {cell.textContent=fmt(v);if(key!=='5일 변동폭')heat(cell,v);}
      });
    }
  }
  function ranks(){
    const [rows,cols]=page('rank',mode().rows.length,mode()[ranking].length,true);
    const periods=mode()[ranking].slice(...cols);
    const names=new Map(mode().rows.map(s=>[s.id,s.name]));
    const body=table('rank',['순위',...periods.map(p=>p.date.slice(2))]);
    mode().rows.slice(...rows).forEach((_,offset)=>{const i=rows[0]+offset;
      const row=body.insertRow();row.insertCell().textContent=i+1;
      for(const p of periods){
        const entry=p.returns[i],cell=row.insertCell();
        if(!entry)continue;
        cell.append(names.get(entry.id),document.createElement('br'),fmt(entry.value));
        heat(cell,entry.value);
      }
    });
  }
  function plot(id,min,max,labels,unit){
    const canvas=$(id),ctx=canvas.getContext('2d');
    const scale=Math.min(2,window.devicePixelRatio||1),w=canvas.clientWidth,h=canvas.clientHeight;
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    ctx.scale(scale,scale);
    const left=w<300?46:58,right=w-22,bottom=h-30,top=18;
    const x=t=>left+t*(right-left),y=v=>bottom-(v-min)/(max-min)*(bottom-top);
    ctx.font=w<300?'10px system-ui':'12px system-ui';ctx.lineWidth=1;
    ctx.fillStyle='#a9bbce';ctx.strokeStyle='#303b4b';ctx.textAlign='right';
    for(let i=0;i<=5;i++){
      const v=min+(max-min)*i/5;
      ctx.fillText(unit(v),left-8,y(v)+4);
      ctx.beginPath();ctx.moveTo(left,y(v));ctx.lineTo(right,y(v));ctx.stroke();
    }
    ctx.textAlign='center';
    const ticks=w<240?1:w<500?2:5;
    for(let j=0;j<=ticks;j++)ctx.fillText(labels(j/ticks),x(j/ticks),h-7);
    return {canvas,ctx,x,y,left,right};
  }
  const selected=new Set();
  let legendPage=0;
  function trend(){
    const sectors=mode().rows.map((s,i)=>({...s,line:industry?s.closes.slice(-period-1).map((v,_,a)=>a[0]>0&&v>0?(v/a[0]-1)*100:null):s.lines[period].map(v=>Math.round((v-100)*100)/100),
      color:'hsl('+((205+i*137.5)%360)+' 85% 70%)'}));
    const indices=Object.values(data.indices).map((values,i)=>{
      const a=values.slice(-period-1);
      return {name:i?'KOSDAQ':'KOSPI',color:i?'#60d9b2':'#ffb75f',index:true,line:a.map(v=>100*(v/a[0]-1))};
    });
    const dates=data.dates.slice(-period-1);
    const legend=$('legend');
    sectors.sort((a,b)=>(b.line.at(-1)??-Infinity)-(a.line.at(-1)??-Infinity));
    const narrow=matchMedia('(max-width:620px)').matches;
    $('trend-date').textContent=data.date.slice(5)+' 종가 · '+period+'일';
    const height=legend.clientHeight;
    const size=Math.max(1,Math.floor((height+2)/(narrow?36:19)));
    legend.style.setProperty('--row',Math.min(30+(narrow?4:0),Math.floor((height+2)/Math.min(size,sectors.length))-2)+'px');
    const count=Math.ceil(sectors.length/size);
    legendPage=Math.min(count-1,legendPage);

    const toggle=s=>{
      if(selected.has(s.id))selected.delete(s.id);else selected.add(s.id);
      trend();
    };
    legend.replaceChildren(...sectors.slice(legendPage*size,(legendPage+1)*size).map(s=>{
      const b=document.createElement('button');
      b.style.setProperty('--ink',s.color);b.title=s.name;
      const rank=document.createElement('i'),label=document.createElement('span'),value=document.createElement('b');
      rank.textContent=sectors.indexOf(s)+1;
      label.textContent=s.name;
      const ret=s.line.at(-1);
      value.textContent=fmt(ret);
      heat(value,ret);
      b.append(rank,label,value);
      b.setAttribute('aria-pressed',String(selected.has(s.id)));
      b.onclick=()=>{toggle(s);legend.querySelectorAll('button')[sectors.indexOf(s)%size]?.focus({preventScroll:true});};
      return b;
    }));
    $('legend-nav').hidden=count===1;
    $('legend-count').textContent=(legendPage+1)+'/'+count;
    $('prev-sector').disabled=!legendPage;
    $('next-sector').disabled=legendPage===count-1;
    $('prev-sector').onclick=()=>{legendPage--;trend();};
    $('next-sector').onclick=()=>{legendPage++;trend();};
    $('clear-sector').textContent='선택 해제 ('+selected.size+')';
    $('clear-sector').disabled=!selected.size;
    $('clear-sector').onclick=()=>{selected.clear();trend();};
    const active=sectors.filter(s=>selected.has(s.id));
    const series=[...sectors.filter(s=>!selected.has(s.id)),...indices,...active];
    const values=series.flatMap(s=>s.line).filter(Number.isFinite);
    const {canvas,ctx,x,y,left,right}=plot('trend',Math.min(...values)-1,Math.max(...values)+1,
      t=>dates[Math.round(t*period)].slice(5),v=>v.toFixed(1)+'%');
    function draw(at,hover){
      ctx.clearRect(left-4,0,right-left+8,canvas.clientHeight-29);
      ctx.strokeStyle='#303b4b';ctx.lineWidth=1;
      for(let i=0;i<=5;i++){
        const yy=18+(canvas.clientHeight-48)*i/5;
        ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(right,yy);ctx.stroke();
      }
      ctx.strokeStyle='#65778b';ctx.beginPath();ctx.moveTo(x(at/period),12);ctx.lineTo(x(at/period),canvas.clientHeight-30);ctx.stroke();
      for(const s of series){
        const strong=selected.has(s.id)||hover===s;
        ctx.save();
        ctx.strokeStyle=ctx.fillStyle=s.color;
        ctx.lineWidth=strong?2.8:s.index?1.7:1.2;
        ctx.globalAlpha=strong||s.index?1:selected.size ? .23 : .6;
        if(s.index)ctx.setLineDash([5,4]);
        ctx.beginPath();s.line.forEach((v,j)=>Number.isFinite(v)&&ctx.lineTo(x(j/period),y(v)));ctx.stroke();
        if((strong||s.index)&&Number.isFinite(s.line[at])){
          ctx.beginPath();ctx.arc(x(at/period),y(s.line[at]),3,0,Math.PI*2);ctx.fill();
        }
        ctx.restore();
      }
      const detail=hover?[hover]:active.slice(-1);
      $('trend-info').textContent=dates[at]+' · '+[...detail,...indices].map(s=>s.name+' '+fmt(s.line[at])).join(' / ');
    }
    function inspect(e,click){
      const t=Math.max(0,Math.min(1,(e.offsetX-left)/(right-left)))*period;
      const i=Math.floor(t);
      let best=12,hover;
      for(const s of sectors){
        const v=s.line[i],w=s.line[i+1]??v;
        if(!Number.isFinite(v))continue;
        const distance=Math.abs(y(v+(w-v)*(t-i))-e.offsetY);
        if(distance<best){hover=s;best=distance;}
      }
      canvas.style.cursor=hover?'pointer':'crosshair';
      if(click&&hover)toggle(hover);else draw(Math.round(t),hover);
    }
    canvas.onpointermove=e=>inspect(e,false);
    canvas.onclick=e=>inspect(e,true);
    canvas.onpointerleave=()=>draw(period);
    draw(period);
  }
  function cap(v){return v>=1e12?(v/1e12).toFixed(1)+'조':Math.round(v/1e8)+'억';}
  function scatter(){
    const all=data.points,query=$('find').value.trim().toLowerCase();
    if(!all.length){
      $('point-info').textContent='5거래일 변동폭을 계산할 수 있는 종목이 없습니다.';
      return;
    }
    const max=Math.max(1,...all.map(p=>p.range));
    const logs=all.map(p=>Math.log10(p.cap));
    const {canvas,ctx,x,y}=plot('scatter',Math.floor(Math.min(...logs)),Math.max(Math.floor(Math.min(...logs))+1,Math.ceil(Math.max(...logs))),
      t=>(t*max).toFixed(1)+'%',v=>cap(10**v));
    const top=new Set(highlight==='all'?all:all.filter(p=>Number.isFinite(p[highlight]))
      .sort((a,b)=>b[highlight]-a[highlight]).slice(0,20));
    const visible=[];
    for(const p of [...all].sort((a,b)=>Number(top.has(a))-Number(top.has(b)))){
      const match=query?(p.name.toLowerCase().includes(query)||p.code.includes(query)):top.has(p);
      const xx=x(p.range/max),yy=y(Math.log10(p.cap));
      ctx.fillStyle=match?(query||highlight!=='all'?'#ffc362':'#6ebaffb0'):'#344458';
      ctx.beginPath();ctx.arc(xx,yy,match&&(query||highlight!=='all')?5:3,0,Math.PI*2);ctx.fill();
      if(match)visible.push({p,xx,yy});
    }
    const info=p=>{ $('point-info').textContent=p?
      p.name+' ('+p.code+') · 시총 '+cap(p.cap)+'원 · 변동폭 '+p.range.toFixed(2)+'% · 5일 수익률 '+fmt(p.gain)+' · 거래대금 '+cap(p.turnover)+'원 · RS '+(p.rs??'—'):
      visible.length?visible.length+'종목 · 점을 선택하면 상세 수치가 표시됩니다.':'일치하는 종목이 없습니다.'; };
    const inspect=e=>{
      let best=22,selected;
      for(const {p,xx,yy} of visible){
        const d=Math.hypot(e.offsetX-xx,e.offsetY-yy);
        if(d<best){best=d;selected=p;}
      }
      info(selected);
    };
    canvas.onpointermove=canvas.onpointerdown=inspect;
    info(visible.length===1?visible[0].p:null);
  }
  let view=0;
  const pages={};
  function page(id,total,cols,rank=false){
    const area=$(id),pager=$(id+'-page');
    const links=id==='links';
    const grid=links?Math.max(1,Math.floor(area.clientWidth/215)):1;
    const size=Math.max(1,Math.floor((area.clientHeight-(links?0:32))/(links?44:rank?40:28)))*grid;
    const width=Math.max(1,Math.floor((area.clientWidth-(rank?38:area.clientWidth<660?116:146))/(rank?136:84)));
    const state=pages[id]??=[0,0];
    pager.replaceChildren();
    const bounds=[size,width].map((step,i)=>{
      const count=i?cols:total;
      const max=Math.max(0,Math.ceil(count/step)-1);
      state[i]=Math.min(state[i],max);
      const start=step*state[i],end=Math.min(count,start+step);
      if(max){
        const group=document.createElement('div');
        const label=i?'열':'행';
        for(const dir of [-1,1]){
          const b=document.createElement('button');
          b.textContent=dir<0?'‹':'›';
          b.setAttribute('aria-label',(dir<0?'이전 ':'다음 ')+label);
          b.disabled=dir<0?state[i]===0:state[i]===max;
          b.onclick=()=>{state[i]+=dir;render();};
          group.append(b);
          if(dir<0)group.append((links?'지도':label)+' '+(start+1)+'–'+end+'/'+count);
        }
        pager.append(group);
      }
      return [start,end];
    });
    if(links)area.style.gridTemplateColumns='repeat('+grid+', minmax(0,1fr))';
    return bounds;
  }
  function directory(){
    const items=[...$('maps').querySelectorAll('a')];
    const [rows]=page('links',items.length,0);
    $('links').replaceChildren(...items.slice(...rows).map(a=>a.cloneNode(true)));
  }
  const extraTabs=[[6,'모멘텀','momentum'],[7,'밸류에이션','valuation'],[8,'네트워크맵','netmap'],
    [9,'변동성 캔들','volatility-candles'],[10,'변동성 분포','volatility'],[11,'퍼포먼스 캘린더','perfcalendar'],[12,'거래대금','supply-matrix']];
  const analysisLinks=[extraTabs[0],extraTabs[6],...extraTabs.slice(3,6),extraTabs[1],extraTabs[2]];
  function shortcuts(){
    const choice=$('industry-choice');
    if(sector)return;
    $('shortcuts').replaceChildren(...[[0,'종목 히트맵','heatmap'],...analysisLinks].map(([id,label,key])=>{
      const a=document.createElement('a');
      a.href=choice.value+'?tab='+key;
      a.textContent=id===12?'거래대금 매트릭스':label;
      return a;
    }));
  }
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
      if(status.hidden)return;
      if(key==='volatility-candles'){
        const graph=await fetch(url,{credentials:'omit',redirect:'error'}).then(r=>r.json()).catch(()=>null);
        if(status.hidden)return;
        const chains=new Map(graph?.nodes.map(n=>[n.ticker,graph.chains[n.chain]])||[]);
        for(const c of opts.companies)c.chain=chains.get(c.ticker)||'기타';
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
    const companies=industry.rows.map(({id,name,returns})=>{
      const s=data.stocks[id];
      return {ticker:id,name,chg1dPct:returns[0],quoteLast:s.closes.at(-1),mcapWon:s.cap,
        turnoverWon:s.turnoverWon,market:s.market,...s.strength,...s.box};
    });
    const onSelect=c=>{selected.clear();choose(c.ticker);};
    const opts={container,publicOnly:true,companies,lang:'ko',legend:$(key+'-legend'),onSelect};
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
        for(const c of companies)c.chain=chains.get(c.ticker)||'기타';
        window.InvestingMapValuation.render({...opts,publicSnapshot:{quotes:data.stocks},
          labels:{legend:'색상 = 시장 대비 RS · 점선 = 공개 지도 전체 종목의 25·50·75 백분위',
            legendPer:'가로축 = 시가총액(억원) · 로그 눈금'}});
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
  function render(){
    const panels=[...$('panels').children];
    panels.forEach((panel,i)=>{panel.hidden=i!==view;});
    if(industry){
      const tab=extraTabs.find(t=>t[0]===view)?.[2]||'heatmap';
      const next=document.querySelector('#login [name=next]');
      next.value=next.value.split('?')[0]+'?tab='+tab;
    }
    $('weights').hidden=!!industry||view>3||!data;
    controls('views',[[0,'히트맵'],[1,industry?'기업 목록':'퍼포먼스'],[2,'수익률 추이'],[3,'수익률 순위'],[4,'산점도'],...(industry?analysisLinks:[[5,'산업 지도']])],view,i=>{view=i;render();});
    [...$('views').children].forEach((b,i)=>{b.disabled=!data&&i!==5;});
    if(view>=6)analysis();else [sectorMap,pulse,trend,ranks,scatter,directory][view]();
  }

  async function start(){
    shortcuts();
    $('industry-choice').onchange=()=>{
      if(!sector){pinned=$('industry-choice').selectedOptions[0].dataset.id;shortcuts();if(data&&view===0)sectorMap();return;}
      const tab=extraTabs.find(t=>t[0]===view)?.[2]||'heatmap';
      window.location.assign($('industry-choice').value+'?tab='+tab);
    };
    if(sector)$('flow-login').onclick=()=>$('auth').showModal();
    $('show-login').onclick=()=>$('auth').showModal();
    $('close-login').onclick=()=>$('auth').close();
    window.addEventListener('resize',()=>{if(!$('panels').hidden)render();});
    const res=await fetch('/public/market.json',{credentials:'omit',redirect:'error'});
    if(!res.ok)throw Error();
    data=await res.json();
    if(data.source!=='data.go.kr/15094808+15094807') throw Error();
    if(sector){
      industry=stockView();
      const tab=new URLSearchParams(window.location?.search).get('tab');
      view=extraTabs.find(t=>t[2]===tab)?.[0]||0;
      const search=document.createElement('input');
      search.id='stock-search';search.type='search';search.placeholder='종목명 또는 코드';
      search.setAttribute('aria-label','기업 목록 검색');
      $('pulse').previousElementSibling.querySelector('small').replaceWith(search);
      search.oninput=()=>{pages.pulse=[0,0];pulse();};
    }
    $('asof').textContent=data.date+' 종가 · 공공데이터';
    $('asof').title='공공데이터포털의 최신 종가입니다. 통상 다음 영업일 13시 이후 공개됩니다.';
    const omitted=data.universe-data.points.length;
    $('coverage').textContent=(industry?'산업 지도 ':'허브 ')+data.universe+'종목 중 '+data.points.length+'종목 표시'+
      (omitted?' · 고가·저가 등 계산에 필요한 거래 기록이 부족한 '+omitted+'종목 제외':'');
    $('weights').hidden=$('panels').hidden=false;
    $('find').oninput=scatter;
    controls('weights',[['cap','시총가중'],['equal','동일가중']],weight,v=>{weight=v;legendPage=0;render();});
    controls('map-period',periods.map(n=>[n,n+'일']),mapDays,n=>{mapDays=n;sectorMap();});
    controls('period',periods.slice(1).map(v=>[v,v+'일']),period,v=>{period=v;legendPage=0;trend();});
    controls('rank-period',[['daily','일간'],['weekly','주간'],['monthly','월간']],ranking,v=>{ranking=v;ranks();});
    controls('highlight',[['all','전체'],['turnover','거래대금 Top 20'],['gain','상승률 Top 20'],['rs','RS Top 20']],highlight,v=>{highlight=v;scatter();});
    render();
  }
  start().catch(()=>{
    industry=null;data=null;view=5;$('panels').hidden=false;render();
    $('asof').textContent='공개 데이터 갱신 대기 중';
  });
})();
