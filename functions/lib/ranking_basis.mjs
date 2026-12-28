// Reuse the exchange-reference series already compounded before sampling by
// chartSnapshot. Keep signed intraday and later sessions on their own feed.
export function alignRankingHistory(payload, market, liveDate = null) {
  const mode = market?.modes?.[payload.weighting];
  if (!mode || market.source !== 'data.go.kr/15094808+15094807') return payload;
  const ids = new Set(payload.sectors.map(s => s.id));
  for (const period of ['daily','weekly','monthly']) {
    const rows = new Map(mode[period].map(r => [r.date,r]));
    payload[period] = payload[period].map(row => {
      const shared = rows.get(row.date);
      if (!shared || row.date > market.date || row.date === liveDate) return row;
      const values = shared.returns;
      if (new Set(values.map(r => r.id)).size !== ids.size || values.length !== ids.size ||
          values.some(r => !ids.has(r.id) || !Number.isFinite(r.value))) return row;
      return {...row, returns:values};
    });
  }
  return payload;
}

let cached;
export async function rankingBasis(env) {
  if (!env.PRIVATE_DB) return null;
  const path = '/public/market.json';
  const version = (await env.PRIVATE_DB.prepare(
    'SELECT version FROM snapshots WHERE name=? AND part=0').bind(path).first())?.version;
  if (!version) return null;
  if (cached?.version === version) return cached;
  const {results} = await env.PRIVATE_DB.prepare(
    'SELECT payload,version FROM snapshots WHERE name=? ORDER BY part').bind(path).all();
  if (!results.length || results.some(r => r.version !== version)) return null;
  const {date,source,modes} = JSON.parse(results.map(r => r.payload).join(''));
  if (!modes?.cap || !modes?.equal) return null;
  return cached = {version,date,source,modes};
}
