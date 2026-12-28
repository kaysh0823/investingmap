export const analysisPanels = `
<section id="tab-momentum" class="analysis"><div class="momentum-wrap">
<h2>모멘텀 매트릭스</h2><div id="momentum-root" role="img" aria-label="RS와 주가 위치"></div>
<div id="momentum-legend"></div></div></section>
<section id="tab-valuation" class="analysis"><div class="valuation-wrap">
<h2>밸류에이션 비교</h2><p>공개 종가 기준 시가총액 · PER, PBR, PEG, 배당수익률은 로그인 후 제공</p>
<div id="valuation-root" role="img" aria-label="밸류체인별 시가총액"></div><div id="valuation-legend"></div></div></section>
<section id="tab-netmap" class="analysis"><h2>네트워크맵</h2>
<div class="netmap-shell"><details class="netmap-panel-fold" open><summary class="netmap-panel-summary">필터·범례</summary>
<aside id="netmap-panel" class="netmap-panel"></aside></details>
<div class="netmap-stage"><div id="netmap-root" role="img" aria-label="기업 관계망"></div>
<aside id="netmap-side" hidden></aside><div class="netmap-stage-actions"></div></div></div></section>
<section id="tab-volatility-candles" class="analysis"><div id="mm-volatility" aria-label="변동성 캔들"></div></section>
<section id="tab-volatility" class="analysis"><div class="volatility-wrap"><h2>변동성 분포</h2>
<p class="volatility-meta" id="volatility-hint">5일 변동폭 · 공개 종가 기준</p><div id="volatility-root"></div><div id="volatility-legend"></div></div></section>
<section id="tab-perfcalendar" class="analysis"><div class="perfcalendar-wrap">
<p class="perfcalendar-meta" id="perfcalendar-hint">전년 말 종가 = 100 · 신규 상장 종목은 첫 거래일 기준</p>
<div id="perfcalendar-root"></div><div id="perfcalendar-legend"></div></div></section>
<section id="tab-supply-matrix" class="analysis"><div class="bar"><h2>거래대금 매트릭스</h2>
<button id="flow-login" type="button">외국인·기관 순매수 보기 · 로그인</button></div>
<p>전체 거래대금과 주가 수익률을 비교합니다. 투자자별 순매수는 로그인 후 확인할 수 있습니다.</p>
<div class="supply-wrap" id="supply-matrix-root"></div></section>`;

export const portalStyle = `
#industry-picker{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:9px 12px;border:1px solid #35485c;background:#132336;border-radius:10px}
#industry-picker label{font-size:14px;font-weight:700;color:#a6d6ff}
#portal #industry-choice{max-width:100%;min-width:0;color:white;background:#19324d;border-color:#486889}
#shortcuts{flex:1 1 680px;display:flex;flex-wrap:wrap;gap:5px}
#shortcuts a{flex:1 auto;text-align:center;color:#d9eaff;text-decoration:none;font-size:13px;padding:7px 5px;border-radius:6px;background:#243d58}
#shortcuts a:hover,#shortcuts a:focus{background:#385e85}
#shortcuts:empty{display:none}
#portal #flow-login{color:#93d0ff}
#portal #supply-matrix-root{padding:4px 0}
@media(max-width:720px){#shortcuts{display:grid;grid-template-columns:repeat(3,1fr)}#shortcuts a{font-size:12px;padding:5px 1px}#industry-picker{gap:5px;padding:6px}#portal #industry-choice{flex:1}#portal #views button{font-size:12px}}
#portal #panels>.analysis{overflow:auto;display:block}
.analysis h2{margin-bottom:10px}
.analysis p{font-size:13px;color:#acbed2}
#volatility-root,#momentum-root{height:clamp(420px,58vh,780px);min-width:0}
#valuation-root{overflow:auto}
#netmap-root{height:100%}

@media(max-width:919px){body:not([data-sector=""]) #portal #views{grid-template-columns:repeat(3,1fr)}}
#portal{margin-bottom:32px;min-width:0}
#portal .bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px}
#portal .bar p{margin:0;font-size:14px}
#portal section{margin-bottom:16px;min-width:0}
#portal h2{margin:0;font-size:19px;color:#eef4ff}
#portal button,#portal select,#portal input{font-size:14px;padding:7px 10px;background:#212b38;color:#e6edf3;border:1px solid #364455;border-radius:7px}
#portal button[aria-pressed=true]{background:#83c4ff;color:#071627;font-weight:700}
#portal .controls{display:flex;flex-wrap:wrap;gap:6px;align-items:center}

#portal table{border-spacing:3px;width:100%;white-space:nowrap;font-variant-numeric:tabular-nums;font-size:13px;text-align:right}
#portal td,#portal th{padding:7px 10px;border-radius:4px}
#portal th{position:sticky;top:0;background:#161b22;color:#abbcd0;z-index:1}
#portal th:first-child,#portal td:first-child{position:sticky;left:0;background:#161b22;text-align:left;color:#e6edf3}
#portal thead th:first-child{z-index:2}
#portal .sort{font:inherit;border:none;padding:3px 6px}
#portal .rank td{text-align:center;font-size:12px}
#portal .rank td:first-child{width:35px}
#portal .plot{display:block;width:100%;height:330px;touch-action:pan-y}
#portal output{display:block;font-size:14px;min-height:25px;color:#cdddf0;margin:5px 0}
#portal footer{font-size:13px;color:#a1afc1;line-height:1.85}
#portal a{color:#89c5ff;text-decoration:underline}
#portal input{max-width:100%;width:175px}
#trend-body{display:grid;grid-template-rows:minmax(0,1fr);grid-template-columns:minmax(0,1fr) 238px;flex:1;min-height:0;gap:10px}
#portal #trend{height:100%;min-width:0}
#trend-side{display:flex;flex-direction:column;min-height:0;gap:4px}
#trend-date{font-size:12px;color:#bacadd;text-align:center}
#portal #legend{display:grid;align-content:start;gap:2px;flex:1;min-height:0}
#portal #legend button{display:flex;align-items:center;gap:4px;font-variant-numeric:tabular-nums}
#portal #legend button span{font:inherit;text-overflow:ellipsis;overflow:hidden}
#portal #legend button b{margin-left:auto;flex:none;min-width:7.5ch;padding:0 4px;border-radius:3px;text-align:right;justify-self:start}
#portal #legend button i{font:inherit;color:#afbed0;min-width:16px}
#portal #legend button:before{flex:none}
@media(max-width:620px){
#trend-body{grid-template-columns:minmax(0,1fr) 122px;gap:2px}
#portal #legend button{display:grid;grid-template-columns:16px minmax(0,1fr);gap:0;padding:1px 2px;font-size:11px;border-left:3px solid var(--ink)}
#portal #legend button:before{display:none}
#portal #legend button i{grid-row:span 2}
#portal #legend button b{margin:0}
#trend-date{font-size:11px}
}
#portal #legend button{height:var(--row);line-height:1.15}
@media(min-width:621px){#portal #legend button{font-size:12px;padding:0 5px}}
#portal #trend-tools button{font-size:12px;padding:2px 5px;height:24px}
#portal #legend button{text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#portal #legend button:before{content:"";width:8px;height:8px;border-radius:50%;background:var(--ink);margin-right:5px}
#portal #legend button[aria-pressed=true]{background:color-mix(in srgb,var(--ink) 18%,#161b22);border-color:var(--ink);color:var(--ink)}
#trend-tools{display:flex;align-items:center;gap:6px;font-size:12px}
#trend-tools small{margin-right:auto}
#trend-tools button:disabled{opacity:.55}
#trend-tools span{font-size:12px}
@media(max-width:420px),(max-height:480px){#trend-tools small{display:none}#trend-tools{justify-content:space-between}#portal #trend-info{font-size:11px}}
@media(max-height:400px){#portal #history{gap:2px}#portal #trend-info{min-height:16px}#history h2{display:none}}
#portal [hidden]{display:none}
@media(max-width:560px){#portal section{padding:12px}#portal td,#portal th{padding:6px}#portal .plot{height:280px}}

[hidden]{display:none!important}
body{height:100vh;height:100dvh;display:flex;flex-direction:column;line-height:1.35}
main,header{width:min(1320px,96%);margin:0 auto}
header{padding:10px 0;gap:12px}header small{margin-right:auto}
header button{padding:6px 16px;font-size:14px}
main,#portal,#panels,#panels>section{display:flex;flex:1;min-height:0;flex-direction:column}
dialog{color:inherit;background:#161b22;border:1px solid #465465;border-radius:16px;padding:26px;max-width:96vw}
dialog::backdrop{background:#040910bd}
#close-login{position:absolute;top:4px;right:4px;background:none;color:white;padding:0 9px;font-size:23px}
.intro{flex-direction:column;margin:auto;gap:12px;padding:12px 0;align-items:stretch}
.intro h1{font-size:22px}.intro p{font-size:13px}
form{width:100%}
#portal{margin:0;gap:8px;padding:8px 0}
#portal .bar{margin:0;gap:6px}
#portal section{margin:0;padding:12px;gap:7px}
#portal #views{display:grid;grid-template-columns:repeat(6,1fr)}
#portal #views button{font-weight:650}
#sector-map{position:relative;flex:1;min-height:270px;background:#0d1117;border-radius:8px;overflow:hidden}
#portal #sector-map button{position:absolute;display:flex;align-items:center;justify-content:center;flex-direction:column;
  padding:0;border:1px solid #0d1117;border-radius:4px;overflow:hidden;color:#fff;line-height:1.25;font-variant-numeric:tabular-nums}
#portal #sector-map button:is(:hover,:focus-visible,[aria-pressed=true]){outline:2px solid #fff;outline-offset:-3px;z-index:1}
#sector-map b,#sector-map strong{display:block;max-width:96%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#sector-map strong{font-weight:500;font-size:.92em}
#portal #map-info{font-size:13px;color:#dce9f8;min-height:1.5em}
#portal .map-key{display:flex;justify-content:space-between;width:min(420px,100%);font-size:11px;color:#a1afc1;font-variant-numeric:tabular-nums;padding-top:14px;position:relative}
.map-key::before{content:"";position:absolute;inset:0 0 auto;height:10px;border-radius:4px;background:linear-gradient(90deg,#c62828 0%,#e53935 16.6%,#8e3a3a 33.3%,#2a2e38 50%,#2e7d32 66.6%,#43a047 83.3%,#00c853 100%)}
.map-key i{font-style:normal}

#portal .sheet,#links{flex:1;min-height:0}
#portal table{border-spacing:2px;font-size:13px;table-layout:fixed}
#portal table td,#portal table th{padding:0 4px;height:26px;text-align:center}
#portal .pulse th:first-child{width:146px}
#portal .rank th:first-child{width:38px}
#portal .rank td{white-space:normal;word-break:keep-all;font-size:12px;height:38px}
#portal .sort{padding:2px 3px;font-size:inherit}
#portal .pager{display:flex;justify-content:center;align-items:center;gap:12px;min-height:30px}
#portal .pager div{display:flex;align-items:center;gap:8px;font-size:13px}
#portal .pager button{padding:3px 10px}
#portal .pager button:disabled{opacity:.4;cursor:default}
#portal .plot{height:0;min-height:0;flex:1;touch-action:none}
#portal footer{text-align:center;line-height:1.35;font-size:12px}
#links{display:grid;gap:6px;align-content:start}
#links a{background:#212b38;border-radius:6px;border:0;padding:0 10px;height:38px;font-size:14px;text-decoration:none;color:#e6edf3}
#links a:hover{background:#304362}
#portal button:hover{border-color:#79baff}
#portal output{margin:0;min-height:38px}
#portal #coverage+br{display:none}
@media(max-width:680px),(max-height:530px){
header{padding:5px 0}header a{font-size:17px}header small,#pulse-help{display:none}
#portal{gap:5px;padding:5px 0}#portal section{padding:7px;gap:4px}
#portal #views{gap:3px;grid-template-columns:repeat(3,1fr)}#portal #views button{padding:7px 0}
#portal button,#portal select,#portal input,#portal .bar p,#portal small,#portal .legend,#portal output{font-size:12px}
#portal button,#portal select,#portal input{padding:4px 6px}
#portal h2{font-size:15px}#portal .controls{gap:3px}#portal footer{font-size:10px}
#portal .pulse th:first-child{width:116px}#portal table{font-size:12px}
#portal .pager{gap:8px}#portal .pager div{gap:4px;font-size:12px}
#portal .pager button{padding:4px 8px}
#portal .rank th:first-child{width:30px}
#portal .rank td{font-size:11px;line-height:1.35}
#portal .sort{font-size:11px;padding:1px 0}
#portal output{min-height:34px}
#portal .legend{gap:8px}
}
@media(max-height:480px){
header{position:absolute;top:2px;right:2%;width:auto;padding:0;border:0}header a{display:none}
#portal>.bar{padding-right:85px}
#portal #views button{padding:3px 0}
#portal section{padding:4px 7px}#portal .bar small,#portal #coverage+br+small{display:none}
#portal footer{font-size:10px}
.intro p{display:none}
}
`;
export const portalView = `
<div id="portal">
<div id="industry-picker"><label for="industry-choice">산업별 분석</label>
<select id="industry-choice"><!-- picker --></select><div id="shortcuts"></div></div>
<div class="bar"><p id="asof" role="status">공공데이터 종가를 불러오는 중입니다.</p>
<div id="weights" class="controls" hidden></div></div>
<div class="controls" id="views" aria-label="허브 메뉴"></div>
<div id="panels" hidden>
<section aria-label="섹터 수익률 히트맵">
<div class="bar"><h2>섹터 수익률 히트맵</h2><div class="controls" id="map-period" role="group" aria-label="히트맵 기간"></div></div>
<div class="bar"><small>면적 · 섹터 시총 합계　색상 · 기간 수익률</small><div class="map-key" role="img" aria-label="하락은 빨강, 보합은 회색, 상승은 초록. 범위 ±15%"><i>−15%</i><i>−10%</i><i>−5%</i><i>0%</i><i>+5%</i><i>+10%</i><i>+15%</i></div></div>
<div id="sector-map"></div><output id="map-info" aria-live="polite"></output>
</section>
<section><div class="bar"><h2>섹터 퍼포먼스</h2><small>기간별 정렬 · 섹터 선택 시 추이 보기</small></div>
<div class="sheet" id="pulse"></div><div class="pager" id="pulse-page"></div></section>
<section id="history"><div class="bar"><h2>섹터 수익률 추이</h2>
<div class="controls" id="period"></div></div>
<div id="trend-tools"><small>기간 시작일 0% · 섹터 복수 선택</small><span id="legend-nav"><button id="prev-sector" aria-label="이전 섹터">‹</button> <span id="legend-count"></span> <button id="next-sector" aria-label="다음 섹터">›</button></span><button id="clear-sector">선택 해제</button></div>
<div id="trend-body"><canvas class="plot" id="trend" aria-label="시작일 대비 섹터와 코스피·코스닥 수익률"></canvas>
<aside id="trend-side"><strong id="trend-date"></strong><div id="legend" role="group" aria-label="종가 기준 수익률 순위 및 섹터 선택"></div></aside></div><output id="trend-info"></output></section>
<section><div class="bar"><h2>섹터 수익률 순위</h2><div class="controls" id="rank-period"></div></div>
<div class="sheet" id="rank"></div><div class="pager" id="rank-page"></div></section>
<section><div class="bar"><h2>시가총액 × 5일 변동폭</h2><input type="search" id="find" placeholder="종목명 또는 코드" aria-label="산점도 종목 검색"></div>
<div class="controls" id="highlight"></div><canvas class="plot" id="scatter" aria-label="가로축 5일 고저 변동폭, 세로축 시가총액 로그 눈금"></canvas>
<output id="point-info"></output><small id="coverage"></small><br><small>최근 5거래일 고저 차이 ÷ 기준 종가 · 시가총액은 로그 눈금 · 수급 정보는 로그인 후 제공</small></section>
<section id="directory"><div class="bar"><h2>산업별 지도</h2><small>공개 종가 기준 · 실시간 시세와 수급은 로그인 후 제공</small></div><div id="links"></div><div class="pager" id="links-page"></div></section>
<!-- analysis -->
</div>
<footer>출처 · 금융위원회 <a href="https://www.data.go.kr/data/15094808/openapi.do">주식시세정보</a> 및 <a href="https://www.data.go.kr/data/15094807/openapi.do">지수시세정보</a> (한국거래소 제공) · <a href="https://www.kogl.or.kr/info/licenseType1.do">공공누리 제1유형</a> · 저작권 표시·동일조건 변경허락 · Investing Map 가공</footer>
</div><script defer src="/js/public_portal.js"></script>`;
