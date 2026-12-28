export const archivePath='/_private/portal-history';
export const chartsPath='/public/charts.json';
export const portalPath='/public/market.json';
export const files = new Set(['hub_return_refs','hub_rs_snapshot','hub_sector_returns',
  'hub_volatility_snapshot','hub_valuation_snapshot','hub_bb_score','hub_after_hours',
  'fx_usdkrw'].map(n => '/data/' + n + '.json'));

// UI requests only. Automation and raw snapshot readback always get the original.
export function commonVolatility(privateData, charts) {
  const day = String(privateData.recentDd || '').replaceAll('-', '');
  if (!/^\d{8}$/.test(day) || charts?.date?.replaceAll('-', '') !== day ||
      charts.source !== 'data.go.kr/15094808+15094807' || !charts.quotes) return null;
  const count = Object.keys(charts.quotes).length;
  if (count <= 1500) return null;
  return { recentDd:day, source:charts.source, indicator:'rangeVol5', count, quotes:charts.quotes };
}

export async function privateAsset(env, req) {
  const name = new URL(req.url).pathname;
  if (env.PRIVATE_DB && files.has(name)) {
    const {results} = await env.PRIVATE_DB.prepare(
      'SELECT payload,version FROM snapshots WHERE name=? ORDER BY part').bind(name).all();
    if (results.length) {
      if (name === '/data/hub_volatility_snapshot.json' && new URL(req.url).searchParams.get('basis') === 'common') {
        const original = JSON.parse(results.map(r=>r.payload).join(''));
        try {
          const {results: parts} = await env.PRIVATE_DB.prepare(
            'SELECT payload FROM snapshots WHERE name=? ORDER BY part').bind(chartsPath).all();
          const common = parts.length && commonVolatility(original, JSON.parse(parts.map(r=>r.payload).join('')));
          if (common) return Response.json(common);
        } catch {
          // A missing portal snapshot must not prevent the signed view from loading.
        }
      }
      const etag = '"' + results[0].version + '"';
      if (req.headers.get('If-None-Match') === etag) return new Response(null,{status:304,headers:{etag}});
      return new Response(req.method === 'HEAD' ? null : results.map(r=>r.payload).join(''),
        {headers:{'Content-Type':'application/json; charset=utf-8',etag}});
    }
  }
  return env.ASSETS.fetch(req);
}

export async function publish(db, request) {
  const docs = await request.json();
  const statements = [];
  for (const [name, body] of Object.entries(docs)) {
    if ((!files.has(name) && name!==portalPath && name!==chartsPath && name!==archivePath) || typeof body !== 'string' || !JSON.parse(body)) return new Response(null,{status:400});
    if(name===chartsPath){
      const data=JSON.parse(body);
      if(data.source!=='data.go.kr/15094808+15094807'||!data.calendar||!data.candles||!data.quotes)
        return new Response(null,{status:400});
    }
    if(name===portalPath){
      const data=JSON.parse(body);
      if(data?.source!=='data.go.kr/15094808+15094807'||!data.modes?.cap||!data.modes?.equal||
         !Array.isArray(data.points)||!data.points.length) return new Response(null,{status:400});
    }
    const version = crypto.randomUUID();
    statements.push(db.prepare('DELETE FROM snapshots WHERE name=?').bind(name));
    // D1 rows have a size limit. Avoid splitting a UTF-16 surrogate pair.
    for (let i=0,part=0; i<body.length; part++) {
      let end=Math.min(i+300000,body.length);
      if (/[\uD800-\uDBFF]/.test(body[end-1])) end--;
      statements.push(db.prepare('INSERT INTO snapshots VALUES (?,?,?,?)')
        .bind(name,part,body.slice(i,end),version));
      i=end;
    }
  }
  if (!statements.length) return new Response(null,{status:400});
  await db.batch(statements);
  return new Response(null,{status:204});
}
