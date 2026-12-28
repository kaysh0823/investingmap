import { RANGE_VOL_PERIOD, RANGE_VOL_SIGNAL, tipRangeVolFromSeries } from './range_vol.mjs';

function computePctB(closes) {
  if (!closes || closes.length < 20) return null;
  const window = closes.slice(-20);
  if (window.some((c) => c == null || !(c > 0))) return null;
  const mid = window.reduce((s, v) => s + v, 0) / window.length;
  const variance = window.reduce((s, v) => s + (v - mid) ** 2, 0) / window.length;
  const sd = Math.sqrt(variance);
  const upper = mid + 2 * sd;
  const lower = mid - 2 * sd;
  const close = window[window.length - 1];
  if (upper === lower) return null;
  return (close - lower) / (upper - lower);
}

function round5(v) {
  return Math.round(v * 100000) / 100000;
}

function round4(v) {
  return Math.round(v * 10000) / 10000;
}

// Both feeds must have a valid 20-session band and 5-session adjusted range.
export function volatilityQuote(q) {
  const tip = tipRangeVolFromSeries(q.highs, q.lows, q.closes, RANGE_VOL_PERIOD, RANGE_VOL_SIGNAL);
  const pctB = computePctB(q.closes);
  if (tip.rangeVol5 == null || !(tip.rangeVol5 >= 0) || pctB == null || !Number.isFinite(pctB)) {
    return null;
  }
  if (!(q.mcap > 0)) return null;
  const close = q.closes[q.closes.length - 1];
  if (!(close > 0)) return null;
  const rangeVol5 = round5(tip.rangeVol5);
  const rangeVol5Sma20 =
    tip.rangeVol5Sma20 != null && Number.isFinite(tip.rangeVol5Sma20)
      ? round5(tip.rangeVol5Sma20)
      : null;
  return {
    mcap: q.mcap,
    rangeVol5,
    rangeVol5Sma20,
    // One-release alias for older map_volatility clients.
    atrPct: rangeVol5,
    pctB: round4(pctB),
    market: q.market,
    close,
  };
}
