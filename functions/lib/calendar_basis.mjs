// The public series compounds every session's close / exchange reference
// before sampling. This decoder is also bundled into the guest renderer.
export function calendarLine(calendar, year, ticker) {
  const block = calendar[year];
  const row = block?.rows[ticker];
  const points = (row?.values || []).flatMap((v, i) =>
    Number.isFinite(v) ? [{t: block.dates[i], v}] : []);
  const baseDate = row?.base || null;
  const prior = baseDate && baseDate < year + '-01-01';
  // A listing can fall between two weekly display dates.
  if (baseDate && !prior && (!points.length || baseDate < points[0].t)) {
    points.unshift({t: baseDate, v: 100});
  }
  return {year, points, baseDate, baseMode: prior ? 'prior_year_end' : 'first_available'};
}

// Never rescale a completed year with a later session. For a newer signed
// close, join only at an observed common date (no extrapolation across gaps).
export function extendCalendarLine(calendar, year, ticker, signed) {
  const block = calendar?.[year];
  if (!block) return signed;
  const line = calendarLine(calendar, year, ticker);
  const cutoff = block.dates.at(-1);
  if (!line.points.length) return signed?.baseDate > cutoff ? signed : line;
  const last = line.points.at(-1);
  const anchor = signed?.points.find(p => p.t === last.t);
  if (last.t !== cutoff || !(anchor?.v > 0)) return line;
  for (const p of signed.points) {
    if (p.t > cutoff && p.t.startsWith(year + '-') && p.v > 0)
      line.points.push({t:p.t, v:Math.round(last.v * p.v / anchor.v * 1e4) / 1e4});
  }
  return line;
}

export async function calendarVersion(env) {
  if (!env.PRIVATE_DB) return 'local';
  const row = await env.PRIVATE_DB.prepare(
    'SELECT version FROM snapshots WHERE name=? AND part=0').bind('/public/charts.json').first();
  return row?.version || 'missing';
}

// Cache only decoded public data, never a request, promise or signed price.
let decoded;
export async function readCalendar(env, version) {
  if (!env.PRIVATE_DB) return null;
  if (version && decoded?.version === version) return decoded.data;
  const read = async path => {
    const {results} = await env.PRIVATE_DB.prepare(
      'SELECT payload,version FROM snapshots WHERE name=? ORDER BY part').bind(path).all();
    if (path === '/public/charts.json' && version && version !== results[0]?.version)
      throw Error('Calendar changed during read');
    const data = JSON.parse(results.map(r => r.payload).join(''));
    if (data.source !== 'data.go.kr/15094808+15094807') throw Error('Invalid calendar source');
    return data;
  };
  const charts = await read('/public/charts.json');
  // Older published snapshots keep the share weights in the companion file.
  if (!charts.shares) {
    const market = await read('/public/market.json');
    if (charts.date !== market.date) throw Error('Mixed calendar sessions');
    charts.shares = Object.fromEntries(Object.entries(market.stocks)
      .map(([code, stock]) => [code, stock.cap / stock.closes.at(-1)]));
  }
  const data = {calendar:charts.calendar, shares:charts.shares, date:charts.date};
  if (version) decoded = {version, data};
  return data;
}
