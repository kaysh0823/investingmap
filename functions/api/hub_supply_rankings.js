import { getSupabaseConfig, fetchSupabaseJson } from '../lib/supabase_hub.mjs';
import { SUPPLY_INSTITUTION_CODE, SUPPLY_FOREIGN_CODE } from '../lib/supply_investor_codes.mjs';
import { fetchSupplySessions } from '../lib/supply_sessions.mjs';
import { aggregateSupply } from './supply_matrix.js';

export async function onRequestGet({ request, env }) {
  const config = getSupabaseConfig(env);
  if (!config) return Response.json({ error: 'data_unavailable' }, { status: 503 });
  try {
    const [dates, hubResponse] = await Promise.all([
      fetchSupplySessions(config, 5),
      env.ASSETS.fetch(new URL('/data/hub_index.json', request.url)),
    ]);
    if (!hubResponse.ok || dates.length !== 5) throw new Error('missing ranking inputs');

    const hub = await hubResponse.json();
    const tickers = [...new Set(Object.values(hub.sectors)
      .flatMap(({ companies }) => companies.map(({ ticker }) => ticker))
      .filter((ticker) => /^[A-Z0-9]{6}$/.test(ticker)))];
    const batches = [];
    for (let i = 0; i < tickers.length; i += 100) batches.push(tickers.slice(i, i + 100));
    const rows = (await Promise.all(batches.map((batch) => fetchSupabaseJson(config,
      'stock_investor_net?select=ticker,trade_date,invst_tp_cd,net_val' +
      `&ticker=in.(${batch.join(',')})&trade_date=in.(${dates.join(',')})` +
      `&invst_tp_cd=in.(${SUPPLY_INSTITUTION_CODE},${SUPPLY_FOREIGN_CODE})` +
      '&order=ticker,trade_date,invst_tp_cd', { paginate: true })
    ))).flat();
    const totals = Object.fromEntries(Object.entries(aggregateSupply(rows, dates))
      .map(([ticker, windows]) => [ticker, windows[5]]));
    return Response.json({ asOf: dates[0], totals }, {
      headers: { 'Cache-Control': 'public, max-age=300' },
    });
  } catch {
    return Response.json({ error: 'data_unavailable' }, { status: 503 });
  }
}
