/**
 * Cross-industry navigation in map page headers (left of Hub link).
 */
(function (global) {
  'use strict';

  var SECTORS = [
    { id: 'bigchip', path: '../bigchip/korea_bigchip_map.html', ko: "삼성전자/하이닉스", en: "Samsung/SK hynix" },
    { id: 'semifront', path: '../semiconductor/korea_semiconductor_front_map.html', ko: "반도체 전공정", en: "Semiconductor Front-end" },
    { id: 'semiback', path: '../semiconductor/korea_semiconductor_back_map.html', ko: "반도체 후공정·패키징", en: "Semiconductor Back-end & Packaging" },
    { id: 'elec', path: '../elec/korea_elec_map.html', ko: "전기·전자", en: "Electrical & Electronics" },
    { id: 'software', path: '../software/korea_software_map.html', ko: "IT·소프트웨어", en: "IT & Software" },
    { id: 'telecom', path: '../telecom/korea_telecom_map.html', ko: "통신/네트워크", en: "Telecom" },
    { id: 'robot', path: '../robot/korea_robot_map.html', ko: "로봇", en: "Robot" },
    { id: 'auto', path: '../auto/korea_auto_map.html', ko: "자동차", en: "Auto" },
    { id: 'battery', path: '../battery/korea_battery_map.html', ko: "2차전지", en: "Battery" },
    { id: 'renewable', path: '../renewable/korea_renewable_map.html', ko: "신재생", en: "Renewable" },
    { id: 'nuclear', path: '../nuclear/korea_nuclear_map.html', ko: "원전", en: "Nuclear" },
    { id: 'powergrid', path: '../powergrid/korea_powergrid_map.html', ko: "전력설비", en: "Power Equip." },
    { id: 'chemical', path: '../chemical/korea_chemical_map.html', ko: "화학·정유", en: "Chemicals & Refining" },
    { id: 'metal', path: '../metal/korea_metal_map.html', ko: "철강·비철금속", en: "Steel & Nonferrous" },
    { id: 'construction', path: '../construction/korea_construction_map.html', ko: "건설/기계", en: "Construction & Machinery" },
    { id: 'ship', path: '../ship/korea_ship_map.html', ko: "조선·기자재", en: "Shipbuilding & Equipment" },
    { id: 'defense', path: '../defense/korea_defense_map.html', ko: "방산/우주", en: "Defense & Space" },
    { id: 'shipping', path: '../shipping/korea_shipping_map.html', ko: "해운·물류", en: "Shipping & Logistics" },
    { id: 'travel', path: '../travel/korea_travel_map.html', ko: "여행·레저·항공", en: "Travel & Airlines" },
    { id: 'kconsume', path: '../kconsume/korea_kconsume_map.html', ko: "소비/유통", en: "Consumer/Retail" },
    { id: 'gaming', path: '../kcontent/korea_kcontent_game_map.html', ko: "게임", en: "Gaming" },
    { id: 'kcontent', path: '../kcontent/korea_kcontent_media_map.html', ko: "엔터테인먼트·미디어", en: "Entertainment & Media" },
    { id: 'cosmetics', path: '../cosmetics/korea_cosmetics_map.html', ko: "화장품/미용기기", en: "Cosmetics" },
    { id: 'medtech', path: '../medtech/korea_medtech_map.html', ko: "의료기기/헬스케어", en: "MedTech" },
    { id: 'bio', path: '../bio/korea_bio_map.html', ko: "바이오", en: "Bio" },
    { id: 'banking', path: '../finance/korea_finance_bank_map.html', ko: "은행", en: "Banking" },
    { id: 'securities', path: '../finance/korea_finance_securities_map.html', ko: "증권", en: "Securities" },
    { id: 'insurance', path: '../finance/korea_finance_insurance_map.html', ko: "보험", en: "Insurance" },
    { id: 'holdings', path: '../holdings/korea_holdings_map.html', ko: "지주사", en: "Holdings" },
  ];

  function navLabel(s, lang, mobile) {
    if (lang === 'en') return (mobile && s.enShort) ? s.enShort : s.en;
    return (mobile && s.koShort) ? s.koShort : s.ko;
  }

  function injectSectorNavStyles() {
    if (document.getElementById('im-sector-nav-css')) return;
    var css =
      '.sector-nav{display:flex;flex-wrap:wrap;gap:4px;align-items:center;justify-content:flex-end;max-width:min(560px,72vw);flex:1 1 auto}' +
      '.sector-nav a,.sector-nav .is-current{display:inline-flex;align-items:center;padding:4px 8px;background:var(--surface2);border:1px solid var(--border);border-radius:14px;color:var(--text-muted);text-decoration:none;font-size:11px;font-weight:600;line-height:1.2;white-space:nowrap;transition:all .2s}' +
      '.sector-nav a:hover{border-color:var(--accent);color:var(--text)}' +
      '.sector-nav .is-current{border-color:var(--accent);color:var(--accent);background:color-mix(in srgb,var(--accent) 12%,var(--surface2))}' +
      '.sector-nav .hub-back{display:inline-flex;align-items:center;gap:2px}' +
      '@media (max-width:768px){.sector-nav{display:none!important}}';
    var el = document.createElement('style');
    el.id = 'im-sector-nav-css';
    el.textContent = css;
    document.head.appendChild(el);
  }

  var PUBLIC_TABS = {
    heatmap: 1,
    momentum: 1,
    'supply-matrix': 1,
    volatility: 1,
    perfcalendar: 1,
    valuation: 1,
    netmap: 1,
    table: 1,
  };

  function normalizeTab(t) {
    if (!t) return 'table';
    if (t === 'graph') {
      try {
        if (typeof document !== 'undefined' && document.getElementById('tab-btn-netmap')) return 'netmap';
      } catch (e) {}
      return 'netmap';
    }
    return PUBLIC_TABS[t] ? t : 'table';
  }

  function currentMapTab() {
    try {
      if (global.InvestingMapTabState && typeof global.InvestingMapTabState.getTab === 'function') {
        return normalizeTab(global.InvestingMapTabState.getTab());
      }
    } catch (e) {}
    try {
      return normalizeTab(localStorage.getItem('im_map_tab'));
    } catch (e2) {}
    return 'table';
  }

  /** Preserve current map tab across sector hops; never forward ticker. */
  function applyMapTabToHref(href) {
    var tab = currentMapTab();
    try {
      var u = new URL(href, window.location.href);
      u.searchParams.delete('ticker');
      if (tab === 'table') u.searchParams.delete('tab');
      else u.searchParams.set('tab', tab);
      return u.pathname + u.search + u.hash;
    } catch (e) {
      var cleaned = String(href || '').replace(/([?&])ticker=[^&]*/g, '$1').replace(/[?&]$/, '');
      if (tab === 'table') {
        return cleaned
          .replace(/([?&])tab=(heatmap|momentum|supply-matrix|volatility-candles|volatility|perfcalendar|valuation|netmap|graph|table)\b/g, '$1')
          .replace(/[?&]$/, '');
      }
      try {
        var u2 = new URL(cleaned, window.location.href);
        u2.searchParams.set('tab', tab);
        return u2.pathname + u2.search + u2.hash;
      } catch (e2) {
        var sep = cleaned.indexOf('?') >= 0 ? '&' : '?';
        return cleaned + sep + 'tab=' + encodeURIComponent(tab);
      }
    }
  }

  function sectorHref(path, qs) {
    return applyMapTabToHref(path + qs);
  }

  function bindTabPreserve(nav) {
    if (!nav || nav.getAttribute('data-im-tab-preserve') === '1') return;
    nav.setAttribute('data-im-tab-preserve', '1');
    function onNav(ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest('a') : null;
      if (!a || !nav.contains(a)) return;
      if (a.classList && a.classList.contains('hub-back')) return;
      var href = a.getAttribute('href') || '';
      if (!href || href.charAt(0) === '#' || /(?:^|\/)index\.html(?:\?|$)/.test(href)) return;
      var next = applyMapTabToHref(href);
      if (next && next !== href) a.setAttribute('href', next);
    }
    nav.addEventListener('pointerdown', onNav, true);
    nav.addEventListener('click', onNav, true);
  }

  function render(currentId, lang, mobile) {
    injectSectorNavStyles();
    var nav = document.getElementById('sector-nav');
    if (!nav) return;
    var isEn = lang === 'en';
    var compact = mobile != null ? mobile : (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width:768px)').matches);
    nav.setAttribute('aria-label', isEn ? 'Industry maps' : '\uC0B0\uC5C5 \uC9C0\uB3C4');
    var qs = '?lang=' + encodeURIComponent(lang || 'ko');
    var hubLabel = isEn ? 'Hub' : '\uD5C8\uBE0C';
    var hubHtml =
      '<a class="hub-back" id="hub-back" href="../index.html' + qs + '">' +
      '<span aria-hidden="true">\u2190</span> <span id="hub-link-label">' + hubLabel + '</span></a>';
    nav.innerHTML = hubHtml + SECTORS.map(function (s) {
      var label = navLabel(s, lang || 'ko', compact);
      if (s.id === currentId) {
        return '<span class="is-current" aria-current="page">' + label + '</span>';
      }
      return '<a href="' + sectorHref(s.path, qs) + '" title="' + label + '">' + label + '</a>';
    }).join('');
    bindTabPreserve(nav);
  }

  global.InvestingMapSectorNav = {
    SECTORS: SECTORS,
    render: render
  };
})(typeof window !== 'undefined' ? window : globalThis);
