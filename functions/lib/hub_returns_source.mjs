import { privateAsset } from './private_assets.mjs';
/**
 * Shared return inputs for /api/quotes, /api/hub_sectors, calendar tip, sync intraday.
 *
 * Price phases (KST, KRX holiday calendar — never NXT / aftermarket):
 *   live       — trading day 09:00 ≤ t < 15:30: Naver regular-session price
 *   close      — trading day ≥15:30 before today's KRX row: last pre-15:30 price, provisional
 *   official   — KRX regular close (history row, else refs tip): after the row exists,
 *                pre-open, weekend, holiday
 * Live 1D uses a same-session regular price/base pair, including corporate-action bases.
 * prevCloseFromMobile is never the numerator.
 */

import {
  SECTOR_ORDER,
  uniqueHubMcapTotal,
  normalizeTicker as normalizeHubTicker,
} from './hub_dashboard_core.mjs';
import { krxSessionInfo, kstDateParts, kstYmd } from './krx_session.mjs';
import {
  sessionsSince,
  aggregateSectorReturns,
} from './returns_core.mjs';
import {
  pricePhase,
  resolveSessionQuote,
  trustedRegularLast,
  storedRegularCloseDate,
} from './session_price_policy.mjs';
import { fetchSupabaseJson, getSupabaseConfig, numOrNull } from './supabase_hub.mjs';
import { cumulativeAdjustmentRatio } from './price_adjustments.mjs';
import { loadAdjustmentState, reconcileReturnRefs, adjustmentFreshnessToken } from './return_adjustment_basis.mjs';
import { regularQuotePair, naverRegularQuotePair } from './regular_quote_pair.mjs';

const REFS_CHECK_MS = 60 * 1000;
const STALE_ASOF_MS = 15 * 60 * 1000;

/** @type {{ at: number, refs: object|null, etag: string|null }} */
let returnRefsCache = { at: 0, refs: null, etag: null };

function compactYmd(v) {
  const s = String(v || '').replace(/-/g, '');
  return /^\d{8}$/.test(s) ? s : '';
}

function dashYmd(v) {
  const s = compactYmd(v);
  return s ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : '';
}

/**
 * refs.tradingDates plus completed sessions after refs.recentDd.
 * extraDates come from stock_price_history or market_index_daily.
 * @param {string[]|undefined} tradingDates
 * @param {string} recentDd
 * @param {string[]|undefined} extraDates
 * @returns {string[]} YYYYMMDD ascending
 */
export function extendTradingDates(tradingDates, recentDd, extraDates) {
  const recent = compactYmd(recentDd);
  const set = new Set();
  for (const raw of tradingDates || []) {
    const d = compactYmd(raw);
    if (d) set.add(d);
  }
  for (const raw of extraDates || []) {
    const d = compactYmd(raw);
    if (d && (!recent || d > recent)) set.add(d);
  }
  return [...set].sort();
}

/** Last completed session in the calendar is newer than refs.recentDd. */
export function isRefsStale(recentDd, tradingDates) {
  const recent = compactYmd(recentDd);
  if (!recent) return false;
  let tip = '';
  for (const raw of tradingDates || []) {
    const d = compactYmd(raw);
    if (d && d > tip) tip = d;
  }
  return !!(tip && tip > recent);
}

/**
 * Latest positive close with trade_date < T.
 * @param {Array<{ tradeDate?: string, trade_date?: string, close?: number }>} rows
 * @param {string} tradeDateT
 * @returns {{ tradeDate: string, close: number }|null}
 */
export function latestCloseBefore(rows, tradeDateT) {
  const T = compactYmd(tradeDateT);
  if (!T) return null;
  let best = '';
  let close = null;
  for (const row of rows || []) {
    const d = compactYmd(row?.tradeDate || row?.trade_date);
    const c = Number(row?.close);
    if (!d || d >= T || !Number.isFinite(c) || !(c > 0)) continue;
    if (d > best) {
      best = d;
      close = c;
    }
  }
  return best ? { tradeDate: best, close } : null;
}

/**
 * KRX official previous close in current-price terms (adjusted).
 * @param {number|null} close
 * @param {string} barDate
 * @param {Array<{ effective_date: string, ratio: number }>|undefined} adjustments
 */
export function adjustedKrxClose(close, barDate, adjustments, anchorDd = null) {
  const c = Number(close);
  if (!Number.isFinite(c) || !(c > 0)) return null;
  const anchor = dashYmd(anchorDd);
  const applicable = (adjustments || []).filter((a) => !anchor || dashYmd(a.effective_date) <= anchor);
  let ratio;
  try { ratio = cumulativeAdjustmentRatio(dashYmd(barDate), applicable); } catch { return null; }
  if (!Number.isFinite(ratio) || ratio <= 0) return null;
  // ratio = shares_after / shares_before, as in applyPriceAdjustmentsToBars.
  const v = c / ratio;
  return v > 0 ? v : null;
}

/**
 * Shared data version for returns ETag / X-Data-Version.
 * Format: `{refsRecentDd}-{maxAsOfEpochSeconds}-{refs.builtAt}`
 */
function builtAtToken(refs) {
  const raw = String(refs?.builtAt || '').trim();
  if (!raw) return '0';
  const isoDay = raw.match(/(\d{4}-\d{2}-\d{2})/);
  if (isoDay) return isoDay[1];
  const ymd = raw.match(/(\d{8})/);
  if (ymd) {
    const s = ymd[1];
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return raw.replace(/[^0-9A-Za-z:-]/g, '').slice(0, 32) || '0';
}

export function buildDataVersion(refs, maxAsOf, now = new Date(), adjustmentVersion = null) {
  const recent = compactYmd(refs?.recentDd) || '0';
  const ms = maxAsOf ? Date.parse(maxAsOf) : NaN;
  const epoch = Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
  // builtAt is only a date. Same-day refs repairs must invalidate API bodies
  // even when the latest quote timestamp is still the fixed 15:30 auction.
  const refsMs = Date.parse(refs?.asOf || '');
  const refsRevision = Number.isFinite(refsMs) ? refsMs : 0;
  // Freshness is time-dependent even when no collection succeeds. Without a
  // live minute bucket a cached valid 1D can survive indefinitely via 304.
  const phase = pricePhase(now);
  const freshness = phase === 'live' ? Math.floor(now.getTime() / 60000) : phase;
  return `${recent}-${epoch}-${builtAtToken(refs)}-${refsRevision}-${freshness}${adjustmentVersion ? `-${adjustmentVersion}-${adjustmentFreshnessToken(now)}` : ''}`;
}

function normalizeTicker(t) {
  return normalizeHubTicker(t);
}

function ymdFromAsOf(asOf) {
  if (!asOf) return '';
  const t = Date.parse(asOf);
  if (!Number.isFinite(t)) return '';
  const p = kstDateParts(new Date(t));
  if (!p.year) return '';
  return `${p.year}${String(p.month).padStart(2, '0')}${String(p.day).padStart(2, '0')}`;
}

/**
 * Session calendar date N sessions before anchorDd.
 * @param {string[]} tradingDates through refs.recentDd
 * @param {string} anchorDd
 * @param {number} n
 * @returns {string|null} YYYYMMDD
 */
export function pastSessionDd(tradingDates, anchorDd, n) {
  const dates = (tradingDates || []).map(compactYmd).filter(Boolean);
  const anchor = compactYmd(anchorDd);
  if (!anchor || !dates.length || !(n > 0)) return null;
  const tip = dates[dates.length - 1];
  const cal = tip < anchor ? [...dates, anchor] : dates;
  let idx = cal.lastIndexOf(anchor);
  if (idx < 0) {
    idx = cal.length - 1;
    while (idx >= 0 && cal[idx] > anchor) idx -= 1;
  }
  const pastIdx = idx - n;
  return pastIdx >= 0 ? cal[pastIdx] : null;
}

/**
 * Load hub_return_refs.json with ≤60s memory reuse + ETag revalidation.
 * @param {Request|null} request
 * @param {object} env
 * @param {object|null} [refsOverride]
 * @returns {Promise<object|null>}
 */
export async function loadCachedReturnRefs(request, env, refsOverride = null) {
  if (refsOverride && refsOverride.quotes) {
    returnRefsCache = {
      at: Date.now(),
      refs: refsOverride,
      etag: returnRefsCache.etag,
    };
    return refsOverride;
  }
  const now = Date.now();
  if (returnRefsCache.refs && now - returnRefsCache.at < REFS_CHECK_MS) {
    return returnRefsCache.refs;
  }
  if (!request) return returnRefsCache.refs;

  try {
    const url = new URL('/data/hub_return_refs.json', request.url);
    const headers = {};
    if (returnRefsCache.etag && returnRefsCache.refs) {
      headers['If-None-Match'] = returnRefsCache.etag;
    }
    let res;
    if (env && env.ASSETS) {
      res = await privateAsset(env, new Request(url, { headers }));
    } else {
      res = await fetch(url.toString(), {
        headers,
        cf: { cacheTtl: 60 },
      });
    }
    const etag = res.headers.get('etag') || res.headers.get('ETag') || null;
    if (res.status === 304 && returnRefsCache.refs) {
      returnRefsCache = { at: now, refs: returnRefsCache.refs, etag: etag || returnRefsCache.etag };
      return returnRefsCache.refs;
    }
    if (!res.ok) return returnRefsCache.refs;
    const refs = await res.json();
    if (refs && refs.quotes) {
      returnRefsCache = { at: now, refs, etag };
    }
    return refs || returnRefsCache.refs;
  } catch {
    return returnRefsCache.refs;
  }
}

/** Last known refs ETag (for meta.refsEtag). */
export function getCachedRefsEtag() {
  return returnRefsCache.etag || null;
}

/**
 * @param {string[]} tickers
 * @param {{ url: string, anonKey: string }} config
 * @returns {Promise<{ rows: Map<string, { last: number|null, asOf: string|null, tradeDd: string }>, maxAsOf: string|null }>}
 */
async function fetchLatestQuoteRows(tickers, config) {
  const codes = [...new Set(tickers.map(normalizeTicker).filter(Boolean))];
  const rows = new Map();
  let maxAsOf = null;
  let maxAsOfMs = 0;
  if (!codes.length || !config) return { rows, maxAsOf };

  const chunk = 80;
  for (let i = 0; i < codes.length; i += chunk) {
    const part = codes.slice(i, i + chunk);
    const url =
      `${config.url}/rest/v1/stock_quotes_latest`
      + `?ticker=in.(${part.join(',')})`
      + `&select=ticker,last,prev_close,as_of,trade_date,regular_session`;
    const res = await fetch(url, {
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${config.anonKey}`,
      },
    });
    if (!res.ok) {
      // trade_date may be absent on older schemas — retry without it.
      const url2 =
        `${config.url}/rest/v1/stock_quotes_latest`
        + `?ticker=in.(${part.join(',')})`
        + `&select=ticker,last,prev_close,as_of,regular_session`;
      const res2 = await fetch(url2, {
        headers: {
          apikey: config.anonKey,
          Authorization: `Bearer ${config.anonKey}`,
        },
      });
      if (!res2.ok) {
        const body = await res2.text().catch(() => '');
        throw new Error(`supabase_fetch_failed:${res2.status}:${body.slice(0, 120)}`);
      }
      const data2 = await res2.json();
      for (const row of Array.isArray(data2) ? data2 : []) {
        const t = normalizeTicker(row.ticker);
        if (!t) continue;
        const asOf = row.as_of ? String(row.as_of) : null;
        rows.set(t, {
          last: numOrNull(row.last),
          prevClose: numOrNull(row.prev_close),
          asOf,
          tradeDd: ymdFromAsOf(asOf),
          regularSession: row.regular_session == null ? null : !!row.regular_session,
        });
        if (asOf) {
          const ms = Date.parse(asOf);
          if (Number.isFinite(ms) && ms >= maxAsOfMs) {
            maxAsOfMs = ms;
            maxAsOf = asOf;
          }
        }
      }
      continue;
    }
    const data = await res.json();
    for (const row of Array.isArray(data) ? data : []) {
      const t = normalizeTicker(row.ticker);
      if (!t) continue;
      const asOf = row.as_of ? String(row.as_of) : null;
      const tradeDd = compactYmd(row.trade_date) || ymdFromAsOf(asOf);
      rows.set(t, {
        last: numOrNull(row.last),
        prevClose: numOrNull(row.prev_close),
        asOf,
        tradeDd,
        regularSession: row.regular_session == null ? null : !!row.regular_session,
      });
      if (asOf) {
        const ms = Date.parse(asOf);
        if (Number.isFinite(ms) && ms >= maxAsOfMs) {
          maxAsOfMs = ms;
          maxAsOf = asOf;
        }
      }
    }
  }
  return { rows, maxAsOf };
}

/** Global max(as_of) from stock_quotes_latest — shared dataVersion input. */
async function fetchGlobalMaxAsOf(config) {
  if (!config) return null;
  try {
    const url =
      `${config.url}/rest/v1/stock_quotes_latest`
      + `?select=as_of&order=as_of.desc&limit=1`;
    const res = await fetch(url, {
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${config.anonKey}`,
      },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const asOf = Array.isArray(data) && data[0]?.as_of ? String(data[0].as_of) : null;
    return asOf;
  } catch {
    return null;
  }
}

/**
 * Lightweight dataVersion for endpoints that do not call loadReturnSource.
 * @returns {Promise<{ dataVersion: string, refsEtag: string|null, maxAsOf: string|null, refs: object|null }>}
 */
export async function peekReturnsDataVersion(env, request = null) {
  const refs = await loadCachedReturnRefs(request, env, null);
  const config = getSupabaseConfig(env);
  const now = new Date();
  const [maxAsOf, adjustmentState] = await Promise.all([
    config ? fetchGlobalMaxAsOf(config) : null,
    config ? loadAdjustmentState(config, kstYmd(now)) : null,
  ]);
  return {
    dataVersion: buildDataVersion(refs, maxAsOf, now, adjustmentState?.version),
    refsEtag: getCachedRefsEtag(),
    maxAsOf,
    refs,
  };
}

/**
 * Build return source from optional in-memory quote rows (sync path).
 * @param {Array<{ ticker: string, last?: number, as_of?: string, tradeDate?: string, trade_date?: string }>} quoteRows
 */
function rowsFromQuoteOverrides(quoteRows) {
  const rows = new Map();
  let maxAsOf = null;
  let maxAsOfMs = 0;
  for (const q of quoteRows || []) {
    const t = normalizeTicker(q?.ticker);
    if (!t) continue;
    const asOf = q.as_of || q.asOf || null;
    const tradeDd =
      compactYmd(q.tradeDate || q.trade_date)
      || ymdFromAsOf(asOf);
    rows.set(t, {
      last: numOrNull(q.last),
      prevClose: numOrNull(q.prev_close ?? q.prevClose),
      asOf: asOf ? String(asOf) : null,
      tradeDd,
      regularSession: q.regular_session == null && q.regularSession == null
        ? null
        : !!(q.regular_session ?? q.regularSession),
    });
    if (asOf) {
      const ms = Date.parse(asOf);
      if (Number.isFinite(ms) && ms >= maxAsOfMs) {
        maxAsOfMs = ms;
        maxAsOf = String(asOf);
      }
    }
  }
  return { rows, maxAsOf };
}

/**
 * Completed sessions after refs.recentDd and each ticker's KRX previous close.
 * @returns {Promise<{ extraTradeDates: string[], prevByTicker: Map<string, { tradeDate: string, close: number }>, adjByTicker: Map<string, Array<{ effective_date: string, ratio: number }>> }>}
 */
export async function loadKrxReturnHistory(config, recentDd, anchorDd, tickers) {
  const [extraTradeDates, prevByTicker, adjByTicker] = await Promise.all([
    fetchCompletedSessionsAfter(config, recentDd),
    fetchPrevClosesBefore(config, anchorDd, tickers),
    fetchAdjustmentsAfter(config, recentDd, anchorDd),
  ]);
  return { extraTradeDates, prevByTicker, adjByTicker };
}

async function fetchCompletedSessionsAfter(config, recentDd) {
  const dash = dashYmd(recentDd);
  if (!config?.url || !dash) return [];
  const read = async (query) => {
    const rows = await fetchSupabaseJson(config, query);
    return (rows || []).map((r) => compactYmd(r.trade_date)).filter(Boolean);
  };
  try {
    const fromHistory = await read(
      `stock_price_history?ticker=eq.005930&trade_date=gt.${dash}`
      + '&select=trade_date&order=trade_date.asc&limit=40',
    );
    if (fromHistory.length) return fromHistory;
  } catch {
    /* try the index calendar */
  }
  try {
    return await read(
      `market_index_daily?index_code=eq.KOSPI&trade_date=gt.${dash}`
      + '&select=trade_date&order=trade_date.asc&limit=40',
    );
  } catch {
    return [];
  }
}

async function fetchPrevClosesBefore(config, anchorDd, tickers) {
  /** @type {Map<string, { tradeDate: string, close: number }>} */
  const out = new Map();
  const dash = dashYmd(anchorDd);
  const codes = [...new Set((tickers || []).map(normalizeTicker).filter(Boolean))];
  if (!config?.url || !dash || !codes.length) return out;
  const CHUNK = 40;
  for (let i = 0; i < codes.length; i += CHUNK) {
    const part = codes.slice(i, i + CHUNK);
    let rows = [];
    try {
      rows = await fetchSupabaseJson(
        config,
        `stock_price_history?ticker=in.(${part.join(',')})`
        + `&trade_date=lt.${dash}&select=ticker,trade_date,close&order=trade_date.desc&limit=1000`,
      );
    } catch {
      continue;
    }
    for (const row of rows || []) {
      const t = normalizeTicker(row.ticker);
      if (!t || out.has(t)) continue;
      const hit = latestCloseBefore([row], anchorDd);
      if (hit) out.set(t, hit);
    }
  }
  return out;
}

async function fetchClosesOnDate(config, ymd, tickers) {
  /** @type {Map<string, { tradeDate: string, close: number }>} */
  const out = new Map();
  const dash = dashYmd(ymd);
  const codes = [...new Set((tickers || []).map(normalizeTicker).filter(Boolean))];
  if (!config?.url || !dash || !codes.length) return out;
  const CHUNK = 40;
  for (let i = 0; i < codes.length; i += CHUNK) {
    const part = codes.slice(i, i + CHUNK);
    let rows = [];
    try {
      rows = await fetchSupabaseJson(
        config,
        `stock_price_history?ticker=in.(${part.join(',')})`
        + `&trade_date=eq.${dash}&select=ticker,trade_date,close&limit=1000`,
      );
    } catch {
      continue;
    }
    for (const row of rows || []) {
      const t = normalizeTicker(row.ticker);
      const close = numOrNull(row.close);
      if (!t || close == null) continue;
      out.set(t, { tradeDate: compactYmd(row.trade_date), close });
    }
  }
  return out;
}

async function fetchAdjustmentsAfter(config, recentDd, anchorDd) {
  /** @type {Map<string, Array<{ effective_date: string, ratio: number }>>} */
  const out = new Map();
  const dash = dashYmd(recentDd);
  if (!config?.url || !dash) return out;
  let rows = [];
  try {
    rows = await fetchSupabaseJson(
      config,
      `price_adjustments?effective_date=gt.${dash}`
      + (dashYmd(anchorDd) ? `&effective_date=lte.${dashYmd(anchorDd)}` : '')
      + '&select=ticker,effective_date,ratio&limit=1000',
    );
  } catch {
    return out;
  }
  for (const row of rows || []) {
    const t = normalizeTicker(row.ticker);
    const ratio = Number(row.ratio);
    if (!t || !row.effective_date || !Number.isFinite(ratio) || !(ratio > 0)) continue;
    const list = out.get(t) || [];
    list.push({ effective_date: String(row.effective_date), ratio });
    out.set(t, list);
  }
  return out;
}

export async function loadReturnSource({
  env,
  request = null,
  tickers,
  refs: refsOverride = null,
  quoteRows = null,
  staleRefresh = null,
  now = new Date(),
  krxHistory = null,
  adjustmentState: adjustmentStateOverride = null,
  rawHistoryByTicker = null,
}) {
  const session = krxSessionInfo(now);
  const phase = pricePhase(now);
  const sessionOpen = phase === 'live';
  const todayDd = kstYmd(now);
  let refs = await loadCachedReturnRefs(request, env, refsOverride);
  const refsEtag = getCachedRefsEtag();
  if (!refs?.quotes) {
    return {
      meta: {
        asOf: null,
        sessionOpen,
        regularSession: !!session.regular,
        numeratorMode: sessionOpen ? 'live' : 'official',
        anchorDd: null,
        refsRecentDd: null,
        k: 0,
        refsStale: false,
        tradingDates: [],
        closeMissingCount: 0,
        stale: false,
        dataVersion: buildDataVersion(null, null, now),
        refsEtag,
      },
      refs: null,
      byTicker: {},
    };
  }

  const codes = [...new Set((tickers || []).map(normalizeTicker).filter(Boolean))];
  let { rows, maxAsOf } = quoteRows
    ? rowsFromQuoteOverrides(quoteRows)
    : { rows: new Map(), maxAsOf: null };

  let globalMaxAsOf = null;
  if (!quoteRows) {
    const config = getSupabaseConfig(env);
    if (!config) {
      const dataVersion = buildDataVersion(refs, null, now);
      return {
        meta: {
          asOf: null,
          sessionOpen,
          regularSession: !!session.regular,
          numeratorMode: sessionOpen ? 'live' : 'official',
          anchorDd: sessionOpen ? todayDd : compactYmd(refs.recentDd),
          refsRecentDd: compactYmd(refs.recentDd),
          k: 0,
          closeMissingCount: 0,
          stale: false,
          dataVersion,
          refsEtag,
        },
        refs,
        byTicker: {},
      };
    }
    [{ rows, maxAsOf }, globalMaxAsOf] = await Promise.all([
      fetchLatestQuoteRows(codes, config),
      fetchGlobalMaxAsOf(config),
    ]);
  } else if (maxAsOf) {
    globalMaxAsOf = maxAsOf;
  }

  let stale = false;
  if (sessionOpen && staleRefresh && typeof staleRefresh === 'function') {
    const nowMs = now.getTime();
    const staleCodes = [];
    for (const t of codes) {
      const row = rows.get(t);
      if (!row) {
        staleCodes.push(t);
        continue;
      }
      const asMs = row.asOf ? Date.parse(row.asOf) : NaN;
      if (!Number.isFinite(asMs) || nowMs - asMs > STALE_ASOF_MS) {
        staleCodes.push(t);
      }
    }
    if (staleCodes.length) {
      try {
        const refreshed = await staleRefresh(staleCodes);
        const items = refreshed?.items || {};
        for (const t of staleCodes) {
          const pair = naverRegularQuotePair(items[t], todayDd, now);
          if (!pair) continue;
          rows.set(t, { ...pair, tradeDd: pair.tradeDate });
          if (!maxAsOf || Date.parse(pair.asOf) > Date.parse(maxAsOf)) maxAsOf = pair.asOf;
          if (!globalMaxAsOf || Date.parse(pair.asOf) > Date.parse(globalMaxAsOf)) globalMaxAsOf = pair.asOf;
          stale = true;
        }
      } catch {
        /* keep supabase last */
      }
    }
  }

  const refsRecentDd = compactYmd(refs.recentDd);
  const storedCloseDd = [...rows.values()].map(storedRegularCloseDate)
    .filter((dd) => dd && dd <= todayDd).sort().at(-1);

  /** @type {'live'|'close'|'official'} */
  let numeratorMode;
  let anchorDd;
  let k;
  if (phase === 'live') {
    numeratorMode = 'live';
    anchorDd = todayDd;
    k = refsRecentDd && anchorDd
      ? sessionsSince(refsRecentDd, anchorDd, refs.tradingDates || [])
      : 0;
  } else if (phase === 'afterClose' && refsRecentDd && refsRecentDd < todayDd) {
    numeratorMode = 'close';
    anchorDd = todayDd;
    k = sessionsSince(refsRecentDd, todayDd, refs.tradingDates || []);
  } else if (phase === 'official' && storedCloseDd && storedCloseDd > refsRecentDd) {
    numeratorMode = 'close';
    anchorDd = storedCloseDd;
    k = 0;
  } else {
    numeratorMode = 'official';
    anchorDd = refsRecentDd || todayDd;
    k = 0;
  }

  let extraTradeDates = Array.isArray(krxHistory?.extraTradeDates)
    ? krxHistory.extraTradeDates
    : [];
  if (!krxHistory) {
    const config = getSupabaseConfig(env, { preferServiceRole: true });
    if (config && refsRecentDd) {
      extraTradeDates = await fetchCompletedSessionsAfter(config, refsRecentDd);
    }
  }
  const tradingDates = extendTradingDates(refs.tradingDates, refsRecentDd, [...extraTradeDates, ...(storedCloseDd ? [storedCloseDd] : [])]);
  if (numeratorMode !== 'official' && refsRecentDd && anchorDd) {
    k = sessionsSince(refsRecentDd, anchorDd, tradingDates);
  }
  const refsStale = isRefsStale(refsRecentDd, tradingDates);
  const completedDd = tradingDates.filter((d) => d < anchorDd).at(-1);
  const prevRefsStale = !!(completedDd && completedDd > refsRecentDd);

  // A delayed refs build must not turn a one-day move into a multi-day move.
  // Use the latest completed KRX session, in current-price terms, for 1D.
  let prevByTicker = krxHistory?.prevByTicker instanceof Map ? krxHistory.prevByTicker : null;
  let adjByTicker = krxHistory?.adjByTicker instanceof Map ? krxHistory.adjByTicker : null;
  if (numeratorMode !== 'official' && prevRefsStale && (!prevByTicker || !adjByTicker)) {
    const config = getSupabaseConfig(env, { preferServiceRole: true });
    if (config) {
      const [prev, adj] = await Promise.all([
        prevByTicker ? Promise.resolve(prevByTicker) : fetchPrevClosesBefore(config, anchorDd, codes),
        adjByTicker ? Promise.resolve(adjByTicker) : fetchAdjustmentsAfter(config, refsRecentDd, anchorDd),
      ]);
      prevByTicker = prev;
      adjByTicker = adj;
    }
  }

  let closeByTicker = krxHistory?.closeByTicker instanceof Map ? krxHistory.closeByTicker : null;
  if (!closeByTicker && numeratorMode === 'close' && refsRecentDd && refsRecentDd < anchorDd) {
    const config = getSupabaseConfig(env, { preferServiceRole: true });
    if (config) closeByTicker = await fetchClosesOnDate(config, anchorDd, codes);
  }
  if (!closeByTicker) closeByTicker = new Map();

  // Normalize price AND share basis once for every stock/card/chart consumer.
  // Keep the valuation anchor chosen above; pre-open must not apply today's event
  // to a prior-session official numerator.
  const originalQuotes = refs.quotes;
  const adjustmentConfig = getSupabaseConfig(env);
  const adjustmentState = adjustmentStateOverride || (adjustmentConfig
    ? await loadAdjustmentState(adjustmentConfig, todayDd) : null);
  if (adjustmentState) refs = await reconcileReturnRefs(
    refs, codes, anchorDd, adjustmentState, adjustmentConfig, rawHistoryByTicker, now,
  );

  let closeMissingCount = 0;
  let provisionalCount = 0;
  /** @type {Record<string, { numerator: number|null, closes: number[], shares: number|null, last: number|null, officialClose: number|null }>} */
  const byTicker = {};
  for (const t of codes) {
    const refQ = refs.quotes[t];
    const closes = refQ && Array.isArray(refQ.closes) ? refQ.closes : null;
    if (!closes || !closes.length) continue;
    const officialClose = numOrNull(closes[closes.length - 1])
      ?? (refQ.adjustmentError ? numOrNull(originalQuotes[t]?.closes?.at(-1)) : null);
    const refsPrev = closes.length >= 2 ? numOrNull(closes[closes.length - 2]) : null;
    const row = rows.get(t);
    const rowLast = numOrNull(row?.last);
    const krxHit = closeByTicker.get(t);
    const krxToday = krxHit && compactYmd(krxHit.tradeDate) === anchorDd
      ? numOrNull(krxHit.close)
      : null;
    const storedClose = storedRegularCloseDate(row) === anchorDd ? rowLast : null;
    const usingStoredClose = krxToday == null && storedClose != null && numeratorMode === 'close';
    const quotePhase = numeratorMode === 'close' ? 'afterClose'
      : phase === 'afterClose' && refsRecentDd === todayDd ? 'official' : phase;
    const resolved = resolveSessionQuote({
      phase: quotePhase,
      krxClose: krxToday ?? (usingStoredClose ? storedClose : null),
      refsTipClose: officialClose,
      refsPrevClose: refsPrev,
      naverKrxLast: phase === 'live' ? rowLast : null,
      lastRegularLast: quotePhase === 'afterClose' ? trustedRegularLast(row, anchorDd) : null,
    });
    if (numeratorMode !== 'official' && prevRefsStale) {
      const prev = prevByTicker?.get(t);
      // A close older than the latest completed session is not yesterday's close.
      resolved.prevClose1d = prev && compactYmd(prev.tradeDate) === completedDd
        ? adjustedKrxClose(prev.close, prev.tradeDate, adjByTicker?.get(t), anchorDd)
        : null;
      // History row missing or the lookup failed: today's quote row carries the
      // KRX base price (previous session close, already adjusted) for 1D.
      if (resolved.prevClose1d == null && row?.tradeDd === anchorDd) {
        resolved.prevClose1d = numOrNull(row.prevClose);
      }
    }
    // Apply even when refs are current: yesterday's raw close can be on the
    // pre-split scale. An absent/untrusted pair must not invent a daily move.
    if (phase === 'live') {
      const pair = regularQuotePair(row, anchorDd, now);
      resolved.numerator1d = pair?.last ?? null;
      resolved.prevClose1d = pair?.prevClose ?? null;
    } else {
      const pair = regularQuotePair(row, anchorDd, now, { maxAgeMs: Infinity });
      // A refs build advancing to today must not discard a verified daily base.
      if (pair || quotePhase === 'afterClose') resolved.prevClose1d = pair?.prevClose ?? null;
    }
    if (usingStoredClose) resolved.prevClose1d = numOrNull(row?.prevClose);
    // A timestamped 15:30 auction snapshot remains authoritative after refs
    // advance to the same day. Daily feeds may include later trading prices.
    if (phase !== 'live' && storedClose != null) {
      resolved.displayLast = storedClose;
      resolved.numerator = storedClose;
      resolved.numerator1d = storedClose;
      resolved.prevClose1d = numOrNull(row?.prevClose);
      resolved.provisional = false;
    }
    if (quotePhase === 'afterClose' && resolved.provisional) provisionalCount += 1;
    if (numeratorMode === 'close' && resolved.numerator == null) closeMissingCount += 1;
    const shares = numOrNull(refQ.shares);
    byTicker[t] = {
      numerator: resolved.numerator,
      numerator1d: resolved.numerator1d,
      closes,
      shares: shares != null && shares > 0 ? shares : null,
      last: resolved.displayLast,
      officialClose,
      prevClose1d: resolved.prevClose1d,
      provisional: resolved.provisional,
    };
  }

  const versionAsOf = globalMaxAsOf || maxAsOf;
  const dataVersion = buildDataVersion(refs, versionAsOf, now, adjustmentState?.version);

  return {
    meta: {
      asOf: maxAsOf || versionAsOf || now.toISOString(),
      sessionOpen,
      regularSession: !!session.regular,
      numeratorMode,
      provisional: provisionalCount > 0,
      anchorDd: anchorDd || null,
      refsRecentDd: refsRecentDd || null,
      k,
      tradingDates,
      refsStale,
      closeMissingCount,
      adjustmentVersion: adjustmentState?.version || null,
      adjustmentVerified: adjustmentState?.verified ?? null,
      adjustmentMissingCount: codes.filter((t) => refs.quotes[t]?.adjustmentError).length,
      stale,
      dataVersion,
      refsEtag,
    },
    refs,
    byTicker,
  };
}

/**
 * Map aggregateSectorReturns fields → hub_sectors returnXdPct keys.
 */
export function sectorReturnsToApiFields(agg) {
  return {
    return1dPct: agg?.chg1dPct ?? null,
    return5dPct: agg?.ret5dPct ?? null,
    return20dPct: agg?.ret20dPct ?? null,
    return50dPct: agg?.ret50dPct ?? null,
    return120dPct: agg?.ret120dPct ?? null,
    return200dPct: agg?.ret200dPct ?? null,
  };
}

/**
 * Official-mode (k=0) sector payload from hub_return_refs — static hub_sector_returns.json.
 * @param {object} hubIndex
 * @param {object} refs hub_return_refs.json
 */
export function buildOfficialSectorReturnsFromRefs(hubIndex, refs) {
  const recentDd = compactYmd(refs?.recentDd);
  const tradingDates = refs?.tradingDates || [];
  const k = 0;
  const totalMcap = uniqueHubMcapTotal(hubIndex);
  const sectors = {};
  let missingShares = 0;

  for (const sid of SECTOR_ORDER) {
    const block = hubIndex.sectors && hubIndex.sectors[sid];
    if (!block) continue;
    const companiesInSector = block.companies || [];
    const members = [];
    for (const c of companiesInSector) {
      const t = normalizeTicker(c.ticker);
      const refQ = t && refs?.quotes ? refs.quotes[t] : null;
      const closes = refQ && Array.isArray(refQ.closes) ? refQ.closes : null;
      if (!closes?.length) continue;
      const officialClose = numOrNull(closes[closes.length - 1]);
      const shares = numOrNull(refQ.shares);
      if (shares == null || !(shares > 0)) {
        missingShares += 1;
        continue;
      }
      members.push({
        numerator: officialClose,
        closes,
        k,
        shares,
      });
    }
    const agg = aggregateSectorReturns(members);
    const sectorMcap = companiesInSector.reduce((s, c) => s + (c.mcapWon || 0), 0);
    sectors[sid] = {
      ...sectorReturnsToApiFields(agg),
      mcapWon: sectorMcap,
      weightPct: totalMcap > 0 ? (sectorMcap / totalMcap) * 100 : 0,
      listingCount: companiesInSector.length,
    };
  }

  return {
    asOf: refs?.asOf || new Date().toISOString(),
    builtAt: hubIndex.builtAt || null,
    regularSession: false,
    sessionOpen: false,
    numeratorMode: 'official',
    anchorDd: recentDd,
    refsRecentDd: recentDd,
    k: 0,
    stale: false,
    dataVersion: buildDataVersion(refs, refs?.asOf || null),
    refsEtag: null,
    source: 'stock_aggregate_official',
    mcapRecentDd: recentDd,
    effectiveAnchorDd: recentDd,
    mcapPast1dDd: pastSessionDd(tradingDates, recentDd, 1),
    mcapPast5dDd: pastSessionDd(tradingDates, recentDd, 5),
    mcapPast20dDd: pastSessionDd(tradingDates, recentDd, 20),
    mcapPast50dDd: pastSessionDd(tradingDates, recentDd, 50),
    mcapPast120dDd: pastSessionDd(tradingDates, recentDd, 120),
    mcapPast200dDd: pastSessionDd(tradingDates, recentDd, 200),
    sectors,
    missingShares,
  };
}
