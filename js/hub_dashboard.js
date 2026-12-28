/**
 * Hub dashboard: sector pulse (mcap-weighted return), top-10 52-week range, card stats.
 */
(function (global) {
  'use strict';

  var SECTOR_ORDER = ['bigchip', 'semifront', 'semiback', 'elec', 'software', 'telecom', 'robot', 'auto', 'battery', 'renewable', 'nuclear', 'powergrid', 'chemical', 'metal', 'construction', 'ship', 'defense', 'shipping', 'travel', 'kconsume', 'gaming', 'kcontent', 'cosmetics', 'medtech', 'bio', 'banking', 'securities', 'insurance', 'holdings'];
  var PULSE_HORIZONS = [
    { retKey: 'return1dPct', labelKey: 'pulseRow1d' },
    { retKey: 'return5dPct', labelKey: 'pulseRow5d' },
    { retKey: 'return20dPct', labelKey: 'pulseRow20d' },
    { retKey: 'return50dPct', labelKey: 'pulseRow50d' },
    { retKey: 'return120dPct', labelKey: 'pulseRow120d' },
    { retKey: 'return200dPct', labelKey: 'pulseRow200d' },
  ];
  var pulseHorizonKey = 'return1dPct';
  var sectorWeighting = global.InvestingMapSectorWeighting ? global.InvestingMapSectorWeighting.get() : 'cap';
  var weightingGeneration = 0;
  var PULSE_HORIZON_KEY = 'im-hub-pulse-horizon-v4';
  var HUB_API_TIMEOUT_MS = 90000;
  var HUB_API_RETRIES = 2;
  var HUB_API_RETRY_DELAY_MS = 2500;
  var SWR_KEY = 'im-hub-dashboard-v19';
  var SWR_TTL_MS = 30 * 60 * 1000;
  var hubData = null;
  var dashboardData = { sectors: {}, rsTop10: [], mcapTop10: [], gainers1dTop10: [], turnoverTop10: [], turnover5dTop10: [], gainers5dTop10: [], regularSession: null, asOf: null };
  var sectorsLoadingHorizon = null;
  var sectorsBootstrapping = false;
  var rsTop10Loading = false;
  var moversLoading = false;
  var sectorsFailed = false;
  var rsTop10Failed = false;
  var moversFailed = false;
  // Anti-flash gates: numbers stay hidden (skeleton) until a fresh API response
  // arrived, or the cached data is provably the same data version (same KST
  // anchor trading day, market closed).
  var sectorsReady = false;
  // True after /api/hub_sectors has been attempted at least once (success or
  // fallback). Live Naver overlay must not run before this, or it can paint
  // client-computed 1D ahead of the authoritative merge and cause a flicker.
  var sectorsAuthFetched = false;
  // horizon param → { sectorId: [{t,v}, ...] }
  var trendByHorizon = {};
  var trendMetaByHorizon = {};
  var trendsLoadingHorizon = null;
  var trendFetchInFlight = {};
  var indexTrendsByHorizon = {};
  var indexFetchInFlight = {};
  var rsTop10Ready = false;
  var moversReady = false;
  var swrHold = null;
  var fxRate = typeof document!=='undefined' && document.body?.dataset?.publicPrices ? null : 1400;
  var hubSectorReturnsMeta = { mcapRecentDd: null, effectiveAnchorDd: null };
  var hubSectorPollTimer = null;

  /** Value-chain / keyword chips shown below representative stocks on hub cards. */
  var HUB_CARD_TAGS = {
    ko: {
      bigchip: ['삼성전자', 'SK하이닉스', 'HBM', '메모리'],
      semifront: ['설계', '파운드리', '장비', '소재', '공정 부품'],
      semiback: ['패키징', '기판', '테스트', '인터페이스'],
      battery: ['셀', '소재', '장비', '부품', 'ESS'],
      renewable: ['태양광', '풍력', '수소', '운영'],
      nuclear: ['원자로', 'SMR', '기자재', '정비'],
      powergrid: ['변압기', '개폐기', '송배전', '케이블', '발전설비', '원자력'],
      ship: ['조선소', '엔진', '기자재', '해양플랜트'],
      shipping: ['해운', '항만', '물류'],
      defense: ['방산/우주', '군용 항공', '미사일·C4ISR', '육상무기', '해군·함정', '우주·위성', '민항'],
      kconsume: ['라면·식품', '여행·항공', '패션', '쇼핑·유통'],
      cosmetics: ['브랜드', 'ODM', '미용기기', '유통·채널'],
      gaming: ['게임 개발·퍼블리싱'],
      kcontent: ['음악·공연', '영상·방송', '광고·마케팅', '교육서비스'],
      bio: ['신약', 'CDMO', '바이오시밀러', '의료기기', '진단'],
      robot: ['FA', 'AMR', '협동로봇', '센싱', '모션제어', '피지컬AI'],
      auto: ['완성차', '부품', '타이어', '전장'],
      medtech: ['진단', '임플란트', '의료장비', '헬스케어'],
      banking: ['은행', '카드', '결제', '기타 금융'],
      securities: ['증권', '운용', 'PE·VC'],
      insurance: ['생명보험', '손해보험', '재보험', '보험중개'],
      construction: ['종합건설', '주택', '디벨로퍼', '건설기계'],
      software: ['플랫폼·AI', 'SI·클라우드', '기업SW·SaaS', '보안'],
      holdings: ['복합사업', 'IT·전자', '에너지·화학', '소재·산업재', '소비·유통', '건설·부동산', '운송·물류', '헬스케어', '금융'],
      telecom: ['통신서비스', '무선장비', '광통신', '위성통신'],
      elec: ['가전', '디스플레이', '카메라·모듈', '전자부품', '전선'],
      metal: ['철강', '비철', '트레이딩'],
      machinery: ['건설기계', '산업설비', '승강기'],
    },
    en: {
      bigchip: ['Samsung Electronics', 'SK hynix', 'HBM', 'Memory'],
      semifront: ['Design', 'Foundry', 'Equipment', 'Materials', 'Process parts'],
      semiback: ['Packaging', 'Substrates', 'Testing', 'Interfaces'],
      battery: ['Cells', 'Materials', 'Equipment', 'Parts', 'ESS'],
      renewable: ['Solar', 'Wind', 'Hydrogen', 'Operators'],
      nuclear: ['Reactors', 'SMR', 'Components', 'O&M'],
      powergrid: ['Transformers', 'Switchgear', 'T&D', 'Cables', 'Generation', 'Nuclear'],
      ship: ['Yards', 'Engines', 'Marine equipment', 'Offshore'],
      shipping: ['Shipping', 'Ports', 'Logistics'],
      defense: ['Defense & Space', 'Military aviation', 'Missiles & C4ISR', 'Land systems', 'Naval', 'Space & satellites', 'Civil aviation'],
      kconsume: ['Food', 'Travel', 'Fashion', 'Retail'],
      cosmetics: ['Brands', 'ODM', 'Aesthetic', 'Channels'],
      gaming: ['Game development & publishing'],
      kcontent: ['Music & live events', 'Film & broadcasting', 'Advertising', 'Education'],
      bio: ['Novel drugs', 'CDMO', 'Biosimilars', 'Devices', 'Diagnostics'],
      robot: ['FA', 'AMR', 'Cobots', 'Sensing', 'Motion control', 'Physical AI'],
      auto: ['OEMs', 'Parts', 'Tires', 'Electronics'],
      medtech: ['Diagnostics', 'Implants', 'Equipment', 'Healthcare'],
      banking: ['Banks', 'Cards', 'Payments', 'Other finance'],
      securities: ['Brokerages', 'Asset management', 'PE & VC'],
      insurance: ['Life', 'Non-life', 'Reinsurance', 'Brokerage'],
      construction: ['Contractors', 'Housing', 'Developers', 'Equipment'],
      software: ['Platforms & AI', 'IT services & cloud', 'Enterprise SW', 'Security'],
      holdings: ['Diversified', 'IT & electronics', 'Energy & chemicals', 'Materials & industrials', 'Consumer & retail', 'Construction & real estate', 'Transport & logistics', 'Healthcare', 'Financial holdings'],
      telecom: ['Services', 'Wireless', 'Optical', 'Satellite'],
      elec: ['Appliances', 'Display', 'Modules', 'Components', 'Cables'],
      metal: ['Steel', 'Nonferrous', 'Trading'],
      machinery: ['Construction machinery', 'Industrial equipment', 'Elevators'],
    },
  };

  var I18N = {
    ko: {
      pulseTitle: '섹터 퍼포먼스',
      pulseSub: '시총 합산 수익률 (최근 종가 시총 ÷ 과거 시총) — 1D·5D·20D·50D·120D·200D',
      pulseRow1d: '1D',
      pulseRow5d: '5D',
      pulseRow20d: '20D',
      pulseRow50d: '50D',
      pulseRow120d: '120D',
      pulseRow200d: '200D',
      pulseColSector: '섹터',
      pulseColReturn: '수익률',
      pulseMcapLabel: '시가총액 합산(비중)',
      pulseColCount: '종목 수',
      pulseLoading: '로딩중…',
      pulseStatusLoading: '계산 중…',
      pulseTrendAccumulating: '장중 데이터 누적 중',
      pulseTrendSynthesized: '현재가',
      rsTopTitle: 'RS Top 20',
      rsTopSub: 'KRX 전종목 · 20·50·120일 수익률 백분위 평균',
      mcapTopTitle: '시총 Top 20',
      mcapTopSub: '허브 수록 종목 · KRX 시가총액 기준',
      turnoverTopTitle: '당일 거래대금 Top 20',
      turnoverTopSub: '허브 수록 종목 · 당일 거래대금 기준',
      turnover5dTopTitle: '5일 거래대금 Top 20',
      turnover5dTopSub: '허브 수록 종목 · 최근 5거래일 누적 거래대금',
      gain1dTopTitle: '당일 상승률 Top 20',
      gain1dTopSub: '허브 수록 종목 · 당일 등락률 기준',
      gain5dTopTitle: '5일 상승률 Top 20',
      gain5dTopSub: '허브 수록 종목 · 5거래일 수익률 기준',
      topViewAll: '지도에서 더 보기',
      loading: '시세 불러오는 중…',
      quotesFailed: '시세를 불러오지 못했습니다.',
      noData: '—',
      companies: '개 상장사',
      keyPlayers: '대표 종목',
      sessionLive: '10분 지연',
      sessionClosed: '장마감',
      rankNew: 'NEW',
      rankFlat: '-',
    },
    en: {
      pulseTitle: 'Sector performance',
      pulseSub: 'Market-cap-weighted return (recent ÷ past cap) — 1D, 5D, 20D, 50D, 120D, 200D',
      pulseRow1d: '1D',
      pulseRow5d: '5D',
      pulseRow20d: '20D',
      pulseRow50d: '50D',
      pulseRow120d: '120D',
      pulseRow200d: '200D',
      pulseColSector: 'Sector',
      pulseColReturn: 'Return',
      pulseMcapLabel: 'Total market cap (weight)',
      pulseColCount: 'Companies',
      pulseLoading: 'Loading…',
      pulseStatusLoading: 'Calculating…',
      pulseTrendAccumulating: 'Building intraday series',
      pulseTrendSynthesized: 'Live',
      rsTopTitle: 'RS Top 20',
      rsTopSub: 'Full KRX · avg of 20/50/120-day return percentiles',
      mcapTopTitle: 'Market cap Top 20',
      mcapTopSub: 'Hub-listed names · by KRX market cap',
      turnoverTopTitle: 'Turnover Top 20',
      turnoverTopSub: 'Hub-listed names · by session trading value',
      turnover5dTopTitle: 'Turnover Top 20 (5d)',
      turnover5dTopSub: 'Hub-listed · 5-session cumulative trading value',
      gain1dTopTitle: '1-day gainers Top 20',
      gain1dTopSub: 'Hub-listed names · by daily % change',
      gain5dTopTitle: '5-day gainers Top 20',
      gain5dTopSub: 'Hub-listed names · by 5-trading-day return',
      topViewAll: 'Browse maps',
      loading: 'Loading quotes…',
      quotesFailed: 'Could not load quotes.',
      noData: '—',
      companies: ' companies',
      keyPlayers: 'Key companies',
      sessionLive: '~10m delayed',
      sessionClosed: 'Closed',
      rankNew: 'NEW',
      rankFlat: '-',
    },
  };

  function pageLang(lang) {
    if (lang === 'en' || lang === 'ko') return lang;
    var l = document.documentElement.getAttribute('lang');
    return l === 'en' ? 'en' : 'ko';
  }

  function t(lang) {
    return I18N[lang] || I18N.ko;
  }

  function hubTop10CompanyHref(row, lang) {
    var mapPath = row.mapPath || 'index.html';
    if (global.InvestingMapTabState && InvestingMapTabState.buildMapTableTickerUrl) {
      return InvestingMapTabState.buildMapTableTickerUrl(mapPath, row.ticker, lang);
    }
    try {
      var u = new URL(mapPath, window.location.href);
      u.searchParams.set('lang', lang);
      u.searchParams.set('tab', 'table');
      if (row.ticker) u.searchParams.set('ticker', String(row.ticker).trim());
      return u.pathname + u.search + u.hash;
    } catch (e) {
      return mapPath + '?lang=' + encodeURIComponent(lang) + '&tab=table&ticker=' + encodeURIComponent(row.ticker || '');
    }
  }

  function injectStyles() {
    if (document.getElementById('im-hub-dashboard-css-v17')) return;
    var oldCss = document.getElementById('im-hub-dashboard-css-v16')
      || document.getElementById('im-hub-dashboard-css-v15')
      || document.getElementById('im-hub-dashboard-css-v14')
      || document.getElementById('im-hub-dashboard-css-v13')
      || document.getElementById('im-hub-dashboard-css-v12')
      || document.getElementById('im-hub-dashboard-css-v11')
      || document.getElementById('im-hub-dashboard-css-v10')
      || document.getElementById('im-hub-dashboard-css-v9')
      || document.getElementById('im-hub-dashboard-css-v8')
      || document.getElementById('im-hub-dashboard-css-v7');
    if (oldCss) oldCss.remove();
    var css =
      '.hub-sector-pulse{margin-bottom:22px}' +
      '.hub-pulse-head{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:8px 16px;margin-bottom:12px}' +
      '.hub-pulse-head h2{font-size:16px;font-weight:700;color:var(--text)}' +
      '.hub-pulse-head p{font-size:12px;color:var(--text-muted);margin:0}' +
      '.hub-pulse-head-status{display:flex;flex-wrap:wrap;gap:6px;align-items:center}' +
      '.hub-pulse-session{font-size:11px;font-weight:600;color:var(--accent);padding:4px 10px;border-radius:12px;background:color-mix(in srgb,var(--accent) 12%,var(--surface2));border:1px solid color-mix(in srgb,var(--accent) 30%,var(--border))}' +
      '.hub-pulse-loading-badge{font-size:11px;font-weight:600;color:var(--text-muted);padding:4px 10px;border-radius:12px;background:var(--surface2);border:1px solid var(--border);animation:hub-pulse-blink 1.2s ease-in-out infinite}' +
      '@keyframes hub-pulse-blink{0%,100%{opacity:1}50%{opacity:.45}}' +
      '.hub-pulse-toolbar{margin-bottom:10px}' +
      '.hub-pulse-tabs{display:flex;flex-wrap:wrap;gap:6px}' +
      '.hub-pulse-tab{font-size:12px;font-weight:600;padding:6px 14px;border-radius:20px;border:1px solid var(--border);background:var(--surface2);color:var(--text-muted);cursor:pointer;font-family:inherit;line-height:1.2;transition:border-color .15s,background .15s,color .15s}' +
      '.hub-pulse-tab:hover:not(.is-active){border-color:color-mix(in srgb,var(--text-muted) 50%,var(--border));color:var(--text)}' +
      '.hub-pulse-tab.is-active{background:color-mix(in srgb,var(--accent) 14%,var(--surface2));border-color:var(--accent);color:var(--accent)}' +
      '.hub-pulse-cards{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}' +
      '.hub-pulse-card{display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;padding:14px 10px 12px;background:var(--surface);border:1px solid var(--border);border-radius:12px;text-decoration:none;color:inherit;min-width:0;transition:border-color .15s,box-shadow .15s}' +
      '.hub-pulse-card:hover{border-color:var(--accent);box-shadow:0 4px 16px rgba(0,0,0,.12)}' +
      '.hub-pulse-card-index-kospi,.hub-pulse-card-index-kospi:hover{border:2px solid #f85149;box-shadow:0 0 0 1px rgba(248,81,73,.22),0 4px 16px rgba(248,81,73,.18)}' +
      '.hub-pulse-card-index-kosdaq,.hub-pulse-card-index-kosdaq:hover{border:2px solid #58a6ff;box-shadow:0 0 0 1px rgba(88,166,255,.22),0 4px 16px rgba(88,166,255,.18)}' +
      '.hub-pulse-card-sector{display:flex;flex-direction:column;align-items:center;gap:4px;font-size:11px;font-weight:700;color:var(--text-muted);letter-spacing:.02em;line-height:1.2;word-break:keep-all}' +
      '.hub-pulse-card-sector .hub-pulse-icon{font-size:20px;line-height:1}' +
      '.hub-pulse-card-ret{font-size:18px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.1}' +
      '.hub-pulse-card-ret.is-up{color:#3fb950}' +
      '.hub-pulse-card-ret.is-down{color:#f85149}' +
      '.hub-pulse-card-ret.is-flat{color:var(--text-muted)}' +
      '.hub-pulse-card-ret.is-loading{font-size:12px;font-weight:600;color:var(--text-muted)}' +
      '.hub-pulse-spark{display:block;width:100%;max-width:72px;height:24px;margin:0 auto}' +
      '.hub-pulse-spark-wrap{display:flex;flex-direction:column;align-items:center;gap:2px;min-height:28px}' +
      '.hub-pulse-spark-hint{font-size:8px;line-height:1.2;color:var(--text-muted);text-align:center;max-width:76px}' +
      '.hub-pulse-spark-badge{font-size:8px;font-weight:700;letter-spacing:.02em;color:var(--accent,#58a6ff);line-height:1.2}' +
      '.hub-pulse-mcap-label{font-size:9px;font-weight:600;color:var(--text-muted);letter-spacing:.02em;line-height:1.2}' +
      '.hub-pulse-mcap-val{font-size:11px;font-weight:600;color:var(--text);line-height:1.35;word-break:keep-all}' +
      '.hub-pulse-count{font-size:10px;color:var(--text-muted)}' +
      /* Desktop: Top20 6-col row above industry cards. Mobile order swap in @media. */ +
      '.hub-dashboard-row{display:grid;grid-template-columns:1fr;gap:20px;align-items:start;margin-bottom:24px}' +
      '.hub-dashboard-main{margin-bottom:0;min-width:0}' +
      '.hub-rank-panels{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;min-width:0;margin-bottom:0}' +
      '.hub-rank-panel{position:static;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:3px 3px 5px;min-width:0}' +
      '.hub-rank-toggle-inner{display:flex;flex-direction:column;gap:2px;min-width:0}' +
      '.hub-rank-toggle-sub{margin:0;font-size:9px;font-weight:400;color:var(--text-muted);line-height:1.3;white-space:normal;text-align:left;word-break:keep-all}' +
      '.hub-top-item{display:block;text-decoration:none;color:inherit;padding:6px;border-radius:7px;border:1px solid var(--border);background:var(--surface2);transition:border-color .15s,background .15s}' +
      '.hub-top-item:hover{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 8%,var(--surface2))}' +
      '.hub-top-row{display:flex;align-items:flex-start;justify-content:space-between;gap:4px}' +
      '.hub-top-rank{flex-shrink:0;width:1.15em;font-size:10px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--text-muted);line-height:1.35;text-align:right}' +
      '.hub-top-delta{flex-shrink:0;min-width:1.6em;font-size:9px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.35;text-align:center}' +
      '.hub-top-delta.is-up{color:#3fb950}' +
      '.hub-top-delta.is-down{color:#f85149}' +
      '.hub-top-delta.is-new{color:var(--accent)}' +
      '.hub-top-delta.is-flat{color:var(--text-muted)}' +
      '.hub-top-meta{flex:1;min-width:0}' +
      '.hub-top-name{font-size:11px;font-weight:700;color:var(--text);line-height:1.2;word-break:keep-all}' +
      '.hub-top-ticker{font-size:9px;color:var(--text-muted);margin-top:2px;font-family:ui-monospace,monospace}' +
      '.hub-top-sector{font-size:8px;font-weight:600;color:var(--accent);margin-top:2px}' +
      '.hub-top-pos{font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;flex-shrink:0}' +
      '.hub-top-pos.is-high{color:#3fb950}' +
      '.hub-top-pos.is-mid{color:#facc15}' +
      '.hub-top-pos.is-low{color:#fca5a5}' +
      '.hub-top-pos.is-up{color:#3fb950}' +
      '.hub-top-pos.is-down{color:#f85149}' +
      '.hub-top-pos.is-flat{color:var(--text-muted)}' +
      '.hub-card-keyplayers{font-size:11px;color:var(--text-muted);margin-top:6px;margin-bottom:0;line-height:1.4;word-break:keep-all}' +
      '.hub-card-keyplayers strong{color:var(--text);font-weight:600}' +
      '.hub-card-tags{margin-top:8px;margin-bottom:12px}' +
      '.hub-pulse-skel{display:inline-block;width:56px;height:16px;border-radius:6px;vertical-align:middle;background:linear-gradient(90deg,var(--border) 25%,color-mix(in srgb,var(--border) 40%,var(--surface2)) 50%,var(--border) 75%);background-size:200% 100%;animation:hub-skel-shimmer 1.4s ease-in-out infinite}' +
      '.hub-top-skel{display:flex;flex-direction:column;gap:7px;padding:14px 10px;border-radius:10px;border:1px solid var(--border);background:var(--surface2)}' +
      '.hub-skel-bar{display:block;height:12px;border-radius:6px;background:linear-gradient(90deg,var(--border) 25%,color-mix(in srgb,var(--border) 40%,var(--surface2)) 50%,var(--border) 75%);background-size:200% 100%;animation:hub-skel-shimmer 1.4s ease-in-out infinite}' +
      '.hub-skel-bar-sm{width:38%;height:9px}' +
      '@keyframes hub-skel-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}' +
      '@media (min-width:769px){.hub-dashboard-row{display:grid;grid-template-columns:1fr;gap:20px}.hub-rank-panels{order:1;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}.hub-dashboard-main{order:2}.hub-rank-panel{position:static}}' +
      '@media (max-width:1200px) and (min-width:769px){.hub-rank-panels{gap:6px}.hub-top-name{font-size:10px}.hub-top-pos{font-size:10px}}' +
      '@media (max-width:768px){' +
      '.hub-dashboard-row{display:flex;flex-direction:column;align-items:stretch;gap:10px;margin-bottom:22px;width:100%}' +
      '.hub-rank-panels{order:1;display:flex;flex-direction:column;gap:10px;align-items:stretch;width:100%;max-width:none;min-width:0}' +
      '.hub-dashboard-main{order:2;width:100%;min-width:0}' +
      '.hub-rank-panel{position:static;width:100%;max-width:none;box-sizing:border-box}' +
      '.hub-rank-toggle{width:100%;align-items:flex-start}' +
      '.hub-pulse-tabs{flex-wrap:nowrap;gap:4px;width:100%}' +
      '.hub-pulse-tab{flex:1 1 0;min-width:0;padding:5px 4px;font-size:10px;white-space:nowrap;text-align:center}' +
      '.hub-pulse-cards{display:flex;flex-wrap:nowrap;overflow-x:auto;gap:8px;padding-bottom:4px;-webkit-overflow-scrolling:touch;scroll-snap-type:x mandatory}' +
      '.hub-pulse-card{flex:0 0 132px;scroll-snap-align:start}' +
      '}'
    ;
    var el = document.createElement('style');
    el.id = 'im-hub-dashboard-css-v17';
    el.textContent = css;
    document.head.appendChild(el);
  }

  function loadHubSectorReturns() {
    // Meta only (prior-close label). Do not paint static return numbers —
    // keep skeletons until /api/hub_sectors arrives (same source as live).
    return fetch('data/hub_sector_returns.json?v=22', { cache: 'default' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (j) {
          hubSectorReturnsMeta.mcapRecentDd = newerYmd(
            hubSectorReturnsMeta.mcapRecentDd,
            j.anchorDd || j.mcapRecentDd,
          );
          hubSectorReturnsMeta.effectiveAnchorDd = newerYmd(
            hubSectorReturnsMeta.effectiveAnchorDd,
            j.anchorDd || j.effectiveAnchorDd,
          );
        }
      })
      .catch(function () {});
  }

  function formatAsOfYmdKst(asOf) {
    if (!asOf) return '';
    var d = new Date(asOf);
    if (!isFinite(d.getTime())) return '';
    try {
      var parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(d);
      var y = '';
      var m = '';
      var day = '';
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === 'year') y = parts[i].value;
        if (parts[i].type === 'month') m = parts[i].value;
        if (parts[i].type === 'day') day = parts[i].value;
      }
      if (y && m && day) return y + '-' + m + '-' + day;
    } catch (e) {}
    return '';
  }

  function ymdDashFromCompact(ymd) {
    return ymd && /^\d{8}$/.test(ymd)
      ? ymd.slice(0, 4) + '-' + ymd.slice(4, 6) + '-' + ymd.slice(6, 8)
      : '';
  }

  /** Prefer the newer YYYYMMDD; invalid values lose to a valid peer. */
  function newerYmd(a, b) {
    if (!/^\d{8}$/.test(b || '')) return a;
    if (!/^\d{8}$/.test(a || '')) return b;
    return b > a ? b : a;
  }

  function formatSessionStatus(lang) {
    if (global.InvestingMapReturnsBadge && global.InvestingMapReturnsBadge.format) {
      var text = global.InvestingMapReturnsBadge.format(lang);
      if (text) return text;
    }
    var labels = t(lang);
    if (dashboardData && dashboardData.regularSession === true) {
      return labels.sessionLive;
    }
    if (dashboardData && dashboardData.regularSession === false) {
      var anchor = ymdDashFromCompact(hubSectorReturnsMeta.mcapRecentDd);
      var ymd = anchor || formatAsOfYmdKst(dashboardData.asOf);
      return ymd ? labels.sessionClosed + ' · ' + ymd : labels.sessionClosed;
    }
    return '';
  }

  function stopHubSectorPoll() {
    if (hubSectorPollTimer) {
      clearInterval(hubSectorPollTimer);
      hubSectorPollTimer = null;
    }
  }

  function startHubReturnsTick(lang) {
    stopHubSectorPoll();
    var Tick = global.InvestingMapReturnsTick;
    if (!Tick || !Tick.register) return;
    Tick.register('hub_sectors', function () {
      var horizonParam = retKeyToHorizonParam(pulseHorizonKey);
      var url = hubApiUrl('/api/hub_sectors?horizon=' + encodeURIComponent(horizonParam));
      if (!url) return Promise.resolve({ data: null, dataVersion: '' });
      return fetchWithTimeout(url, HUB_API_TIMEOUT_MS, true).then(function (j) {
        return { data: j, dataVersion: (j && j.dataVersion) || '' };
      });
    }, function (j) {
      if (!j || j.error || (j.weighting || 'cap') !== sectorWeighting) return;
      hubSectorReturnsMeta.mcapRecentDd = newerYmd(hubSectorReturnsMeta.mcapRecentDd, j.mcapRecentDd);
      hubSectorReturnsMeta.effectiveAnchorDd = newerYmd(hubSectorReturnsMeta.effectiveAnchorDd, j.effectiveAnchorDd);
      mergeSectorsPayload(j);
      sectorsReady = true;
      sectorsAuthFetched = true;
      fetchIndexTrends(lang, pulseHorizonKey);
      try {
        if (global.InvestingMapReturnsBadge) {
          global.InvestingMapReturnsBadge.updateFromApi(j, lang);
        }
      } catch (e) {}
      renderPulse(lang);
      renderLabels(lang);
    });
    Tick.register('hub_movers', function () {
      var url = hubApiUrl('/api/hub_movers');
      if (!url) return Promise.resolve({ data: null, dataVersion: '' });
      return fetchWithTimeout(url, HUB_API_TIMEOUT_MS, false).then(function (j) {
        return { data: j, dataVersion: (j && j.dataVersion) || '' };
      });
    }, function (j) {
      if (!j) return;
      applyMoversPayload(j);
      moversReady = true;
      moversLoading = false;
      renderMovers(lang);
    });
    if (pulseHorizonKey === 'return1dPct') {
      Tick.register('hub_sector_trend', function () {
        var url = hubApiUrl('/api/hub_sector_trend?horizon=1d');
        if (!url) return Promise.resolve({ data: null, dataVersion: '' });
        return fetchWithTimeout(url, HUB_API_TIMEOUT_MS, true).then(function (j) {
          return { data: j, dataVersion: (j && j.dataVersion) || '' };
        });
      }, function (j) {
        if (!j || j.error || (j.weighting || 'cap') !== sectorWeighting) return;
        var prevMeta = trendMetaByHorizon['1d'] || {};
        var nextAsOf = j.asOf ? String(j.asOf) : '';
        var prevAsOf = prevMeta.asOf ? String(prevMeta.asOf) : '';
        if (!prevAsOf || !nextAsOf || nextAsOf >= prevAsOf) {
          trendByHorizon['1d'] = extractTrendMap(j);
          trendMetaByHorizon['1d'] = {
            asOf: j.asOf || null,
            synthesized: !!j.synthesized,
            source: j.source || null,
            sessionOpen: j.sessionOpen,
            anchorDd: j.anchorDd || null,
          };
        }
        renderPulse(lang);
      });
    }
    Tick.start();
  }

  function loadHubIndex() {
    if (hubData) return Promise.resolve(hubData);
    return fetch('data/hub_index.json?v=26')
      .then(function (r) {
        if (!r.ok) throw new Error('hub_index');
        return r.json();
      })
      .then(function (j) {
        hubData = j;
        return j;
      });
  }

  function hubApiEnabled() {
    if (typeof window === 'undefined' || !window.location || !window.location.protocol) return false;
    return window.location.protocol.indexOf('http') === 0;
  }

  function hubApiUrl(path) {
    var meta = document.querySelector('meta[name="investingmap-hub-api"]');
    var custom = meta && meta.getAttribute('content') ? String(meta.getAttribute('content')).trim() : '';
    var base = custom ? custom.replace(/\/+$/, '') : (hubApiEnabled() ? '' : '');
    if (!base && !hubApiEnabled()) return '';
    var sep = path.indexOf('?') >= 0 ? '&' : '?';
    var bust = sep + '_v=7';
    if (/\/api\/hub_(sectors|sector_trend)(?:\?|$)/.test(path)) bust += '&weighting=' + sectorWeighting;
    return (base || '') + path + bust;
  }

  function fetchWithTimeout(url, ms, acceptPartial) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var tid = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error('timeout'));
      }, ms);
      fetch(url, { cache: 'default', credentials: 'same-origin' })
        .then(function (r) {
          return r.json().then(function (j) {
            if (!r.ok) {
              if (acceptPartial && j && ((j.sectors && Object.keys(j.sectors).length) || (j.rsTop10 && j.rsTop10.length))) {
                var dv0 = r.headers.get('X-Data-Version') || '';
                if (dv0 && j && !j.dataVersion) j.dataVersion = dv0;
                return j;
              }
              throw new Error('hub_api_' + r.status);
            }
            var dv = r.headers.get('X-Data-Version') || '';
            if (dv && j && !j.dataVersion) j.dataVersion = dv;
            return j;
          });
        })
        .then(function (j) {
          if (done) return;
          done = true;
          clearTimeout(tid);
          resolve(j);
        })
        .catch(function (err) {
          if (done) return;
          done = true;
          clearTimeout(tid);
          reject(err);
        });
    });
  }

  function fetchWithRetry(url, ms, retriesLeft, acceptPartial) {
    return fetchWithTimeout(url, ms, acceptPartial).catch(function (err) {
      if (retriesLeft <= 0) throw err;
      return new Promise(function (resolve) {
        setTimeout(resolve, HUB_API_RETRY_DELAY_MS);
      }).then(function () {
        return fetchWithRetry(url, ms, retriesLeft - 1, acceptPartial);
      });
    });
  }

  function readSwr() {
    try {
      var raw = sessionStorage.getItem(SWR_KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || !d.t || Date.now() - d.t > SWR_TTL_MS || (d.weighting || 'cap') !== sectorWeighting) return null;
      return d;
    } catch (e) {
      return null;
    }
  }

  /**
   * The cache is the same data version as a fresh fetch only when the market
   * was closed at save time and the cache belongs to the same KST anchor
   * trading day (quotes cannot have moved in between). Otherwise the cache
   * must not be painted before the fresh response.
   */
  function swrIsCurrentVersion(swr) {
    var RL = global.InvestingMapReturnLive;
    if (!swr || swr.regularSession !== false || !swr.asOf) return false;
    if (!RL || !RL.kstAnchorYmd || RL.isKrxRegularSession(new Date())) return false;
    var saved = new Date(swr.asOf);
    if (!isFinite(saved.getTime())) return false;
    return RL.kstAnchorYmd(saved) === RL.kstAnchorYmd(new Date());
  }

  function writeSwr() {
    try {
      sessionStorage.setItem(SWR_KEY, JSON.stringify({
        t: Date.now(),
        weighting: sectorWeighting,
        sectors: dashboardData.sectors || {},
        rsTop10: dashboardData.rsTop10 || [],
        mcapTop10: dashboardData.mcapTop10 || [],
        gainers1dTop10: dashboardData.gainers1dTop10 || [],
        turnoverTop10: dashboardData.turnoverTop10 || [],
        turnover5dTop10: dashboardData.turnover5dTop10 || [],
        gainers5dTop10: dashboardData.gainers5dTop10 || [],
        regularSession: dashboardData.regularSession,
        asOf: dashboardData.asOf,
      }));
    } catch (e) { /* ignore */ }
  }

  function localSectorStats() {
    var out = {};
    if (!hubData) return out;
    var byTicker = {};
    SECTOR_ORDER.forEach(function (sid) {
      var block = hubData.sectors[sid];
      if (!block) return;
      block.companies.forEach(function (c) {
        var t = c.ticker;
        if (t && !byTicker[t]) byTicker[t] = c.mcapWon || 0;
      });
    });
    var totalMcap = 0;
    Object.keys(byTicker).forEach(function (t) { totalMcap += byTicker[t]; });
    SECTOR_ORDER.forEach(function (sid) {
      var block = hubData.sectors[sid];
      if (!block) return;
      var sectorMcap = block.companies.reduce(function (s, c) { return s + (c.mcapWon || 0); }, 0);
      out[sid] = {
        mcapWon: sectorMcap,
        weightPct: totalMcap > 0 ? (sectorMcap / totalMcap) * 100 : 0,
        listingCount: block.companies.length,
        return1dPct: null,
        return5dPct: null,
        return20dPct: null,
        return50dPct: null,
        return120dPct: null,
        return200dPct: null,
      };
    });
    return out;
  }

  function loadFx() {
    return fetch('/api/fx', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (j && typeof j.rate === 'number' && j.rate > 0) fxRate = j.rate;
      })
      .catch(function () {});
  }

  function formatMcapWithWeight(won, weightPct, lang) {
    var weight = weightPct.toFixed(1) + '%';
    if (won == null || !isFinite(won) || won <= 0) return I18N[lang].noData;
    if (lang === 'en') {
      var rate = fxRate;
      if(!rate)return (won/1e9).toFixed(2)+'B KRW ('+weight+')';
      var billions = (won / rate) / 1e9;
      return billions.toFixed(2) + 'B (' + weight + ')';
    }
    var trimmed = Math.round(won / 1e10) * 1e10;
    return (trimmed / 1e12).toFixed(2) + '\uC870\uC6D0 (' + weight + ')';
  }

  function formatMcapValue(won, lang) {
    if (won == null || !isFinite(won) || won <= 0) return I18N[lang].noData;
    if (lang === 'en') {
      var rate = fxRate;
      if(!rate)return (won/1e9).toFixed(2)+'B KRW';
      return ((won / rate) / 1e9).toFixed(2) + 'B';
    }
    var trimmed = Math.round(won / 1e10) * 1e10;
    return (trimmed / 1e12).toFixed(2) + '\uC870\uC6D0';
  }

  /** Daily turnover: KO 조원/억원, EN USD billions. */
  function formatTurnoverValue(won, lang) {
    if (won == null || !isFinite(won) || won <= 0) return I18N[lang].noData;
    if (lang === 'en') {
      var rate = fxRate;
      if(!rate)return (won/1e9).toFixed(2)+'B KRW';
      return ((won / rate) / 1e9).toFixed(2) + 'B';
    }
    if (won >= 1e12) return (won / 1e12).toFixed(2) + '\uC870\uC6D0';
    return (won / 1e8).toFixed(0) + '\uC5B5\uC6D0';
  }

  function formatPct(n, lang) {
    if (n == null || !isFinite(n)) return I18N[lang].noData;
    var sign = n > 0 ? '+' : '';
    return sign + n.toFixed(2) + '%';
  }

  /** rankDelta: number | 'NEW' | null → { text, cls } */
  function formatRankDelta(delta, lang) {
    var labels = t(lang);
    if (delta === 'NEW' || delta === 'new') {
      return { text: labels.rankNew || 'NEW', cls: 'is-new' };
    }
    if (delta == null || delta === '' || !isFinite(delta)) {
      return { text: labels.rankFlat || '-', cls: 'is-flat' };
    }
    var n = Number(delta);
    if (n === 0) return { text: labels.rankFlat || '-', cls: 'is-flat' };
    if (n > 0) return { text: '\u25B2' + n, cls: 'is-up' };
    return { text: '\u25BC' + Math.abs(n), cls: 'is-down' };
  }

  function rankBadgeHtml(row, lang) {
    var rank = row && row.rank != null && isFinite(row.rank) ? String(row.rank) : '';
    var delta = formatRankDelta(row && row.rankDelta, lang);
    return '<span class="hub-top-rank" aria-hidden="true">' + (rank || '–') + '</span>' +
      '<span class="hub-top-delta ' + delta.cls + '">' + delta.text + '</span>';
  }

  function returnClass(n) {
    if (n == null || !isFinite(n)) return 'is-flat';
    if (n > 0) return 'is-up';
    if (n < 0) return 'is-down';
    return 'is-flat';
  }

  function sparkSegments(vals, baseline, min, span) {
    function point(i, v) {
      return (2 + i / (vals.length - 1) * 52).toFixed(3) + ',' +
        (2 + (1 - (v - min) / span) * 18).toFixed(3);
    }
    function line(a, b, value) {
      var color = baseline == null ? '#8b949e' : value > baseline ? '#3fb950' : value < baseline ? '#f85149' : '#8b949e';
      return '<polyline fill="none" stroke="' + color + '" stroke-width="1.8" points="' + a + ' ' + b + '"/>';
    }
    var html = '';
    if (baseline != null) {
      var baselineY = (2 + (1 - (baseline - min) / span) * 18).toFixed(3);
      html += '<line class="spark-prev-close" x1="2" x2="54" y1="' + baselineY + '" y2="' + baselineY + '" stroke="#8b949e" stroke-opacity="0.45" stroke-width="0.8" stroke-dasharray="2 2"/>';
    }
    if (vals.length === 1) {
      var dotY = (2 + (1 - (vals[0] - min) / span) * 18).toFixed(3);
      var dotColor = baseline == null ? '#8b949e' : vals[0] > baseline ? '#3fb950' : vals[0] < baseline ? '#f85149' : '#8b949e';
      return html + '<circle cx="28" cy="' + dotY + '" r="3.2" fill="' + dotColor + '"/>';
    }
    for (var i = 1; i < vals.length; i++) {
      var a = vals[i - 1], b = vals[i];
      var start = point(i - 1, a), end = point(i, b);
      if (baseline != null && ((a < baseline && b > baseline) || (a > baseline && b < baseline))) {
        var cross = point(i - 1 + (baseline - a) / (b - a), baseline);
        html += line(start, cross, a) + line(cross, end, b);
      } else {
        html += line(start, end, (a + b) / 2);
      }
    }
    return html;
  }

  function previousSectorClose(series, dayReturn) {
    if (!series || !series.length || dayReturn == null || !isFinite(dayReturn) || dayReturn <= -100) return null;
    return ((1 + series[series.length - 1].v / 100) / (1 + dayReturn / 100) - 1) * 100;
  }


  function sparklineSvg(series, pct, loading, opts) {
    opts = opts || {};
    var placeholder =
      '<svg class="hub-pulse-spark" viewBox="0 0 56 22" aria-hidden="true">' +
      '<polyline fill="none" stroke="#8b949e" stroke-width="1.8" stroke-dasharray="3 3" points="2,11 54,11"/></svg>';
    if (loading || !series || !series.length) return placeholder;
    var vals = [];
    for (var i = 0; i < series.length; i++) {
      var v = series[i] && series[i].v;
      if (v == null || !isFinite(v)) continue;
      vals.push(v);
    }
    if (!vals.length) return placeholder;
    var baseline = opts.baseline === undefined ? 0 : opts.baseline;
    var min = vals[0];
    var max = vals[0];
    for (var j = 1; j < vals.length; j++) {
      if (vals[j] < min) min = vals[j];
      if (vals[j] > max) max = vals[j];
    }
    // Keep previous close visible even when the whole series is above or below it.
    if (baseline != null) {
      min = Math.min(min, baseline);
      max = Math.max(max, baseline);
    }
    if (max === min) { min -= 0.5; max += 0.5; }
    var span = max - min;
    return '<svg class="hub-pulse-spark" viewBox="0 0 56 22" aria-hidden="true">' +
      sparkSegments(vals, baseline, min, span) + '</svg>';
  }

  function positionClass(n) {
    if (n == null || !isFinite(n)) return '';
    if (n >= 80) return 'is-high';
    if (n >= 50) return 'is-mid';
    return 'is-low';
  }

  function formatRsScore(n, lang) {
    if (n == null || !isFinite(n)) return t(lang).noData;
    return n.toFixed(1);
  }

  function rsClass(n) {
    return positionClass(n);
  }

  function migrateSectorHorizonKeys(sector) {
    if (!sector) return sector;
    if (sector.return20dPct == null && sector.return1mPct != null) sector.return20dPct = sector.return1mPct;
    if (sector.return50dPct == null && sector.return3mPct != null) sector.return50dPct = sector.return3mPct;
    if (sector.return120dPct == null && sector.return6mPct != null) sector.return120dPct = sector.return6mPct;
    if (sector.return200dPct == null && sector.yoyReturnPct != null) sector.return200dPct = sector.yoyReturnPct;
    return sector;
  }

  function readPulseHorizon() {
    try {
      var k = sessionStorage.getItem(PULSE_HORIZON_KEY);
      if (k === 'return1mPct') k = 'return20dPct';
      if (k === 'return3mPct') k = 'return50dPct';
      if (k === 'return6mPct') k = 'return120dPct';
      if (k === 'yoyReturnPct') k = 'return200dPct';
      if (k === 'return250dPct') k = 'return200dPct';
      if (k && PULSE_HORIZONS.some(function (h) { return h.retKey === k; })) {
        pulseHorizonKey = k;
      }
    } catch (e) { /* ignore */ }
  }

  function savePulseHorizon(key) {
    pulseHorizonKey = key;
    try { sessionStorage.setItem(PULSE_HORIZON_KEY, key); } catch (e) { /* ignore */ }
  }

  function buildPulseTabs(lang) {
    var labels = t(lang);
    return '<div class="hub-pulse-toolbar">' +
      '<div class="hub-pulse-tabs" role="tablist" aria-label="' + labels.pulseTitle + '">' +
      PULSE_HORIZONS.map(function (h) {
        var active = h.retKey === pulseHorizonKey;
        return '<button type="button" class="hub-pulse-tab' + (active ? ' is-active' : '') + '"' +
          ' role="tab" aria-selected="' + (active ? 'true' : 'false') + '"' +
          ' data-horizon="' + h.retKey + '">' + labels[h.labelKey] + '</button>';
      }).join('') +
      '</div><div id="hub-pulse-weighting"></div></div>';
  }

  function retKeyToHorizonParam(retKey) {
    if (retKey === 'return1dPct') return '1d';
    if (retKey === 'return5dPct') return '5d';
    if (retKey === 'return50dPct') return '50d';
    if (retKey === 'return120dPct') return '120d';
    if (retKey === 'return200dPct' || retKey === 'return250dPct') return '200d';
    return '20d';
  }

  function hasHorizonData(retKey) {
    var sectors = dashboardData.sectors || {};
    return Object.keys(sectors).some(function (sid) {
      var s = sectors[sid];
      return s && s[retKey] != null && isFinite(s[retKey]);
    });
  }

  function mergeSectorsPayload(j, opts) {
    if (!j || j.error || (j.weighting || 'cap') !== sectorWeighting) return;
    var onlyMissing = opts && opts.onlyMissing;
    var incoming = j.sectors || {};
    var base = dashboardData.sectors || {};
    var keys = ['return1dPct', 'return5dPct', 'return20dPct', 'return50dPct', 'return120dPct', 'return200dPct', 'mcapWon', 'weightPct', 'listingCount'];
    for (var sid in incoming) {
      if (!incoming.hasOwnProperty(sid)) continue;
      if (!base[sid]) base[sid] = {};
      var inc = migrateSectorHorizonKeys(incoming[sid]);
      var tgt = base[sid];
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (onlyMissing && tgt[k] != null && isFinite(tgt[k])) continue;
        if (Object.prototype.hasOwnProperty.call(inc, k)) tgt[k] = inc[k];
      }
    }
    dashboardData.sectors = base;
    if (j.regularSession != null) dashboardData.regularSession = j.regularSession;
    if (j.asOf) dashboardData.asOf = j.asOf;
  }

  function extractTrendMap(j) {
    if (!j || j.error) return {};
    if (j.trends && typeof j.trends === 'object') return j.trends;
    var meta = {
      horizon: 1, asOf: 1, tradeDate: 1, regularSession: 1, sessionOpen: 1,
      numeratorMode: 1, anchorDd: 1, refsRecentDd: 1, k: 1, synthesized: 1,
      source: 1, stale: 1, error: 1, message: 1, dataVersion: 1, refsEtag: 1, weighting: 1,
    };
    var out = {};
    for (var k in j) {
      if (!Object.prototype.hasOwnProperty.call(j, k) || meta[k]) continue;
      if (Array.isArray(j[k])) out[k] = j[k];
    }
    return out;
  }

  function hasTrendData(retKey) {
    var h = retKeyToHorizonParam(retKey);
    var map = trendByHorizon[h];
    if (!map) return false;
    var minLen = h === '1d' ? 1 : 2;
    return Object.keys(map).some(function (sid) {
      return map[sid] && map[sid].length >= minLen;
    });
  }

  function fetchTrends(lang, retKey, opts) {
    fetchIndexTrends(lang, retKey);
    opts = opts || {};
    var generation = weightingGeneration;
    var mode = sectorWeighting;
    var horizonParam = retKeyToHorizonParam(retKey);
    var fetchKey = mode + ':' + generation + ':' + horizonParam;
    if (trendFetchInFlight[fetchKey]) return trendFetchInFlight[fetchKey];
    var url = hubApiUrl('/api/hub_sector_trend?horizon=' + encodeURIComponent(horizonParam));
    if (!url) return Promise.resolve();
    // Always bust browser/CDN stale series; replace map only when asOf is newer/equal.
    url += (url.indexOf('?') >= 0 ? '&' : '?') + 'cb=' + Date.now();
    if (opts.bust) url += '&_t=' + Date.now();
    if (!opts.quiet) trendsLoadingHorizon = horizonParam;
    trendFetchInFlight[fetchKey] = fetchWithRetry(url, HUB_API_TIMEOUT_MS, HUB_API_RETRIES, true)
      .then(function (j) {
        if (generation !== weightingGeneration || mode !== sectorWeighting) return;
        if (j && j.error) throw new Error(j.error);
        var prevMeta = trendMetaByHorizon[horizonParam] || {};
        var nextAsOf = j && j.asOf ? String(j.asOf) : '';
        var prevAsOf = prevMeta.asOf ? String(prevMeta.asOf) : '';
        if (!prevAsOf || !nextAsOf || nextAsOf >= prevAsOf) {
          trendByHorizon[horizonParam] = extractTrendMap(j);
          trendMetaByHorizon[horizonParam] = {
            asOf: j.asOf || null,
            synthesized: !!j.synthesized,
            source: j.source || null,
            sessionOpen: j.sessionOpen,
            anchorDd: j.anchorDd || null,
          };
        }
      })
      .catch(function () {
        if (generation !== weightingGeneration) return;
        if (!trendByHorizon[horizonParam]) trendByHorizon[horizonParam] = {};
      })
      .then(function () {
        if (generation !== weightingGeneration) { delete trendFetchInFlight[fetchKey]; return; }
        delete trendFetchInFlight[fetchKey];
        if (trendsLoadingHorizon === horizonParam) trendsLoadingHorizon = null;
        renderPulse(lang);
      });
    return trendFetchInFlight[fetchKey];
  }

  function bindPulseTabs(wrap, lang) {
    if (!wrap) return;
    var tabs = wrap.querySelectorAll('.hub-pulse-tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function () {
        var key = this.getAttribute('data-horizon');
        if (!key || key === pulseHorizonKey) return;
        savePulseHorizon(key);
        renderPulse(lang);
        if (!hasHorizonData(key)) {
          fetchSectorsHorizon(lang, key);
        }
        if (!hasTrendData(key)) {
          fetchTrends(lang, key);
        } else {
          renderPulse(lang);
        }
      });
    }
  }

  function pulseSectorOrder(sectors, local, retKey) {
    return SECTOR_ORDER.filter(function (sid) {
      return hubData && hubData.sectors && hubData.sectors[sid];
    }).slice().sort(function (a, b) {
      var ra = (sectors[a] || local[a] || {})[retKey];
      var rb = (sectors[b] || local[b] || {})[retKey];
      if (ra == null && rb == null) return 0;
      if (ra == null) return 1;
      if (rb == null) return -1;
      return rb - ra;
    });
  }

  function fetchIndexTrends(lang, retKey) {
    var horizon = retKeyToHorizonParam(retKey);
    if (horizon !== '1d' && !indexTrendsByHorizon['1d'] && !indexFetchInFlight['1d']) fetchIndexTrends(lang, 'return1dPct');
    if (indexFetchInFlight[horizon]) return indexFetchInFlight[horizon];
    var url = hubApiUrl('/api/hub_trend?horizon=' + encodeURIComponent(horizon) + '&weighting=cap&indexReturnVersion=2');
    if (!url) return Promise.resolve();
    indexFetchInFlight[horizon] = fetchWithTimeout(url, HUB_API_TIMEOUT_MS, true)
      .then(function (payload) {
        if (!payload || payload.error || !Array.isArray(payload.indices)) return;
        indexTrendsByHorizon[horizon] = payload.indices;
      })
      .catch(function () {})
      .then(function () {
        delete indexFetchInFlight[horizon];
        if (!indexTrendsByHorizon[horizon]) indexTrendsByHorizon[horizon] = [];
        renderPulse(lang);
      });
    return indexFetchInFlight[horizon];
  }

  function buildIndexPulseCards(lang, retKey) {
    var horizon = retKeyToHorizonParam(retKey);
    var entries = indexTrendsByHorizon[horizon];
    return ['KOSPI', 'KOSDAQ'].map(function (code) {
      var entry = (entries || []).filter(function (item) { return item.code === code; })[0];
      var series = ((entry && entry.series) || []).filter(function (point) {
        return point && point.v != null && isFinite(point.v);
      });
      var dailyEntry = (indexTrendsByHorizon['1d'] || []).filter(function (item) { return item.code === code; })[0];
      var dailySeries = (dailyEntry && dailyEntry.series) || [];
      var dayReturn = dailySeries.length ? dailySeries[dailySeries.length - 1].v - 100 : null;
      var indexBaseline = horizon === '1d' ? 100 : dayReturn != null && dayReturn > -100 && series.length ? series[series.length - 1].v / (1 + dayReturn / 100) : null;
      var pct = series.length ? series[series.length - 1].v - 100 : null;
      var loading = !entries;
      var cls = loading ? 'is-loading' : pct > 0 ? 'is-up' : pct < 0 ? 'is-down' : 'is-flat';
      var label = lang === 'en' ? code + ' Index' : code === 'KOSPI' ? '코스피지수' : '코스닥지수';
      return { returnPct: pct, html: '<div class="hub-pulse-card hub-pulse-card-index hub-pulse-card-index-' + code.toLowerCase() + '">' +
        '<div class="hub-pulse-card-sector"><span class="hub-pulse-icon" aria-hidden="true">📊</span><span>' + label + '</span></div>' +
        '<div class="hub-pulse-card-ret ' + cls + '">' +
        (loading ? '<span class="hub-pulse-skel" aria-label="' + t(lang).pulseLoading + '"></span>' : formatPct(pct, lang)) + '</div>' +
        '<div class="hub-pulse-spark-wrap">' + sparklineSvg(series, pct, loading, { baseline: indexBaseline }) + '</div>' +
        '<div class="hub-pulse-mcap-label">' + (lang === 'en' ? 'Market index return' : '시장지수 수익률') + '</div></div>' };
    });
  }

  function buildPulseCards(lang, sectors, local, retKey) {
    var labels = t(lang);
    var ql = '?lang=' + encodeURIComponent(lang);
    return pulseSectorOrder(sectors, local, retKey).map(function (sid) {
      var block = hubData.sectors[sid];
      if (!block) return '';
      var meta = block.meta || {};
      var label = lang === 'en' ? meta.en : meta.ko;
      var pulse = sectors[sid] || local[sid] || {};
      var retPct = pulse[retKey] != null ? pulse[retKey] : null;
      var sectorMcap = pulse.mcapWon != null ? pulse.mcapWon :
        block.companies.reduce(function (s, c) { return s + (c.mcapWon || 0); }, 0);
      var weightPct = pulse.weightPct != null ? pulse.weightPct : (local[sid] ? local[sid].weightPct : 0);
      var isLoading = !sectorsReady || (sectorsLoadingHorizon === retKey && retPct == null);
      var horizonParam = retKeyToHorizonParam(retKey);
      var series = (trendByHorizon[horizonParam] || {})[sid] || null;
      var tMeta = trendMetaByHorizon[horizonParam] || {};
      var minSpark = horizonParam === '1d' ? 1 : 2;
      var sparkLoading = isLoading || (trendsLoadingHorizon === horizonParam && !(series && series.length >= minSpark));
      var cls = 'hub-pulse-card-ret is-flat';
      var retText;
      if (isLoading) {
        cls = 'hub-pulse-card-ret is-loading';
        retText = '<span class="hub-pulse-skel" aria-label="' + labels.pulseLoading + '"></span>';
      } else {
        if (retPct != null) cls = retPct > 0 ? 'hub-pulse-card-ret is-up' : retPct < 0 ? 'hub-pulse-card-ret is-down' : 'hub-pulse-card-ret is-flat';
        retText = formatPct(retPct, lang);
      }
      var href = (meta.map || 'index.html') + ql + '&tab=heatmap';
      // Always use hub_index company count (snapshot listingCount goes stale after universe prunes).
      var countLabel = (block.companies ? block.companies.length : 0) +
        (lang === 'en' ? '' : '\uAC1C');
      var mcapBlock =
        '<div class="hub-pulse-mcap-label">' + labels.pulseMcapLabel + '</div>' +
        '<div class="hub-pulse-mcap-val">' + formatMcapWithWeight(sectorMcap, weightPct, lang) + '</div>' +
        '<div class="hub-pulse-count">' + countLabel + '</div>';
      var sparkHint = '';
      if (!sparkLoading && series && series.length === 1 && horizonParam === '1d') {
        sparkHint = '<div class="hub-pulse-spark-hint">' + labels.pulseTrendAccumulating + '</div>';
      }
      var sparkBadge = '';
      if (!sparkLoading && (tMeta.synthesized || (series && series.some(function (p) { return p && p.synthesized; })))) {
        sparkBadge = '<div class="hub-pulse-spark-badge">' + labels.pulseTrendSynthesized + '</div>';
      }
      var sparkBlock =
        '<div class="hub-pulse-spark-wrap">' +
        sparklineSvg(series, retPct, sparkLoading, { baseline: horizonParam === '1d' ? 0 : previousSectorClose(series, pulse.return1dPct) }) +
        sparkBadge +
        sparkHint +
        '</div>';
      return { returnPct: retPct, html: '<a class="hub-pulse-card" href="' + href + '">' +
        '<div class="hub-pulse-card-sector"><span class="hub-pulse-icon" aria-hidden="true">' + (meta.icon || '') + '</span><span>' + label + '</span></div>' +
        '<div class="' + cls + '">' + retText + '</div>' +
        sparkBlock +
        mcapBlock +
        '</a>' };
    });
  }

  var returnsSort = { key: 'return1dPct', direction: -1 };

  function renderReturnsTable(lang, sectors, local) {
    var table = document.getElementById('hub-returns-table');
    if (!table) return;
    var en = lang === 'en';
    var labels = t(lang);
    document.getElementById('hub-returns-title').textContent = en ? 'Sector returns' : '섹터 수익률';
    document.getElementById('hub-returns-basis').textContent = sectorWeighting === 'equal'
      ? (en ? 'Equal-weighted' : '동일가중') : (en ? 'Market-cap weighted' : '시가총액 가중');
    var columns = [{ retKey: 'name' }].concat(PULSE_HORIZONS);
    var header = table.tHead.rows[0];
    columns.forEach(function (column, i) {
      var key = column.retKey;
      var th = header.cells[i];
      if (!th) {
        th = document.createElement('th');
        th.scope = 'col';
        th.innerHTML = '<button type="button"><span></span><span aria-hidden="true"></span></button>';
        header.appendChild(th);
        th.firstChild.addEventListener('click', function () {
          returnsSort.direction = returnsSort.key === key ? -returnsSort.direction : key === 'name' ? 1 : -1;
          returnsSort.key = key;
          renderReturnsTable(pageLang(), dashboardData.sectors || {}, localSectorStats());
        });
      }
      var active = key === returnsSort.key;
      var asc = returnsSort.direction === 1;
      if (active) th.setAttribute('aria-sort', asc ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
      th.firstChild.firstChild.textContent = i ? labels[column.labelKey] : (en ? 'Sector' : '섹터명');
      th.firstChild.lastChild.textContent = active ? (asc ? '↑' : '↓') : '↕';
    });
    var collator = new Intl.Collator(lang, { numeric: true });
    var rows = SECTOR_ORDER.filter(function (id) { return hubData.sectors[id]; }).map(function (id) {
      var meta = hubData.sectors[id].meta || {};
      var values = sectors[id] || local[id] || {};
      var row = { name: meta[lang] || meta.ko || id };
      PULSE_HORIZONS.forEach(function (h) {
        var value = values[h.retKey];
        row[h.retKey] = Number.isFinite(value) ? value : null;
      });
      return row;
    });
    rows.sort(function (a, b) {
      var x = a[returnsSort.key], y = b[returnsSort.key];
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      var diff = returnsSort.key === 'name' ? collator.compare(x, y) : x - y;
      return diff * returnsSort.direction || collator.compare(a.name, b.name);
    });
    var body = table.tBodies[0];
    body.textContent = '';
    rows.forEach(function (row) {
      var tr = body.insertRow();
      var name = document.createElement('th');
      name.scope = 'row';
      name.textContent = row.name;
      tr.appendChild(name);
      PULSE_HORIZONS.forEach(function (h) {
        var value = row[h.retKey];
        var cell = tr.insertCell();
        cell.className = returnClass(value) + (h.retKey === returnsSort.key ? ' sorted' : '');
        cell.textContent = value == null ? '—' : formatPct(value, lang);
      });
    });
  }

  function renderPulse(lang) {
    var wrap = document.getElementById('hub-sector-pulse-body');
    if (!wrap || !hubData) return;
    var labels = t(lang);
    var local = localSectorStats();
    var sectors = dashboardData && dashboardData.sectors ? dashboardData.sectors : {};
    renderReturnsTable(lang, sectors, local);
    var cards = buildPulseCards(lang, sectors, local, pulseHorizonKey)
      .concat(buildIndexPulseCards(lang, pulseHorizonKey))
      .sort(function (a, b) {
        var ra = a.returnPct;
        var rb = b.returnPct;
        if (ra == null && rb == null) return 0;
        if (ra == null) return 1;
        if (rb == null) return -1;
        return rb - ra;
      }).map(function (card) { return card.html; }).join('');

    wrap.innerHTML =
      buildPulseTabs(lang) +
      '<div class="hub-pulse-cards" role="tabpanel">' + cards + '</div>';

    bindPulseTabs(wrap, lang);
    if (global.InvestingMapSectorWeighting) global.InvestingMapSectorWeighting.mount(wrap.querySelector('#hub-pulse-weighting'), lang);

    var statusWrap = document.getElementById('hub-pulse-status');
    if (statusWrap) {
      var parts = [];
      if (sectorsBootstrapping || (sectorsLoadingHorizon && !hasHorizonData(sectorsLoadingHorizon))) {
        parts.push('<span class="hub-pulse-loading-badge">' + labels.pulseStatusLoading + '</span>');
      }
      var sessionText = formatSessionStatus(lang);
      if (sessionText) {
        parts.push('<span class="hub-pulse-session">' + sessionText + '</span>');
      }
      statusWrap.innerHTML = parts.join('');
    }
  }

  function skeletonListHtml(n) {
    var out = '';
    for (var i = 0; i < n; i++) {
      out += '<li class="hub-top-skel" aria-hidden="true">' +
        '<span class="hub-skel-bar" style="width:' + (52 + ((i * 17) % 38)) + '%"></span>' +
        '<span class="hub-skel-bar hub-skel-bar-sm"></span></li>';
    }
    return out;
  }

  function renderRsTop10(lang) {
    if (global.InvestingMapHubRangeScatter && typeof global.InvestingMapHubRangeScatter.setRs === 'function') {
      global.InvestingMapHubRangeScatter.setRs({
        rsTop20: (dashboardData && dashboardData.rsTop10) || [],
        lang: pageLang(lang),
      });
    }
    var list = document.getElementById('hub-top-rs-list');
    if (!list) return;
    var labels = t(lang);
    var ranked = dashboardData && dashboardData.rsTop10 ? dashboardData.rsTop10 : [];

    if (!rsTop10Ready) {
      list.innerHTML = skeletonListHtml(20);
      return;
    }
    if (!ranked.length) {
      var msg = rsTop10Loading ? labels.loading : labels.quotesFailed;
      list.innerHTML = '<li class="hub-top-loading" style="font-size:12px;color:var(--text-muted)">' + msg + '</li>';
      return;
    }

    list.innerHTML = ranked.map(function (row) {
      var name = lang === 'en' ? (row.nameEn || row.name) : row.name;
      var sectorMeta = hubData && hubData.sectors[row.sectorId] && hubData.sectors[row.sectorId].meta;
      var sectorLabel = sectorMeta ? (lang === 'en' ? sectorMeta.en : sectorMeta.ko) : '';
      var href = hubTop10CompanyHref(row, lang);
      return '<li><a class="hub-top-item" href="' + href + '">' +
        '<div class="hub-top-row">' +
        rankBadgeHtml(row, lang) +
        '<div class="hub-top-meta"><div class="hub-top-name">' + name + '</div>' +
        '<div class="hub-top-ticker">' + row.ticker + '</div>' +
        (sectorLabel ? '<div class="hub-top-sector">' + sectorLabel + '</div>' : '') +
        '</div>' +
        '<span class="hub-top-pos ' + rsClass(row.rs) + '">' + formatRsScore(row.rs, lang) + '</span>' +
        '</div></a></li>';
    }).join('');
  }

  function renderMoverList(listId, ranked, ready, loading, lang, valueFn) {
    var list = document.getElementById(listId);
    if (!list) return;
    var labels = t(lang);
    ranked = ranked || [];
    if (!ready) {
      list.innerHTML = skeletonListHtml(20);
      return;
    }
    if (!ranked.length) {
      var msg = loading ? labels.loading : labels.quotesFailed;
      list.innerHTML = '<li class="hub-top-loading" style="font-size:12px;color:var(--text-muted)">' + msg + '</li>';
      return;
    }
    list.innerHTML = ranked.map(function (row) {
      var name = lang === 'en' ? (row.nameEn || row.name) : row.name;
      var sectorMeta = hubData && hubData.sectors[row.sectorId] && hubData.sectors[row.sectorId].meta;
      var sectorLabel = sectorMeta ? (lang === 'en' ? sectorMeta.en : sectorMeta.ko) : '';
      var href = hubTop10CompanyHref(row, lang);
      var val = valueFn(row);
      return '<li><a class="hub-top-item" href="' + href + '">' +
        '<div class="hub-top-row">' +
        rankBadgeHtml(row, lang) +
        '<div class="hub-top-meta"><div class="hub-top-name">' + name + '</div>' +
        '<div class="hub-top-ticker">' + row.ticker + '</div>' +
        (sectorLabel ? '<div class="hub-top-sector">' + sectorLabel + '</div>' : '') +
        '</div>' +
        '<span class="hub-top-pos ' + val.cls + '">' + val.text + '</span>' +
        '</div></a></li>';
    }).join('');
  }

  function renderMcapTop10(lang) {
    var ranked = dashboardData && dashboardData.mcapTop10 ? dashboardData.mcapTop10 : [];
    renderMoverList('hub-top-mcap-list', ranked, moversReady, moversLoading, lang, function (row) {
      return { text: formatMcapValue(row.mcapWon, lang), cls: '' };
    });
  }

  function renderTurnoverTop10(lang) {
    var ranked = dashboardData && dashboardData.turnoverTop10 ? dashboardData.turnoverTop10 : [];
    renderMoverList('hub-top-turnover-list', ranked, moversReady, moversLoading, lang, function (row) {
      return { text: formatTurnoverValue(row.turnoverWon, lang), cls: '' };
    });
  }

  function renderTurnover5dTop10(lang) {
    var ranked = dashboardData && dashboardData.turnover5dTop10 ? dashboardData.turnover5dTop10 : [];
    renderMoverList('hub-top-turnover5d-list', ranked, moversReady, moversLoading, lang, function (row) {
      return { text: formatTurnoverValue(row.turnoverWon, lang), cls: '' };
    });
  }

  function renderGain1dTop10(lang) {
    var ranked = dashboardData && dashboardData.gainers1dTop10 ? dashboardData.gainers1dTop10 : [];
    renderMoverList('hub-top-gain1d-list', ranked, moversReady, moversLoading, lang, function (row) {
      return { text: formatPct(row.chg1dPct, lang), cls: returnClass(row.chg1dPct) };
    });
  }

  function renderGain5dTop10(lang) {
    var ranked = dashboardData && dashboardData.gainers5dTop10 ? dashboardData.gainers5dTop10 : [];
    renderMoverList('hub-top-gain5d-list', ranked, moversReady, moversLoading, lang, function (row) {
      return { text: formatPct(row.ret5dPct, lang), cls: returnClass(row.ret5dPct) };
    });
  }

  function renderMovers(lang) {
    if (global.InvestingMapHubRangeScatter && typeof global.InvestingMapHubRangeScatter.setMovers === 'function') {
      global.InvestingMapHubRangeScatter.setMovers({
        turnover5dTop10: (dashboardData && dashboardData.turnover5dTop10) || [],
        gainers5dTop10: (dashboardData && dashboardData.gainers5dTop10) || [],
        lang: pageLang(lang),
      });
    }
    renderMcapTop10(lang);
    renderTurnoverTop10(lang);
    renderTurnover5dTop10(lang);
    renderGain1dTop10(lang);
    renderGain5dTop10(lang);
  }

  function renderCardTags(sid, lang) {
    var pack = HUB_CARD_TAGS[lang] || HUB_CARD_TAGS.ko;
    var tags = pack[sid] || [];
    var tagsEl = document.getElementById('card-' + sid + '-tags');
    if (!tagsEl) return;
    tagsEl.innerHTML = tags.map(function (tag) {
      return '<span class="hub-tag">' + tag + '</span>';
    }).join('');
    tagsEl.setAttribute('aria-hidden', tags.length ? 'false' : 'true');
  }

  function enhanceCards(lang) {
    if (!hubData) return;
    var labels = t(lang);
    SECTOR_ORDER.forEach(function (sid) {
      var block = hubData.sectors[sid];
      if (!block) return;
      var top = block.companies.slice(0, 3).map(function (c) {
        return lang === 'en' ? (c.nameEn || c.name) : c.name;
      });
      var el = document.getElementById('card-' + sid + '-keyplayers');
      if (el) {
        el.innerHTML = '<strong>' + labels.keyPlayers + ':</strong> ' + top.join(', ');
      }
      renderCardTags(sid, lang);
      var badge = document.getElementById('card-' + sid + '-badge');
      if (badge) {
        var n = block.companies.length;
        badge.textContent = lang === 'en'
          ? n + ' LISTINGS'
          : n + labels.companies;
      }
    });
  }

  function pulseSubText(lang) {
    return sectorWeighting === 'equal'
      ? (lang === 'en' ? 'Equal-weighted mean of constituent stock returns — available prices only' : '동일가중 수익률 — 유효한 가격이 있는 구성 종목 수익률의 산술평균')
      : t(lang).pulseSub;
  }

  function hubTotalCompanies() {
    if (!hubData) return null;
    if (hubData.meta && hubData.meta.totalCompanies != null) {
      return hubData.meta.totalCompanies;
    }
    var seen = {};
    var n = 0;
    if (hubData.sectors) {
      for (var sid in hubData.sectors) {
        if (!Object.prototype.hasOwnProperty.call(hubData.sectors, sid)) continue;
        var block = hubData.sectors[sid];
        if (!block || !block.companies) continue;
        for (var i = 0; i < block.companies.length; i++) {
          var tk = String(block.companies[i].ticker || '').trim();
          if (!tk || seen[tk]) continue;
          seen[tk] = true;
          n++;
        }
      }
    }
    return n || null;
  }

  function renderCoverCount(lang) {
    var el = document.getElementById('hdr-cover-count');
    if (!el) return;
    var n = hubTotalCompanies();
    if (n == null) {
      el.textContent = '';
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.textContent = lang === 'en'
      ? n + ' listed companies'
      : 'KOSPI\u00B7KOSDAQ ' + n + '\uAC1C \uC885\uBAA9 \uCEE4\uBC84';
  }

  function renderLabels(lang) {
    var labels = t(lang);
    var set = function (id, text) {
      var el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    renderCoverCount(lang);
    set('hub-pulse-title', labels.pulseTitle);
    set('hub-pulse-sub', pulseSubText(lang));
    set('hub-rs-title', labels.rsTopTitle);
    set('hub-rs-sub', labels.rsTopSub);
    set('hub-mcap-title', labels.mcapTopTitle);
    set('hub-mcap-sub', labels.mcapTopSub);
    set('hub-turnover-title', labels.turnoverTopTitle);
    set('hub-turnover-sub', labels.turnoverTopSub);
    set('hub-turnover5d-title', labels.turnover5dTopTitle);
    set('hub-turnover5d-sub', labels.turnover5dTopSub);
    set('hub-gain1d-title', labels.gain1dTopTitle);
    set('hub-gain1d-sub', labels.gain1dTopSub);
    set('hub-gain5d-title', labels.gain5dTopTitle);
    set('hub-gain5d-sub', labels.gain5dTopSub);
  }

  function applySectorsPayload(j) {
    mergeSectorsPayload(j);
  }

  var sectorFetchInFlight = {};

  function fetchSectorsHorizon(lang, retKey, opts) {
    opts = opts || {};
    var generation = weightingGeneration;
    var mode = sectorWeighting;
    var fetchKey = mode + ':' + generation + ':' + retKey;
    if (sectorFetchInFlight[fetchKey]) return sectorFetchInFlight[fetchKey];
    var horizonParam = retKeyToHorizonParam(retKey);
    var url = hubApiUrl('/api/hub_sectors?horizon=' + encodeURIComponent(horizonParam));
    if (!url) {
      if (sectorsLoadingHorizon === retKey) sectorsLoadingHorizon = null;
      sectorsReady = true;
      sectorsAuthFetched = true;
      renderPulse(lang);
      return Promise.resolve();
    }
    if (opts.bust) url += '&_t=' + Date.now();
    if (!opts.quiet) {
      sectorsLoadingHorizon = retKey;
      sectorsFailed = false;
      renderPulse(lang);
    }
    sectorFetchInFlight[fetchKey] = fetchWithRetry(url, HUB_API_TIMEOUT_MS, HUB_API_RETRIES, true)
      .then(function (j) {
        if (generation !== weightingGeneration || mode !== sectorWeighting) return;
        if (j && j.error) throw new Error(j.error);
        // Fresh API wins over static hub_sector_returns.json (onlyMissing merge).
        hubSectorReturnsMeta.mcapRecentDd = newerYmd(hubSectorReturnsMeta.mcapRecentDd, j.mcapRecentDd);
        hubSectorReturnsMeta.effectiveAnchorDd = newerYmd(hubSectorReturnsMeta.effectiveAnchorDd, j.effectiveAnchorDd);
        mergeSectorsPayload(j);
        sectorsReady = true;
        var ok = j.sectors && Object.values(j.sectors).some(function (s) {
          return s && s[retKey] != null && isFinite(s[retKey]);
        });
        if (!ok) throw new Error('hub_sectors_incomplete_' + horizonParam);
        writeSwr();
      })
      .catch(function () {
        if (generation !== weightingGeneration) return;
        if (!opts.quiet) sectorsFailed = true;
        // Fresh fetch failed — fall back to bundled/cached values instead of an endless skeleton.
        sectorsReady = true;
      })
      .then(function () {
        if (generation !== weightingGeneration) { delete sectorFetchInFlight[fetchKey]; return; }
        sectorsAuthFetched = true;
        delete sectorFetchInFlight[fetchKey];
        if (sectorsLoadingHorizon === retKey) sectorsLoadingHorizon = null;
        // Re-paint session label after meta (mcapRecentDd) may have advanced.
        renderPulse(lang);
        renderLabels(lang);
      });
    return sectorFetchInFlight[fetchKey];
  }

  function fetchSectors(lang) {
    return fetchSectorsHorizon(lang, pulseHorizonKey);
  }

  function applyRsTop10Payload(j) {
    if (!j || j.error) return;
    dashboardData.rsTop10 = j.top10 || dashboardData.rsTop10;
  }

  function applyMoversPayload(j) {
    if (!j || j.error) return;
    if (j.mcapTop10) dashboardData.mcapTop10 = j.mcapTop10;
    if (j.gainers1dTop10) dashboardData.gainers1dTop10 = j.gainers1dTop10;
    if (j.turnoverTop10) dashboardData.turnoverTop10 = j.turnoverTop10;
    if (j.turnover5dTop10) dashboardData.turnover5dTop10 = j.turnover5dTop10;
    if (j.gainers5dTop10) dashboardData.gainers5dTop10 = j.gainers5dTop10;
    if (j.asOf) dashboardData.asOf = j.asOf;
  }

  function fetchMovers(lang) {
    var url = hubApiUrl('/api/hub_movers');
    if (!url) {
      moversLoading = false;
      moversReady = true;
      renderMovers(lang);
      return Promise.resolve();
    }
    moversLoading = true;
    moversFailed = false;
    renderMovers(lang);
    return fetchWithRetry(url, HUB_API_TIMEOUT_MS, HUB_API_RETRIES, false)
      .then(function (j) {
        if (j && j.error) throw new Error(j.error);
        applyMoversPayload(j);
      })
      .catch(function () {
        moversFailed = true;
        if (swrHold) {
          if (!(dashboardData.mcapTop10 && dashboardData.mcapTop10.length) && swrHold.mcapTop10 && swrHold.mcapTop10.length) {
            dashboardData.mcapTop10 = swrHold.mcapTop10;
          }
          if (!(dashboardData.gainers1dTop10 && dashboardData.gainers1dTop10.length) && swrHold.gainers1dTop10 && swrHold.gainers1dTop10.length) {
            dashboardData.gainers1dTop10 = swrHold.gainers1dTop10;
          }
          if (!(dashboardData.turnoverTop10 && dashboardData.turnoverTop10.length) && swrHold.turnoverTop10 && swrHold.turnoverTop10.length) {
            dashboardData.turnoverTop10 = swrHold.turnoverTop10;
          }
          if (!(dashboardData.turnover5dTop10 && dashboardData.turnover5dTop10.length) && swrHold.turnover5dTop10 && swrHold.turnover5dTop10.length) {
            dashboardData.turnover5dTop10 = swrHold.turnover5dTop10;
          }
          if (!(dashboardData.gainers5dTop10 && dashboardData.gainers5dTop10.length) && swrHold.gainers5dTop10 && swrHold.gainers5dTop10.length) {
            dashboardData.gainers5dTop10 = swrHold.gainers5dTop10;
          }
        }
      })
      .then(function () {
        moversLoading = false;
        moversReady = true;
        if (!moversFailed && dashboardData.mcapTop10 && dashboardData.mcapTop10.length) writeSwr();
        renderMovers(lang);
      });
  }

  function fetchRsTop10(lang) {
    var url = hubApiUrl('/api/hub_rs_top10');
    if (!url) {
      rsTop10Loading = false;
      rsTop10Ready = true;
      renderRsTop10(lang);
      return Promise.resolve();
    }
    rsTop10Loading = true;
    rsTop10Failed = false;
    renderRsTop10(lang);
    return fetchWithRetry(url, HUB_API_TIMEOUT_MS, HUB_API_RETRIES, true)
      .then(function (j) {
        if (j && j.error) throw new Error(j.error);
        applyRsTop10Payload(j);
      })
      .catch(function () {
        rsTop10Failed = true;
        if (!(dashboardData.rsTop10 && dashboardData.rsTop10.length) && swrHold && swrHold.rsTop10 && swrHold.rsTop10.length) {
          dashboardData.rsTop10 = swrHold.rsTop10;
        }
      })
      .then(function () {
        rsTop10Loading = false;
        rsTop10Ready = true;
        if (!rsTop10Failed && dashboardData.rsTop10 && dashboardData.rsTop10.length) writeSwr();
        renderRsTop10(lang);
      });
  }

  function fetchDashboardAndRender(lang, sectorPromise) {
    var sectors = sectorPromise || fetchSectors(lang);
    var trends = fetchTrends(lang, pulseHorizonKey);
    return Promise.all([sectors, trends, fetchRsTop10(lang), fetchMovers(lang)]).then(function () {
      if (!hasHorizonData(pulseHorizonKey)) {
        return fetchSectorsHorizon(lang, pulseHorizonKey);
      }
    }).then(function () {
      if (!sectorsFailed && !rsTop10Failed && !moversFailed) writeSwr();
      sectorsBootstrapping = false;
      if (sectorsLoadingHorizon === pulseHorizonKey) sectorsLoadingHorizon = null;
      // Sector 1D comes only from /api/hub_sectors — no client live overlay.
      renderPulse(lang);
      renderRsTop10(lang);
      renderMovers(lang);
      startHubReturnsTick(lang);
    });
  }

  function init(lang) {
    injectStyles();
    lang = pageLang(lang);
    readPulseHorizon();
    sectorsBootstrapping = true;
    rsTop10Loading = true;
    moversLoading = true;
    var swr = readSwr();
    if (swr) {
      if (swrIsCurrentVersion(swr)) {
        // Same data version as a fresh fetch would return — safe to paint immediately.
        dashboardData.sectors = swr.sectors || {};
        dashboardData.rsTop10 = swr.rsTop10 || [];
        dashboardData.mcapTop10 = swr.mcapTop10 || [];
        dashboardData.gainers1dTop10 = swr.gainers1dTop10 || [];
        dashboardData.turnoverTop10 = swr.turnoverTop10 || [];
        dashboardData.turnover5dTop10 = swr.turnover5dTop10 || [];
        dashboardData.gainers5dTop10 = swr.gainers5dTop10 || [];
        dashboardData.regularSession = swr.regularSession;
        if (swr.asOf) dashboardData.asOf = swr.asOf;
        sectorsReady = Object.keys(dashboardData.sectors).length > 0;
        rsTop10Ready = dashboardData.rsTop10.length > 0;
        moversReady = dashboardData.mcapTop10.length > 0;
      } else {
        // Different (or unknown) data version — keep skeletons until the fresh
        // response lands; use only as a fallback if the fetch fails.
        swrHold = swr;
      }
    }
    Promise.all([loadHubIndex(), loadFx(), loadHubSectorReturns()])
      .then(function () {
        renderLabels(lang);
        enhanceCards(lang);
        renderPulse(lang);
        renderRsTop10(lang);
        renderMovers(lang);
        var sectorFetch = fetchSectorsHorizon(lang, pulseHorizonKey);
        return fetchDashboardAndRender(lang, sectorFetch);
      })
      .catch(function (err) {
        sectorsBootstrapping = false;
        rsTop10Loading = false;
        moversLoading = false;
        sectorsReady = true;
        sectorsAuthFetched = true;
        rsTop10Ready = true;
        moversReady = true;
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[hub_dashboard] init failed', err);
        }
        renderPulse(lang);
        renderRsTop10(lang);
        renderMovers(lang);
      });
  }

  function onLangChange(lang) {
    lang = pageLang(lang);
    readPulseHorizon();
    renderLabels(lang);
    enhanceCards(lang);
    // Avoid flashing "Could not load" before hubData / first fetch finishes.
    if (!hubData && sectorsBootstrapping) return;
    renderPulse(lang);
    renderRsTop10(lang);
    renderMovers(lang);
  }

  if (global.InvestingMapSectorWeighting) global.InvestingMapSectorWeighting.subscribe(function (mode) {
    if (mode === sectorWeighting) return;
    sectorWeighting = mode;
    weightingGeneration += 1;
    dashboardData.sectors = {};
    trendByHorizon = {};
    trendMetaByHorizon = {};
    sectorsReady = false;
    sectorsFailed = false;
    sectorsLoadingHorizon = pulseHorizonKey;
    var lang = pageLang();
    renderLabels(lang);
    renderPulse(lang);
    if (hubData) {
      fetchSectorsHorizon(lang, pulseHorizonKey);
      fetchTrends(lang, pulseHorizonKey);
    }
  });

  global.InvestingMapHubDashboard = {
    init: init,
    refresh: onLangChange,
    loadHubIndex: loadHubIndex,
    renderHubCardTags: function (lang) {
      lang = pageLang(lang);
      SECTOR_ORDER.forEach(function (sid) { renderCardTags(sid, lang); });
    },
  };

  if (document.getElementById('hub-sector-pulse')) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { init(); });
    } else {
      init();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
