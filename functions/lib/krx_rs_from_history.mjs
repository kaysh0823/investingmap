/**
 * RS snapshot from Supabase stock_price_history + price_adjustments
 * (adjusted close) and market_index_daily — tradingKRX basis parity.
 */

import { fetchSupabaseJson, numOrNull } from './supabase_hub.mjs';
import {
  applyPriceAdjustmentsToBars,
  cumulativeAdjustmentRatio,
  normalizeAdjustmentEvents,
} from './price_adjustments.mjs';
import { normalizeTicker } from './hub_dashboard_core.mjs';
import { kstYmdDash, kstAnchorYmd } from './krx_session.mjs';
import { fetchMarketDay } from './krx_yoy.mjs';
import {
  RS_PERIODS,
  RETURN_PERIODS,
  INDEX_RS_CODES,
  compositeRs,
  ranksWithComparisons, rsComparisonCodes,
  rsUniverseExclusionReason,
  nameFromKrxRow,
  periodReturn,
  buildIndexRsEntry,
  buildSectorRs,
} from './krx_rs.mjs';

export const RS_HISTORY_LOOKBACK = 230;
export const RS_FFILL_LIMIT = 20;
/** Trading-session calendar length for hub_return_refs.json */
export const RETURN_REF_TRADING_DATES = 280;
/** Adjusted closes for daily horizons and 12 monthly rankings. */
export const RETURN_REF_CLOSES = 280;
const PAGE_SIZE = 1000;
const TICKER_BATCH = 40;
const FETCH_CONCURRENCY = 3;
const CALENDAR_REF = '005930';
/** Split/bonus samples to log raw vs adjusted close. */
const ADJ_LOG_TICKERS = ['183300', '036800', '340570', '005930'];

async function fetchPaged(config, query, pageSize = PAGE_SIZE) {
  const out = [];
  for (let offset = 0; ; offset += pageSize) {
    const sep = query.includes('?') ? '&' : '?';
    const page = await fetchSupabaseJson(
      config,
      `${query}${sep}limit=${pageSize}&offset=${offset}`,
    );
    out.push(...page);
    if (page.length < pageSize) break;
  }
  return out;
}

async function mapPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next;
      next += 1;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
    }
  }
  const n = Math.max(1, Math.min(concurrency, items.length || 1));
  await Promise.all(Array.from({ length: n }, () => worker()));
  return results;
}

/**
 * pandas Series.ffill(limit=N) on a session-aligned array.
 * @param {(number|null)[]} values
 * @param {number} [limit]
 */
export function ffillLimited(values, limit = RS_FFILL_LIMIT) {
  const out = values.slice();
  let last = null;
  let gap = 0;
  for (let i = 0; i < out.length; i++) {
    const v = out[i];
    if (v != null && Number.isFinite(v) && v > 0) {
      last = v;
      gap = 0;
    } else if (last != null && gap < limit) {
      out[i] = last;
      gap += 1;
    } else {
      out[i] = null;
      if (last != null) gap = limit;
    }
  }
  return out;
}

function dashToBasDd(dash) {
  return String(dash || '').replace(/-/g, '');
}

/**
 * @param {{ url: string, anonKey: string }} config
 * @returns {Promise<string[]>} newest-first YYYY-MM-DD
 */
async function fetchCalendarDatesDesc(config, n = RS_HISTORY_LOOKBACK) {
  // Single page only — do not paginate or we pull the entire history.
  const rows = await fetchSupabaseJson(
    config,
    `stock_price_history?ticker=eq.${CALENDAR_REF}` +
      `&select=trade_date&order=trade_date.desc&limit=${n}`,
  );
  const dates = [];
  const seen = new Set();
  for (const row of rows) {
    const d = String(row.trade_date || '').slice(0, 10);
    if (!d || seen.has(d)) continue;
    seen.add(d);
    dates.push(d);
  }
  return dates;
}

/**
 * @param {{ url: string, anonKey: string }} config
 * @param {string} anchorDash
 */
async function fetchAnchorDayRows(config, anchorDash) {
  const rows = await fetchPaged(
    config,
    `stock_price_history?trade_date=eq.${encodeURIComponent(anchorDash)}` +
      `&select=ticker,close,mcap_won&order=ticker.asc`,
  );
  const closes = new Map();
  const mcaps = new Map();
  for (const row of rows) {
    const t = normalizeTicker(row.ticker);
    const c = numOrNull(row.close);
    if (!t || c == null || c <= 0) continue;
    closes.set(t, c);
    const m = numOrNull(row.mcap_won);
    if (m != null && m > 0) mcaps.set(t, m);
  }
  return { closes, mcaps };
}

/**
 * @param {{ url: string, anonKey: string }} config
 * @param {string[]} tickers
 * @param {string} sinceDash
 * @param {string} untilDash
 * @param {{ includeOhlc?: boolean }} [opts]
 * @returns {Promise<Map<string, {t:string,c:number,h?:number|null,l?:number|null,m?:number|null}[]>>}
 */
async function fetchHistoryByTicker(config, tickers, sinceDash, untilDash, opts = {}) {
  const byTicker = new Map();
  const includeOhlc = !!opts.includeOhlc;
  const select = includeOhlc
    ? 'ticker,trade_date,close,high,low,mcap_won'
    : 'ticker,trade_date,close,mcap_won';
  const batches = [];
  for (let i = 0; i < tickers.length; i += TICKER_BATCH) {
    batches.push(tickers.slice(i, i + TICKER_BATCH));
  }
  await mapPool(batches, FETCH_CONCURRENCY, async (batch) => {
    const tickerFilter = batch.map(encodeURIComponent).join(',');
    const rows = await fetchPaged(
      config,
      `stock_price_history?ticker=in.(${tickerFilter})` +
        `&trade_date=gte.${encodeURIComponent(sinceDash)}` +
        `&trade_date=lte.${encodeURIComponent(untilDash)}` +
        `&select=${select}` +
        `&order=ticker.asc,trade_date.asc`,
    );
    for (const row of rows) {
      const t = normalizeTicker(row.ticker);
      const d = String(row.trade_date || '').slice(0, 10);
      const c = numOrNull(row.close);
      if (!t || !d || c == null || c <= 0) continue;
      if (!byTicker.has(t)) byTicker.set(t, []);
      const point = { t: d, c, m: numOrNull(row.mcap_won) };
      if (includeOhlc) {
        const h = numOrNull(row.high);
        const l = numOrNull(row.low);
        point.h = h != null && h > 0 ? h : c;
        point.l = l != null && l > 0 ? l : c;
      }
      byTicker.get(t).push(point);
    }
  });
  for (const [t, rows] of byTicker) {
    rows.sort((a, b) => a.t.localeCompare(b.t));
    const dedup = [];
    for (const r of rows) {
      if (dedup.length && dedup[dedup.length - 1].t === r.t) dedup[dedup.length - 1] = r;
      else dedup.push(r);
    }
    byTicker.set(t, dedup);
  }
  return byTicker;
}

/**
 * @param {{ url: string, anonKey: string }} config
 * @param {string[]} tickers
 * @returns {Promise<Map<string, object[]>>}
 */
async function fetchAdjustmentsByTicker(config, tickers) {
  const byTicker = new Map();
  if (!tickers.length) return byTicker;
  const batches = [];
  for (let i = 0; i < tickers.length; i += TICKER_BATCH) {
    batches.push(tickers.slice(i, i + TICKER_BATCH));
  }
  await mapPool(batches, FETCH_CONCURRENCY, async (batch) => {
    const tickerFilter = batch.map(encodeURIComponent).join(',');
    const rows = await fetchPaged(
      config,
      `price_adjustments?ticker=in.(${tickerFilter})` +
        `&select=ticker,effective_date,ratio,type,source,note` +
        `&order=ticker.asc,effective_date.asc`,
    );
    for (const row of rows) {
      const t = normalizeTicker(row.ticker);
      if (!t) continue;
      if (!byTicker.has(t)) byTicker.set(t, []);
      byTicker.get(t).push(row);
    }
  });
  return byTicker;
}

/**
 * @param {{ url: string, anonKey: string }} config
 * @param {string} sinceDash
 * @param {string} untilDash
 */
async function fetchIndexCloses(config, sinceDash, untilDash) {
  const rows = await fetchPaged(
    config,
    `market_index_daily?index_code=in.(KOSPI,KOSDAQ)` +
      `&trade_date=gte.${encodeURIComponent(sinceDash)}` +
      `&trade_date=lte.${encodeURIComponent(untilDash)}` +
      `&select=trade_date,index_code,close` +
      `&order=trade_date.asc,index_code.asc`,
  );
  const byCode = { KOSPI: new Map(), KOSDAQ: new Map() };
  for (const row of rows) {
    const code = row.index_code;
    if (!byCode[code]) continue;
    const d = String(row.trade_date || '').slice(0, 10);
    const c = numOrNull(row.close);
    if (!d || c == null || c <= 0) continue;
    byCode[code].set(d, c);
  }
  return byCode;
}

async function loadUniverseFilterMeta(authKey, basDd, listingMeta) {
  /** @type {Map<string, string>} */
  const names = new Map();
  /** @type {Map<string, object>} */
  const rows = new Map();

  if (listingMeta && listingMeta.size) {
    for (const [rawCode, meta] of listingMeta) {
      const code = String(rawCode || '').trim().toUpperCase();
      if (!code || !meta) continue;
      if (meta.name) names.set(code, meta.name);
      rows.set(code, {
        ISU_NM: meta.name || '',
        SECUGRP_NM: meta.secu || '',
        SECT_TP_NM: meta.dept || '',
        STK_KIND_NM: meta.kind || '',
      });
    }
  }

  if (authKey && basDd) {
    try {
      const byCode = await fetchMarketDay(authKey, basDd);
      for (const [code, row] of byCode) {
        const nm = nameFromKrxRow(row);
        if (nm) names.set(code, nm);
        const prev = rows.get(code) || {};
        rows.set(code, { ...prev, ...row });
      }
    } catch {
      /* name heuristics degrade to listing CSV / code-only */
    }
  }

  return { names, rows };
}

function alignToCalendar(points, datesAsc) {
  const byDate = new Map(points.map((p) => [p.t, p]));
  const raw = datesAsc.map((d) => {
    const p = byDate.get(d);
    return p && p.c > 0 ? p.c : null;
  });
  const mcaps = datesAsc.map((d) => {
    const p = byDate.get(d);
    return p && p.m != null && p.m > 0 ? p.m : null;
  });
  return { raw, mcaps };
}

function logAdjustmentSamples(byTickerRaw, adjustmentsByTicker, datesAsc) {
  const samples = [];
  for (const ticker of ADJ_LOG_TICKERS) {
    const adjs = adjustmentsByTicker.get(ticker) || [];
    if (!adjs.length && ticker !== '005930') continue;
    const points = byTickerRaw.get(ticker) || [];
    if (points.length < 2) continue;
    const mid = points[Math.floor(points.length / 2)];
    const bars = points.map((p) => ({ t: p.t, c: p.c }));
    const before = bars.map((b) => ({ ...b }));
    applyPriceAdjustmentsToBars(bars, adjs, datesAsc.at(-1));
    const i = bars.findIndex((b) => b.t === mid.t);
    if (i < 0) continue;
    const cum = cumulativeAdjustmentRatio(mid.t, adjs, datesAsc.at(-1));
    samples.push({
      ticker,
      date: mid.t,
      raw: before[i].c,
      adj: bars[i].c,
      cum: Math.round(cum * 1000) / 1000,
      events: adjs.map((a) => `${a.effective_date}:${a.type}×${a.ratio}`).join('|') || 'none',
    });
  }
  if (samples.length) {
    console.log(
      '[krx_rs] adj-close check:',
      samples
        .map((s) => `${s.ticker}@${s.date} raw=${s.raw}→adj=${s.adj} (cum=${s.cum}) [${s.events}]`)
        .join(' · '),
    );
  } else {
    console.log('[krx_rs] adj-close check: no sample adjustment rows in window');
  }
  return samples;
}

/**
 * Build full-market RS snapshot from Supabase history (adjusted closes + ffill).
 * @param {{ url: string, anonKey: string }} config
 * @param {{ authKey?: string }} [opts]
 * @returns {Promise<object|null>}
 */
export async function buildRsSnapshotFromHistory(config, opts = {}) {
  if (!config?.url || !config?.anonKey) return null;

  const datesDesc = await fetchCalendarDatesDesc(config, RS_HISTORY_LOOKBACK);
  if (datesDesc.length < 50) {
    console.warn(`[krx_rs] history calendar too short (${datesDesc.length})`);
    return null;
  }
  const datesAsc = [...datesDesc].reverse();
  const anchorDash = datesDesc[0];
  const sinceDash = datesDesc[datesDesc.length - 1];
  const anchorIdx = datesAsc.length - 1;
  const recentDd = dashToBasDd(anchorDash);

  console.log(
    `[krx_rs] history path: anchor=${anchorDash} sessions=${datesAsc.length} `
    + `since=${sinceDash} (adj+ffill≤${RS_FFILL_LIMIT})`,
  );

  const anchor = await fetchAnchorDayRows(config, anchorDash);
  if (anchor.closes.size < 500) {
    console.warn(`[krx_rs] anchor day coverage too low (${anchor.closes.size})`);
    return null;
  }

  const { names, rows: listingRows } = await loadUniverseFilterMeta(
    opts.authKey,
    recentDd,
    opts.listingMeta,
  );
  const excludedCounts = {
    preferred: 0,
    spac: 0,
    reit: 0,
    etf_etn: 0,
    non_ordinary_secu: 0,
  };
  const ordinaryCodes = [];
  const seedCodes = new Set(anchor.closes.keys());
  // Safety net: also seed from prior sessions within ffill window (halts missing T+0).
  const seedLookback = Math.min(RS_FFILL_LIMIT, Math.max(0, anchorIdx));
  for (let back = 1; back <= seedLookback; back++) {
    const d = datesAsc[anchorIdx - back];
    if (!d) break;
    try {
      const prev = await fetchAnchorDayRows(config, d);
      for (const code of prev.closes.keys()) seedCodes.add(code);
    } catch {
      /* ignore seed gaps */
    }
    // One extra session is enough for most halt gaps; more days are costly.
    if (back >= 3) break;
  }
  for (const code of seedCodes) {
    const reason = rsUniverseExclusionReason(
      code,
      names.get(code),
      listingRows.get(code) || null,
    );
    if (reason) {
      if (excludedCounts[reason] != null) excludedCounts[reason] += 1;
      else excludedCounts[reason] = 1;
      continue;
    }
    ordinaryCodes.push(code);
  }
  const universeRaw = seedCodes.size;
  const universeOrdinary = ordinaryCodes.length;
  console.log(
    `[krx_rs] universe raw=${universeRaw} ordinary=${universeOrdinary} `
    + `(anchorDay=${anchor.closes.size} seed+=${seedCodes.size - anchor.closes.size}) `
    + `(excl preferred=${excludedCounts.preferred} spac=${excludedCounts.spac} `
    + `reit=${excludedCounts.reit} etf=${excludedCounts.etf_etn || 0}) `
    + `- tk RS equity~2398`,
  );

  const comparisons = rsComparisonCodes(opts.sectorGroups, opts.listingMeta);
  const scoreCodes = [...new Set([...ordinaryCodes, ...comparisons])];
  const historyByTicker = await fetchHistoryByTicker(
    config,
    scoreCodes,
    sinceDash,
    anchorDash,
  );
  const adjustmentsByTicker = await fetchAdjustmentsByTicker(config, scoreCodes);
  logAdjustmentSamples(historyByTicker, adjustmentsByTicker, datesAsc);

  /** @type {Map<string, { raw:(number|null)[], filled:(number|null)[], mcaps:(number|null)[] }>} */
  const seriesByTicker = new Map();
  for (const code of scoreCodes) {
    const points = historyByTicker.get(code) || [];
    if (!points.length) continue;
    const bars = points.map((p) => ({ t: p.t, c: p.c }));
    applyPriceAdjustmentsToBars(bars, adjustmentsByTicker.get(code) || [], anchorDash);
    const adjPoints = bars.map((b, i) => ({
      t: b.t,
      c: b.c,
      m: points[i]?.m ?? null,
    }));
    const { raw, mcaps } = alignToCalendar(adjPoints, datesAsc);
    const filled = ffillLimited(raw, RS_FFILL_LIMIT);
    // Prefer real anchor close; allow ffill≤20 membership as halt safety net.
    if (filled[anchorIdx] == null || !(filled[anchorIdx] > 0)) continue;
    seriesByTicker.set(code, { raw, filled, mcaps });
  }

  const indexMaps = await fetchIndexCloses(config, sinceDash, anchorDash);
  const indexFilled = {};
  for (const name of Object.keys(INDEX_RS_CODES)) {
    const raw = datesAsc.map((d) => indexMaps[name]?.get(d) ?? null);
    indexFilled[name] = ffillLimited(raw, RS_FFILL_LIMIT);
  }

  const returnsByPeriod = {};
  for (const { key } of RS_PERIODS) returnsByPeriod[key] = [];

  for (const [code, series] of seriesByTicker) {
    const now = series.filled[anchorIdx];
    if (now == null) continue;
    for (const { key, days } of RS_PERIODS) {
      const pastIdx = anchorIdx - days;
      if (pastIdx < 0) continue;
      const past = series.filled[pastIdx];
      const ret = periodReturn(now, past);
      if (ret != null) returnsByPeriod[key].push({ code, ret });
    }
  }

  const rankPoolByPeriod = {};
  for (const { key } of RS_PERIODS) {
    rankPoolByPeriod[key] = returnsByPeriod[key].filter(x => !comparisons.has(x.code)).length;
  }
  console.log(
    `[krx_rs] rank-pool equities by period (pre-index): `
    + Object.entries(rankPoolByPeriod).map(([k, n]) => `${k}=${n}`).join(' '),
  );

  const indexRets = { KOSPI: {}, KOSDAQ: {} };
  for (const { key, days } of RS_PERIODS) {
    const pastIdx = anchorIdx - days;
    for (const name of Object.keys(INDEX_RS_CODES)) {
      const now = indexFilled[name][anchorIdx];
      const past = pastIdx >= 0 ? indexFilled[name][pastIdx] : null;
      const ret = periodReturn(now, past);
      indexRets[name][key] = ret;
      if (ret != null) {
        returnsByPeriod[key].push({ code: INDEX_RS_CODES[name], ret });
      }
    }
  }

  const ranksByPeriod = {};
  for (const { key } of RS_PERIODS) {
    ranksByPeriod[key] = ranksWithComparisons(returnsByPeriod[key], comparisons);
    returnsByPeriod[key] = returnsByPeriod[key].filter(x => !comparisons.has(x.code));
  }

  const indices = {};
  for (const name of Object.keys(INDEX_RS_CODES)) {
    const entry = buildIndexRsEntry(name, ranksByPeriod, indexRets[name]);
    if (entry) indices[name] = entry;
  }

  const pastDds = {};
  for (const { key, days } of RS_PERIODS) {
    const pastIdx = anchorIdx - days;
    pastDds[key] = pastIdx >= 0 ? dashToBasDd(datesAsc[pastIdx]) : null;
  }
  const past1dIdx = anchorIdx - 1;
  const past1dDd = past1dIdx >= 0 ? dashToBasDd(datesAsc[past1dIdx]) : null;

  const quotes = {};
  let ok = 0;
  for (const [code, series] of seriesByTicker) {
    const now = series.filled[anchorIdx];
    if (now == null) continue;

    const periodRanks = {};
    let any = false;
    for (const { key } of RS_PERIODS) {
      const v = ranksByPeriod[key].get(code);
      if (v != null && Number.isFinite(v)) {
        periodRanks[key] = v;
        any = true;
      } else {
        periodRanks[key] = null;
      }
    }
    if (!any) continue;
    const rs = compositeRs(periodRanks);
    if (rs == null) continue;

    const retFields = {};
    for (const { field, days } of RETURN_PERIODS) {
      const pastIdx = anchorIdx - days;
      const past = pastIdx >= 0 ? series.filled[pastIdx] : null;
      const ret = periodReturn(now, past);
      retFields[field] = ret != null ? Math.round(ret * 100) / 100 : null;
    }

    const row = {
      rs,
      refClose: now,
      refMcap: series.mcaps[anchorIdx] ?? anchor.mcaps.get(code) ?? null,
      past1dMcap: past1dIdx >= 0 ? series.mcaps[past1dIdx] ?? null : null,
      ...retFields,
    };
    for (const { key, days } of RS_PERIODS) {
      const v = periodRanks[key];
      row[key] = v != null ? Math.round(v * 10) / 10 : null;
      const pastIdx = anchorIdx - days;
      const past = pastIdx >= 0 ? series.filled[pastIdx] : null;
      const ret = periodReturn(now, past);
      row[key.replace(/^rs/, 'ret')] = ret != null ? Math.round(ret * 100) / 100 : null;
    }
    quotes[code] = row;
    ok += 1;
  }

  const startCapsByPeriod = {};
  for (const { key, days } of RS_PERIODS) {
    startCapsByPeriod[key] = new Map([...seriesByTicker].map(([code, series]) => [code, series.mcaps[anchorIdx - days] ?? null]));
  }

  return {
    builtAt: kstYmdDash(),
    asOf: new Date().toISOString(),
    source: 'supabase-history-adj',
    sectors: buildSectorRs(opts.sectorGroups, returnsByPeriod, startCapsByPeriod),
    universe: universeOrdinary,
    universeRaw,
    universeOrdinary,
    universeExcluded: excludedCounts,
    rankPoolByPeriod,
    quotesOk: ok,
    recentDd,
    anchorDd: kstAnchorYmd(),
    past1dDd,
    past20Dd: pastDds.rs20,
    past50Dd: pastDds.rs50,
    past120Dd: pastDds.rs120,
    past200Dd: pastDds.rs200,
    quotes,
    ...(Object.keys(indices).length ? { indices } : {}),
  };
}

/**
 * Build adjusted-close reference series for hub return math (shared with RS path).
 * closes are oldest→newest; last element is the recentDd adjusted close (ffill≤20).
 *
 * @param {{ url: string, anonKey: string }} config
 * @param {string[]} tickers
 * @param {{ tradingDatesCount?: number, closesCount?: number }} [opts]
 * @returns {Promise<{
 *   recentDd: string,
 *   tradingDates: string[],
 *   quotes: Map<string, { closes: (number|null)[], mcap: number|null, rawClose: number|null, sharesBasisDate: string|null, adjustmentBasis: object }>,
 * }|null>}
 */
export async function buildAdjustedCloseRefsFromHistory(config, tickers, opts = {}) {
  if (!config?.url || !config?.anonKey) return null;
  const tradingDatesCount = Math.max(
    opts.tradingDatesCount || RETURN_REF_TRADING_DATES,
    opts.closesCount || RETURN_REF_CLOSES,
  );
  const closesCount = opts.closesCount || RETURN_REF_CLOSES;

  const codes = [...new Set(
    (tickers || []).map((t) => normalizeTicker(t)).filter(Boolean),
  )].sort();
  if (!codes.length) return null;

  const datesDesc = await fetchCalendarDatesDesc(config, tradingDatesCount);
  if (datesDesc.length < closesCount) {
    console.warn(
      `[return_refs] history calendar too short (${datesDesc.length} < ${closesCount})`,
    );
    return null;
  }
  const datesAsc = [...datesDesc].reverse();
  const anchorDash = datesDesc[0];
  const sinceDash = datesDesc[datesDesc.length - 1];
  const recentDd = dashToBasDd(anchorDash);
  const tradingDates = datesAsc.map(dashToBasDd);

  console.log(
    `[return_refs] anchor=${anchorDash} sessions=${datesAsc.length} `
    + `tickers=${codes.length} closes=${closesCount} (adj+ffill≤${RS_FFILL_LIMIT})`,
  );

  const historyByTicker = await fetchHistoryByTicker(config, codes, sinceDash, anchorDash);
  const adjustmentsByTicker = await fetchAdjustmentsByTicker(config, codes);
  logAdjustmentSamples(historyByTicker, adjustmentsByTicker, datesAsc);

  /** @type {Map<string, { closes: (number|null)[], mcap: number|null }>} */
  const quotes = new Map();
  for (const code of codes) {
    const points = historyByTicker.get(code) || [];
    if (!points.length) continue;
    const row = buildAdjustedCloseRefRow(points, adjustmentsByTicker.get(code) || [], datesAsc, closesCount);
    if (row) quotes.set(code, row);
  }

  return { recentDd, tradingDates, quotes };
}

/** Pure per-ticker builder. Keep anchor values and matched raw share observations separate. */
export function buildAdjustedCloseRefRow(points, adjustments, datesAsc, closesCount = RETURN_REF_CLOSES) {
  const throughDate = datesAsc.at(-1);
  if (!throughDate || !points?.length) return null;
  const boundedPoints = points.filter((p) => p.t <= throughDate);
  const events = normalizeAdjustmentEvents(adjustments, throughDate);
  const bars = boundedPoints.map((p) => ({ t: p.t, c: p.c }));
  applyPriceAdjustmentsToBars(bars, events, throughDate);
  const adjPoints = bars.map((b, i) => ({ ...b, m: boundedPoints[i]?.m ?? null }));
  const { raw, mcaps } = alignToCalendar(adjPoints, datesAsc);
  const filled = ffillLimited(raw, RS_FFILL_LIMIT);
  if (!(filled.at(-1) > 0)) return null;
  const anchor = boundedPoints.findLast((p) => p.t === throughDate);
  const rawClose = anchor?.c > 0 ? anchor.c : null;
  const mcap = mcaps.at(-1) > 0 ? mcaps.at(-1) : null;
  // Keep a matched raw observation separate from the (possibly missing) anchor cap.
  const sharePoint = boundedPoints.reduce((latest, p) =>
    Number.isFinite(p.c) && p.c > 0 && Number.isFinite(p.m) && p.m > 0
      && (!latest || p.t >= latest.t) ? p : latest, null);
  const rawShareObservation = sharePoint
    ? { date: sharePoint.t, close: sharePoint.c, mcap: sharePoint.m } : null;
  return {
    closes: filled.slice(-closesCount),
    mcap,
    rawClose,
    rawShareObservation,
    sharesBasisDate: rawClose != null && mcap != null ? throughDate : null,
    adjustmentBasis: { version: 1, throughDate, events },
  };
}

/**
 * Adjusted OHLC series (close/high/low) for volatility — same calendar/ffill/adj as return refs.
 * @param {{ url: string, anonKey: string }} config
 * @param {string[]} tickers
 * @param {{ tradingDatesCount?: number, closesCount?: number }} [opts]
 * @returns {Promise<{
 *   recentDd: string,
 *   tradingDates: string[],
 *   quotes: Map<string, { closes: (number|null)[], highs: (number|null)[], lows: (number|null)[], mcap: number|null }>,
 * }|null>}
 */
export async function buildAdjustedOhlcSeriesFromHistory(config, tickers, opts = {}) {
  if (!config?.url || !config?.anonKey) return null;
  const tradingDatesCount = Math.max(
    opts.tradingDatesCount || 40,
    opts.closesCount || 30,
  );
  const closesCount = opts.closesCount || 30;

  const codes = [...new Set(
    (tickers || []).map((t) => normalizeTicker(t)).filter(Boolean),
  )].sort();
  if (!codes.length) return null;

  const datesDesc = await fetchCalendarDatesDesc(config, tradingDatesCount);
  if (datesDesc.length < closesCount) {
    console.warn(
      `[ohlc_refs] history calendar too short (${datesDesc.length} < ${closesCount})`,
    );
    return null;
  }
  const datesAsc = [...datesDesc].reverse();
  const anchorDash = datesDesc[0];
  const sinceDash = datesDesc[datesDesc.length - 1];
  const anchorIdx = datesAsc.length - 1;
  const recentDd = dashToBasDd(anchorDash);
  const tradingDates = datesAsc.map(dashToBasDd);

  console.log(
    `[ohlc_refs] anchor=${anchorDash} sessions=${datesAsc.length} `
    + `tickers=${codes.length} bars=${closesCount} (adj+ffill≤${RS_FFILL_LIMIT})`,
  );

  const historyByTicker = await fetchHistoryByTicker(
    config,
    codes,
    sinceDash,
    anchorDash,
    { includeOhlc: true },
  );
  const adjustmentsByTicker = await fetchAdjustmentsByTicker(config, codes);

  /** @type {Map<string, { closes: (number|null)[], highs: (number|null)[], lows: (number|null)[], mcap: number|null }>} */
  const quotes = new Map();
  for (const code of codes) {
    const points = historyByTicker.get(code) || [];
    if (!points.length) continue;
    const bars = points.map((p) => ({
      t: p.t,
      c: p.c,
      h: p.h != null ? p.h : p.c,
      l: p.l != null ? p.l : p.c,
    }));
    applyPriceAdjustmentsToBars(bars, adjustmentsByTicker.get(code) || [], anchorDash);
    const byDate = new Map(bars.map((b, i) => [b.t, { ...b, m: points[i]?.m ?? null }]));
    const rawC = datesAsc.map((d) => {
      const p = byDate.get(d);
      return p && p.c > 0 ? p.c : null;
    });
    const rawH = datesAsc.map((d) => {
      const p = byDate.get(d);
      return p && p.h > 0 ? p.h : null;
    });
    const rawL = datesAsc.map((d) => {
      const p = byDate.get(d);
      return p && p.l > 0 ? p.l : null;
    });
    const mcaps = datesAsc.map((d) => {
      const p = byDate.get(d);
      return p && p.m != null && p.m > 0 ? p.m : null;
    });
    const filledC = ffillLimited(rawC, RS_FFILL_LIMIT);
    const filledH = new Array(datesAsc.length);
    const filledL = new Array(datesAsc.length);
    let lastH = null;
    let lastL = null;
    for (let i = 0; i < datesAsc.length; i++) {
      if (rawC[i] != null && Number.isFinite(rawC[i]) && rawC[i] > 0) {
        lastH = rawH[i] != null && rawH[i] > 0 ? rawH[i] : rawC[i];
        lastL = rawL[i] != null && rawL[i] > 0 ? rawL[i] : rawC[i];
        filledH[i] = lastH;
        filledL[i] = lastL;
      } else if (filledC[i] != null && lastH != null && lastL != null) {
        filledH[i] = lastH;
        filledL[i] = lastL;
      } else {
        filledH[i] = null;
        filledL[i] = null;
      }
    }
    const last = filledC[anchorIdx];
    if (last == null || !(last > 0)) continue;
    quotes.set(code, {
      closes: filledC.slice(-closesCount),
      highs: filledH.slice(-closesCount),
      lows: filledL.slice(-closesCount),
      mcap: mcaps[anchorIdx] != null && mcaps[anchorIdx] > 0 ? mcaps[anchorIdx] : null,
    });
  }

  return { recentDd, tradingDates, quotes };
}
