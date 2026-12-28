const start=Date.parse('2026-12-28T18:27:12+09:00'),end=start+86400000;
export function summarize(batches,version){
  const rows=[];
  for(const {batch,events} of batches){
    const source=batch.startsWith('000000-')?'tradingKRX':'Investing Map';
    for(const [t,k,http,result] of JSON.parse(events)){
      if(t>=start&&t<end)rows.push({t,k,http,result,source,run:batch.split('-')[0]});
    }
  }
  rows.sort((a,b)=>a.t-b.t);
  function totals(items){
    let left=0,peak=0,peakTime=null;
    for(const [i,r] of items.entries()){
      while(r.t-items[left].t>=1000)left++;
      if(i-left+1>peak){peak=i-left+1;peakTime=r.t;}
    }
    const count=f=>items.filter(f).length;
    return {requests:items.length,tokens:count(r=>r.k==='token'),issued:count(r=>r.k==='token'&&r.result==='ok'),
      errors:count(r=>r.result!=='ok'||r.http>=400),limited:count(r=>r.http===429||['EGW00133','EGW00201'].includes(r.result)),
      last:items.at(-1)?.t,peak,peakTime};
  }
  return {start,end,version,total:totals(rows),settled:totals(rows.filter(r=>r.t>=Date.parse("2026-12-28T18:33:20+09:00"))),runs:[...new Set(rows.map(r=>r.run))],
    sources:['Investing Map','tradingKRX'].map(name=>({name,...totals(rows.filter(r=>r.source===name))}))};
}
const time=t=>t?new Date(t+32400000).toISOString().slice(5,19).replace('T',' '):'—';
export async function report(request,db,automation,headers){
  const reply=(body,status=200,type='application/json')=>new Response(body,{status,headers:{...headers,'Content-Type':type+'; charset=utf-8'}});
  if(request.method==='POST'&&automation){
    const raw=await request.text();
    if(raw.length>12000)return reply(null,413);
    const {at,checks}=JSON.parse(raw);
    if(!Number.isSafeInteger(at)||!Array.isArray(checks)||checks.some(v=>typeof v!=='string'||v.length>250))return reply(null,400);
    await db.prepare('INSERT OR REPLACE INTO kis_checks (at,checks) VALUES(?,?)').bind(at,JSON.stringify(checks)).run();
    return reply('{}');
  }
  if(request.method!=='GET')return reply(null,405);
  const {results}=await db.prepare('SELECT batch,events FROM kis_observe').all();
  const {version}=await db.prepare('SELECT version FROM kis_vault LIMIT 1').first();
  const r=summarize(results,version);
  if(automation)return reply(JSON.stringify(r));
  const state=await db.prepare('SELECT * FROM kis_checks WHERE at>=? ORDER BY at DESC LIMIT 1').bind(start).first();
  const checks=state?JSON.parse(state.checks):[];
  const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return reply(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name=viewport content="width=device-width,initial-scale=1"><title>KIS 사용량</title>
<style>body{background:#0c131c;color:#e8eff7;font:16px/1.6 system-ui;max-width:1020px;margin:5vh auto;padding:0 4vw}section{overflow:auto}table{width:100%;border-collapse:collapse;white-space:nowrap}td,th{padding:12px 9px;border-bottom:1px solid #394459;text-align:right}td:first-child,th:first-child{text-align:left}a,h2,th{color:#8cceff}p{color:#b4c3d4}</style>
<a href="/">Investing Map</a><h1>KIS 24시간 사용량</h1><p>2026년 12월 28일 18:27:12 ~ 29일 18:27:12 · 한국시간</p>
<section><table><tr><th>프로젝트</th><th>데이터 호출</th><th>토큰 요청</th><th>발급 응답</th><th>초당 최대</th><th>제한 응답</th><th>오류 합계</th></tr>
${[...r.sources,{name:'합계',...r.total}].map(s=>'<tr>'+[s.name,s.requests-s.tokens,s.tokens,s.issued,s.peak,s.limited,s.errors].map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')}</table></section>
<p>합산 최고 시각 ${time(r.total.peakTime)} · 재시도와 토큰 요청을 포함한 연속 1초 기준</p>
<p>구버전 작업 종료 후 28일 18:33:20부터 합산 ${r.settled.requests}회 · 제한 응답 ${r.settled.limited}건 · 초당 최대 ${r.settled.peak}회</p>
<h2>수집 점검</h2><p>최근 클라우드 점검 ${time(state?.at)}</p>
<ul>${checks.map(v=>'<li>'+escape(v)+'</li>').join('')}</ul>
<p>Investing Map은 작업이 끝나면 전송합니다. tradingKRX는 PC에서 실행한 요청만 전송하며, 기록이 없으면 미실행과 미전송을 구별할 수 없습니다. 발급 응답에는 증권사가 같은 토큰을 반환한 경우도 포함됩니다.</p></html>`,200,'text/html');
}
