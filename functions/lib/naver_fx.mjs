/** Naver USD/KRW daily prices, newest first. Keep the provider's trading date. */
export const FX_USDKRW_SOURCE =
  'https://api.stock.naver.com/marketindex/exchange/FX_USDKRW/prices?pageSize=1&page=1';

export function buildFxPayload(rate, asOf) {
  if (!Number.isFinite(rate) || rate <= 500 || rate >= 5000 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(asOf) ||
      !Number.isFinite(Date.parse(asOf)) ||
      new Date(asOf).toISOString().slice(0, 10) !== asOf) {
    throw new Error('naver_fx_invalid_quote');
  }
  return { rate, asOf, source: FX_USDKRW_SOURCE };
}

export async function fetchUsdKrwFromNaver() {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 4000);
  try {
    const res = await fetch(FX_USDKRW_SOURCE, { signal: ac.signal });
    if (!res.ok) throw new Error('naver_fx_http_' + res.status);
    const [row] = await res.json();
    const price = String(row?.closePrice);
    if (!/^\d{1,4}(?:,\d{3})?(?:\.\d+)?$/.test(price)) throw new Error('naver_fx_invalid_price');
    return buildFxPayload(Number(price.replace(',', '')), row.localTradedAt);
  } finally {
    clearTimeout(timer);
  }
}
