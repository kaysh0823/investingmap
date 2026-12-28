// Keep all daily snapshots in one D1 batch. Quote timestamps are intraday
// observations, not a substitute for an exchange trading date.
export function assertClosingSession(docs) {
  const compact = date => String(date || '').replaceAll('-', '');
  const day = compact(JSON.parse(docs['/data/hub_return_refs.json']).recentDd);
  if (!/^\d{8}$/.test(day)) throw Error('Missing closing session');
  for (const name of ['rs_snapshot','sector_returns','volatility_snapshot','bb_score','valuation_snapshot']) {
    const snapshot = JSON.parse(docs['/data/hub_' + name + '.json']);
    const actual = compact(name === 'sector_returns' ? snapshot.refsRecentDd : snapshot.recentDd);
    if (actual !== day) throw Error(name + ' date ' + actual + ' differs from refs ' + day);
  }
  return day;
}
