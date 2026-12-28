/**
 * RS × rolling price-position bubble matrix for sector map pages.
 * x = RS, y = price position, radius = daily turnover, color = 1D return.
 */
(function (global) {
  'use strict';

  var lastOpts = null;
  var resizeObs = null;
  var observedEl = null;
  var resizeTimer = null;
  var visibilityBound = false;
  var selectedYMode = '5d';
  var YMODES = ['5d', '10d', '20d', '50d', 'avg'];
  var YMODE_STORAGE = 'im_mm_ymode';
  var XMODES = ['rs5', 'rs10', 'rs20', 'rs50', 'avg'];
  var AVERAGE_PERIODS = [50, 20, 10, 5];
  var AVERAGE_WEIGHTS = [0.4, 0.3, 0.2, 0.1];
  var selectedXMode = 'rs20';
  try { selectedXMode = XMODES.indexOf(global.localStorage.getItem('im_mm_xmode')) >= 0 ? global.localStorage.getItem('im_mm_xmode') : 'rs20'; } catch (e) {}
  var CHG_CLIP = 15;
  var CHG_RANGE = ['#c62828', '#e53935', '#8e3a3a', '#2a2e38', '#2e7d32', '#43a047', '#00c853'];
  var CONTRAST_EXP = 0.55;

  var COPY = {
    ko: {
      xAxis: 'RS',
      yAxis: '5D BOX',
      mode5d: '5D BOX',
      mode10d: '10D BOX',
      mode20d: '20D BOX',
      y5d: '5D BOX',
      y10d: '10D BOX',
      y20d: '20D BOX',
      y50d: '50D BOX',
      yavg: '평균',
      xavg: 'RS 평균',
      leader: '주도(강세)',
      pullback: '되돌림주의',
      emerging: '신규부상',
      lagging: '소외',
      turnover: '당일 거래대금',
      change: '당일 등락률',
      position: '주가 위치',
      noData: 'RS·주가 위치·거래대금 데이터가 있는 종목이 없습니다.',
      legend: '색 = 당일 등락률 · 크기 = 당일 거래대금 · 세로선 = 시장지수 RS · 섹터 RS (기간 시작 시가총액 가중)',
    },
    en: {
      xAxis: 'RS',
      yAxis: '5D BOX',
      mode5d: '5D BOX',
      mode10d: '10D BOX',
      mode20d: '20D BOX',
      y5d: '5D BOX',
      y10d: '10D BOX',
      y20d: '20D BOX',
      y50d: '50D BOX',
      yavg: 'Average',
      xavg: 'RS Average',
      leader: 'Leading (strong)',
      pullback: 'Pullback risk',
      emerging: 'Emerging',
      lagging: 'Lagging',
      turnover: 'Daily turnover',
      change: '1-day return',
      position: 'Price position',
      noData: 'No companies have RS, price-position and turnover data.',
      legend: 'Color = 1-day return · size = daily turnover · vertical lines = market/sector RS (period-start cap weighted)',
    },
  };

  function isFiniteNumber(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function clamp100(value) {
    return Math.max(0, Math.min(100, value));
  }

  function normalizeYMode(mode) {
    return YMODES.indexOf(mode) >= 0 ? mode : '5d';
  }

  function loadYMode() {
    try {
      if (global.localStorage) {
        return normalizeYMode(localStorage.getItem(YMODE_STORAGE));
      }
    } catch (e) {}
    return '5d';
  }

  function saveYMode(mode) {
    try {
      if (global.localStorage) localStorage.setItem(YMODE_STORAGE, normalizeYMode(mode));
    } catch (e) {}
  }

  selectedYMode = loadYMode();
  var searchQ = '';
  var tabSearchCtrl = null;
  var lastSearchItems = [];
  var lastSearchCompanies = [];

  function tabSearchLib() {
    return global.InvestingMapTabSearch || null;
  }

  function matchOpacity(isMatch, hasQuery) {
    if (!hasQuery) return 1;
    return isMatch ? 1 : 0.15;
  }

  function visibleMomentumTickers(container) {
    var set = new Set();
    if (!container) return set;
    container.querySelectorAll('g.im-mm-node[data-ticker]').forEach(function (el) {
      var t = el.getAttribute('data-ticker');
      if (t) set.add(String(t));
    });
    return set;
  }

  function appendMomentumSearchLabel(node, item, lang) {
    if (!node || !item || node.querySelector('text')) return;
    var circle = node.querySelector('.im-mm-bubble');
    var r = circle ? parseFloat(circle.getAttribute('r')) || item.radius : item.radius;
    var labelR =
      global.InvestingMapTurnoverRadius && global.InvestingMapTurnoverRadius.hoverRadius
        ? global.InvestingMapTurnoverRadius.hoverRadius(r)
        : Math.max(r * 1.4, 18);
    var label = bubbleLabelText(item.company, lang, labelR);
    d3.select(node)
      .append('text')
      .attr('class', 'im-mm-search-label')
      .attr('text-anchor', 'middle')
      .attr('dy', '.35em')
      .attr('fill', '#f0f3f6')
      .attr('stroke', 'rgba(0,0,0,.55)')
      .attr('stroke-width', 2)
      .style('paint-order', 'stroke')
      .attr('font-size', label.fontSize)
      .attr('font-weight', 700)
      .attr('pointer-events', 'none')
      .text(label.text);
  }

  function applySearchHighlight(container, companies, items, lang) {
    var lib = tabSearchLib();
    if (!container) return;
    var q = String(searchQ || '').trim();
    var hasQuery = !!q;
    var byTicker = {};
    (companies || []).forEach(function (c) {
      if (c && c.ticker) byTicker[String(c.ticker)] = c;
    });
    var itemByTicker = {};
    (items || []).forEach(function (it) {
      if (it && it.company && it.company.ticker) itemByTicker[String(it.company.ticker)] = it;
    });

    container.querySelectorAll('g.im-mm-node[data-ticker]').forEach(function (node) {
      var ticker = node.getAttribute('data-ticker');
      var c = byTicker[ticker];
      var isMatch = !!(hasQuery && lib && c && lib.matches(c, q));
      var bubble = node.querySelector('.im-mm-bubble');
      node.querySelectorAll('text.im-mm-search-label').forEach(function (lbl) {
        if (lbl.parentNode) lbl.parentNode.removeChild(lbl);
      });
      node.style.opacity = hasQuery ? String(matchOpacity(isMatch, true)) : '';
      if (bubble) {
        if (!bubble.getAttribute('data-base-stroke')) {
          bubble.setAttribute('data-base-stroke', bubble.getAttribute('stroke') || 'rgba(255,255,255,.38)');
          bubble.setAttribute('data-base-stroke-width', bubble.getAttribute('stroke-width') || '1');
          var baseR = bubble.getAttribute('data-base-r');
          if (!baseR) bubble.setAttribute('data-base-r', bubble.getAttribute('r') || '10');
        }
        if (hasQuery) {
          node.classList.remove('im-mm-focus');
          if (isMatch) {
            bubble.setAttribute('stroke', lib.MATCH_STROKE);
            bubble.setAttribute('stroke-width', String(lib.MATCH_STROKE_WIDTH));
          } else {
            bubble.setAttribute('stroke', bubble.getAttribute('data-base-stroke'));
            bubble.setAttribute('stroke-width', bubble.getAttribute('data-base-stroke-width') || '1');
            bubble.setAttribute('r', bubble.getAttribute('data-base-r'));
          }
        } else {
          bubble.setAttribute('stroke', bubble.getAttribute('data-base-stroke') || 'rgba(255,255,255,.38)');
          bubble.setAttribute('stroke-width', bubble.getAttribute('data-base-stroke-width') || '1');
          bubble.setAttribute('r', bubble.getAttribute('data-base-r') || bubble.getAttribute('r'));
        }
      }
      if (hasQuery && isMatch && !node.querySelector('text')) {
        appendMomentumSearchLabel(node, itemByTicker[ticker], lang);
      }
      if (hasQuery && isMatch) {
        node.querySelectorAll('text').forEach(function (t) {
          t.style.opacity = '1';
          t.style.display = '';
        });
      }
    });

    if (tabSearchCtrl && lib && hasQuery) {
      var classified = lib.classifyChartHits(companies, visibleMomentumTickers(container), q);
      if (classified.chartHits.length) {
        tabSearchCtrl.setStatus(classified.chartHits.length, { query: classified.query });
      } else if (classified.nameOnlyHits.length) {
        tabSearchCtrl.setStatus(0, { notOnChart: true, query: classified.query });
      } else {
        tabSearchCtrl.setStatus(0, { query: classified.query });
      }
    } else if (tabSearchCtrl && !hasQuery) {
      tabSearchCtrl.setStatus(0, { query: '' });
    }
  }

  function scrollFirstChartSearchHit(container, companies) {
    var lib = tabSearchLib();
    var q = String(searchQ || '').trim();
    if (!lib || !q || !container) return;
    var hits = lib.classifyChartHits(companies, visibleMomentumTickers(container), q);
    if (hits.chartHits.length !== 1) return;
    var tile = container.querySelector('g.im-mm-node[data-ticker="' + hits.chartHits[0].ticker + '"]');
    lib.scrollIntoViewIfNeeded(tile);
  }

  function ensureTabSearchRow(wrap, tabs, container, lang) {
    var lib = tabSearchLib();
    if (!lib || !wrap || !tabs) return;
    var row = wrap.querySelector('.mm-tab-search-row');
    if (!row) {
      row = document.createElement('div');
      row.className = 'im-tab-search-row mm-tab-search-row';
    }
    if (tabs.parentNode !== row) row.appendChild(tabs);
    if (row.parentNode !== wrap || (container && row.nextSibling !== container)) {
      if (container && wrap.contains(container)) wrap.insertBefore(row, container);
      else wrap.appendChild(row);
    }
    if (!tabSearchCtrl) {
      tabSearchCtrl = lib.create({
        container: row,
        lang: lang,
        onQuery: function (next) {
          onUserSearchQuery(next);
        },
        onEnter: function (next) {
          onUserSearchQuery(next);
        },
      });
    } else {
      tabSearchCtrl.setLang(lang);
      if (tabSearchCtrl.el.parentNode !== row) row.appendChild(tabSearchCtrl.el);
      tabSearchCtrl.setQuery(searchQ);
    }
  }

  function weightedAverage(valueForPeriod) {
    var values = AVERAGE_PERIODS.map(valueForPeriod);
    if (!values.every(isFiniteNumber)) return null;
    return values.reduce(function (total, value, index) {
      return total + value * AVERAGE_WEIGHTS[index];
    }, 0);
  }

  function rsValue(row, mode, prefix) {
    if (!row) return null;
    if (mode !== 'avg') return row[prefix + mode.slice(2)];
    return weightedAverage(function (period) { return row[prefix + period]; });
  }

  function rawBoxPosition(company, mode) {
    var last = company.quoteLast;
    var high = company['high' + mode];
    var low = company['low' + mode];
    if (!isFiniteNumber(last) || !isFiniteNumber(high) || !isFiniteNumber(low) || high <= low) return null;
    return ((last - low) / (high - low)) * 100;
  }

  function pricePosition(company, mode) {
    if (!company) return null;
    mode = normalizeYMode(mode || selectedYMode);
    var raw = mode === 'avg'
      ? weightedAverage(function (period) { return rawBoxPosition(company, period + 'd'); })
      : rawBoxPosition(company, mode);
    if (!isFiniteNumber(raw)) return null;
    return { raw: raw, plot: clamp100(raw), mode: mode };
  }

  function datum(company, mode, xMode) {
    var rs = xMode === 'avg' ? rsValue(company, xMode, 'rs') : company && company[xMode || 'rs'];
    if (!company || !isFiniteNumber(rs) || !isFiniteNumber(company.turnoverWon)) return null;
    var position = pricePosition(company, mode);
    if (position == null) return null;
    return {
      company: company,
      rs: clamp100(rs),
      position: position.plot,
      rawPosition: position.raw,
      yMode: position.mode,
      turnover: Math.max(0, company.turnoverWon),
      change: isFiniteNumber(company.chg1dPct) ? company.chg1dPct : null,
    };
  }

  function labelsFor(opts, mode) {
    var lang = opts.lang === 'en' ? 'en' : 'ko';
    var base = COPY[lang];
    var supplied = opts.labels || {};
    var out = {};
    Object.keys(base).forEach(function (key) {
      out[key] = supplied[key] || base[key];
    });
    mode = normalizeYMode(mode || selectedYMode);
    var yKey = 'y' + mode;
    out.yAxis = out[yKey] || out.y5d;
    out.position = out.yAxis;
    // Keep the shared guide description current when pages supply older copy.
    out.legend = base.legend;
    out.xAxis = selectedXMode === 'avg' ? out.xavg : selectedXMode.toUpperCase();
    return out;
  }

  function displayName(company, lang) {
    return lang === 'en' && company.nameEn
      ? company.nameEn
      : company.name || company.nameKo || company.ticker || '';
  }

  function bubbleLabelText(company, lang, radius) {
    var name = displayName(company, lang);
    var fontSize = Math.max(8, Math.min(12, radius * 0.5));
    var maxChars = Math.floor((radius * 2) / (fontSize * 0.62));
    if (name.length > maxChars) {
      name = name.slice(0, Math.max(1, maxChars - 1)) + '…';
    }
    return { text: name, fontSize: fontSize };
  }

  function formatPct(value, digits) {
    if (!isFiniteNumber(value)) return '—';
    var sign = value > 0 ? '+' : value < 0 ? '\u2212' : '';
    return sign + Math.abs(value).toFixed(digits == null ? 1 : digits) + '%';
  }

  function formatTurnover(value, lang) {
    if (!isFiniteNumber(value)) return '—';
    if (lang === 'en') {
      if (value >= 1e12) return '₩' + (value / 1e12).toFixed(2) + 'T';
      if (value >= 1e9) return '₩' + (value / 1e9).toFixed(1) + 'B';
      if (value >= 1e6) return '₩' + (value / 1e6).toFixed(1) + 'M';
      return '₩' + Math.round(value).toLocaleString('en-US');
    }
    if (value >= 1e12) return (value / 1e12).toFixed(2) + '조원';
    if (value >= 1e8) return (value / 1e8).toFixed(1) + '억원';
    if (value >= 1e4) return (value / 1e4).toFixed(1) + '만원';
    return Math.round(value).toLocaleString('ko-KR') + '원';
  }

  function fallbackColor(pct) {
    if (!isFiniteNumber(pct)) return '#2a2e38';
    var x = Math.max(-CHG_CLIP, Math.min(CHG_CLIP, pct)) / CHG_CLIP;
    var mapped = (x < 0 ? -1 : 1) * Math.pow(Math.abs(x), CONTRAST_EXP);
    var pos = ((mapped + 1) / 2) * (CHG_RANGE.length - 1);
    var index = Math.floor(pos);
    if (index >= CHG_RANGE.length - 1) return CHG_RANGE[CHG_RANGE.length - 1];
    var fraction = pos - index;
    var a = d3.rgb(CHG_RANGE[index]);
    var b = d3.rgb(CHG_RANGE[index + 1]);
    return d3
      .rgb(
        a.r + (b.r - a.r) * fraction,
        a.g + (b.g - a.g) * fraction,
        a.b + (b.b - a.b) * fraction,
      )
      .formatHex();
  }

  function bubbleColor(change) {
    if (
      global.InvestingMapHeatmap &&
      typeof global.InvestingMapHeatmap.colorForChange === 'function'
    ) {
      return global.InvestingMapHeatmap.colorForChange(change);
    }
    return fallbackColor(change);
  }

  function injectStyles() {
    var style = document.getElementById('im-momentum-css');
    if (!style) {
      style = document.createElement('style');
      style.id = 'im-momentum-css';
      document.head.appendChild(style);
    }
    style.textContent =
      '.momentum-wrap{padding:20px 28px 28px;max-width:1400px;margin:0 auto}' +
      '.momentum-meta{margin:0 0 12px;color:var(--text-muted,#8b949e);font-size:13px}' +
      '.mm-mode-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px;align-items:center}' +
      '.mm-mode-tab{padding:6px 12px;min-height:32px;border-radius:16px;border:1px solid var(--border,#30363d);' +
      'background:var(--surface2,#21262d);color:var(--text-muted,#8b949e);font-size:12px;font-weight:600;cursor:pointer}' +
      '.mm-mode-tab:hover{border-color:var(--accent,#58a6ff);color:var(--text,#e6edf3)}' +
      '.mm-mode-tab[aria-selected="true"]{border-color:var(--accent,#58a6ff);color:var(--accent,#58a6ff);' +
      'background:color-mix(in srgb,var(--accent,#58a6ff) 14%,var(--surface2,#21262d))}' +
      '#mm-rs-tabs{order:1;margin:0 0 0 auto;justify-content:flex-end}' +
      '.mm-chart-layout{display:flex;align-items:stretch;gap:8px;min-width:0}' +
      '.mm-y-tabs{flex:0 0 70px;flex-direction:column;justify-content:center;flex-wrap:nowrap;margin:0}' +
      '.mm-y-tabs .mm-mode-tab{flex:0 0 auto;width:100%;padding:7px 3px}' +
      '.mm-chart-layout #momentum-root{flex:1;min-width:0}' +
      '@media(max-width:768px){.mm-y-tabs{flex-basis:56px}.mm-chart-layout{gap:4px}}' +
      '#momentum-root{position:relative;width:100%;min-height:420px;height:min(62vh,640px);' +
      'background:var(--surface,#161b22);border:1px solid var(--border,#30363d);border-radius:10px;overflow:hidden}' +
      '#momentum-root svg{display:block;width:100%;height:100%}' +
      '.im-mm-tooltip{position:fixed;z-index:10001;display:none;pointer-events:none;max-width:min(360px,86vw);' +
      'padding:9px 12px;border-radius:8px;background:var(--surface2,#21262d);color:var(--text,#e6edf3);' +
      'border:1px solid var(--border,#30363d);box-shadow:0 4px 14px rgba(0,0,0,.38);font-size:12px;line-height:1.5}' +
      '.im-mm-tooltip strong{display:block;font-size:13px;margin-bottom:2px}' +
      '.im-mm-bubble{cursor:pointer;transition:stroke-width .12s,opacity .12s}' +
      '.im-mm-bubble:hover,.im-mm-bubble:focus{stroke:var(--text,#e6edf3);stroke-width:2.5;outline:none}' +
      '.im-mm-node.im-mm-focus .im-mm-bubble{stroke:var(--accent,#58a6ff)!important;stroke-width:3!important;' +
      'filter:drop-shadow(0 0 6px color-mix(in srgb,var(--accent,#58a6ff) 55%,transparent))}' +
      '.im-mm-node.im-mm-focus text{opacity:1!important}' +
      '.im-mm-legend{margin-top:12px;color:var(--text-muted,#8b949e);font-size:12px}' +
      '.im-mm-legend-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px}' +
      '.im-mm-gradient{width:min(260px,62vw);height:10px;border-radius:5px;border:1px solid var(--border,#30363d);' +
      'background:linear-gradient(to right,#c62828,#e53935,#8e3a3a,#2a2e38,#2e7d32,#43a047,#00c853)}' +
      '.im-mm-size{display:inline-flex;align-items:flex-end;gap:4px;height:22px}' +
      '.im-mm-size i{display:block;border:1px solid var(--text-muted,#8b949e);border-radius:50%}' +
      '@media(max-width:768px){.momentum-wrap{padding:14px 12px 20px}.momentum-meta{font-size:12px}' +
      '.mm-mode-tab{flex:1 1 0;padding:8px 6px;min-height:36px;font-size:11px}' +
      '#momentum-root{min-height:min(52vh,480px)!important;height:min(58vh,560px)!important}' +
      '.im-mm-legend{font-size:11px}}';
  }

  function tooltip() {
    injectStyles();
    var el = document.getElementById('im-mm-tooltip');
    if (!el) {
      el = document.createElement('div');
      el.id = 'im-mm-tooltip';
      el.className = 'im-mm-tooltip';
      el.setAttribute('role', 'tooltip');
      document.body.appendChild(el);
    }
    return el;
  }

  function moveTooltip(event) {
    var el = document.getElementById('im-mm-tooltip');
    if (!el || el.style.display === 'none' || !event) return;
    var pad = 12;
    var x = event.clientX + pad;
    var y = event.clientY - pad;
    var rect = el.getBoundingClientRect();
    if (x + rect.width > window.innerWidth - 8) x = event.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 8) y = event.clientY - rect.height - pad;
    el.style.left = Math.max(8, x) + 'px';
    el.style.top = Math.max(8, y) + 'px';
  }

  function showTooltip(item, opts, event) {
    var lang = opts.lang === 'en' ? 'en' : 'ko';
    var labels = labelsFor(opts, item.yMode);
    var el = tooltip();
    el.innerHTML = '';
    var name = document.createElement('strong');
    name.textContent = displayName(item.company, lang) + ' (' + (item.company.ticker || '—') + ')';
    el.appendChild(name);
    [
      labels.xAxis + ' ' + item.rs.toFixed(1),
      labels.position + ' ' + formatPct(item.position, 1),
      labels.turnover + ' ' + formatTurnover(item.turnover, lang),
      labels.change + ' ' + formatPct(item.change, 2),
    ].forEach(function (text) {
      var line = document.createElement('div');
      line.textContent = text;
      el.appendChild(line);
    });
    el.style.display = 'block';
    moveTooltip(event);
  }

  function hideTooltip() {
    var el = document.getElementById('im-mm-tooltip');
    if (el) el.style.display = 'none';
  }

  function ensureModeTabs(container, opts) {
    var layout = container.parentNode;
    if (!layout) return;
    if (!layout.classList.contains('mm-chart-layout')) {
      layout = document.createElement('div');
      layout.className = 'mm-chart-layout';
      container.parentNode.insertBefore(layout, container);
      layout.appendChild(container);
    }
    var wrap = layout.parentNode;
    var labels = labelsFor(opts, selectedYMode);
    var tabs = wrap.querySelector('#mm-mode-tabs');
    if (!tabs) {
      tabs = document.createElement('div');
      tabs.id = 'mm-mode-tabs';
      tabs.className = 'mm-mode-tabs mm-y-tabs';
      tabs.setAttribute('role', 'tablist');
      tabs.addEventListener('click', function (event) {
        var button = event.target.closest('[data-mm-mode]');
        if (!button) return;
        var next = normalizeYMode(button.getAttribute('data-mm-mode'));
        if (next === selectedYMode) return;
        selectedYMode = next;
        saveYMode(next);
        if (lastOpts) render(lastOpts);
      });
    }
    tabs.setAttribute(
      'aria-label',
      opts.lang === 'en' ? 'Momentum vertical axis' : '모멘텀 세로축',
    );
    tabs.innerHTML = [
      { id: '5d', text: labels.mode5d },
      { id: '10d', text: labels.mode10d },
      { id: '20d', text: labels.mode20d },
      { id: '50d', text: labels.y50d },
      { id: 'avg', text: labels.yavg },
    ]
      .map(function (mode) {
        return (
          '<button type="button" class="mm-mode-tab" role="tab" data-mm-mode="' +
          mode.id +
          '" aria-selected="' +
          (mode.id === selectedYMode ? 'true' : 'false') +
          '">' +
          mode.text +
          '</button>'
        );
      })
      .join('');
    layout.insertBefore(tabs, container);
    var xTabs = wrap.querySelector('#mm-rs-tabs');
    if (!xTabs) {
      xTabs = document.createElement('div');
      xTabs.id = 'mm-rs-tabs';
      xTabs.className = 'mm-mode-tabs';
      xTabs.setAttribute('role', 'tablist');
      xTabs.addEventListener('click', function (event) {
        var button = event.target.closest('[data-mm-rs]');
        if (!button) return;
        selectedXMode = button.getAttribute('data-mm-rs');
        try { global.localStorage.setItem('im_mm_xmode', selectedXMode); } catch (e) {}
        if (lastOpts) render(lastOpts);
      });
    }
    xTabs.setAttribute('aria-label', opts.lang === 'en' ? 'Momentum horizontal axis' : '모멘텀 가로축');
    xTabs.innerHTML = XMODES.map(function (mode) {
      var text = mode === 'avg' ? labels.yavg : mode.toUpperCase();
      return '<button type="button" class="mm-mode-tab" role="tab" data-mm-rs="' + mode + '" aria-selected="' + (mode === selectedXMode) + '">' + text + '</button>';
    }).join('');
    wrap.insertBefore(xTabs, layout);
    ensureTabSearchRow(wrap, xTabs, layout, opts.lang || 'ko');
  }

  function renderLegend(el, opts) {
    if (!el) return;
    var labels = labelsFor(opts, selectedYMode);
    el.className = 'im-mm-legend';
    el.innerHTML =
      '<div class="im-mm-legend-row"><span>' +
      labels.legend +
      '</span><span class="im-mm-gradient" aria-hidden="true"></span>' +
      '<span class="im-mm-size" aria-hidden="true"><i style="width:8px;height:8px"></i>' +
      '<i style="width:14px;height:14px"></i><i style="width:20px;height:20px"></i></span></div>';
  }

  function observeContainer(el) {
    if (typeof ResizeObserver !== 'undefined' && (observedEl !== el || !resizeObs)) {
      if (resizeObs) {
        try {
          resizeObs.disconnect();
        } catch (e) {}
      }
      observedEl = el;
      resizeObs = new ResizeObserver(function () {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
          if (lastOpts) render(lastOpts);
        }, 50);
      });
      resizeObs.observe(el);
    }
    if (!visibilityBound) {
      visibilityBound = true;
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden && lastOpts) requestAnimationFrame(function () { render(lastOpts); });
      });
      global.addEventListener('pageshow', function () {
        if (lastOpts) requestAnimationFrame(function () { render(lastOpts); });
      });
    }
  }

  function getUrlTicker() {
    try {
      return new URLSearchParams(window.location.search).get('ticker') || '';
    } catch (e) {
      return '';
    }
  }

  function applyFocusState(container, companies, items, lang) {
    applySearchHighlight(container, companies, items, lang);
    applyUrlTickerFocus(container, items, lang);
  }

  function onUserSearchQuery(next, containerOpt, companiesOpt, itemsOpt, langOpt) {
    searchQ = next == null ? '' : String(next);
    var container = containerOpt || (lastOpts && lastOpts.container);
    var companies = companiesOpt != null ? companiesOpt : lastSearchCompanies;
    var items = itemsOpt != null ? itemsOpt : lastSearchItems;
    var lang = langOpt || (lastOpts && lastOpts.lang) || 'ko';
    if (!container) return;
    applyFocusState(container, companies, items, lang);
    scrollFirstChartSearchHit(container, companies);
  }

  function applyUrlTickerFocus(container, items, lang) {
    if (!container || String(searchQ || '').trim()) return;
    var ticker = getUrlTicker();
    container.querySelectorAll('.im-mm-node.im-mm-focus').forEach(function (el) {
      el.classList.remove('im-mm-focus');
    });
    if (!ticker) return;
    var node = container.querySelector('.im-mm-node[data-ticker="' + ticker + '"]');
    if (!node) return;
    node.classList.add('im-mm-focus');
    var circle = node.querySelector('.im-mm-bubble');
    if (circle) {
      var r = parseFloat(circle.getAttribute('r')) || 10;
      var hoverFn =
        global.InvestingMapTurnoverRadius && global.InvestingMapTurnoverRadius.hoverRadius
          ? global.InvestingMapTurnoverRadius.hoverRadius
          : function (rr) { return Math.max(rr * 1.4, 18); };
      circle.setAttribute('r', String(hoverFn(r)));
    }
    if (!node.querySelector('text') && items && items.length) {
      var item = null;
      for (var i = 0; i < items.length; i++) {
        if (items[i].company && items[i].company.ticker === ticker) {
          item = items[i];
          break;
        }
      }
      if (item) {
        var labelR =
          global.InvestingMapTurnoverRadius && global.InvestingMapTurnoverRadius.hoverRadius
            ? global.InvestingMapTurnoverRadius.hoverRadius(item.radius)
            : Math.max(item.radius * 1.4, 18);
        var label = bubbleLabelText(item.company, lang, labelR);
        d3.select(node)
          .append('text')
          .attr('text-anchor', 'middle')
          .attr('dy', '.35em')
          .attr('fill', '#f0f3f6')
          .attr('stroke', 'rgba(0,0,0,.55)')
          .attr('stroke-width', 2)
          .style('paint-order', 'stroke')
          .attr('font-size', label.fontSize)
          .attr('font-weight', 700)
          .attr('pointer-events', 'none')
          .text(label.text);
      }
    }
    try {
      node.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    } catch (e2) {
      node.scrollIntoView(true);
    }
  }

  function sectorIndexForPage(sectors, pathname) {
    var folder = String(pathname || '').split('/').filter(Boolean)[0];
    var found = null;
    Object.keys(sectors || {}).some(function (id) {
      var sector = sectors[id];
      if (!sector || !sector.map || sector.map.split('/')[0] !== folder) return false;
      found = { id: id, entry: sector };
      return true;
    });
    return found;
  }

  function drawMarketIndexGuides(plot, x, innerH, indices, mobile, opts) {
    indices = indices || {};
    var sector = sectorIndexForPage(indices.sectors, global.location && global.location.pathname);
    var axisLabel = labelsFor(opts || {}).xAxis;
    indices = {
      kospiRs: rsValue(indices, selectedXMode, 'kospiRs'),
      kosdaqRs: rsValue(indices, selectedXMode, 'kosdaqRs'),
    };
    var guides = [];
    if (isFiniteNumber(indices.kospiRs)) {
      guides.push({
        key: 'kospi',
        rs: clamp100(indices.kospiRs),
        color: '#42A5F5',
        label: 'KOSPI ' + axisLabel + ' ' + indices.kospiRs.toFixed(1),
      });
    }
    if (isFiniteNumber(indices.kosdaqRs)) {
      guides.push({
        key: 'kosdaq',
        rs: clamp100(indices.kosdaqRs),
        color: '#FFA726',
        label: 'KOSDAQ ' + axisLabel + ' ' + indices.kosdaqRs.toFixed(1),
      });
    }
    var sectorValue = rsValue(sector && sector.entry, selectedXMode, 'rs');
    if (isFiniteNumber(sectorValue)) {
      var sectorName = opts && opts.lang === 'en' ? sector.entry.nameEn : sector.entry.name;
      guides.push({
        key: 'sector-' + sector.id,
        rs: clamp100(sectorValue),
        color: '#ce93d8',
        label: sectorName + ' ' + axisLabel + ' ' + sectorValue.toFixed(1),
      });
    }
    if (!guides.length) return;
    guides.sort(function (a, b) {
      return a.rs - b.rs;
    });
    var labelLanes = [];
    guides.forEach(function (guide) {
      var px = x(guide.rs);
      plot
        .append('line')
        .attr('class', 'im-mm-index-line')
        .attr('data-index', guide.key)
        .attr('x1', px)
        .attr('x2', px)
        .attr('y1', 0)
        .attr('y2', innerH)
        .attr('stroke', guide.color)
        .attr('stroke-width', 1.4)
        .attr('stroke-dasharray', '4 4')
        .attr('opacity', 0.8)
        .attr('pointer-events', 'none');
      var labelWidth = Array.from(guide.label).reduce(function (sum, char) {
        return sum + (char.charCodeAt(0) > 127 ? (mobile ? 10 : 11) : (mobile ? 5.5 : 6.2));
      }, 0);
      var anchor = px < labelWidth / 2 ? 'start' : px > x(100) - labelWidth / 2 ? 'end' : 'middle';
      var left = anchor === 'start' ? px : anchor === 'end' ? px - labelWidth : px - labelWidth / 2;
      var right = left + labelWidth;
      var lane = 0;
      while ((labelLanes[lane] || []).some(function (bounds) { return left < bounds.right + 8 && right > bounds.left - 8; })) lane += 1;
      if (!labelLanes[lane]) labelLanes[lane] = [];
      labelLanes[lane].push({ left: left, right: right });
      var labelOffset = lane * (mobile ? 12 : 14);
      plot
        .append('text')
        .attr('class', 'im-mm-index-label')
        .attr('data-index', guide.key)
        .attr('x', px)
        .attr('y', (mobile ? 11 : 12) + labelOffset)
        .attr('text-anchor', anchor)
        .attr('fill', guide.color)
        .attr('font-size', mobile ? 10 : 11)
        .attr('font-weight', 700)
        .attr('opacity', 0.92)
        .attr('pointer-events', 'none')
        .text(guide.label);
    });
  }

  function render(opts) {
    opts = opts || {};
    var container = opts.container;
    if (opts.publicOnly && container && !container.getClientRects().length) return;
    if (!container || typeof d3 === 'undefined') return;
    lastOpts = opts;
    injectStyles();
    observeContainer(container);
    ensureModeTabs(container, opts);
    renderLegend(opts.legend, opts);

    if (!container.style.minHeight) container.style.minHeight = '420px';
    var rect = container.getBoundingClientRect();
    var width = Math.floor(rect.width || container.clientWidth || 0);
    var height = Math.floor(rect.height || container.clientHeight || 0);
    if (width < 80 || height < 80) {
      if (resizeTimer) clearTimeout(resizeTimer);
      // Prefer lastOpts so a later quotes-ready render is not overwritten by a stale size retry.
      resizeTimer = setTimeout(function () { render(lastOpts || opts); }, 100);
      return;
    }

    var items = (opts.companies || [])
      .map(function (company) { return datum(company, selectedYMode, selectedXMode); })
      .filter(function (item) { return !!item; });
    container.innerHTML = '';
    hideTooltip();

    var labels = labelsFor(opts, selectedYMode);
    if (!items.length) {
      var empty = document.createElement('div');
      empty.style.cssText =
        'display:flex;align-items:center;justify-content:center;height:100%;padding:24px;' +
        'color:var(--text-muted,#8b949e);text-align:center';
      empty.textContent = labels.xAxis + ' · ' + labels.yAxis + ': ' + labels.noData;
      container.appendChild(empty);
      return;
    }

    var mobile = global.matchMedia && global.matchMedia('(max-width:768px)').matches;
    var margin = mobile
      ? { top: 24, right: 18, bottom: 48, left: 50 }
      : { top: 28, right: 30, bottom: 54, left: 62 };
    var innerW = Math.max(1, width - margin.left - margin.right);
    var innerH = Math.max(1, height - margin.top - margin.bottom);
    var x = d3.scaleLinear().domain([0, 100]).range([0, innerW]);
    var y = d3.scaleLinear().domain([0, 100]).range([innerH, 0]);
    var maxTurnover = d3.max(items, function (item) { return item.turnover; }) || 1;
    var radiusApi =
      global.InvestingMapTurnoverRadius && typeof global.InvestingMapTurnoverRadius.create === 'function'
        ? global.InvestingMapTurnoverRadius.create({
            items: items,
            turnoverOf: function (item) { return item.turnover; },
            width: width,
            height: height,
            mobile: mobile,
          })
        : null;
    var radius = radiusApi
      ? null
      : d3.scaleSqrt()
          .domain([0, maxTurnover])
          .range([
            7,
            Math.max(12, Math.min(mobile ? 30 : 42, Math.sqrt((width * height) / items.length) * 0.3)),
          ])
          .clamp(true);

    items.forEach(function (item) {
      item.radius = radiusApi
        ? radiusApi.radius(item)
        : (item.turnover > 0 ? radius(item.turnover) : 7);
    });
    items.sort(function (a, b) {
      return b.radius - a.radius;
    });

    var svg = d3
      .select(container)
      .append('svg')
      .attr('class', 'im-mm-svg')
      .attr('width', width)
      .attr('height', height)
      .attr('viewBox', '0 0 ' + width + ' ' + height)
      .attr('role', 'img')
      .attr('aria-label', labels.xAxis + ' × ' + labels.yAxis);
    var plot = svg.append('g').attr('transform', 'translate(' + margin.left + ',' + margin.top + ')');

    [
      { text: labels.pullback, x: x(25), y: y(75) },
      { text: labels.leader, x: x(75), y: y(75) },
      { text: labels.lagging, x: x(25), y: y(25) },
      { text: labels.emerging, x: x(75), y: y(25) },
    ].forEach(function (label) {
      plot
        .append('text')
        .attr('x', label.x)
        .attr('y', label.y)
        .attr('text-anchor', 'middle')
        .attr('fill', 'var(--text-muted,#8b949e)')
        .attr('opacity', 0.2)
        .attr('font-size', mobile ? 11 : 14)
        .attr('font-weight', 700)
        .text(label.text);
    });

    plot
      .append('line')
      .attr('x1', x(50))
      .attr('x2', x(50))
      .attr('y1', 0)
      .attr('y2', innerH)
      .attr('stroke', 'var(--text-muted,#8b949e)')
      .attr('stroke-dasharray', '4 5')
      .attr('opacity', 0.48);
    plot
      .append('line')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', y(50))
      .attr('y2', y(50))
      .attr('stroke', 'var(--text-muted,#8b949e)')
      .attr('stroke-dasharray', '4 5')
      .attr('opacity', 0.48);

    drawMarketIndexGuides(plot, x, innerH, opts.indices, mobile, opts);

    var tickCount = mobile ? 5 : 10;
    plot
      .append('g')
      .attr('transform', 'translate(0,' + innerH + ')')
      .call(d3.axisBottom(x).ticks(tickCount).tickSizeOuter(0))
      .call(function (g) {
        g.selectAll('text').attr('fill', 'var(--text-muted,#8b949e)');
        g.selectAll('line,path').attr('stroke', 'var(--border,#30363d)');
      });
    plot
      .append('g')
      .call(d3.axisLeft(y).ticks(tickCount).tickFormat(function (value) { return value + '%'; }).tickSizeOuter(0))
      .call(function (g) {
        g.selectAll('text').attr('fill', 'var(--text-muted,#8b949e)');
        g.selectAll('line,path').attr('stroke', 'var(--border,#30363d)');
      });
    svg
      .append('text')
      .attr('x', margin.left + innerW / 2)
      .attr('y', height - 10)
      .attr('text-anchor', 'middle')
      .attr('fill', 'var(--text-muted,#8b949e)')
      .attr('font-size', 12)
      .text(labels.xAxis);
    svg
      .append('text')
      .attr('transform', 'translate(15,' + (margin.top + innerH / 2) + ') rotate(-90)')
      .attr('text-anchor', 'middle')
      .attr('fill', 'var(--text-muted,#8b949e)')
      .attr('font-size', 12)
      .text(labels.yAxis);

    var nodes = plot
      .selectAll('g.im-mm-node')
      .data(items, function (item) { return item.company.ticker || item.company.name; })
      .join('g')
      .attr('class', 'im-mm-node')
      .attr('data-ticker', function (item) { return item.company.ticker || ''; })
      .attr('transform', function (item) {
        return 'translate(' + x(item.rs) + ',' + y(item.position) + ')';
      });
    nodes
      .append('circle')
      .attr('class', 'im-mm-bubble')
      .attr('r', function (item) { return item.radius; })
      .attr('fill', function (item) { return bubbleColor(item.change); })
      .attr('fill-opacity', 0.86)
      .attr('stroke', 'rgba(255,255,255,.38)')
      .attr('stroke-width', 1)
      .attr('tabindex', 0)
      .attr('aria-label', function (item) {
        return (
          displayName(item.company, opts.lang) +
          ', RS ' +
          item.rs.toFixed(1) +
          ', ' +
          labels.position +
          ' ' +
          formatPct(item.position, 1)
        );
      });
    nodes
      .filter(function (item) { return item.radius >= 14; })
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '.35em')
      .attr('fill', '#f0f3f6')
      .attr('stroke', 'rgba(0,0,0,.55)')
      .attr('stroke-width', 2)
      .style('paint-order', 'stroke')
      .attr('font-size', function (item) {
        return bubbleLabelText(item.company, opts.lang, item.radius).fontSize;
      })
      .attr('font-weight', 700)
      .attr('pointer-events', 'none')
      .text(function (item) {
        return bubbleLabelText(item.company, opts.lang, item.radius).text;
      });

    nodes
      .on('mouseenter', function (event, item) { showTooltip(item, opts, event); })
      .on('mousemove', function (event) { moveTooltip(event); })
      .on('mouseleave', hideTooltip)
      .on('click', function (event, item) {
        hideTooltip();
        if (opts.onSelect) opts.onSelect(item.company);
      })
      .on('keydown', function (event, item) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (opts.onSelect) opts.onSelect(item.company);
      });

    lastSearchItems = items;
    lastSearchCompanies = opts.companies || [];
    applyFocusState(container, lastSearchCompanies, items, opts.lang || 'ko');
  }

  global.InvestingMapMomentum = {
    render: render,
    pricePosition: function (company, mode) {
      var value = pricePosition(company, mode);
      return value ? value.plot : null;
    },
    rawPosition: function (company, mode) {
      var value = pricePosition(company, mode);
      return value ? value.raw : null;
    },
    datum: datum,
    colorForChange: bubbleColor,
    setYMode: function (mode) {
      selectedYMode = normalizeYMode(mode);
      saveYMode(selectedYMode);
      if (lastOpts) render(lastOpts);
    },
    getYMode: function () {
      return selectedYMode;
    },
    _test: {
      sectorIndexForPage: sectorIndexForPage,
      matchOpacity: matchOpacity,
      applySearchHighlight: applySearchHighlight,
      applyFocusState: applyFocusState,
      scrollFirstChartSearchHit: scrollFirstChartSearchHit,
      onUserSearchQuery: onUserSearchQuery,
      setSearchQ: function (q) {
        searchQ = q == null ? '' : String(q);
      },
      visibleMomentumTickers: visibleMomentumTickers,
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
