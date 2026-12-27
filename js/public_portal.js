// This view has exactly one source. A private endpoint must never be a fallback.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const fmt = n => Number.isFinite(n) ? (n>0?'+':'')+n.toFixed(2)+'%' : '—';
  const periods=[1,5,20,50,120,200];
  let data,weight='cap',period=20,ranking='daily',sort=0,order=-1,highlight='all';
  const mode=()=>data.modes[weight];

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
    cell.style.background='rgba('+(v>=0?'210,65,77':'37,118,218')+','+Math.min(.86,.12+Math.sqrt(Math.abs(v))*.14)+')';
  }
  function choose(id){
    $('industry').value=id;
    view=1;render();
  }
  function pulse(){
    const [rows,cols]=page('pulse',mode().rows.length,periods.length);
    const body=table('pulse',['섹터',...periods.map((n,i)=>n+'일'+(sort===i?(order<0?' ↓':' ↑'):'')).slice(...cols)]);
    const head=body.parentElement.tHead.rows[0];
    periods.slice(...cols).forEach((_,i)=>{
      const cell=head.cells[i+1],button=document.createElement('button');
      button.className='sort';button.textContent=cell.textContent;
      button.onclick=()=>{const key=i+cols[0];order=sort===key?-order:-1;sort=key;pages.pulse[0]=0;pulse();};
      cell.replaceChildren(button);
    });
    for(const s of [...mode().rows].sort((a,b)=>order*(a.returns[sort]-b.returns[sort])).slice(...rows)){
      const row=body.insertRow(),b=document.createElement('button');
      b.className='sort';b.textContent=s.name;b.onclick=()=>choose(s.id);
      row.insertCell().append(b);
      s.returns.slice(...cols).forEach(v=>{const cell=row.insertCell();cell.textContent=fmt(v);heat(cell,v);});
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
    const left=58,right=w-26,bottom=h-30,top=18;
    const x=t=>left+t*(right-left),y=v=>bottom-(v-min)/(max-min)*(bottom-top);
    ctx.font='12px system-ui';ctx.lineWidth=1;
    ctx.fillStyle='#a9bbce';ctx.strokeStyle='#303b4b';ctx.textAlign='right';
    for(let i=0;i<=5;i++){
      const v=min+(max-min)*i/5;
      ctx.fillText(unit(v),left-8,y(v)+4);
      ctx.beginPath();ctx.moveTo(left,y(v));ctx.lineTo(right,y(v));ctx.stroke();
    }
    ctx.textAlign='center';
    const ticks=w<500?2:5;
    for(let j=0;j<=ticks;j++)ctx.fillText(labels(j/ticks),x(j/ticks),h-7);
    return {canvas,ctx,x,y,left,right};
  }
  function trend(){
    const s=mode().rows.find(r=>r.id===$('industry').value);
    const lines=[s.lines[period],...Object.values(data.indices).map(values=>{
      const a=values.slice(-period-1);return a.map(v=>100*v/a[0]);
    })];
    const dates=data.dates.slice(-period-1);
    const names=[s.name,'KOSPI','KOSDAQ'],colors=['#70bcff','#ffb75f','#60d9b2'];
    $('legend').replaceChildren(...names.map((name,i)=>{
      const el=document.createElement('b');el.style.color=colors[i];el.textContent='━ '+name;return el;
    }));
    const {canvas,ctx,x,y,left,right}=plot('trend',Math.min(...lines.flat())-1,Math.max(...lines.flat())+1,
      t=>dates[Math.round(t*period)].slice(5),v=>v.toFixed(1));
    function draw(at){
      ctx.clearRect(left,0,right-left,canvas.clientHeight-29);
      ctx.strokeStyle='#303b4b';ctx.lineWidth=1;
      for(let i=0;i<=5;i++){
        const yy=18+(canvas.clientHeight-48)*i/5;
        ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(right,yy);ctx.stroke();
      }
      ctx.strokeStyle='#65778b';ctx.beginPath();ctx.moveTo(x(at/period),12);ctx.lineTo(x(at/period),canvas.clientHeight-30);ctx.stroke();
      lines.forEach((line,i)=>{
        ctx.strokeStyle=ctx.fillStyle=colors[i];ctx.lineWidth=i?1.5:2.6;
        ctx.beginPath();line.forEach((v,j)=>ctx.lineTo(x(j/period),y(v)));ctx.stroke();
        ctx.beginPath();ctx.arc(x(at/period),y(line[at]),3,0,Math.PI*2);ctx.fill();
      });
      $('trend-info').textContent=dates[at]+'  ·  '+names.map((name,i)=>name+' '+lines[i][at].toFixed(2)).join('  /  ')+'  (시작일 100)';
    }
    canvas.onpointermove=e=>draw(Math.round(Math.max(0,Math.min(1,(e.offsetX-left)/(right-left)))*period));
    canvas.onpointerleave=()=>draw(period);
    draw(period);
  }
  function cap(v){return v>=1e12?(v/1e12).toFixed(1)+'조':Math.round(v/1e8)+'억';}
  function scatter(){
    const all=data.points,query=$('find').value.trim().toLowerCase();
    const max=Math.max(1,...all.map(p=>p.range));
    const logs=all.map(p=>Math.log10(p.cap));
    const {canvas,ctx,x,y}=plot('scatter',Math.floor(Math.min(...logs)),Math.ceil(Math.max(...logs)),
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
  function render(){
    const panels=[...$('panels').children];
    panels.forEach((panel,i)=>{panel.hidden=i!==view;});
    $('weights').hidden=view>2||!data;
    controls('views',[[0,'퍼포먼스'],[1,'변동 추이'],[2,'수익률 순위'],[3,'산점도'],[4,'산업 지도']],view,i=>{view=i;render();});
    [...$('views').children].forEach((b,i)=>{b.disabled=!data&&i!==4;});
    [pulse,trend,ranks,scatter,directory][view]();
  }

  async function start(){
    $('show-login').onclick=()=>$('auth').showModal();
    $('close-login').onclick=()=>$('auth').close();
    window.addEventListener('resize',()=>{if(!$('panels').hidden)render();});
    const res=await fetch('/public/market.json',{credentials:'omit',redirect:'error'});
    if(!res.ok)throw Error();
    data=await res.json();
    if(data.source!=='data.go.kr/15094808+15094807') throw Error();
    $('asof').textContent=data.date+' 종가 · 공공데이터';
    const omitted=data.universe-data.points.length;
    $('coverage').textContent='허브 '+data.universe+'종목 중 '+data.points.length+'종목 표시'+
      (omitted?' · 고가·저가 등 계산에 필요한 거래 기록이 부족한 '+omitted+'종목 제외':'');
    $('weights').hidden=$('panels').hidden=false;
    for(const r of mode().rows)$('industry').add(new Option(r.name,r.id));
    $('industry').onchange=trend;$('find').oninput=scatter;
    controls('weights',[['cap','시총가중'],['equal','동일가중']],weight,v=>{weight=v;render();});
    controls('period',periods.slice(1).map(v=>[v,v+'일']),period,v=>{period=v;trend();});
    controls('rank-period',[['daily','일간'],['weekly','주간'],['monthly','월간']],ranking,v=>{ranking=v;ranks();});
    controls('highlight',[['all','전체'],['turnover','거래대금 Top 20'],['gain','상승률 Top 20'],['rs','RS Top 20']],highlight,v=>{highlight=v;scatter();});
    render();
  }
  start().catch(()=>{
    data=null;view=4;$('panels').hidden=false;render();
    $('asof').textContent='공개 데이터 갱신 대기 중';
  });
})();
