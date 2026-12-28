const groups = [
  ['IT · 반도체', [
    ['bigchip','삼성전자 · SK하이닉스'],['semiconductor_front','반도체 전공정'],
    ['semiconductor_back','반도체 후공정 · 패키징'],['elec','전기 · 전자'],
    ['software','IT · 소프트웨어'],['telecom','통신 · 네트워크']]],
  ['모빌리티 · 에너지', [
    ['robot','로봇 · 피지컬 AI'],['auto','자동차'],['battery','2차전지 · 배터리'],
    ['renewable','신재생에너지'],['nuclear','원자력'],['powergrid','전력설비']]],
  ['소재 · 산업재', [
    ['chemical','화학 · 정유'],['metal','철강 · 비철금속'],['construction','건설 · 기계'],
    ['ship','조선 · 기자재'],['defense','방산 · 우주'],['shipping','해운 · 물류']]],
  ['소비 · 콘텐츠', [
    ['travel','여행 · 레저 · 항공'],['kconsume','소비재'],['kcontent_game','게임'],
    ['kcontent_media','미디어 · 엔터테인먼트'],['cosmetics','화장품']]],
  ['헬스케어', [['medtech','의료기기'],['bio','바이오 · 제약']]],
  ['금융 · 지주', [['holdings','지주회사'],['finance_bank','은행'],
    ['finance_securities','증권'],['finance_insurance','보험']]],
];
const maps = new Map(groups.flatMap(([,items])=>items.map(([id,name])=>
  ['/'+id.split('_')[0]+'/korea_'+id+'_map',name])));
export const publicScripts=['/public/layout/lwc.js','/public/layout/info.js','/js/d3.v7.min.js','/public/layout/home.js','/public/layout/map.js'];
export const publicNetworks=new Set(groups.flatMap(([,items])=>items.map(([id])=>'/public/network/'+id+'.json')));
export function destination(value) {
  const path = value?.split('?')[0].replace(/\.html$/, '');
  if(!maps.has(path))return '/';
  const tab=new URLSearchParams(value.split('?')[1]).get('tab');
  return path+'?tab='+(['momentum','valuation','netmap','volatility-candles','volatility','perfcalendar','supply-matrix','table'].includes(tab)?tab:'heatmap');
}


export function publicHub(next='/',error=false){
  const title=maps.get(next.split('?')[0])||'Investing Map';
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>로그인 · Investing Map</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#0d1117;color:#e6edf3;font:16px system-ui}
main{width:min(92%,420px);padding:28px;background:#161b22;border:1px solid #30363d;border-radius:16px}
a{color:#79baff;text-decoration:none}h1{font-size:22px}input,button{display:block;width:100%;border-radius:8px;border:1px solid #465465;padding:12px;font:inherit;margin:10px 0;background:#0d1117;color:white}
button{background:#79baff;color:#081727;cursor:pointer;font-weight:700}[role=alert]{color:#ff9898}
</style></head><body><main><a href="${next}">← 공개 화면으로</a><h1>${title} 로그인</h1>
<form id="login" method="post" action="/login">
<input type="hidden" name="next" value="${next}">
<label for="password">비밀번호</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="256" autofocus>
${error?'<p role="alert">비밀번호를 다시 확인해 주세요.</p>':''}<button>로그인</button></form></main></body></html>`;
}
