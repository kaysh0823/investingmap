import { client } from './lib/kis_market.mjs';
import { sessionBars, overlayQuotes, saveSession } from './lib/kis_session.mjs';
/**
 * Sync hub-listed tickers: Naver quotes + KRX returns/RS → Supabase stock_quotes_latest,
 * then sector_mcap_daily / intraday-aligned sector returns → sector_returns
 * (same sources as /api/hub_trend so card % == trend end − 100).
 */
import { loadAdjustmentState, reconcileReturnRefs } from '../functions/lib/return_adjustment_basis.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { fetchNaverQuote, resolveNaverSession } from '../functions/lib/naver_sise_quotes.mjs';
import { buildKrxRsSnapshot, getAuthKey } from '../functions/lib/krx_rs.mjs';
import { isKrxClockRegularSession, isKrxRegularSessionEnded, krxSessionInfo, kstAnchorYmd, kstDateParts, kstWeekday, kstYmd, kstYmdDash } from '../functions/lib/krx_session.mjs';
import { pricePhase, resolveSessionQuote } from '../functions/lib/session_price_policy.mjs';
import { naverRegularQuotePair } from '../functions/lib/regular_quote_pair.mjs';
import { buildAfterHoursSnapshot } from '../functions/lib/after_hours_snapshot.mjs';
import { buildSectorReturnCaptureRows } from '../functions/lib/sector_return_captures.mjs';
import {
  fetchKrxDailyOhlc,
  dailyOhlcFieldsToKrxRow,
} from '../functions/lib/krx_daily_ohlc.mjs';
import {
  tradingDates,
  pastDatesFromAnchor,
  fetchMarketDay,
  historyFieldsFromKrxRow,
} from '../functions/lib/krx_yoy.mjs';
import { recentClosedDates, reconcileRecentHistoryWithApihub } from './history_apihub_reconcile.mjs';
import {
  SECTOR_ORDER,
  listHubCompanies,
  normalizeTicker,
  sumTurnover5dByTicker,
  TURNOVER5D_MIN_DAYS,
} from '../functions/lib/hub_dashboard_core.mjs';
import {
  aggregateSectorReturns,
  computeStockReturns,
  resolveNumerator,
  sessionsSince,
} from '../functions/lib/returns_core.mjs';
import {
  adjustedKrxClose,
  extendTradingDates,
  loadKrxReturnHistory,
  loadReturnSource,
} from '../functions/lib/hub_returns_source.mjs';
import {
  buildSectorMcapDailyRows,
  upsertSectorMcapDaily,
} from './lib/sector_mcap_daily.mjs';
import { computeMomentumBounds } from './lib/momentum_bounds.mjs';
import { buildHubRankDailyRows } from '../functions/lib/hub_rank_daily.mjs';
import { fetchKrxMarketIndexDay } from '../functions/lib/krx_index.mjs';
import {
  fetchNaverMarketIndices,
  MARKET_INDEX_CODES,
} from '../functions/lib/naver_index.mjs';
import { buildSectorReturnRowsFromTrend } from '../functions/lib/hub_trend.mjs';
import {
  detectAdjustmentEvent,
  matchCleanShareRatio,
  sharesFromHistoryRow,
  shouldReviewAdjustment,
  upsertPriceAdjustments,
} from '../functions/lib/price_adjustments.mjs';
import { repairHubHistoryGapsForRecentSessions } from './lib/hub_history_gap.mjs';
import {
  fetchAdjustmentTickersForDate,
  fetchPrevClosesForDate,
  filterRowsByCloseJumpSanity,
} from '../functions/lib/history_close_sanity.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAVER_CONCURRENCY = 4;
const NAVER_DELAY_MS = 80;
const UPSERT_BATCH_SIZE = 40;
const HISTORY_UPSERT_BATCH = 500;
const SUPABASE_MAX_RETRIES = 1;
const PAST_DATE_FALLBACK_WINDOW = 12;

/**
 * Sector horizon columns (synced from hub_trend mcap series).
 */
const SECTOR_HORIZONS = [
  { out: 'ret_1d_pct', days: 1 },
  { out: 'ret_20d_pct', days: 20 },
  { out: 'ret_50d_pct', days: 50 },
  { out: 'ret_120d_pct', days: 120 },
  { out: 'ret_200d_pct', days: 200 },
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function loadEnv() {
  const env = { ...process.env };
  const devVars = path.join(ROOT, '.dev.vars');
  if (!fs.existsSync(devVars)) return env;
  for (const line of fs.readFileSync(devVars, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Za-z0-9_\u0080-\uFFFF ]+)\s*=\s*(.*)$/);
    if (!m) continue;
    const k = m[1].trim();
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!env[k]) env[k] = v;
  }
  return env;
}

function loadHubTickers(hubIndex) {
  const seen = new Set();
  const codes = [];
  for (const c of listHubCompanies(hubIndex)) {
    const code = normalizeTicker(c.ticker);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
  }
  return codes.sort();
}

async function fetchNaverQuotes(codes) {
  const quotes = {};
  const failed = [];
  let ok = 0;
  const counters = {
    siseOk: 0,
    siseFail: 0,
    mobileOk: 0,
    mobileFail: 0,
    basicOk: 0,
    basicFail: 0,
  };
  let sample005930 = null;

  for (let i = 0; i < codes.length; i += NAVER_CONCURRENCY) {
    const batch = codes.slice(i, i + NAVER_CONCURRENCY);
    const rows = await Promise.all(
      batch.map(async (code) => {
        try {
          const q = await fetchNaverQuote(code);
          return { code, q, err: null };
        } catch (e1) {
          try {
            await sleep(NAVER_DELAY_MS);
            const q = await fetchNaverQuote(code);
            return { code, q, err: null };
          } catch (e2) {
            return { code, q: null, err: e2 };
          }
        }
      }),
    );

    for (const row of rows) {
      if (row.q) {
        const sources = row.q._sources || {};
        if (sources.basic === 'ok') counters.basicOk += 1;
        else counters.basicFail += 1;
        if (sources.sise === 'ok') counters.siseOk += 1;
        else counters.siseFail += 1;
        if (sources.mobile === 'ok') counters.mobileOk += 1;
        else counters.mobileFail += 1;
        if (sources.basic !== 'ok' || sources.mobile !== 'ok' || sources.sise !== 'ok') {
          console.warn(
            `  naver source fail ${row.code}: basic=${sources.basic} mobile=${sources.mobile}`
            + ` sise=${sources.sise} last=${row.q.last ?? 'null'}`,
          );
        }
        if (row.code === '005930') {
          sample005930 = {
            siseLast: sources.siseQuote?.last ?? null,
            mobileLast: sources.mobileQuote?.last ?? null,
            prevCloseFromMobile: sources.mobileQuote?.prevCloseFromMobile ?? null,
            basicLast: sources.basicQuote?.last ?? null,
            siseTradeDate: sources.siseQuote?.tradeDate ?? null,
            mobileTradeDate: sources.mobileQuote?.tradeDate ?? null,
            basicTradeDate: sources.basicQuote?.tradeDate ?? null,
            mergedLast: row.q.last ?? null,
            mergedTradeDate: row.q.tradeDate ?? null,
          };
        }
        const { _sources, ...clean } = row.q;
        clean.basicLast = sources.basicQuote?.last ?? null;
        clean.basicTradeDate = sources.basicQuote?.tradeDate ?? null;
        clean.overMarket = sources.basicQuote?.overMarket === true;
        clean.marketSessionType = sources.basicQuote?.marketSessionType ?? null;
        clean.afterHoursPrice = sources.basicQuote?.afterHoursPrice ?? null;
        clean.afterHoursChgPct = sources.basicQuote?.afterHoursChgPct ?? null;
        quotes[row.code] = clean;
        ok += 1;
      } else {
        failed.push(row.code);
        counters.basicFail += 1;
        counters.siseFail += 1;
        counters.mobileFail += 1;
      }
    }

    const done = Math.min(i + NAVER_CONCURRENCY, codes.length);
    process.stdout.write(`\r  Naver ${done}/${codes.length} (ok ${ok})`);
    if (i + NAVER_CONCURRENCY < codes.length) await sleep(NAVER_DELAY_MS);
  }

  process.stdout.write('\n');
  console.log(
    `  Naver sources: sise ok/fail=${counters.siseOk}/${counters.siseFail}, `
    + `mobile ok/fail=${counters.mobileOk}/${counters.mobileFail}, `
    + `basic ok/fail=${counters.basicOk}/${counters.basicFail}`,
  );
  if (sample005930) {
    console.log(
      `  005930 sample: sise.last=${sample005930.siseLast} basic.last=${sample005930.basicLast} `
      + `mobile.last=${sample005930.mobileLast} mobile.prevCloseFromMobile=${sample005930.prevCloseFromMobile} `
      + `sise.tradeDate=${sample005930.siseTradeDate} basic.tradeDate=${sample005930.basicTradeDate} `
      + `merged.last=${sample005930.mergedLast} merged.tradeDate=${sample005930.mergedTradeDate}`,
    );
  }
  return { quotes, ok, failed, counters, sample005930 };
}

async function loadKrxQuotes(authKey, supabase) {
  const snapshotPath = path.join(ROOT, 'data', 'hub_rs_snapshot.json');
  if (fs.existsSync(snapshotPath)) {
    try {
      const snap = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
      if (snap && snap.quotes && Object.keys(snap.quotes).length > 0) {
        console.log(
          `Loaded RS snapshot from data/hub_rs_snapshot.json (${snap.quotesOk || Object.keys(snap.quotes).length} tickers, source=${snap.source})`,
        );
        return { quotes: snap.quotes, ok: snap.quotesOk || Object.keys(snap.quotes).length };
      }
    } catch (e) {
      console.warn('Failed to parse data/hub_rs_snapshot.json, falling back to buildKrxRsSnapshot:', e.message);
    }
  }

  if (!authKey && !supabase) {
    console.warn('KRX/SUPABASE credentials missing — skipping returns/RS');
    return { quotes: {}, ok: 0 };
  }
  console.log('Building KRX returns/RS snapshot…');
  const snapshot = await buildKrxRsSnapshot({ authKey, supabase });
  if (!snapshot || !snapshot.quotes) {
    throw new Error('KRX RS snapshot build failed');
  }
  console.log(
    `  RS universe ${snapshot.quotesOk}/${snapshot.universeOrdinary || snapshot.universe} tickers`
    + ` source=${snapshot.source || 'n/a'}`,
  );
  return { quotes: snapshot.quotes, ok: snapshot.quotesOk || 0 };
}

function compactYmdLocal(v) {
  const s = String(v || '').replace(/-/g, '');
  return /^\d{8}$/.test(s) ? s : '';
}

/**
 * Today's regular-session close is basic.last only when basic.tradeDate is that
 * trading day. prevCloseFromMobile (mobile dealTrend) is the previous close.
 * @param {object|null|undefined} naver
 * @param {string} sessionYmd YYYYMMDD or YYYY-MM-DD
 * @returns {number|null}
 */
export function basicRegularClose(naver, sessionYmd) {
  if (naver?.overMarket) return null;
  const sessionType = String(naver?.marketSessionType || '');
  if (sessionType === 'afterMarket' || sessionType === 'preMarket') return null;
  const td = compactYmdLocal(naver?.basicTradeDate);
  const session = compactYmdLocal(sessionYmd);
  if (!td || td !== session) return null;
  const last = Number(naver?.basicLast);
  return Number.isFinite(last) && last > 0 ? last : null;
}

/**
 * Stock return columns via returns_core (same as /api/quotes / loadReturnSource).
 * refs missing → all null (do not fall back to Naver/KRX legacy formulas).
 * @param {string} ticker
 * @param {object|null} naver
 * @param {object|null} refs
 * @param {boolean} sessionOpen regular auction only
 * @param {number|null} [overrideLast] live-session numerator override; ignored after the close
 * @param {Date} [now]
 */
export function stockReturnFieldsFromRefs(
  ticker,
  naver,
  refs,
  sessionOpen,
  overrideLast = null,
  now = new Date(),
  opts = {},
) {
  const empty = {
    chg_1d_pct: null,
    ret_5d_pct: null,
    ret_20d_pct: null,
    ret_50d_pct: null,
    ret_120d_pct: null,
    ret_200d_pct: null,
  };
  if (!refs?.quotes) return empty;
  const t = normalizeTicker(ticker);
  const refQ = t ? refs.quotes[t] : null;
  const closes = refQ && Array.isArray(refQ.closes) ? refQ.closes : null;
  if (!closes?.length) return empty;

  const officialClose = Number(closes[closes.length - 1]);
  const official = Number.isFinite(officialClose) && officialClose > 0 ? officialClose : null;
  const refsPrev = closes.length >= 2 && Number(closes[closes.length - 2]) > 0
    ? Number(closes[closes.length - 2])
    : null;
  const todayDd = kstYmd(now);
  const refsRecentDd = compactYmdLocal(refs.recentDd);
  const phase = pricePhase(now);
  const extraTradeDates = Array.isArray(opts.extraTradeDates) ? opts.extraTradeDates : [];
  const tradingDates = extendTradingDates(refs.tradingDates, refsRecentDd, extraTradeDates);
  const overMarket = !!(naver?.overMarket)
    || naver?.marketSessionType === 'afterMarket'
    || naver?.marketSessionType === 'preMarket';
  const naverLast = !overMarket && naver?.last != null && Number(naver.last) > 0
    ? Number(naver.last)
    : null;
  const krxClose = naver?.krxCloseToday != null && Number(naver.krxCloseToday) > 0
    ? Number(naver.krxCloseToday)
    : (refsRecentDd && refsRecentDd === todayDd ? official : null);
  const quotePhase = phase === 'afterClose' && refsRecentDd === todayDd ? 'official' : phase;
  const liveLast = overrideLast != null && Number(overrideLast) > 0
    ? Number(overrideLast)
    : naverLast;
  const resolved = resolveSessionQuote({
    phase: sessionOpen && phase === 'live' ? 'live' : quotePhase,
    krxClose: quotePhase === 'live' ? null : krxClose,
    refsTipClose: official,
    refsPrevClose: refsPrev,
    naverKrxLast: quotePhase === 'live' ? liveLast : null,
    lastRegularLast: quotePhase === 'afterClose' && liveLast != null && overrideLast != null
      ? Number(overrideLast)
      : null,
  });
  if (phase === 'live') {
    const pair = naverRegularQuotePair(naver, todayDd, now);
    resolved.numerator1d = pair && (overrideLast == null || Number(overrideLast) === pair.last) ? pair.last : null;
    resolved.prevClose1d = resolved.numerator1d != null ? pair.prevClose : null;
  } else {
    const baseDd = quotePhase === 'official' ? (refsRecentDd || todayDd) : todayDd;
    const pair = naverRegularQuotePair(naver, baseDd, now, { maxAgeMs: Infinity });
    if (pair || quotePhase === 'afterClose') resolved.prevClose1d = pair?.prevClose ?? null;
  }
  let k = 0;
  const anchorDd = quotePhase === 'official' ? (refsRecentDd || todayDd) : todayDd;
  if (quotePhase !== 'official' && refsRecentDd && anchorDd) {
    k = sessionsSince(refsRecentDd, anchorDd, tradingDates);
  }
  const returns = computeStockReturns({
    numerator: resolved.numerator,
    closes,
    k,
    prevClose1d: resolved.prevClose1d,
    numerator1d: resolved.numerator1d,
  });
  return {
    chg_1d_pct: returns.chg1dPct,
    ret_5d_pct: returns.ret5dPct,
    ret_20d_pct: returns.ret20dPct,
    ret_50d_pct: returns.ret50dPct,
    ret_120d_pct: returns.ret120dPct,
    ret_200d_pct: returns.ret200dPct,
  };
}

export function toSupabaseRow(ticker, naver, krx, asOf, regularSession, _marketClosed, returnFields = null, historyPrevClose = null) {
  // During the auction, last is the Naver KRX price (not pre/after market).
  // After the close, do not write basic.last — that field is the NXT integrated
  // price. Omit last so the pre-15:30 value stays until a KRX close is stored.
  const krxClose = naver?.krxCloseToday != null && Number(naver.krxCloseToday) > 0
    ? Number(naver.krxCloseToday)
    : null;
  const collectedAt = new Date(asOf);
  const pair = naverRegularQuotePair(naver, kstYmd(collectedAt), collectedAt,
    { maxAgeMs: regularSession ? undefined : Infinity });
  // Persist an atomic pair with provider time. Never label an old cached print
  // as fresh or overwrite a corporate-action base with raw historical price.
  const last = regularSession ? pair?.last ?? null : krxClose;
  const historyPrev = historyPrevClose != null && Number.isFinite(Number(historyPrevClose)) && Number(historyPrevClose) > 0
    ? Number(historyPrevClose) : null;
  const prevClose = pair?.prevClose ?? (regularSession ? null : historyPrev);

  const returns = returnFields || {
    chg_1d_pct: null,
    ret_5d_pct: null,
    ret_20d_pct: null,
    ret_50d_pct: null,
    ret_120d_pct: null,
    ret_200d_pct: null,
  };

  const sessionOpen = naver?.open ?? null;
  const sessionHigh = naver?.high ?? null;
  const sessionLow = naver?.low ?? null;
  const sessionVolumeRaw = naver?.volume;
  const sessionVolume =
    sessionVolumeRaw != null && Number.isFinite(Number(sessionVolumeRaw))
      ? Math.round(Number(sessionVolumeRaw))
      : null;

  const row = {
    ticker,
    last,
    prev_close: prevClose,
    high_52w: naver?.high52w ?? null,
    low_52w: naver?.low52w ?? null,
    mcap_won: naver?.mcapWon ?? null,
    turnover_won: naver?.turnoverWon ?? null,
    per: naver?.per ?? null,
    pbr: naver?.pbr ?? null,
    chg_1d_pct: regularSession
      ? (pair ? computeStockReturns({ numerator1d: pair.last, prevClose1d: pair.prevClose }).chg1dPct : null)
      : returns.chg_1d_pct ?? null,
    ret_5d_pct: returns.ret_5d_pct ?? null,
    ret_20d_pct: returns.ret_20d_pct ?? null,
    ret_50d_pct: returns.ret_50d_pct ?? null,
    ret_120d_pct: returns.ret_120d_pct ?? null,
    ret_200d_pct: returns.ret_200d_pct ?? null,
    rs: krx?.rs ?? null,
    as_of: regularSession ? pair?.asOf ?? asOf : asOf,
    // This flag describes the price, not the clock at collection time.
    regular_session: regularSession || (naver?.kisClose === true && krxClose != null
      && pair?.last === krxClose && pair.asOf === collectedAt.toISOString()
      && naver.regularQuote.source === 'kis'),
    // In-memory only — stripped before stock_quotes_latest upsert; used for
    // session-close history when KRX day OHLC is not published yet.
    // _basicLast is today's basic.last. prevCloseFromMobile is not a close.
    _sessionOpen: sessionOpen,
    _sessionHigh: sessionHigh,
    _sessionLow: sessionLow,
    _basicLast: naver?.basicLast ?? null,
    _basicTradeDate: naver?.basicTradeDate ?? null,
    _sessionVolume: sessionVolume,
    _naverMarketClosed: naver?.marketClosed ?? null,
  };

  // Persist regular prints and verified auction snapshots only.
  if (regularSession || naver?.kisClose) {
    row.session_open = sessionOpen;
    row.session_high = sessionHigh;
    row.session_low = sessionLow;
    row.session_volume = sessionVolume;
  }
  // Omit last instead of writing null. resolution=merge-duplicates would erase
  // the stored price. A halted name (082640 basic/mobile HTTP 409, sise has
  // no print) is the row that otherwise drops only this key and trips PGRST102.
  if (last == null) {
    delete row.last;
    // These describe the stored price, not the time of a metadata-only poll.
    delete row.as_of;
    delete row.regular_session;
    delete row.prev_close;
  }

  return row;
}

/** Strip in-memory `_` helpers only — keep session_open/high/low/volume when present. */
function stripSessionOhlcvFields(row) {
  if (!row || typeof row !== 'object') return row;
  const {
    _sessionOpen,
    _sessionHigh,
    _sessionLow,
    _sessionClose,
    _basicLast,
    _basicTradeDate,
    _sessionVolume,
    _naverMarketClosed,
    ...rest
  } = row;
  return rest;
}

/** After 09:10 KST during regular|aftermarket: ≥90% unchanged last → crawl stale. */
const STALE_GUARD_START_MIN = 9 * 60 + 10;
const STALE_SAME_LAST_RATIO = 0.9;

async function loadLatestLastByTicker(tickers, supabaseUrl, serviceKey) {
  const map = new Map();
  const CHUNK = 100;
  for (let i = 0; i < tickers.length; i += CHUNK) {
    const batch = tickers.slice(i, i + CHUNK);
    const filter = batch.map((t) => encodeURIComponent(t)).join(',');
    const url =
      `${supabaseUrl}/rest/v1/stock_quotes_latest?select=ticker,last,as_of&ticker=in.(${filter})`;
    const res = await fetch(url, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`stock_quotes_latest read failed ${res.status}: ${body.slice(0, 160)}`);
    }
    const rows = await res.json();
    for (const r of rows || []) {
      const t = normalizeTicker(r.ticker);
      if (t) map.set(t, { last: r.last, asOf: r.as_of || null });
    }
  }
  return map;
}

/**
 * Crawl stale / non-trading-day gate before stock_quotes_latest upsert.
 * @returns {{
 *   stale: boolean,
 *   nonTradingDay: boolean,
 *   reason: string|null,
 *   compared?: number,
 *   same?: number,
 *   ratio?: number
 * }}
 */
export function detectNaverStale({
  tickers,
  naverQuotes,
  prevLastByTicker,
  consensusTradeDate,
  todayYmdDash,
  regularSession,
  now = new Date(),
  force = false,
}) {
  // Adapter: prev map may be {last,asOf} or bare number (tests).
  const prevLast = new Map();
  for (const [t, v] of prevLastByTicker || []) {
    if (v != null && typeof v === 'object') prevLast.set(t, v.last);
    else prevLast.set(t, v);
  }
  return detectNaverStaleInner({
    tickers,
    naverQuotes,
    prevLastByTicker: prevLast,
    consensusTradeDate,
    todayYmdDash,
    regularSession,
    now,
    force,
  });
}

/** @private */
function detectNaverStaleInner({
  tickers,
  naverQuotes,
  prevLastByTicker,
  consensusTradeDate,
  todayYmdDash,
  regularSession,
  now = new Date(),
  force = false,
}) {
  if (force) return { stale: false, nonTradingDay: false, reason: null };
  if (consensusTradeDate && todayYmdDash && consensusTradeDate < todayYmdDash) {
    return {
      stale: false,
      nonTradingDay: true,
      reason: `consensus.tradeDate ${consensusTradeDate} < today ${todayYmdDash}`,
    };
  }
  // 90% unchanged last — regular session after 09:10 only (not aftermarket).
  if (!regularSession) return { stale: false, nonTradingDay: false, reason: null };
  const p = kstDateParts(now);
  const minutes = p.hour * 60 + p.minute;
  if (minutes < STALE_GUARD_START_MIN) {
    return { stale: false, nonTradingDay: false, reason: null };
  }

  let compared = 0;
  let same = 0;
  for (const t of tickers) {
    const prev = prevLastByTicker.get(t);
    const next = naverQuotes[t]?.last;
    if (prev == null || next == null) continue;
    if (!Number.isFinite(Number(prev)) || !Number.isFinite(Number(next))) continue;
    compared += 1;
    if (Number(prev) === Number(next)) same += 1;
  }
  if (compared < 20) return { stale: false, nonTradingDay: false, reason: null, compared, same };
  const ratio = same / compared;
  if (ratio >= STALE_SAME_LAST_RATIO) {
    return {
      stale: true,
      nonTradingDay: false,
      reason:
        `hub last unchanged ${same}/${compared} (${(ratio * 100).toFixed(1)}% ≥ `
        + `${STALE_SAME_LAST_RATIO * 100}%)`,
      compared,
      same,
      ratio,
    };
  }
  return { stale: false, nonTradingDay: false, reason: null, compared, same, ratio };
}

/** Keys PostgREST will see. JSON.stringify drops undefined, so those keys are absent. */
export function postgrestJsonKeys(row) {
  if (!row || typeof row !== 'object') return [];
  return Object.keys(row).filter((key) => row[key] !== undefined).sort();
}

/**
 * Group rows that stringify to the same key set.
 * Does not add missing keys and does not replace omissions with null.
 */
export function groupRowsByKeySignature(rows) {
  const groups = new Map();
  for (const row of rows || []) {
    const sig = postgrestJsonKeys(row).join('\0');
    if (!groups.has(sig)) groups.set(sig, []);
    groups.get(sig).push(row);
  }
  return [...groups.values()];
}

/** Tickers whose key set differs from the majority, with missing and extra keys. */
export function keyMismatchReport(rows) {
  const parsed = (rows || []).map((row) => ({
    id: row?.ticker || row?.sector_id || row?.index_code || '?',
    keys: postgrestJsonKeys(row),
  }));
  if (parsed.length < 2) return '';
  const counts = new Map();
  for (const item of parsed) {
    const sig = item.keys.join(',');
    counts.set(sig, (counts.get(sig) || 0) + 1);
  }
  if (counts.size < 2) return '';
  let majoritySig = '';
  let best = -1;
  for (const [sig, count] of counts) {
    if (count > best) {
      best = count;
      majoritySig = sig;
    }
  }
  const majority = new Set(majoritySig.split(',').filter(Boolean));
  const lines = [];
  for (const item of parsed) {
    const set = new Set(item.keys);
    const missing = [...majority].filter((key) => !set.has(key));
    const extra = item.keys.filter((key) => !majority.has(key));
    if (!missing.length && !extra.length) continue;
    lines.push(
      `${item.id}: missing=[${missing.join(', ')}] extra=[${extra.join(', ')}]`,
    );
  }
  return lines.join('\n');
}

function isPgrst102(body) {
  return /PGRST102/.test(String(body || ''));
}

async function postgrestPostGroup(table, rows, supabaseUrl, serviceKey, options, attempt = 0) {
  const res = await fetch(`${supabaseUrl}/rest/v1/${table}${options.query || ''}`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: options.prefer,
    },
    body: JSON.stringify(rows),
  });
  if (res.ok) return { ok: true, status: res.status, body: '' };
  const body = await res.text();
  const retries = options.maxRetries ?? 0;
  if (attempt < retries && !isPgrst102(body)) {
    await sleep(options.retryDelayMs ?? 1000);
    return postgrestPostGroup(table, rows, supabaseUrl, serviceKey, options, attempt + 1);
  }
  return { ok: false, status: res.status, body };
}

/**
 * Bulk merge-upsert. Rows with different key sets are posted separately so
 * PostgREST does not reject the batch, and omitted keys stay omitted.
 */
async function postgrestBulkUpsert(table, rows, supabaseUrl, serviceKey, options = {}) {
  const groups = groupRowsByKeySignature(rows);
  const label = options.label || table;
  if (groups.length > 1) {
    const report = keyMismatchReport(rows);
    console.warn(
      `  ${label}: split ${rows.length} rows into ${groups.length} key groups`
      + (report ? `\n${report}` : ''),
    );
  }
  let ok = true;
  let status = 200;
  let body = '';
  let upserted = 0;
  let failed = 0;
  const failedRows = [];
  for (const group of groups) {
    const result = await postgrestPostGroup(table, group, supabaseUrl, serviceKey, options);
    if (result.ok) {
      upserted += group.length;
      continue;
    }
    ok = false;
    status = result.status;
    body = result.body || '';
    failed += group.length;
    failedRows.push(...group);
    if (isPgrst102(body)) {
      const report = keyMismatchReport(group);
      console.error(
        `  PGRST102 key mismatch (${label}): ${report || 'keys already uniform in this group'}`,
      );
    }
  }
  return { ok, status, body, upserted, failed, failedRows };
}

async function upsertBatch(table, rows, supabaseUrl, serviceKey) {
  return postgrestBulkUpsert(table, rows, supabaseUrl, serviceKey, {
    prefer: 'resolution=merge-duplicates',
    maxRetries: SUPABASE_MAX_RETRIES,
    retryDelayMs: 1000,
    label: table,
  });
}

async function upsertToSupabase(rows, supabaseUrl, serviceKey) {
  const upserted = [];
  const failed = [];

  for (let i = 0; i < rows.length; i += UPSERT_BATCH_SIZE) {
    const batch = rows.slice(i, i + UPSERT_BATCH_SIZE).map(stripSessionOhlcvFields);
    const result = await upsertBatch('stock_quotes_latest', batch, supabaseUrl, serviceKey);
    if (result.ok) {
      upserted.push(...batch.map((r) => r.ticker));
    } else {
      const failedSet = new Set((result.failedRows || []).map((r) => r.ticker));
      const failedBatch = failedSet.size
        ? batch.filter((r) => failedSet.has(r.ticker))
        : batch;
      for (const row of batch) {
        if (failedSet.size && !failedSet.has(row.ticker)) upserted.push(row.ticker);
        else failed.push(row.ticker);
      }
      console.error(
        `\n  Supabase batch failed (${result.status}): tickers ${failedBatch.map((r) => r.ticker).join(', ')}`,
      );
      if (result.body) console.error(`  ${result.body.slice(0, 300)}`);
      if (isPgrst102(result.body)) {
        const report = keyMismatchReport(failedBatch);
        if (report) console.error(`  PGRST102 key mismatch:\n${report}`);
      }
    }
    const done = Math.min(i + UPSERT_BATCH_SIZE, rows.length);
    process.stdout.write(`\r  Supabase upsert ${done}/${rows.length}`);
  }

  process.stdout.write('\n');
  return { upserted, failed };
}

async function verifyMomentumSchema(supabaseUrl, serviceKey) {
  const columns =
    'high_120d,low_120d,high_50d,low_50d,high_20d,low_20d,high_10d,low_10d,high_5d,low_5d,bb_upper,bb_lower';
  const url =
    `${supabaseUrl}/rest/v1/stock_quotes_latest?select=${columns}&limit=1`;
  const res = await fetch(url, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
  if (res.ok) return;
  const body = await res.text().catch(() => '');
  throw new Error(
    `Supabase momentum schema unavailable (${res.status}). ` +
      `Apply supabase/migrations/0012_stock_quotes_momentum_bounds.sql, ` +
      `0016_stock_quotes_high_20d.sql, and 0019_stock_quotes_5d_10d.sql first. ` +
      body.slice(0, 180),
  );
}

function basDdToDash(basDd) {
  if (!basDd || basDd.length !== 8) return basDd || '';
  return `${basDd.slice(0, 4)}-${basDd.slice(4, 6)}-${basDd.slice(6, 8)}`;
}

function dashToBasDd(dash) {
  return String(dash || '').replace(/-/g, '');
}

/**
 * Anchor for sector past dates: include today when it is a weekday so 1d past
 * is the previous session even before today's KRX close is published.
 */
function sectorReturnAnchorDd(now = new Date()) {
  const dates = tradingDates(10, now);
  const today = kstYmd(now);
  if (dates[0] === today) return today;
  return dates[0] || today;
}

function parseNum(v) {
  if (v == null || v === '' || v === '-') return null;
  const n = parseFloat(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function mcapFromKrxRow(row) {
  const cl = parseNum(row && row.TDD_CLSPRC);
  const shrs = parseNum(row && row.LIST_SHRS);
  if (cl != null && shrs != null && cl > 0 && shrs > 0) return cl * shrs;
  const direct = parseNum(row && row.MKTCAP);
  if (direct != null && direct > 0) return direct;
  return null;
}

async function upsertHistoryBatch(rows, supabaseUrl, serviceKey) {
  const result = await postgrestBulkUpsert(
    'stock_price_history',
    rows,
    supabaseUrl,
    serviceKey,
    {
      prefer: 'resolution=merge-duplicates, on_conflict=ticker,trade_date',
      maxRetries: SUPABASE_MAX_RETRIES,
      retryDelayMs: 800,
      label: 'stock_price_history',
    },
  );
  return {
    ok: result.ok,
    body: result.body,
    upserted: result.upserted,
    failed: result.failed,
  };
}

async function upsertHistoryRows(rows, supabaseUrl, serviceKey) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  let toWrite = list;
  const tradeDate = list.find((r) => r?.trade_date)?.trade_date || null;
  if (tradeDate && list.length) {
    const tickers = list.map((r) => r.ticker);
    const [prevCloseByTicker, adjustmentTickers] = await Promise.all([
      fetchPrevClosesForDate(supabaseUrl, serviceKey, tradeDate, tickers),
      fetchAdjustmentTickersForDate(supabaseUrl, serviceKey, tradeDate),
    ]);
    const filtered = filterRowsByCloseJumpSanity(list, {
      prevCloseByTicker,
      adjustmentTickers,
      label: `@${tradeDate}`,
    });
    toWrite = filtered.accepted;
  }

  let upserted = 0;
  let failed = 0;
  let stripSource = false;
  for (let i = 0; i < toWrite.length; i += HISTORY_UPSERT_BATCH) {
    let batch = toWrite.slice(i, i + HISTORY_UPSERT_BATCH);
    if (stripSource) {
      batch = batch.map(({ source, ...rest }) => rest);
    }
    let result = await upsertHistoryBatch(batch, supabaseUrl, serviceKey);
    if (
      !result.ok
      && !stripSource
      && /source|PGRST204|42703/i.test(String(result.body || ''))
    ) {
      console.warn(
        '  history upsert: source column missing — retry without source '
        + '(apply migration 0021)',
      );
      stripSource = true;
      batch = toWrite.slice(i, i + HISTORY_UPSERT_BATCH).map(({ source, ...rest }) => rest);
      result = await upsertHistoryBatch(batch, supabaseUrl, serviceKey);
    }
    if (!result.ok) {
      console.error(`  history upsert failed: ${(result.body || '').slice(0, 200)}`);
      if (isPgrst102(result.body)) {
        const report = keyMismatchReport(batch);
        if (report) console.error(`  PGRST102 key mismatch:\n${report}`);
      }
      failed += result.failed ?? batch.length;
      upserted += result.upserted || 0;
      continue;
    }
    upserted += batch.length;
  }
  return { upserted, failed };
}

function historyRowFromKrx(ticker, tradeDate, krxRow, source = null) {
  const fields = historyFieldsFromKrxRow(krxRow);
  if (!fields) return null;
  const row = {
    ticker,
    trade_date: tradeDate,
    open: fields.open,
    high: fields.high,
    low: fields.low,
    close: fields.close,
    volume: fields.volume,
    mcap_won: fields.mcap_won,
    turnover_won: fields.turnover_won,
  };
  if (source) row.source = source;
  return row;
}

async function fetchHistoryTickerSetForDate(supabaseUrl, serviceKey, tradeDate) {
  const found = new Set();
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const url =
      `${supabaseUrl}/rest/v1/stock_price_history?trade_date=eq.${tradeDate}` +
      `&select=ticker&limit=${pageSize}&offset=${offset}`;
    const res = await fetch(url, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    });
    if (!res.ok) {
      throw new Error(`history coverage fetch ${res.status}: ${(await res.text()).slice(0, 160)}`);
    }
    const page = await res.json();
    for (const row of page) {
      const ticker = normalizeTicker(row?.ticker);
      if (ticker) found.add(ticker);
    }
    if (page.length < pageSize) break;
  }
  return found;
}

/** Paginated (ticker → OHLC + source) for a trade_date — used by session-close lock. */
async function fetchHistoryRowsForDate(supabaseUrl, serviceKey, tradeDate) {
  const byTicker = new Map();
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const url =
      `${supabaseUrl}/rest/v1/stock_price_history?trade_date=eq.${tradeDate}` +
      `&select=ticker,open,high,low,close,volume,mcap_won,turnover_won,source&order=ticker.asc` +
      `&limit=${pageSize}&offset=${offset}`;
    const res = await fetch(url, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    });
    if (!res.ok) {
      throw new Error(`history rows fetch ${res.status}: ${(await res.text()).slice(0, 160)}`);
    }
    const page = await res.json();
    for (const row of page) {
      const ticker = normalizeTicker(row?.ticker);
      if (ticker) byTicker.set(ticker, row);
    }
    if (!Array.isArray(page) || page.length < pageSize) break;
  }
  return byTicker;
}

/** T+1 confirmed bars. Same-day mdcstat rows stay replaceable. */
export const LOCKED_SESSION_CLOSE_SOURCES = new Set(['apihub']);

const OHLC_FIELDS = ['open', 'high', 'low', 'close'];

function ohlcNum(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * source=apihub keeps its OHLC (volume may refresh).
 * source=mdcstat is overwritten by a newer mdcstat or apihub bar.
 * @param {Array<object>} incomingRows
 * @param {Map<string, object>|Record<string, object>} existingByTicker
 * @returns {{ rows: Array<object>, conflicts: number, changes: Array<{ ticker: string, field: string, from: number|null, to: number|null }> }}
 */
export function applySessionCloseLock(incomingRows, existingByTicker) {
  const lookup = (ticker) => {
    if (!ticker) return null;
    if (existingByTicker instanceof Map) return existingByTicker.get(ticker) || null;
    if (existingByTicker && typeof existingByTicker === 'object') {
      return existingByTicker[ticker] || null;
    }
    return null;
  };
  const rows = [];
  const changes = [];
  let conflicts = 0;
  for (const row of incomingRows || []) {
    const ticker = normalizeTicker(row?.ticker) || row?.ticker;
    const existing = lookup(ticker);
    const existingSource = String(existing?.source || '');
    const existingClose = ohlcNum(existing?.close);
    const incomingClose = ohlcNum(row?.close);
    if (
      existingSource === 'apihub'
      && existingClose != null
      && incomingClose != null
      && existingClose !== incomingClose
    ) {
      conflicts += 1;
      rows.push({
        ...row,
        open: existing.open ?? row.open,
        high: existing.high ?? row.high,
        low: existing.low ?? row.low,
        close: existingClose,
        volume: row.volume,
        mcap_won: existing.mcap_won ?? row.mcap_won,
        turnover_won: existing.turnover_won ?? row.turnover_won,
        source: 'apihub',
      });
      continue;
    }
    if (existingSource === 'mdcstat') {
      for (const field of OHLC_FIELDS) {
        const from = ohlcNum(existing[field]);
        const to = ohlcNum(row[field]);
        if (from === to) continue;
        if (from == null && to == null) continue;
        changes.push({ ticker, field, from, to });
      }
    }
    rows.push(row);
  }
  return { rows, conflicts, changes };
}

/**
 * CLOSE_CONFLICT never aborts the post_close chain — warning only.
 * Exit 3 is reserved for HISTORY_PENDING (no KRX row for the day).
 * @returns {{ exitCode: 0, warn: boolean, conflicts: number, hubCount: number, rate: number }}
 */
export function closeConflictChainAction(conflicts, hubCount) {
  const n = Number(conflicts) || 0;
  const hub = Number(hubCount) || 0;
  const rate = hub > 0 ? n / hub : 0;
  return {
    exitCode: 0,
    warn: rate >= 0.01,
    conflicts: n,
    hubCount: hub,
    rate,
  };
}

/**
 * Verify every hub ticker that has a KRX row exists for the session. A suspended
 * or not-yet-listed security has no KRX row and must not receive a synthetic bar.
 */
async function repairHistoryCoverageForDate(
  expectedTickers,
  tradeDate,
  byCode,
  supabaseUrl,
  serviceKey,
  source = null,
) {
  if (!byCode || !byCode.size) return { expected: 0, repaired: 0, missing: [] };
  const expectedRows = new Map();
  for (const raw of expectedTickers) {
    const ticker = normalizeTicker(raw);
    if (!ticker) continue;
    const krx = byCode.get(ticker) || byCode.get(raw);
    const row = historyRowFromKrx(ticker, tradeDate, krx, typeof source === 'function' ? source(ticker) : source);
    if (row) expectedRows.set(ticker, row);
  }
  const existing = await fetchHistoryTickerSetForDate(supabaseUrl, serviceKey, tradeDate);
  let missing = [...expectedRows.keys()].filter((ticker) => !existing.has(ticker));
  let repaired = 0;
  if (missing.length) {
    console.warn(`  history coverage ${tradeDate}: repairing ${missing.length} hub ticker(s)`);
    const result = await upsertHistoryRows(
      missing.map((ticker) => expectedRows.get(ticker)),
      supabaseUrl,
      serviceKey,
    );
    repaired = result.upserted;
    const after = await fetchHistoryTickerSetForDate(supabaseUrl, serviceKey, tradeDate);
    missing = [...expectedRows.keys()].filter((ticker) => !after.has(ticker));
  }
  console.log(
    `  history coverage ${tradeDate}: ${expectedRows.size - missing.length}/${expectedRows.size}` +
      (repaired ? ` (repaired ${repaired})` : ''),
  );
  if (missing.length) {
    throw new Error(`history coverage incomplete ${tradeDate}: ${missing.join(',')}`);
  }
  return { expected: expectedRows.size, repaired, missing };
}

// The Open API covers KOSPI and KOSDAQ only. A nonempty response does
// not confirm that the entire market has been refreshed.
export function supplementMarketDay(byCode, dailyMap) {
  const added = new Set();
  for (const [raw, fields] of dailyMap) {
    const ticker = normalizeTicker(raw);
    if (!ticker || !(fields?.close > 0) || historyFieldsFromKrxRow(byCode.get(ticker))) continue;
    byCode.set(ticker, dailyOhlcFieldsToKrxRow(fields));
    added.add(ticker);
  }
  return added;
}

export function planMarketplaceCorrections(existing, dailyMap, date) {
  const changes = [];
  for (const [ticker, stored] of existing) {
    if (stored.source !== 'mdcstat') continue;
    const raw = dailyOhlcFieldsToKrxRow(dailyMap.get(ticker));
    const row = historyRowFromKrx(ticker, date, raw, 'mdcstat');
    if (!row || !(row.mcap_won > 0) || row.volume == null || row.turnover_won == null) continue;
    if (row.volume > 0 && (!row.open || !row.high || !row.low)) continue;
    if (['open', 'high', 'low', 'close', 'volume', 'turnover_won', 'mcap_won']
      .some(key => row[key] !== stored[key])) changes.push(row);
  }
  return changes;
}

async function reconcileMarketplace(url, key, today, env) {
  const [date] = await recentClosedDates(url, key, today, 1);
  if (!date) return;
  const stored = await fetchHistoryRowsForDate(url, key, date);
  if (![...stored.values()].some(row => row.source === 'mdcstat')) return;
  const daily = await fetchKrxDailyOhlc(dashToBasDd(date), env);
  if (daily.size < 1000) throw new Error('Incomplete KRX marketplace day ' + date);
  const changes = planMarketplaceCorrections(stored, daily, date);
  if (changes.length) {
    const result = await upsertHistoryRows(changes, url, key);
    if (result.upserted !== changes.length) throw new Error('Incomplete KRX correction ' + date);
  }
  console.log('KRX marketplace reconciliation', date, 'fixed', changes.length);
}

/**
 * Persist today's regular-session OHLC into stock_price_history once the
 * regular auction has ended (15:30+ clock) or Naver reports 장마감.
 * Source priority (regular close only — never Naver/NXT last):
 *   (a) apihub fetchMarketDay (T+1 confirmed; locks OHLC)
 *   (b) data.krx MDCSTAT01501 (same-day; later mdcstat/apihub may replace it)
 * post_close / post_close_retry always re-query MDCSTAT so a 15:40 print can be corrected.
 * Both empty → HISTORY_PENDING (no row write).
 * Existing source=apihub with a different close → volume-only
 * update (CLOSE_CONFLICT warning); chain continues (exit 3 only for HISTORY_PENDING).
 *
 * @param {boolean} sessionClosedForHistory naverMarketClosed || regularSessionEnded
 * @param {string} [syncSlot]
 */
async function upsertSessionCloseHistory(
  quoteRows,
  tradeDateDash,
  sessionClosedForHistory,
  supabaseUrl,
  serviceKey,
  authKey,
  env = process.env,
  syncSlot = '',
) {
  if (!tradeDateDash) {
    console.log('  history session close: skip (no tradeDate)');
    return { upserted: 0, skipped: true, byCode: null, reason: 'no_trade_date', source: null, conflicts: 0 };
  }
  if (!sessionClosedForHistory) {
    console.log(
      `  history session close ${tradeDateDash}: skip (regular session still open; `
      + 'need naverMarketClosed or clock>15:30 KST)',
    );
    return { upserted: 0, skipped: true, byCode: null, reason: 'session_open', source: null, conflicts: 0 };
  }

  const basDd = dashToBasDd(tradeDateDash);
  let byCode = null;
  /** @type {'apihub'|'mdcstat'|null} */
  let source = null;

  // (a) apihub OPEN API
  if (authKey) {
    try {
      byCode = await fetchMarketDay(authKey, basDd);
      if (!byCode || byCode.size === 0) {
        console.log(
          `  history session close ${tradeDateDash}: apihub empty/not ready → try data.krx MDCSTAT01501`,
        );
        byCode = null;
      } else {
        source = 'apihub';
        console.log(
          `  history session close ${tradeDateDash}: source=apihub rows=${byCode.size}`,
        );
      }
    } catch (e) {
      const msg = String(e.message || e);
      if (/401|Unauthorized/i.test(msg)) {
        console.warn(
          `  history session close apihub 401 Unauthorized — check KRX_AUTH_KEY `
          + `(expiry/typo/endpoint ACL). Falling back to MDCSTAT. (${msg.slice(0, 120)})`,
        );
      } else {
        console.warn(`  history session close apihub failed: ${msg}`);
      }
      byCode = null;
    }
  } else {
    console.log(
      `  history session close ${tradeDateDash}: no KRX_AUTH_KEY → skip apihub, try MDCSTAT`,
    );
  }

  // (b) data.krx [12001] 전종목 시세 — regular-session close (T+0).
  // post_close always re-queries MDCSTAT. apihub (T+1) still wins when it has rows;
  // otherwise the fresh MDCSTAT bar replaces the 15:40 mdcstat print.
  const reconfirmMdc = syncSlot === 'post_close' || syncSlot === 'post_close_retry';
  let marketplaceTickers = new Set();
  let marketplaceReady = !reconfirmMdc;
  if (!byCode || reconfirmMdc) {
    try {
      const dailyMap = await fetchKrxDailyOhlc(basDd, env);
      const mdcRows = dailyMap && dailyMap.size > 0 ? dailyMap.size : 0;
      if (mdcRows > 0) {
        marketplaceReady = mdcRows >= 1000;
        byCode ??= new Map();
        marketplaceTickers = supplementMarketDay(byCode, dailyMap);
        source ??= 'mdcstat';
      }
      console.log(
        `  history session close ${tradeDateDash}: MDCSTAT01501 rows=${mdcRows}`
        + (reconfirmMdc ? ' (post_close re-query)' : '')
        + (source === 'apihub' ? ' — apihub + marketplace=' + marketplaceTickers.size : source === 'mdcstat' ? ' source=mdcstat' : ''),
      );
    } catch (e) {
      console.warn(`  history session close data.krx failed: ${e.message || e}`);
    }
  }

  if (!byCode || !byCode.size) {
    console.error(
      `HISTORY_PENDING: ${tradeDateDash} — apihub and MDCSTAT both empty; `
      + 'skip stock_price_history write (no Naver/NXT close)',
    );
    return {
      upserted: 0,
      skipped: false,
      byCode: null,
      source: null,
      reason: 'history_pending',
      pending: true,
      conflicts: 0,
    };
  }

  const rows = [];
  for (const [rawTicker, krx] of byCode) {
    const ticker = normalizeTicker(rawTicker);
    if (!ticker) continue;
    const fields = historyFieldsFromKrxRow(krx);
    if (!fields || fields.close == null || !(fields.close > 0)) continue;
    rows.push({
      ticker,
      trade_date: tradeDateDash,
      open: fields.open,
      high: fields.high,
      low: fields.low,
      close: fields.close,
      volume: fields.volume,
      mcap_won: fields.mcap_won ?? null,
      turnover_won: fields.turnover_won ?? null,
      source: marketplaceTickers.has(ticker) ? 'mdcstat' : source,
    });
  }

  if (!rows.length) {
    console.error(
      `HISTORY_PENDING: ${tradeDateDash} — ${source} returned 0 usable closes`,
    );
    return {
      upserted: 0,
      skipped: false,
      byCode: null,
      source,
      reason: 'history_pending',
      pending: true,
      conflicts: 0,
    };
  }

  // Only confirmed Open API bars lock OHLC.
  const existingByTicker = await fetchHistoryRowsForDate(
    supabaseUrl,
    serviceKey,
    tradeDateDash,
  );
  if (reconfirmMdc && (!marketplaceReady ||
      [...existingByTicker].some(([ticker, row]) => row.source === 'mdcstat' && !byCode.has(ticker)))) {
    console.warn('::warning::HISTORY_PENDING incomplete marketplace coverage ' + tradeDateDash);
    marketplaceReady = false;
  }
  const locked = applySessionCloseLock(rows, existingByTicker);
  for (const change of locked.changes || []) {
    console.log(`  history OHLC ${change.ticker} ${change.field} ${change.from}→${change.to}`);
  }
  if (locked.conflicts > 0) {
    console.warn(`CLOSE_CONFLICT ${locked.conflicts}`);
  }
  logBasicLastGap(locked.rows, quoteRows, tradeDateDash);

  const result = await upsertHistoryRows(locked.rows, supabaseUrl, serviceKey);
  console.log(
    `  history session close ${tradeDateDash}: upserted ${result.upserted} `
    + `(source=${source}, universe=full`
    + (locked.conflicts ? `, close_conflicts=${locked.conflicts}` : '')
    + ')',
  );

  const hubTickers = quoteRows.map((row) => row.ticker).filter(Boolean);
  const coverage = await repairHistoryCoverageForDate(
    hubTickers,
    tradeDateDash,
    byCode,
    supabaseUrl,
    serviceKey,
    ticker => marketplaceTickers.has(ticker) ? 'mdcstat' : source,
  );
  return {
    ...result,
    coverage,
    byCode,
    source,
    universeMode: 'full',
    pending: !marketplaceReady || result.failed > 0,
    conflicts: locked.conflicts,
  };
}

/**
 * Confirmed history close vs basic.last for quotes whose basic trade date is this session.
 * A handful of mismatches (about 5/643) is normal.
 * @param {Array<{ ticker: string, close: number }>} historyRows
 * @param {Array<object>} quoteRows
 * @param {string} tradeDateDash
 */
export function logBasicLastGap(historyRows, quoteRows, tradeDateDash) {
  const session = compactYmdLocal(tradeDateDash);
  const byTicker = new Map();
  for (const row of quoteRows || []) {
    if (row?.ticker) byTicker.set(normalizeTicker(row.ticker) || row.ticker, row);
  }
  let compared = 0;
  let mismatch = 0;
  for (const row of historyRows || []) {
    const q = byTicker.get(normalizeTicker(row.ticker) || row.ticker);
    if (!q) continue;
    if (compactYmdLocal(q._basicTradeDate || q.basicTradeDate) !== session) continue;
    const basic = Number(q._basicLast ?? q.basicLast);
    const close = Number(row.close);
    if (!(basic > 0) || !(close > 0)) continue;
    compared += 1;
    if (close !== basic) mismatch += 1;
  }
  const normal = compared === 0 || mismatch <= 5;
  console.log(
    `  close vs basic.last mismatch ${mismatch}/${compared}`
    + (normal ? ' (정상)' : ''),
  );
  return { mismatch, compared };
}

/**
 * Today's regular close is basic.last when basic.tradeDate matches that session.
 * prevCloseFromMobile and sise close are not used.
 */
export function resolveRegularSessionClose(q, sessionYmd) {
  return basicRegularClose(
    {
      basicLast: q?.basicLast ?? q?._basicLast,
      basicTradeDate: q?.basicTradeDate ?? q?._basicTradeDate,
    },
    sessionYmd,
  );
}

async function fetchHistoryMaxTradeDate(supabaseUrl, serviceKey, sampleTicker = '005930') {
  const url =
    `${supabaseUrl}/rest/v1/stock_price_history?ticker=eq.${sampleTicker}` +
    `&select=trade_date&order=trade_date.desc&limit=1`;
  const res = await fetch(url, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
  if (!res.ok) return null;
  const rows = await res.json();
  return Array.isArray(rows) && rows[0] ? rows[0].trade_date : null;
}

/**
 * Fill KRX calendar gaps between last history date and the session trade date
 * so sector past-mcaps stay current without a full backfill.
 */
async function fillMissingHistoryDays(
  authKey,
  supabaseUrl,
  serviceKey,
  throughTradeDateDash,
  expectedTickers,
) {
  if (!authKey || !throughTradeDateDash) return { filled: 0 };
  const maxDash = await fetchHistoryMaxTradeDate(supabaseUrl, serviceKey);
  const throughBas = dashToBasDd(throughTradeDateDash);
  const dates = tradingDates(40).filter((d) => d <= throughBas);
  const missing = maxDash
    ? dates.filter((d) => d > dashToBasDd(maxDash))
    : dates.slice(0, 15);
  // Oldest first for nicer logs
  missing.reverse();
  if (!missing.length) {
    console.log(`  history catch-up: already current through ${maxDash || 'n/a'}`);
    return { filled: 0 };
  }
  console.log(`  history catch-up: ${missing.length} day(s) ${basDdToDash(missing[0])}…${basDdToDash(missing[missing.length - 1])}`);
  let filled = 0;
  for (const basDd of missing) {
    try {
      const byCode = await fetchMarketDay(authKey, basDd);
      const tradeDate = basDdToDash(basDd);
      const rows = [];
      for (const [ticker, row] of byCode) {
        const fields = historyFieldsFromKrxRow(row);
        if (!fields) continue;
        rows.push({
          ticker,
          trade_date: tradeDate,
          open: fields.open,
          high: fields.high,
          low: fields.low,
          close: fields.close,
          volume: fields.volume,
          mcap_won: fields.mcap_won,
          turnover_won: fields.turnover_won,
          source: 'backfill',
        });
      }
      if (!rows.length) continue;
      const result = await upsertHistoryRows(rows, supabaseUrl, serviceKey);
      if (result.failed) continue;
      await repairHistoryCoverageForDate(
        expectedTickers,
        tradeDate,
        byCode,
        supabaseUrl,
        serviceKey,
      );
      filled += 1;
      process.stdout.write(`\r  history catch-up ${filled}/${missing.length} ${tradeDate}`);
      await sleep(150);
    } catch (e) {
      console.error(`\n  history catch-up failed ${basDd}: ${e.message || e}`);
    }
  }
  if (filled) process.stdout.write('\n');
  return { filled };
}

/**
 * Load one trading day's history rows (close + mcap) for hub tickers.
 */
async function loadHistoryRowsForDate(tickers, tradeDateDash, supabaseUrl, serviceKey) {
  const out = new Map();
  if (!tradeDateDash || !tickers.length) return out;
  const chunk = 80;
  for (let i = 0; i < tickers.length; i += chunk) {
    const part = tickers.slice(i, i + chunk);
    const url =
      `${supabaseUrl}/rest/v1/stock_price_history` +
      `?ticker=in.(${part.join(',')})` +
      `&trade_date=eq.${tradeDateDash}` +
      `&select=ticker,trade_date,close,mcap_won`;
    const res = await fetch(url, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    });
    if (!res.ok) continue;
    const rows = await res.json();
    for (const row of rows) {
      const t = normalizeTicker(row?.ticker);
      if (t) out.set(t, row);
    }
  }
  return out;
}

/**
 * Compare today's KRX LIST_SHRS vs prior session history; upsert clean split/merge events.
 */
async function detectDailyPriceAdjustments({
  tickers,
  tradeDateDash,
  byCode,
  supabaseUrl,
  serviceKey,
  now = new Date(),
}) {
  if (!byCode?.size || !tradeDateDash) return { upserted: 0, reviewed: 0 };

  const dates = tradingDates(10, now);
  const todayBas = dashToBasDd(tradeDateDash);
  let prevDash = null;
  const idx = dates.indexOf(todayBas);
  if (idx >= 0 && idx + 1 < dates.length) prevDash = basDdToDash(dates[idx + 1]);
  else {
    const before = dates.filter((d) => d < todayBas);
    if (before.length) prevDash = basDdToDash(before[0]);
  }
  if (!prevDash) {
    console.log('  price_adjustments daily: skip (no prior trading day)');
    return { upserted: 0, reviewed: 0 };
  }

  const prevRows = await loadHistoryRowsForDate(tickers, prevDash, supabaseUrl, serviceKey);
  const toUpsert = [];
  let reviewed = 0;

  for (const ticker of tickers) {
    const krxRow = byCode.get(ticker);
    const prev = prevRows.get(ticker);
    if (!krxRow || !prev) continue;

    const todayShares = parseNum(krxRow.LIST_SHRS);
    const prevShares = sharesFromHistoryRow(prev);
    if (todayShares == null || prevShares == null || prevShares <= 0) continue;

    const sharesRatio = todayShares / prevShares;
    const ev = detectAdjustmentEvent(
      prev,
      {
        trade_date: tradeDateDash,
        close: parseNum(krxRow.TDD_CLSPRC),
        list_shrs: todayShares,
      },
      ticker,
      'auto-daily',
    );
    if (ev) {
      toUpsert.push(ev);
      console.log(
        `  price_adjustments daily ${ticker} ${ev.effective_date} ratio=${ev.ratio} (${ev.type})`,
      );
      continue;
    }

    if (shouldReviewAdjustment(sharesRatio)) {
      reviewed += 1;
      const todayClose = parseNum(krxRow.TDD_CLSPRC);
      const prevClose = parseNum(prev.close);
      const closeRatio =
        todayClose != null && prevClose != null && prevClose > 0
          ? todayClose / prevClose
          : null;
      console.warn(
        'adj-review',
        JSON.stringify({
          ticker,
          tradeDate: tradeDateDash,
          prevDate: prevDash,
          sharesRatio: Math.round(sharesRatio * 10000) / 10000,
          closeRatio: closeRatio != null ? Math.round(closeRatio * 10000) / 10000 : null,
          clean: matchCleanShareRatio(sharesRatio),
          prevShares,
          todayShares,
        }),
      );
    }
  }

  if (!toUpsert.length) {
    console.log(
      `  price_adjustments daily: 0 new event(s)${reviewed ? `, ${reviewed} adj-review warn(s)` : ''}`,
    );
    return { upserted: 0, reviewed };
  }

  const result = await upsertPriceAdjustments(toUpsert, supabaseUrl, serviceKey);
  if (!result.ok) {
    console.warn(
      `  price_adjustments daily upsert failed (${result.status}): ${(result.body || '').slice(0, 160)}`,
    );
    return { upserted: 0, reviewed, failed: true };
  }
  console.log(`  price_adjustments daily: upserted ${toUpsert.length}, adj-review ${reviewed}`);
  return { upserted: toUpsert.length, reviewed };
}

/**
 * Load recent OHLC history per ticker (oldest→newest).
 * One paginated pass feeds both spark20 and momentum boundaries.
 */
async function loadRecentHistoryBarsByTicker(tickers, supabaseUrl, serviceKey, n = 120) {
  const out = new Map();
  if (!tickers.length) return out;

  // Newest-first calendar trading days; need ≥n sessions after weekends/holidays.
  const lookback = Math.max(n + 30, 150);
  const dates = tradingDates(lookback);
  const oldestBas = dates[dates.length - 1];
  const sinceDash = basDdToDash(oldestBas);

  const byTicker = new Map();
  const chunk = 80;
  for (let i = 0; i < tickers.length; i += chunk) {
    const part = tickers.slice(i, i + chunk);
    let offset = 0;
    const pageSize = 1000;
    for (;;) {
      const url =
        `${supabaseUrl}/rest/v1/stock_price_history` +
        `?ticker=in.(${part.join(',')})` +
        `&trade_date=gte.${sinceDash}` +
        `&select=ticker,trade_date,high,low,close&order=ticker.asc,trade_date.asc` +
        `&limit=${pageSize}&offset=${offset}`;
      const res = await fetch(url, {
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        console.error(`  momentum history fetch failed: ${res.status} ${body.slice(0, 160)}`);
        break;
      }
      const rows = await res.json();
      if (!Array.isArray(rows) || !rows.length) break;
      for (const row of rows) {
        const t = normalizeTicker(row.ticker);
        const c = Number(row.close);
        if (!t || !Number.isFinite(c) || c <= 0) continue;
        if (!byTicker.has(t)) byTicker.set(t, []);
        const high = Number(row.high);
        const low = Number(row.low);
        byTicker.get(t).push({
          d: String(row.trade_date).slice(0, 10),
          close: c,
          high: Number.isFinite(high) && high > 0 ? high : null,
          low: Number.isFinite(low) && low > 0 ? low : null,
        });
      }
      if (rows.length < pageSize) break;
      offset += pageSize;
    }
  }

  for (const [t, pts] of byTicker) {
    // Dedup by date ascending (keep the final row if duplicates).
    pts.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    const dedup = [];
    for (const p of pts) {
      if (dedup.length && dedup[dedup.length - 1].d === p.d) {
        dedup[dedup.length - 1] = p;
      } else {
        dedup.push(p);
      }
    }
    if (dedup.length >= 2) out.set(t, dedup.slice(-n));
  }
  return out;
}

/** Attach spark20 plus rolling range/Bollinger boundaries, then upsert once. */
async function upsertHistoryIndicatorsForTickers(tickers, rows, supabaseUrl, serviceKey) {
  const historyMap = await loadRecentHistoryBarsByTicker(
    tickers,
    supabaseUrl,
    serviceKey,
    120,
  );
  let sparkAttached = 0;
  let range120Attached = 0;
  let range50Attached = 0;
  let range20Attached = 0;
  let range10Attached = 0;
  let range5Attached = 0;
  let bbAttached = 0;
  for (const row of rows) {
    const bars = historyMap.get(row.ticker) || [];
    const completeBars = bars.filter(
      (bar) =>
        Number.isFinite(bar.high) &&
        bar.high > 0 &&
        Number.isFinite(bar.low) &&
        bar.low > 0 &&
        Number.isFinite(bar.close) &&
        bar.close > 0 &&
        bar.high >= bar.low,
    );
    const closes = completeBars.map((bar) => bar.close);
    row.spark20 = closes.length >= 2 ? closes.slice(-20) : null;
    const bounds = computeMomentumBounds(completeBars);
    row.high_120d = bounds.high_120d;
    row.low_120d = bounds.low_120d;
    row.high_50d = bounds.high_50d;
    row.low_50d = bounds.low_50d;
    row.high_20d = bounds.high_20d;
    row.low_20d = bounds.low_20d;
    row.high_10d = bounds.high_10d;
    row.low_10d = bounds.low_10d;
    row.high_5d = bounds.high_5d;
    row.low_5d = bounds.low_5d;
    row.bb_upper = bounds.bb_upper;
    row.bb_lower = bounds.bb_lower;
    if (row.spark20) sparkAttached += 1;
    if (bounds.high_120d != null) range120Attached += 1;
    if (bounds.high_50d != null) range50Attached += 1;
    if (bounds.high_20d != null) range20Attached += 1;
    if (bounds.high_10d != null) range10Attached += 1;
    if (bounds.high_5d != null) range5Attached += 1;
    if (bounds.bb_upper != null) bbAttached += 1;
  }
  if (!historyMap.size) {
    console.log('  history indicators: no series to upsert');
    return {
      upserted: 0,
      sparkAttached,
      range120Attached,
      range50Attached,
      range20Attached,
      range10Attached,
      range5Attached,
      bbAttached,
    };
  }
  const result = await upsertToSupabase(rows, supabaseUrl, serviceKey);
  console.log(
    `  history indicators: spark20=${sparkAttached} range120=${range120Attached} ` +
      `range50=${range50Attached} range20=${range20Attached} range10=${range10Attached} ` +
      `range5=${range5Attached} bb50=${bbAttached}, upserted=${result.upserted.length}`,
  );
  return {
    upserted: result.upserted.length,
    sparkAttached,
    range120Attached,
    range50Attached,
    range20Attached,
    range10Attached,
    range5Attached,
    bbAttached,
  };
}

/**
 * Load mcap_won maps for the given trade dates (YYYY-MM-DD) from stock_price_history.
 * @returns {Map<string, Map<string, number>>} tradeDate → ticker → mcap
 */
async function loadHistoryMcapByDates(supabaseUrl, serviceKey, tradeDatesDash) {
  const out = new Map();
  for (const d of tradeDatesDash) out.set(d, new Map());
  if (!tradeDatesDash.length) return out;

  for (const d of tradeDatesDash) {
    let offset = 0;
    const pageSize = 1000;
    for (;;) {
      const url =
        `${supabaseUrl}/rest/v1/stock_price_history?trade_date=eq.${d}` +
        `&select=ticker,mcap_won&mcap_won=gt.0&limit=${pageSize}&offset=${offset}`;
      const res = await fetch(url, {
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      });
      if (!res.ok) {
        const body = await res.text();
        console.warn(`  history fetch ${d} failed: ${res.status} ${body.slice(0, 120)}`);
        break;
      }
      const rows = await res.json();
      if (!Array.isArray(rows) || !rows.length) break;
      const map = out.get(d);
      for (const row of rows) {
        const t = normalizeTicker(row.ticker);
        const m = Number(row.mcap_won);
        if (t && Number.isFinite(m) && m > 0) map.set(t, m);
      }
      if (rows.length < pageSize) break;
      offset += pageSize;
    }
  }
  return out;
}

function pickPastMcap(ticker, candidateDatesDash, historyByDate) {
  for (const d of candidateDatesDash) {
    const map = historyByDate.get(d);
    if (!map) continue;
    const m = map.get(ticker);
    if (m != null && m > 0) return m;
  }
  return null;
}

/** Load recent history mcaps for intraday seed (prev session) — not used for card returns. */
async function prepareSectorHistoryContext(supabaseUrl, serviceKey, now = new Date()) {
  const dates = tradingDates(10, now);
  const anchorDd = sectorReturnAnchorDd(now);
  const allDash = new Set();
  // Prev session + a few fallbacks for intraday 09:00 seed.
  const basList = pastDatesFromAnchor(anchorDd, dates, 1, PAST_DATE_FALLBACK_WINDOW);
  for (const d of basList.map(basDdToDash)) allDash.add(d);
  console.log(
    `  sector intraday anchors: anchor=${anchorDd} dates=${[...allDash].sort().join(',')}`,
  );
  const historyByDate = await loadHistoryMcapByDates(supabaseUrl, serviceKey, [...allDash]);
  for (const d of allDash) {
    const n = historyByDate.get(d)?.size || 0;
    if (n < 50) console.warn(`  history thin for ${d}: ${n} mcap rows`);
  }
  return { historyByDate, horizonCandidates: {}, anchorDd, supabaseUrl, serviceKey };
}

/**
 * Upsert sector_returns rows (PK = sector_id).
 */
async function upsertHubRankDaily(rows, supabaseUrl, serviceKey) {
  if (!rows.length) return { ok: true, upserted: 0 };
  let upserted = 0;
  for (let i = 0; i < rows.length; i += HISTORY_UPSERT_BATCH) {
    const batch = rows.slice(i, i + HISTORY_UPSERT_BATCH);
    const result = await postgrestBulkUpsert('hub_rank_daily', batch, supabaseUrl, serviceKey, {
      prefer: 'resolution=merge-duplicates, on_conflict=metric,ticker,trade_date',
      maxRetries: 0,
      label: 'hub_rank_daily',
    });
    if (!result.ok) {
      if (isPgrst102(result.body)) {
        const report = keyMismatchReport(batch);
        if (report) console.error(`  PGRST102 key mismatch:\n${report}`);
      }
      return {
        ok: false,
        upserted: upserted + result.upserted,
        status: result.status,
        body: result.body,
      };
    }
    upserted += batch.length;
  }
  return { ok: true, upserted };
}

/** Recent session dates + hub Σ turnover_won for hub_rank_daily turnover5d. */
async function loadTurnover5dByTicker(tickers, supabaseUrl, serviceKey, limit = 5) {
  const out = new Map();
  if (!tickers.length) return out;
  const dateRes = await fetch(
    `${supabaseUrl}/rest/v1/stock_price_history?ticker=eq.005930` +
      `&select=trade_date&order=trade_date.desc&limit=${limit}`,
    { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } },
  );
  if (!dateRes.ok) return out;
  const dateRows = await dateRes.json();
  const dates = [];
  const seen = new Set();
  for (const row of dateRows || []) {
    const d = String(row.trade_date || '').slice(0, 10);
    if (!d || seen.has(d)) continue;
    seen.add(d);
    dates.push(d);
  }
  if (dates.length < TURNOVER5D_MIN_DAYS) return out;

  const historyRows = [];
  const chunk = 80;
  const dateFilter = dates.join(',');
  for (let i = 0; i < tickers.length; i += chunk) {
    const part = tickers.slice(i, i + chunk);
    const res = await fetch(
      `${supabaseUrl}/rest/v1/stock_price_history?ticker=in.(${part.join(',')})` +
        `&trade_date=in.(${dateFilter})&select=ticker,trade_date,turnover_won`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } },
    );
    if (!res.ok) continue;
    const page = await res.json();
    historyRows.push(...page);
  }

  const sums = sumTurnover5dByTicker(historyRows, dates);
  for (const [ticker, pack] of sums) {
    if (pack.days >= TURNOVER5D_MIN_DAYS && pack.sum > 0) out.set(ticker, pack.sum);
  }
  return out;
}

async function upsertSectorReturns(rows, supabaseUrl, serviceKey) {
  if (!rows.length) return { upserted: 0, failed: 0, body: null };
  const result = await upsertBatch('sector_returns', rows, supabaseUrl, serviceKey);
  if (result.ok) return { upserted: rows.length, failed: 0, body: null };
  console.error(`\n  sector_returns upsert failed (${result.status})`);
  if (result.body) console.error(`  ${result.body.slice(0, 300)}`);
  return { upserted: 0, failed: rows.length, body: result.body };
}

/** Live sector mcap sum + quote coverage among hub members. */
function sectorSumNow(hubIndex, sectorId, quoteByTicker) {
  const block = hubIndex.sectors && hubIndex.sectors[sectorId];
  if (!block) return null;
  let sum = 0;
  let n = 0;
  let members = 0;
  for (const c of block.companies || []) {
    const key = normalizeTicker(c.ticker);
    if (!key) continue;
    members += 1;
    const q = quoteByTicker.get(key);
    const mcap = q && q.mcap_won;
    if (mcap == null || !Number.isFinite(mcap) || mcap <= 0) continue;
    sum += mcap;
    n += 1;
  }
  if (!(n > 0) || !(sum > 0)) return null;
  return { sum, covered: n, members, coverage: members > 0 ? n / members : 0 };
}

function sectorSumFromHistory(hubIndex, sectorId, mcapByTicker) {
  if (!mcapByTicker || !mcapByTicker.size) return null;
  const block = hubIndex.sectors && hubIndex.sectors[sectorId];
  if (!block) return null;
  let sum = 0;
  let n = 0;
  for (const c of block.companies || []) {
    const key = normalizeTicker(c.ticker);
    if (!key) continue;
    const mcap = mcapByTicker.get(key);
    if (mcap == null || !Number.isFinite(mcap) || mcap <= 0) continue;
    sum += mcap;
    n += 1;
  }
  return n > 0 ? sum : null;
}

async function loadIntradaySectorIds(supabaseUrl, serviceKey, tradeDateDash) {
  const seen = new Set();
  let offset = 0;
  const pageSize = 1000;
  for (;;) {
    const url =
      `${supabaseUrl}/rest/v1/sector_intraday_snapshots` +
      `?trade_date=eq.${encodeURIComponent(tradeDateDash)}` +
      `&select=sector_id&limit=${pageSize}&offset=${offset}`;
    const res = await fetch(url, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
    });
    if (!res.ok) {
      const body = await res.text();
      return { ok: false, status: res.status, body, ids: seen };
    }
    const rows = await res.json();
    if (!Array.isArray(rows) || !rows.length) break;
    for (const row of rows) {
      if (row && row.sector_id) seen.add(row.sector_id);
    }
    if (rows.length < pageSize) break;
    offset += pageSize;
  }
  return { ok: true, ids: seen };
}

async function insertIntradaySnapshots(rows, supabaseUrl, serviceKey) {
  if (!rows.length) return { ok: true, upserted: 0 };
  const result = await postgrestBulkUpsert(
    'sector_intraday_snapshots',
    rows,
    supabaseUrl,
    serviceKey,
    {
      prefer: 'resolution=merge-duplicates, on_conflict=sector_id,ts',
      maxRetries: 0,
      label: 'sector_intraday_snapshots',
    },
  );
  if (!result.ok && isPgrst102(result.body)) {
    const report = keyMismatchReport(rows);
    if (report) console.error(`  PGRST102 key mismatch:\n${report}`);
  }
  return {
    ok: result.ok,
    upserted: result.upserted,
    status: result.status,
    body: result.body,
  };
}

async function pruneIntradaySnapshots(supabaseUrl, serviceKey, keepDates) {
  const keep = [...new Set((keepDates || []).filter(Boolean))];
  if (keep.length < 1) return { ok: true };
  const url =
    `${supabaseUrl}/rest/v1/sector_intraday_snapshots` +
    `?trade_date=not.in.(${keep.map((d) => encodeURIComponent(d)).join(',')})`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Prefer: 'return=minimal',
    },
  });
  if (res.ok) return { ok: true };
  const body = await res.text();
  return { ok: false, status: res.status, body };
}

/**
 * Append cap-weighted sector 1D returns (same math as /api/hub_sectors) each sync run.
 * Replaces mcap-sum sector_intraday_snapshots as the 1D sparkline source of truth.
 *
 * @returns {Promise<{ appended: number, frozen?: boolean, failed?: boolean, anchorDd?: string }>}
 */
async function syncSectorIntradayReturns({
  hubIndex,
  quoteRows,
  refs,
  tradeDateDash,
  supabaseUrl,
  serviceKey,
  sessionKind = 'regular',
  now = new Date(),
  krxHistory = null,
}) {
  if (!tradeDateDash || !refs?.quotes) {
    console.log('  sector intraday returns: skip (no tradeDate/refs)');
    return { appended: 0 };
  }

  const tickers = listHubCompanies(hubIndex).map((c) => normalizeTicker(c.ticker)).filter(Boolean);
  const source = await loadReturnSource({
    env: {},
    request: null,
    tickers,
    refs,
    quoteRows,
    krxHistory,
  });
  const k = source.meta?.k ?? 0;
  const anchorDd = source.meta?.anchorDd || dashToBasDd(tradeDateDash);
  const liveTs = sessionKind === 'close'
    ? `${tradeDateDash}T15:30:00+09:00`
    : now.toISOString();
  const rows = buildSectorReturnCaptureRows(hubIndex, source, liveTs, tradeDateDash, sessionKind);

  if (!rows.length) {
    console.log('  sector intraday returns: 0 rows');
    return { appended: 0 };
  }

  // Freeze guard (regular only): after 09:30, if every sector matches prior row to 4dp → exit 2.
  if (sessionKind === 'regular') {
    const p = kstDateParts(now);
    const minutes = p.hour * 60 + p.minute;
    if (minutes >= 9 * 60 + 30) {
      const prev = await loadLatestIntradayReturnsBySector(
        tradeDateDash,
        supabaseUrl,
        serviceKey,
      );
      if (prev.size && rows.every((r) => {
        const pv = prev.get(r.sector_id);
        if (pv == null) return false;
        return Number(pv).toFixed(4) === Number(r.ret_1d_pct).toFixed(4);
      })) {
        console.error(
          'INTRADAY_FROZEN: all sector ret_1d_pct unchanged vs prior row (4dp) after 09:30 — skip insert',
        );
        return { appended: 0, frozen: true };
      }
    }
  }

  const result = await postgrestBulkUpsert(
    'sector_intraday_returns',
    rows,
    supabaseUrl,
    serviceKey,
    {
      prefer: 'resolution=merge-duplicates, on_conflict=sector_id,ts',
      maxRetries: 0,
      label: 'sector_intraday_returns',
    },
  );
  if (!result.ok) {
    console.error(
      `  sector intraday returns insert failed (${result.status}): ${(result.body || '').slice(0, 200)}`,
    );
    if (isPgrst102(result.body)) {
      const report = keyMismatchReport(rows);
      if (report) console.error(`  PGRST102 key mismatch:\n${report}`);
    }
    return { appended: 0, failed: true };
  }
  console.log(
    `  sector intraday returns: appended ${rows.length} `
    + `(session=${sessionKind} anchor=${anchorDd} asOf=${source.meta?.asOf || 'n/a'} ts=${liveTs})`,
  );
  return { appended: rows.length, anchorDd };
}

/** Latest ret_1d_pct per sector for a trade_date (any session_kind). */
async function loadLatestIntradayReturnsBySector(tradeDateDash, supabaseUrl, serviceKey) {
  const map = new Map();
  if (!tradeDateDash) return map;
  const url =
    `${supabaseUrl}/rest/v1/sector_intraday_returns?trade_date=eq.${encodeURIComponent(tradeDateDash)}`
    + `&select=sector_id,ts,ret_1d_pct&order=ts.desc&limit=500`;
  const res = await fetch(url, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
  });
  if (!res.ok) return map;
  const rows = await res.json();
  for (const r of rows || []) {
    const sid = r.sector_id;
    if (!sid || map.has(sid)) continue;
    const v = Number(r.ret_1d_pct);
    if (Number.isFinite(v)) map.set(sid, v);
  }
  return map;
}

/**
 * Regular-session only: seed 0% baseline from previous close sum, append live sumNow,
 * keep today + previous trading day snapshots.
 */
async function syncSectorIntradaySnapshots({
  hubIndex,
  quoteByTicker,
  historyByDate,
  tradeDateDash,
  supabaseUrl,
  serviceKey,
  now = new Date(),
}) {
  if (!tradeDateDash) {
    console.log('  sector intraday snapshots: skip (no trade date)');
    return { seeded: 0, appended: 0, pruned: false };
  }

  const dates = tradingDates(10, now);
  const todayDd = dashToBasDd(tradeDateDash);
  let prevDash = null;
  const idx = dates.indexOf(todayDd);
  if (idx >= 0 && idx + 1 < dates.length) prevDash = basDdToDash(dates[idx + 1]);
  else if (dates.length) {
    const before = dates.filter((d) => d < todayDd);
    if (before.length) prevDash = basDdToDash(before[0]);
  }

  let prevMap = prevDash ? historyByDate.get(prevDash) : null;
  if (prevDash && (!prevMap || prevMap.size < 50)) {
    const loaded = await loadHistoryMcapByDates(supabaseUrl, serviceKey, [prevDash]);
    prevMap = loaded.get(prevDash) || new Map();
    if (prevMap.size) historyByDate.set(prevDash, prevMap);
  }

  const existing = await loadIntradaySectorIds(supabaseUrl, serviceKey, tradeDateDash);
  if (!existing.ok) {
    console.warn(
      `  sector intraday snapshots: table missing or fetch failed (${existing.status}): ` +
      `${(existing.body || '').slice(0, 160)}`,
    );
    return { seeded: 0, appended: 0, pruned: false, missingTable: true };
  }

  const seedTs = `${tradeDateDash}T09:00:00+09:00`;
  const liveTs = now.toISOString();
  const rows = [];
  let seeded = 0;
  let appended = 0;
  let skippedCoverage = 0;
  const INTRADAY_MEMBER_COVERAGE_MIN = 0.95;

  for (const sid of SECTOR_ORDER) {
    const live = sectorSumNow(hubIndex, sid, quoteByTicker);
    if (!live) continue;

    if (!existing.ids.has(sid) && prevMap) {
      const seedSum = sectorSumFromHistory(hubIndex, sid, prevMap);
      if (seedSum != null) {
        rows.push({
          sector_id: sid,
          ts: seedTs,
          mcap_sum: seedSum,
          trade_date: tradeDateDash,
        });
        seeded += 1;
      }
    }

    // Skip partial early-session sums (untraded/stale members) so 1D charts
    // never inherit a fake V-shaped trough from incomplete coverage.
    if (live.coverage < INTRADAY_MEMBER_COVERAGE_MIN) {
      skippedCoverage += 1;
      continue;
    }

    rows.push({
      sector_id: sid,
      ts: liveTs,
      mcap_sum: live.sum,
      trade_date: tradeDateDash,
    });
    appended += 1;
  }

  if (rows.length) {
    const result = await insertIntradaySnapshots(rows, supabaseUrl, serviceKey);
    if (!result.ok) {
      console.error(
        `  sector intraday insert failed (${result.status}): ${(result.body || '').slice(0, 200)}`,
      );
      return { seeded: 0, appended: 0, pruned: false, failed: true };
    }
  }

  const keep = [tradeDateDash];
  if (prevDash) keep.push(prevDash);
  const prune = await pruneIntradaySnapshots(supabaseUrl, serviceKey, keep);
  if (!prune.ok) {
    console.warn(`  sector intraday prune failed (${prune.status}): ${(prune.body || '').slice(0, 160)}`);
  }

  console.log(
    `  [legacy] sector intraday snapshots: seeded=${seeded} appended=${appended}` +
    ` skip_cov=${skippedCoverage}` +
    ` trade_date=${tradeDateDash} prev=${prevDash || 'n/a'} prune=${prune.ok ? 'ok' : 'fail'}`,
  );
  return { seeded, appended, pruned: !!prune.ok, skippedCoverage };
}

/**
 * Consensus trade marker across all fetched Naver quotes.
 * Uses the most common tradeDate and the majority marketClosed among quotes on
 * that date, so one flaky page cannot flip the whole run's session flag.
 * @param {Record<string, {tradeDate?: string|null, marketClosed?: boolean|null}>} quotes
 */
function deriveNaverTradeConsensus(quotes) {
  const dateCounts = new Map();
  for (const q of Object.values(quotes)) {
    if (q && q.tradeDate) dateCounts.set(q.tradeDate, (dateCounts.get(q.tradeDate) || 0) + 1);
  }
  let tradeDate = null;
  let best = 0;
  for (const [d, n] of dateCounts) {
    if (n > best) { best = n; tradeDate = d; }
  }

  let closedVotes = 0;
  let openVotes = 0;
  for (const q of Object.values(quotes)) {
    if (!q || q.tradeDate !== tradeDate) continue;
    if (q.marketClosed === true) closedVotes += 1;
    else if (q.marketClosed === false) openVotes += 1;
  }
  let marketClosed = null;
  if (closedVotes || openVotes) marketClosed = closedVotes >= openVotes;

  return { tradeDate, marketClosed };
}

/** ISO timestamp anchored to a trade date's KST close (15:30). */
function tradeDateToAsOf(tradeDate) {
  if (!tradeDate) return new Date().toISOString();
  const d = new Date(`${tradeDate}T15:30:00+09:00`);
  return Number.isFinite(d.getTime()) ? d.toISOString() : new Date().toISOString();
}

function validIndexNumber(value) {
  return Number.isFinite(value) && value > 0 ? value : null;
}

async function upsertMarketIndexRows(table, rows, supabaseUrl, serviceKey, conflict) {
  const clean = (rows || []).filter((row) => {
    if (!MARKET_INDEX_CODES.includes(row.index_code)) return false;
    if (table === 'market_index_daily') {
      return !!row.trade_date && validIndexNumber(row.close) != null;
    }
    return (
      !!row.captured_at &&
      !!row.trade_date &&
      validIndexNumber(row.value) != null &&
      validIndexNumber(row.prev_close) != null
    );
  });
  if (!clean.length) return 0;
  const result = await postgrestBulkUpsert(table, clean, supabaseUrl, serviceKey, {
    prefer: 'resolution=merge-duplicates,return=minimal',
    query: `?on_conflict=${encodeURIComponent(conflict)}`,
    maxRetries: 0,
    label: table,
  });
  if (!result.ok) {
    if (isPgrst102(result.body)) {
      const report = keyMismatchReport(clean);
      if (report) console.error(`  PGRST102 key mismatch:\n${report}`);
    }
    throw new Error(`${table} upsert: ${result.status} ${(result.body || '').slice(0, 180)}`);
  }
  return result.upserted;
}

/** Market-index failures are intentionally isolated from the stock quote sync. */
async function syncMarketIndices({
  kis,
  env,
  authKey,
  session,
  tradeDateDash,
  supabaseUrl,
  serviceKey,
}) {
  try {
    if (session.regularSession) {
      const capturedAt = new Date().toISOString();
      const result = await fetchNaverMarketIndices();
      for (const message of result.errors) console.warn(`  market index: ${message}`);
      const rows = result.rows
        .filter((row) => row.tradeDate === tradeDateDash)
        .map((row) => ({
          captured_at: capturedAt,
          trade_date: row.tradeDate,
          index_code: row.code,
          value: row.value,
          prev_close: row.prevClose,
        }));
      const count = await upsertMarketIndexRows(
        'market_index_intraday',
        rows,
        supabaseUrl,
        serviceKey,
        'index_code,captured_at',
      );
      console.log(`  market_index_intraday append ${count}/${MARKET_INDEX_CODES.length}`);
      return;
    }

    if (session.marketClosed === true && tradeDateDash) {
      const basDd = tradeDateDash.replace(/-/g, '');
      let day;
      try {
        day = env.MARKET_PROVIDER === 'kis'
          ? await kis.indices(tradeDateDash)
          : await fetchKrxMarketIndexDay(authKey || env, basDd);
      } catch (error) {
        console.warn(`  KRX market index close failed: ${error.message || error}`);
        const fallback = await fetchNaverMarketIndices();
        day = Object.fromEntries(
          fallback.rows
            .filter((row) => row.tradeDate === tradeDateDash)
            .map((row) => [row.code, { date: row.tradeDate, close: row.value }]),
        );
        for (const message of fallback.errors) console.warn(`  market index: ${message}`);
      }
      const rows = MARKET_INDEX_CODES.map((code) => ({
        trade_date: day?.[code]?.date || tradeDateDash,
        index_code: code,
        close: validIndexNumber(day?.[code]?.close),
      }));
      const count = await upsertMarketIndexRows(
        'market_index_daily',
        rows,
        supabaseUrl,
        serviceKey,
        'trade_date,index_code',
      );
      console.log(`  market_index_daily upsert ${count}/${MARKET_INDEX_CODES.length} for ${tradeDateDash}`);
    }
  } catch (error) {
    console.error(`  market index sync isolated failure: ${error.message || error}`);
  }
}

async function main() {
  const started = Date.now();
  const force = process.argv.includes('--force');
  const env = loadEnv();
  const supabaseUrl = (env.SUPABASE_URL || '').replace(/\/$/, '');
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || '';
  const authKey = getAuthKey(env);

  if (!supabaseUrl || !serviceKey) {
    console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
    process.exit(1);
  }
  await verifyMomentumSchema(supabaseUrl, serviceKey);

  // Weekends can never have a session; skip without a network round-trip.
  // Holidays are detected from Naver's own marker below (no hardcoded calendar).
  const weekday = kstWeekday();
  const todayYmdDash = kstYmdDash();
  if ((weekday === 0 || weekday === 6) && !force) {
    console.log(`Skip sync: ${todayYmdDash} is a weekend (KST). Pass --force to run anyway.`);
    process.exit(0);
  }

  const hubPath = path.join(ROOT, 'data', 'hub_index.json');
  const hubIndex = JSON.parse(fs.readFileSync(hubPath, 'utf8'));
  const tickers = loadHubTickers(hubIndex);
  const clockRegular = isKrxClockRegularSession();

  console.log(`Sync ${tickers.length} hub tickers → Supabase`);
  console.log(`  kst=${todayYmdDash} clockRegular=${clockRegular}${force ? ' --force' : ''}`);

  const syncSlot = String(process.env.SYNC_SLOT || '').trim() || 'intraday';
  const tNaverFetch = Date.now();
  const naverResult = await fetchNaverQuotes(tickers);
  if (syncSlot === 'intraday') {
    console.log(`[timing] naver fetch ${Date.now() - tNaverFetch}ms`);
  }
  if (syncSlot === 'post_close' || syncSlot === 'post_close_retry') {
    // KRX after-hours single-price hint (display only; committed with the refs chain).
    const snap = buildAfterHoursSnapshot(naverResult.quotes, todayYmdDash);
    const n = Object.keys(snap.items).length;
    if (n > 0) {
      fs.writeFileSync(path.join(ROOT, 'data', 'hub_after_hours.json'), `${JSON.stringify(snap)}\n`, 'utf8');
    }
    console.log(`  after-hours snapshot ${todayYmdDash}: ${n} ticker(s)${n ? '' : ' — not written'}`);
  }
  const supabaseCfg = { url: supabaseUrl, anonKey: serviceKey };
  const krxResult = await loadKrxQuotes(authKey, supabaseCfg);

  // Naver's page marker is the source of truth for holiday detection.
  const useKis = env.MARKET_PROVIDER === 'kis';
  const kis = useKis ? client(env) : null;
  const consensus = deriveNaverTradeConsensus(naverResult.quotes);
  if (useKis && !consensus.tradeDate) {
    if (!await kis.daily('005930',todayYmdDash)) throw Error('No verified trading date');
    consensus.tradeDate=todayYmdDash;
    consensus.marketClosed=!clockRegular;
  }
  const session = resolveNaverSession({
    clockRegular,
    tradeDate: consensus.tradeDate,
    marketClosed: consensus.marketClosed,
    todayYmdDash,
  });
  const regularSession = session.regularSession;
  let kisBars = new Map();
  if (useKis && consensus.tradeDate === todayYmdDash) {
    try {
      kisBars = await sessionBars(env,kis,todayYmdDash,tickers,regularSession,syncSlot);
      overlayQuotes(naverResult.quotes,kisBars,regularSession,todayYmdDash);
      console.log('KIS coverage',kisBars.size);
    } catch(error) {
      if (!regularSession) throw error;
      console.warn('::warning::KIS intraday unavailable, using existing feed');
    }
  }
  const asOf = session.regularSession ? new Date().toISOString() : tradeDateToAsOf(session.tradeDate);
  console.log(
    `  naverTradeDate=${consensus.tradeDate || 'n/a'} naverMarketClosed=${consensus.marketClosed} ` +
    `→ regularSession=${regularSession} regularSessionEnded=${isKrxRegularSessionEnded()} asOf=${asOf}`,
  );
  if (clockRegular && !regularSession) {
    console.log('  (clock says session, but Naver marker indicates non-trading day → holiday)');
  }

  // Same sessionOpen rule as /api/quotes — regular auction only (never aftermarket).
  const krxNow = krxSessionInfo();
  const sessionOpenForReturns = !!krxNow.regular;

  let prevLastByTicker = new Map();
  try {
    prevLastByTicker = await loadLatestLastByTicker(tickers, supabaseUrl, serviceKey);
  } catch (e) {
    console.warn('  stock_quotes_latest preload failed:', e.message || e);
  }
  const staleCheck = detectNaverStale({
    tickers,
    naverQuotes: naverResult.quotes,
    prevLastByTicker,
    consensusTradeDate: consensus.tradeDate,
    todayYmdDash,
    regularSession: !!krxNow.regular,
    now: new Date(),
    force,
  });
  if (staleCheck.compared != null) {
    console.log(
      `  stale-guard compare same/compared=${staleCheck.same}/${staleCheck.compared}`
      + (staleCheck.ratio != null ? ` (${(staleCheck.ratio * 100).toFixed(1)}%)` : ''),
    );
  }
  if (staleCheck.stale) {
    console.error(`NAVER_STALE: ${staleCheck.reason}`);
    console.error('  skip stock_quotes_latest upsert + sector_intraday_returns; exit 2');
    process.exit(2);
  }
  const skipLatestAndIntraday = !!staleCheck.nonTradingDay;
  if (skipLatestAndIntraday) {
    console.log(
      `  non-trading day / pre-open (tradeDate=${consensus.tradeDate || 'n/a'})`
      + ' — skip stock_quotes_latest upsert + intraday; continue history gates',
    );
  }

  let refsForReturns = null;
  try {
    const refsPath = path.join(ROOT, 'data', 'hub_return_refs.json');
    if (fs.existsSync(refsPath)) {
      refsForReturns = JSON.parse(fs.readFileSync(refsPath, 'utf8'));
    }
  } catch (e) {
    console.warn('  hub_return_refs load failed:', e.message || e);
  }
  if (!refsForReturns?.quotes) {
    console.warn(
      '  [returns] hub_return_refs missing/invalid — stock_quotes_latest return columns will be null'
      + ' (no legacy Naver/KRX formula fallback)',
    );
    refsForReturns = null;
  }

  let krxReturnHistory = {
    extraTradeDates: [],
    prevByTicker: new Map(),
    adjByTicker: new Map(),
  };
  if (refsForReturns && !skipLatestAndIntraday) {
    try {
      const anchorDd = consensus.tradeDate || todayYmdDash;
      krxReturnHistory = await loadKrxReturnHistory(
        { url: supabaseUrl, anonKey: serviceKey },
        refsForReturns.recentDd,
        anchorDd,
        tickers,
      );
      console.log(
        `  krx prev closes ${krxReturnHistory.prevByTicker.size}`
        + ` extra sessions ${krxReturnHistory.extraTradeDates.length}`,
      );
    } catch (e) {
      console.warn('  krx prev-close load failed:', e.message || e);
    }
  }
  if (refsForReturns && !skipLatestAndIntraday) {
    const adjustmentConfig = { url: supabaseUrl, anonKey: serviceKey };
    const adjustmentAnchor = consensus.tradeDate || todayYmdDash;
    const adjustmentState = await loadAdjustmentState(adjustmentConfig, adjustmentAnchor);
    refsForReturns = await reconcileReturnRefs(
      refsForReturns, tickers, adjustmentAnchor, adjustmentState, adjustmentConfig,
    );
  }
  const historyPrevFor = (ticker) => {
    const code = normalizeTicker(ticker);
    const hit = krxReturnHistory.prevByTicker.get(code);
    if (!hit) return null;
    return adjustedKrxClose(hit.close, hit.tradeDate, krxReturnHistory.adjByTicker.get(code), consensus.tradeDate || todayYmdDash);
  };
  const returnOpts = {
    extraTradeDates: krxReturnHistory.extraTradeDates,
  };

  let returnsFilled = 0;
  let rows = tickers.map((ticker) => {
    const returnFields = stockReturnFieldsFromRefs(
      ticker,
      naverResult.quotes[ticker],
      refsForReturns,
      sessionOpenForReturns,
      null,
      new Date(),
      returnOpts,
    );
    if (returnFields.chg_1d_pct != null || returnFields.ret_20d_pct != null) returnsFilled += 1;
    return toSupabaseRow(
      ticker,
      naverResult.quotes[ticker],
      krxResult.quotes[ticker],
      asOf,
      regularSession,
      session.marketClosed,
      returnFields,
      historyPrevFor(ticker),
    );
  });
  console.log(
    `  stock returns via returns_core: filled=${returnsFilled}/${tickers.length}`
    + ` sessionOpen=${sessionOpenForReturns} slot=${syncSlot} refs=${refsForReturns ? 'ok' : 'null'}`,
  );

  // Post-15:30: do not replace last with basic.last (NXT integrated price).
  // A missing last is omitted so the pre-15:30 print stays until the KRX row is applied.
  if (!sessionOpenForReturns && !skipLatestAndIntraday) {
    let omitted = 0;
    for (const row of rows) {
      if (row.last == null) {
        delete row.last;
        omitted += 1;
      }
      const rf = stockReturnFieldsFromRefs(
        row.ticker,
        naverResult.quotes[row.ticker],
        refsForReturns,
        false,
        null,
        new Date(),
        returnOpts,
      );
      row.chg_1d_pct = rf.chg_1d_pct;
      row.ret_5d_pct = rf.ret_5d_pct;
      row.ret_20d_pct = rf.ret_20d_pct;
      row.ret_50d_pct = rf.ret_50d_pct;
      row.ret_120d_pct = rf.ret_120d_pct;
      row.ret_200d_pct = rf.ret_200d_pct;
    }
    console.log(
      `  post-close last guard: omitted=${omitted}`
      + ' (basic.last / NXT not written; pre-15:30 last kept)',
    );
  }

  if (useKis && !regularSession && kisBars.size && !skipLatestAndIntraday) {
    const confirmed = rows.filter(r => r.regular_session && r.chg_1d_pct != null).length;
    if (confirmed < rows.length * .98) {
      throw Error('Incomplete regular close pairs');
    }
    // A partial provider response cannot erase a previously verified pair.
    rows = rows.filter(r => !kisBars.has(r.ticker) || r.regular_session);
    if (rows.length !== tickers.length) console.warn('Unpaired closing quotes skipped', tickers.length - rows.length);
  }
  let upsertResult = { upserted: [], failed: [] };
  if (skipLatestAndIntraday) {
    console.log('  stock_quotes_latest upsert: skip (non-trading day / pre-open)');
  } else {
    console.log(`Upserting ${rows.length} rows…`);
    const tLatestUpsert = Date.now();
    upsertResult = await upsertToSupabase(rows, supabaseUrl, serviceKey);
    if (syncSlot === 'intraday') {
      console.log(`[timing] latest upsert ${Date.now() - tLatestUpsert}ms`);
    }
  }

  // Keep stock_price_history current: regular-session close bar once the
  // regular auction has ended (clock >15:30) or Naver reports 장마감.
  // Aftermarket "live" markers must not skip this.
  const naverMarketClosed = consensus.marketClosed === true;
  const regularSessionEnded = isKrxRegularSessionEnded();
  const sessionClosedForHistory = naverMarketClosed || regularSessionEnded;
  const historyTradeDateDash = consensus.tradeDate || kstYmdDash();
  console.log(
    `  history gate: sessionClosedForHistory=${sessionClosedForHistory} `
    + `(naverMarketClosed=${naverMarketClosed} regularSessionEnded=${regularSessionEnded}) `
    + `historyTradeDate=${historyTradeDateDash}`,
  );
  const HISTORY_WRITE_SLOTS = new Set(['regular_close', 'post_close', 'post_close_retry']);
  let histResult = {
    upserted: 0,
    skipped: true,
    byCode: null,
    source: null,
    pending: false,
    conflicts: 0,
  };
  if (!HISTORY_WRITE_SLOTS.has(syncSlot)) {
    console.log(
      `  history session close: skip (slot=${syncSlot}; intraday does not write stock_price_history)`,
    );
  } else {
    if (useKis) {
      if (historyTradeDateDash === todayYmdDash && !regularSession && sessionClosedForHistory)
        histResult = await saveSession(env,kisBars,historyTradeDateDash);
    } else histResult = await upsertSessionCloseHistory(
      rows,
      historyTradeDateDash,
      sessionClosedForHistory,
      supabaseUrl,
      serviceKey,
      authKey,
      env,
      syncSlot,
    );
  }
  // Past sessions only. Today's bar stays on the session-close path until apihub is T+1.
  // This finishes before the workflow refs chain (return refs → RS → sector → volatility → BB).
  if (syncSlot === 'post_close' || syncSlot === 'post_close_retry') {
    if (!useKis) await reconcileMarketplace(supabaseUrl, serviceKey, todayYmdDash, env);
    if (authKey) await reconcileRecentHistoryWithApihub({
      supabaseUrl,
      serviceKey,
      authKey,
      tickers,
      todayDash: todayYmdDash,
      fetchMarket: fetchMarketDay,
    });
  }
  if (histResult.pending && (syncSlot === 'post_close' || syncSlot === 'post_close_retry')) {
    console.error(
      'HISTORY_PENDING on post_close — skip RS/refs/volatility chain (exit 3)',
    );
    process.exit(3);
  }
  {
    const hubCount = tickers.length;
    const conflicts = Number(histResult.conflicts) || 0;
    const action = closeConflictChainAction(conflicts, hubCount);
    if (action.warn) {
      console.warn(
        `::warning::CLOSE_CONFLICT ${conflicts}/${hubCount} `
        + `(${(action.rate * 100).toFixed(2)}%) — OHLC locked; volume-only; continuing chain`,
      );
    }
  }
  if (histResult.byCode?.size && historyTradeDateDash) {
    await detectDailyPriceAdjustments({
      tickers,
      tradeDateDash: historyTradeDateDash,
      byCode: histResult.byCode,
      supabaseUrl,
      serviceKey,
    });
  }
  await fillMissingHistoryDays(
    authKey,
    supabaseUrl,
    serviceKey,
    historyTradeDateDash || todayYmdDash,
    tickers,
  );
  if (authKey) await repairHubHistoryGapsForRecentSessions({
    authKey,
    supabaseUrl,
    serviceKey,
    expectedTickers: tickers,
    lookbackSessions: 30,
  });
  if (skipLatestAndIntraday) {
    console.log('  history indicators → stock_quotes_latest: skip (non-trading day / pre-open)');
  } else {
    await upsertHistoryIndicatorsForTickers(tickers, rows, supabaseUrl, serviceKey);
  }

  // Session close: persist today's sector mcap sums for multi-day sparklines.
  if (sessionClosedForHistory && historyTradeDateDash) {
    const mcapRows = buildSectorMcapDailyRows(hubIndex, new Map(rows.map((r) => [r.ticker, r.mcap_won])), historyTradeDateDash);
    const dailyResult = await upsertSectorMcapDaily(mcapRows, supabaseUrl, serviceKey);
    if (dailyResult.ok) {
      console.log(`  sector_mcap_daily upsert ${dailyResult.upserted} rows for ${historyTradeDateDash}`);
    } else {
      console.error(
        `  sector_mcap_daily upsert failed (${dailyResult.status}): ${(dailyResult.body || '').slice(0, 200)}`,
      );
    }

    const turnover5dByTicker = await loadTurnover5dByTicker(
      tickers,
      supabaseUrl,
      serviceKey,
      5,
    );
    const rankRows = buildHubRankDailyRows(hubIndex, rows, historyTradeDateDash, {
      turnover5dByTicker,
    });
    const rankResult = await upsertHubRankDaily(rankRows, supabaseUrl, serviceKey);
    if (rankResult.ok) {
      console.log(
        `  hub_rank_daily upsert ${rankResult.upserted} rows for ${historyTradeDateDash}` +
          ` (turnover5d=${turnover5dByTicker.size})`,
      );
    } else {
      console.error(
        `  hub_rank_daily upsert failed (${rankResult.status}): ${(rankResult.body || '').slice(0, 200)}`,
      );
    }
  } else {
    console.log(
      '  sector_mcap_daily / hub_rank_daily: skip '
      + `(sessionClosedForHistory=${sessionClosedForHistory} date=${historyTradeDateDash || 'n/a'})`,
    );
  }

  const quoteByTicker = new Map(rows.map((r) => [r.ticker, r]));
  const historyCtx = await prepareSectorHistoryContext(supabaseUrl, serviceKey);

  let sectorRecordMs = 0;
  let intradayFrozen = false;
  if (skipLatestAndIntraday) {
    console.log('  sector intraday returns: skip (non-trading day / pre-open)');
  } else if (regularSession) {
    const tSectorIntraday = Date.now();
    const ir = await syncSectorIntradayReturns({
      hubIndex,
      quoteRows: rows,
      refs: refsForReturns,
      tradeDateDash: consensus.tradeDate || todayYmdDash,
      supabaseUrl,
      serviceKey,
      sessionKind: 'regular',
      now: new Date(),
      krxHistory: krxReturnHistory,
    });
    sectorRecordMs += Date.now() - tSectorIntraday;
    if (ir.frozen) intradayFrozen = true;
  } else if (syncSlot === 'regular_close') {
    const closeResult = await syncSectorIntradayReturns({
      hubIndex,
      quoteRows: rows,
      refs: refsForReturns,
      tradeDateDash: consensus.tradeDate || todayYmdDash,
      supabaseUrl,
      serviceKey,
      sessionKind: 'close',
      now: new Date(),
      krxHistory: krxReturnHistory,
    });
    if (useKis && !closeResult.appended) throw Error('No regular close sector captures');
  } else {
    console.log(
      `  sector intraday returns: skip (not regular; slot=${syncSlot})`,
    );
  }

  if (skipLatestAndIntraday) {
    console.log('  [legacy] sector intraday snapshots: skip (non-trading day / pre-open)');
  } else if (regularSession) {
    await syncSectorIntradaySnapshots({
      hubIndex,
      quoteByTicker,
      historyByDate: historyCtx.historyByDate,
      tradeDateDash: consensus.tradeDate || todayYmdDash,
      supabaseUrl,
      serviceKey,
      now: new Date(),
    });
  } else {
    console.log('  [legacy] sector intraday snapshots: skip (not regular session)');
  }

  // sector_returns AFTER intraday/daily upserts so 1d & 20d+ share hub_trend series.
  const trendEnv = {
    SUPABASE_URL: supabaseUrl,
    SUPABASE_ANON_KEY: env.SUPABASE_ANON_KEY || serviceKey,
  };
  console.log('[legacy] Building sector_returns from hub_trend mcap series…');
  const tSectorReturns = Date.now();
  const sectorRows = await buildSectorReturnRowsFromTrend(hubIndex, trendEnv, asOf);
  console.log(`[legacy] Upserting ${sectorRows.length} sector_returns rows…`);
  const sectorResult = await upsertSectorReturns(sectorRows, supabaseUrl, serviceKey);
  sectorRecordMs += Date.now() - tSectorReturns;
  if (syncSlot === 'intraday') {
    console.log(`[timing] sector returns ${sectorRecordMs}ms`);
  }
  for (const r of sectorRows) {
    const vals = SECTOR_HORIZONS.map((f) => `${f.out}=${r[f.out] == null ? 'null' : r[f.out]}`).join(' ');
    console.log(`  ${r.sector_id}: ${vals}`);
  }

  await syncMarketIndices({
    kis,
    env,
    authKey,
    session,
    tradeDateDash: consensus.tradeDate || todayYmdDash,
    supabaseUrl,
    serviceKey,
  });

  const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);
  const naverFailedUnique = [...new Set(naverResult.failed)];
  const upsertFailedUnique = [...new Set(upsertResult.failed)];

  console.log('\n=== sync_quotes_to_supabase summary ===');
  console.log(`total tickers:     ${tickers.length}`);
  console.log(`naver ok:          ${naverResult.ok}`);
  console.log(`naver failed:      ${naverFailedUnique.length}`);
  console.log(`krx matched:       ${tickers.filter((t) => krxResult.quotes[t]).length}`);
  console.log(`supabase upserted: ${upsertResult.upserted.length}`);
  console.log(`supabase failed:   ${upsertFailedUnique.length}`);
  console.log(`sector upserted:   ${sectorResult.upserted}`);
  console.log(`sector failed:     ${sectorResult.failed}`);
  console.log(`elapsed:           ${elapsedSec}s`);

  if (naverFailedUnique.length) {
    console.log(`naver failed tickers: ${naverFailedUnique.join(', ')}`);
  }
  if (upsertFailedUnique.length) {
    console.log(`supabase failed tickers: ${upsertFailedUnique.join(', ')}`);
    process.exit(1);
  }
  if (sectorResult.failed) {
    process.exit(1);
  }
  if (intradayFrozen) {
    process.exit(2);
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
