export const portalStyle = `
#portal{margin-bottom:32px;min-width:0}
#portal .bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px}
#portal .bar p{margin:0;font-size:14px}
#portal section{margin-bottom:16px;min-width:0}
#portal h2{margin:0;font-size:19px;color:#eef4ff}
#portal button,#portal select,#portal input{font-size:14px;padding:7px 10px;background:#212b38;color:#e6edf3;border:1px solid #364455;border-radius:7px}
#portal button[aria-pressed=true]{background:#83c4ff;color:#071627;font-weight:700}
#portal .controls{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
#portal .scroll{overflow:auto;max-height:460px;scrollbar-color:#465465 #161b22}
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
#portal .legend{display:flex;flex-wrap:wrap;gap:16px;font-size:13px}
#portal [hidden]{display:none}
@media(max-width:560px){#portal section{padding:12px}#portal td,#portal th{padding:6px}#portal .plot{height:280px}}
`;
export const portalView = `
<div id="portal">
<div class="bar"><p id="asof" role="status">공공데이터 종가를 불러오는 중입니다.</p>
<div id="weights" class="controls" hidden></div></div>
<div id="panels" hidden>
<section><div class="bar"><h2>섹터 퍼포먼스</h2><small>기간을 눌러 정렬 · 섹터를 눌러 추이 보기</small></div>
<div class="scroll" id="pulse"></div></section>
<section id="history"><div class="bar"><h2>섹터 변동 추이</h2><select id="industry" aria-label="비교 섹터"></select>
<div class="controls" id="period"></div></div>
<div class="legend" id="legend"></div><canvas class="plot" id="trend" aria-label="시작일 100 기준 섹터와 코스피·코스닥 비교"></canvas><output id="trend-info"></output></section>
<section><div class="bar"><h2>섹터 수익률 순위</h2><div class="controls" id="rank-period"></div></div>
<div class="scroll" id="rank"></div></section>
<section><div class="bar"><h2>시가총액 × 5일 변동폭</h2><input type="search" id="find" placeholder="종목명 또는 코드" aria-label="산점도 종목 검색"></div>
<div class="controls" id="highlight"></div><canvas class="plot" id="scatter" aria-label="가로축 5일 고저 변동폭, 세로축 시가총액 로그 눈금"></canvas>
<output id="point-info"></output><small id="coverage"></small><br><small>최근 5거래일 고저 차이 ÷ 기준 종가 · 시가총액은 로그 눈금 · 수급 정보는 로그인 후 제공</small></section>
</div>
<footer>출처 · 금융위원회 <a href="https://www.data.go.kr/data/15094808/openapi.do">주식시세정보</a> 및 <a href="https://www.data.go.kr/data/15094807/openapi.do">지수시세정보</a> (한국거래소 제공) · <a href="https://www.kogl.or.kr/info/licenseType1.do">공공누리 제1유형</a> · 제3자 권리 포함 자료의 저작권 표시 및 동일조건 변경허락을 따릅니다.<br>
Investing Map이 산업별로 분류하고 전일 기준가로 가격 변동을 보정해 집계한 통계입니다. 다음 영업일 오후 1시 이후 갱신되며 장중 시세와 다를 수 있습니다.</footer>
</div><script defer src="/js/public_portal.js"></script>`;
