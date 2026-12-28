import {portalStyle,portalView,analysisPanels} from './portal_view.mjs';
// Keep the public view independent of private HTML, scripts and market snapshots.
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
export const publicScripts=['d3.v7.min','rs_color_scale','turnover_radius','map_tab_search','map_momentum','map_valuation','map_netmap','map_volatility_candles','map_volatility','map_perfcalendar_years','map_perfcalendar','map_supply_matrix'].map(name=>'/js/'+name+'.js');
export const publicNetworks=new Set(groups.flatMap(([,items])=>items.map(([id])=>'/public/network/'+id+'.json')));
export function destination(value) {
  const path = value?.split('?')[0].replace(/\.html$/, '');
  if(!maps.has(path))return '/';
  const tab=new URLSearchParams(value.split('?')[1]).get('tab');
  return path+'?tab='+(['momentum','valuation','netmap','volatility-candles','volatility','perfcalendar','supply-matrix'].includes(tab)?tab:'heatmap');
}

export function publicHub(next='/', error=false, detail=false) {
  const selected=maps.get(next.split('?')[0]);
  const loginOnly=!!selected&&!detail||error;
  const slug=next.split('?')[0].split('/korea_')[1]?.replace(/_map$/,'');
  const sectorId=slug=>({semiconductor_front:'semifront',semiconductor_back:'semiback',
    kcontent_game:'gaming',kcontent_media:'kcontent',finance_bank:'banking',
    finance_securities:'securities',finance_insurance:'insurance'})[slug]||slug;
  const sector=sectorId(slug);
  const picker=groups.map(([title,items])=>`<optgroup label="${title}">${items.map(([id,name])=>
    `<option data-id="${sectorId(id)}" value="/${id.split('_')[0]}/korea_${id}_map" ${id===(slug||'auto')?'selected':''}>${name}</option>`).join('')}</optgroup>`).join('');
  const menu=groups.map(([title,items])=>`<section><h2>${title}</h2>
    ${items.map(([id,name])=>`<a href="/${id.split('_')[0]}/korea_${id}_map">${name}<span aria-hidden="true">›</span></a>`).join('')}
    </section>`).join('');
  const detailView=detail?portalView.replaceAll('섹터','종목').replace('종목 시총 합계','시가총액')
    .replaceAll('종목 수익률 히트맵',selected+' 히트맵').replace('<!-- analysis -->',analysisPanels):portalView;
  const scripts=detail?publicScripts.map(src=>'<script defer src="'+src+'"></script>').join(''):'';
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Investing Map · 한국 산업 지도</title>
${detail?'<link rel="stylesheet" href="/js/map_supply_matrix.css">':''}
<style>
*{box-sizing:border-box}body{margin:0;background:#0d1117;color:#e6edf3;font:16px/1.55 system-ui,sans-serif;word-break:keep-all}
main,header{width:min(1120px,92%);margin:auto}header,section a,.intro,form div{display:flex;align-items:center;justify-content:space-between}
header{padding:22px 0;border-bottom:1px solid #30363d}a{color:inherit;text-decoration:none}header a{font-size:21px;font-weight:750;letter-spacing:-.7px}
svg{vertical-align:middle;margin-right:10px}small,p,span{color:#a1afc1}.intro{gap:24px;padding:42px 0}
h1{font-size:clamp(27px,4vw,40px);letter-spacing:-1.5px;margin:0}p{margin:8px 0 0;font-size:15px}
form,section{background:#161b22;border:1px solid #30363d;border-radius:14px;padding:18px 22px}
form{width:380px;max-width:100%;flex:none}label{font-size:14px;font-weight:650}form div{gap:8px;margin-top:9px}
input,button{border-radius:8px;padding:11px;font:inherit}input{min-width:0;flex:1;background:#0d1117;color:white;border:1px solid #465465}
button{background:#79baff;color:#081727;border:0;font-weight:700;cursor:pointer;padding-inline:18px}button:hover{background:#acd4ff}
nav{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;padding-bottom:40px}h2{font-size:17px;color:#79baff;margin:0 0 10px}
section a{font-size:15px;border-top:1px solid #292f38;padding:10px 0}a:hover,section a:hover span{color:#79baff}
[role=alert]{color:#ff9898}span{font-size:20px;line-height:1}
@media(max-width:900px){nav{grid-template-columns:1fr 1fr}.intro{flex-direction:column;align-items:start;padding:24px 0}form{width:100%}}
@media(max-width:560px){nav{grid-template-columns:1fr}form,section{padding:16px}small{font-size:12px}}
${portalStyle}</style></head><body data-network="${detail?slug:''}" data-sector="${detail?sector:''}">
<header><a href="/"><svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true" fill="#79baff"><rect width="11" height="15" rx="2"/><rect x="14" width="12" height="26" rx="2" opacity=".65"/><rect y="18" width="11" height="8" rx="2" opacity=".4"/></svg>Investing Map</a><small>${detail?selected:'산업 지도 허브'}</small>${loginOnly?'':'<button id="show-login" type="button">로그인</button>'}</header>
<main>${loginOnly?'':'<dialog id="auth"><button id="close-login" type="button" aria-label="닫기">×</button>'}<div class="intro"><div><h1>한국 상장기업 산업 지도</h1><p>산업별로 기업과 공급망의 연결을 살펴보세요.<br>공개 차트는 종가 기준입니다. 장중 시세와 투자자 수급는 로그인 후 볼 수 있습니다.</p></div>
<form id="login" method="post" action="/login">
<label for="password">${selected ? selected+' 지도' : '전체 허브'} 로그인</label>
<input type="hidden" name="next" value="${next}">
<div><input id="password" name="password" type="password" placeholder="비밀번호" autocomplete="current-password" required maxlength="256" ${loginOnly?'autofocus':''}><button>로그인</button></div>
${error?'<p role="alert">비밀번호를 다시 확인해 주세요.</p>':''}</form></div>
${loginOnly?'':'</dialog>'+scripts+detailView.replace('<!-- picker -->',picker)}
<nav hidden id="maps" aria-label="산업별 지도">${menu}</nav></main></body></html>`;
}
