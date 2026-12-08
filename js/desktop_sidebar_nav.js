/**
 * Desktop left sidebar: Hub + industry maps (persistent on map pages).
 * Sector list: battery/renewable/nuclear (ex-energy), kconsume/kcontent/cosmetics (ex-kculture), auto, medtech.
 * Bump ?v= when ITEMS change (see scripts/patch_desktop_sidebar.mjs DESKTOP_SIDEBAR_NAV_V).
 */
(function (global) {
  'use strict';

  var SIDEBAR_W = 200;

  var ITEMS = [
    { id: 'home', path: 'index.html', icon: '\u2302', ko: '\uD5C8\uBE0C', en: 'Hub' },
    { id: 'bigchip', path: 'bigchip/korea_bigchip_map.html', icon: "🏆", ko: "삼성전자/하이닉스", en: "Samsung/SK hynix" },
    { id: 'semifront', path: 'semiconductor/korea_semiconductor_front_map.html', icon: "💠", ko: "반도체 전공정", en: "Semiconductor Front-end" },
    { id: 'semiback', path: 'semiconductor/korea_semiconductor_back_map.html', icon: "💠", ko: "반도체 후공정·패키징", en: "Semiconductor Back-end & Packaging" },
    { id: 'elec', path: 'elec/korea_elec_map.html', icon: "💡", ko: "전기·전자", en: "Electrical & Electronics" },
    { id: 'software', path: 'software/korea_software_map.html', icon: "💻", ko: "IT·소프트웨어", en: "IT & Software" },
    { id: 'telecom', path: 'telecom/korea_telecom_map.html', icon: "📡", ko: "통신/네트워크", en: "Telecom" },
    { id: 'robot', path: 'robot/korea_robot_map.html', icon: "🤖", ko: "로봇", en: "Robot" },
    { id: 'auto', path: 'auto/korea_auto_map.html', icon: "🚗", ko: "자동차", en: "Auto" },
    { id: 'battery', path: 'battery/korea_battery_map.html', icon: "🔋", ko: "2차전지", en: "Battery" },
    { id: 'renewable', path: 'renewable/korea_renewable_map.html', icon: "🌱", ko: "신재생", en: "Renewable" },
    { id: 'nuclear', path: 'nuclear/korea_nuclear_map.html', icon: "⚛", ko: "원전", en: "Nuclear" },
    { id: 'powergrid', path: 'powergrid/korea_powergrid_map.html', icon: "🔌", ko: "전력설비", en: "Power Equip." },
    { id: 'chemical', path: 'chemical/korea_chemical_map.html', icon: "⚗️", ko: "화학·정유", en: "Chemicals & Refining" },
    { id: 'metal', path: 'metal/korea_metal_map.html', icon: "⚙️", ko: "철강·비철금속", en: "Steel & Nonferrous" },
    { id: 'construction', path: 'construction/korea_construction_map.html', icon: "🏗️", ko: "건설/기계", en: "Construction & Machinery" },
    { id: 'ship', path: 'ship/korea_ship_map.html', icon: "⚓", ko: "조선·기자재", en: "Shipbuilding & Equipment" },
    { id: 'defense', path: 'defense/korea_defense_map.html', icon: "🛰️", ko: "방산/우주", en: "Defense & Space" },
    { id: 'shipping', path: 'shipping/korea_shipping_map.html', icon: "🚢", ko: "해운·물류", en: "Shipping & Logistics" },
    { id: 'travel', path: 'travel/korea_travel_map.html', icon: "✈️", ko: "여행·레저·항공", en: "Travel & Airlines" },
    { id: 'kconsume', path: 'kconsume/korea_kconsume_map.html', icon: "🛒", ko: "소비/유통", en: "Consumer/Retail" },
    { id: 'gaming', path: 'kcontent/korea_kcontent_game_map.html', icon: "🎮", ko: "게임", en: "Gaming" },
    { id: 'kcontent', path: 'kcontent/korea_kcontent_media_map.html', icon: "🎬", ko: "엔터테인먼트·미디어", en: "Entertainment & Media" },
    { id: 'cosmetics', path: 'cosmetics/korea_cosmetics_map.html', icon: "💄", ko: "화장품/미용기기", en: "Cosmetics" },
    { id: 'medtech', path: 'medtech/korea_medtech_map.html', icon: "🩺", ko: "의료기기/헬스케어", en: "MedTech" },
    { id: 'bio', path: 'bio/korea_bio_map.html', icon: "🧬", ko: "바이오", en: "Bio" },
    { id: 'banking', path: 'finance/korea_finance_bank_map.html', icon: "🏦", ko: "은행", en: "Banking" },
    { id: 'securities', path: 'finance/korea_finance_securities_map.html', icon: "📈", ko: "증권", en: "Securities" },
    { id: 'insurance', path: 'finance/korea_finance_insurance_map.html', icon: "🛡️", ko: "보험", en: "Insurance" },
    { id: 'holdings', path: 'holdings/korea_holdings_map.html', icon: "🏢", ko: "지주사", en: "Holdings" },
  ];

  function pageLang(lang) {
    if (lang === 'en' || lang === 'ko') return lang;
    var l = document.documentElement.getAttribute('lang');
    if (l === 'en' || l === 'ko') return l;
    try {
      var q = new URLSearchParams(window.location.search).get('lang');
      if (q === 'en' || q === 'ko') return q;
      var s = localStorage.getItem('im_lang');
      if (s === 'en' || s === 'ko') return s;
    } catch (e) {}
    return 'ko';
  }

  function pathPrefix() {
    var path = window.location.pathname.replace(/\\/g, '/');
    if (/\/(bigchip|semiconductor|elec|software|telecom|robot|auto|battery|renewable|nuclear|powergrid|chemical|metal|construction|ship|defense|shipping|travel|kconsume|kcontent|cosmetics|medtech|bio|finance|holdings|energy|ess|kculture)\//i.test(path)) return '../';
    return '';
  }

  function detectActiveId() {
    var path = window.location.pathname.replace(/\\/g, '/').toLowerCase();
    if (path.indexOf('/bigchip/') !== -1) return 'bigchip';
    if (path.indexOf('korea_semiconductor_front_map') !== -1) return 'semifront';
    if (path.indexOf('korea_semiconductor_back_map') !== -1) return 'semiback';
    if (path.indexOf('/semiconductor/') !== -1) return 'semi';
    if (path.indexOf('/bio/') !== -1) return 'bio';
    if (path.indexOf('/shipping/') !== -1) return 'shipping';
    if (path.indexOf('/ship/') !== -1) return 'ship';
    if (path.indexOf('/defense/') !== -1) return 'defense';
    if (path.indexOf('/robot/') !== -1) return 'robot';
    if (path.indexOf('/auto/') !== -1) return 'auto';
    if (path.indexOf('/medtech/') !== -1) return 'medtech';
    if (path.indexOf('/battery/') !== -1) return 'battery';
    if (path.indexOf('/ess/') !== -1) return 'battery';
    if (path.indexOf('/renewable/') !== -1) return 'renewable';
    if (path.indexOf('/nuclear/') !== -1) return 'nuclear';
    if (path.indexOf('/energy/') !== -1) return 'battery';
    if (path.indexOf('/powergrid/') !== -1) return 'powergrid';
    if (path.indexOf('/kconsume/') !== -1) return 'kconsume';
    if (path.indexOf('/cosmetics/') !== -1) return 'cosmetics';
    if (path.includes('korea_kcontent_game_map')) return 'gaming';
    if (path.indexOf('/kcontent/') !== -1) return 'kcontent';
    if (path.indexOf('/kculture/') !== -1) return 'kconsume';
    if (path.includes('korea_finance_bank_map')) return 'banking';
    if (path.includes('korea_finance_securities_map')) return 'securities';
    if (path.includes('korea_finance_insurance_map')) return 'insurance';
    if (path.indexOf('/finance/') !== -1) return 'finance';
    if (path.indexOf('/construction/') !== -1) return 'construction';
    if (path.indexOf('/software/') !== -1) return 'software';
    if (path.indexOf('/holdings/') !== -1) return 'holdings';
    if (path.indexOf('/telecom/') !== -1) return 'telecom';
    if (path.indexOf('/chemical/') !== -1) return 'chemical';
    if (path.indexOf('/travel/') !== -1) return 'travel';
    if (path.indexOf('/elec/') !== -1) return 'elec';
    if (path.indexOf('/machinery/') !== -1) return 'machinery';
    if (path.indexOf('/metal/') !== -1) return 'metal';
    if (path === '/' || /\/index\.html$/.test(path)) return 'home';
    return '';
  }

  function navLabel(item, lang) {
    if (lang === 'en') return item.enShort || item.en;
    return item.koShort || item.ko;
  }

  function normalizeTab(t) {
    if (!t) return 'table';
    if (t === 'graph') return 'netmap';
    if (
      t === 'heatmap' ||
      t === 'momentum' ||
      t === 'supply-matrix' ||
      t === 'volatility' ||
      t === 'perfcalendar' ||
      t === 'valuation' ||
      t === 'netmap' ||
      t === 'table'
    ) {
      return t;
    }
    return 'table';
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

  function itemHref(item, prefix, qs) {
    var href = prefix + item.path + qs;
    if (item.id === 'home') return href;
    return applyMapTabToHref(href);
  }

  function isSectorMapLink(anchor) {
    if (!anchor || anchor.tagName !== 'A') return false;
    if (anchor.classList && anchor.classList.contains('im-side-brand')) return false;
    var href = anchor.getAttribute('href') || '';
    if (!href || href.charAt(0) === '#') return false;
    if (/(?:^|\/)index\.html(?:\?|$)/.test(href)) return false;
    return true;
  }

  function bindTabPreserve(root) {
    if (!root || root.getAttribute('data-im-tab-preserve') === '1') return;
    root.setAttribute('data-im-tab-preserve', '1');
    function onNav(ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest('a.im-side-link') : null;
      if (!a || !root.contains(a) || !isSectorMapLink(a)) return;
      var href = a.getAttribute('href') || '';
      var next = applyMapTabToHref(href);
      if (next && next !== href) a.setAttribute('href', next);
    }
    root.addEventListener('pointerdown', onNav, true);
    root.addEventListener('click', onNav, true);
  }

  function injectStyles() {
    if (document.getElementById('im-desktop-sidebar-css')) return;
    var css =
      ':root{--im-sidebar-w:' + SIDEBAR_W + 'px}' +
      '.im-desktop-sidebar{display:none}' +
      '@media (min-width:769px){' +
      '.im-desktop-sidebar{display:flex;flex-direction:column;position:fixed;left:0;top:0;bottom:0;width:var(--im-sidebar-w);z-index:130;background:linear-gradient(180deg,var(--header-g0),var(--header-g1));border-right:1px solid var(--border);padding:14px 10px 16px;overflow-y:auto}' +
      'body.im-has-desktop-sidebar{padding-left:var(--im-sidebar-w)}' +
      '.im-side-brand{display:flex;align-items:center;gap:9px;padding:6px 8px 14px;margin-bottom:6px;text-decoration:none;color:var(--text);border-bottom:1px solid var(--border)}' +
      '.im-side-brand-mark{width:26px;height:26px;border-radius:7px;background:linear-gradient(135deg,#1f6feb,#58a6ff);flex-shrink:0;box-shadow:0 2px 8px rgba(88,166,255,.22)}' +
      '.im-side-brand-name{font-size:13px;font-weight:700;letter-spacing:-.2px;line-height:1.25}' +
      '.im-side-nav{display:flex;flex-direction:column;gap:3px;flex:1}' +
      '.im-side-link{display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:10px;text-decoration:none;color:var(--text-muted);font-size:13px;font-weight:600;line-height:1.2;transition:background .15s,color .15s}' +
      '.im-side-link:hover{background:var(--surface2);color:var(--text)}' +
      '.im-side-link.is-active{background:color-mix(in srgb,var(--accent) 14%,var(--surface2));color:var(--accent)}' +
      '.im-side-icon{font-size:17px;line-height:1;width:22px;text-align:center;flex-shrink:0}' +
      '.im-side-icon--home{font-size:20px}' +
      '.im-side-label{min-width:0;word-break:keep-all}' +
      '.sector-nav{display:none!important}' +
      '.header .header-actions{justify-content:flex-end}' +
      '}' +
      '@media (max-width:768px){body.im-has-desktop-sidebar{padding-left:0}}';
    var el = document.createElement('style');
    el.id = 'im-desktop-sidebar-css';
    el.textContent = css;
    document.head.appendChild(el);
  }

  function render(lang) {
    injectStyles();
    document.body.classList.add('im-has-desktop-sidebar');
    var l = pageLang(lang);
    var prefix = pathPrefix();
    var active = detectActiveId();
    var qs = '?lang=' + encodeURIComponent(l);
    var brandName = l === 'en' ? 'Investing Map' : 'Investing Map';
    var navLabelText = l === 'en' ? 'Industry maps' : '\uC0B0\uC5C5 \uC9C0\uB3C4';

    var aside = document.getElementById('im-desktop-sidebar');
    if (!aside) {
      aside = document.createElement('aside');
      aside.id = 'im-desktop-sidebar';
      aside.className = 'im-desktop-sidebar';
      document.body.insertBefore(aside, document.body.firstChild);
    }
    aside.setAttribute('aria-label', navLabelText);

    var links = ITEMS.map(function (item) {
      var label = navLabel(item, l);
      var cls = 'im-side-link' + (item.id === active ? ' is-active' : '');
      var iconCls = 'im-side-icon' + (item.id === 'home' ? ' im-side-icon--home' : '');
      var href = itemHref(item, prefix, qs);
      if (item.id === active) {
        return '<span class="' + cls + '" aria-current="page">' +
          '<span class="' + iconCls + '" aria-hidden="true">' + item.icon + '</span>' +
          '<span class="im-side-label">' + label + '</span></span>';
      }
      return '<a class="' + cls + '" href="' + href + '">' +
        '<span class="' + iconCls + '" aria-hidden="true">' + item.icon + '</span>' +
        '<span class="im-side-label">' + label + '</span></a>';
    }).join('');

    aside.innerHTML =
      '<a class="im-side-brand" href="' + prefix + 'index.html' + qs + '">' +
      '<span class="im-side-brand-mark" aria-hidden="true"></span>' +
      '<span class="im-side-brand-name">' + brandName + '</span></a>' +
      '<nav class="im-side-nav">' + links + '</nav>';
    bindTabPreserve(aside);
  }

  function init() {
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  global.InvestingMapDesktopSidebar = {
    ITEMS: ITEMS,
    render: render,
    detectActiveId: detectActiveId,
  };
})(typeof window !== 'undefined' ? window : globalThis);
