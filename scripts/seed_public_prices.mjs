// Bootstrap only from Financial Services Commission daily portal downloads.
import fs from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {iso} from './lib/portal_hub.mjs';
const hub=JSON.parse(fs.readFileSync('data/hub_index.json'));
const codes=[...new Set(Object.values(hub.sectors).flatMap(s=>s.companies.map(c=>c.ticker)))];
const rows=Object.fromEntries(codes.map(code=>[code,[]]));
if(!process.env.PORTAL_CACHE_DIR)throw Error('Set PORTAL_CACHE_DIR to the public portal cache');
const dates=fs.readdirSync(process.env.PORTAL_CACHE_DIR).filter(f=>/^\d{8}\.json\.gz$/.test(f)).sort().slice(-1500);
if(dates.length<1250)throw Error('Incomplete history');
for(const file of dates){
  const date=file.slice(0,8);
  const entries=JSON.parse(gunzipSync(fs.readFileSync(process.env.PORTAL_CACHE_DIR+'/'+file)));
  if(entries.length<2000)throw Error('Incomplete '+date);
  for(const r of entries){
    const code=r.srtnCd.replace(/^A(?=.{6}$)/,'');
    if(!Object.hasOwn(rows,code))continue;
    if(r.basDt!==date||rows[code].at(-1)?.[0]===iso(date))throw Error('Ambiguous session '+date);
    const [o,h,l,c,v,vs]=[r.mkp,r.hipr,r.lopr,r.clpr,r.trqu,r.vs].map(Number);
    if(!(c>0))continue;
    if(![o,h,l,c,v,vs].every(Number.isFinite)||v<0)throw Error('Invalid bar '+date);
    rows[code].push([iso(date),o,h,l,c,v,c-vs]);
  }
}
const date=iso(dates.at(-1).slice(0,8));
if(rows['005930'].length<1250||!rows['005930'].at(-1)[5])throw Error('Missing sessions or volume');
console.log(date,codes.length,rows['005930'].length);
fs.writeFileSync('scripts/portal_prices.json.gz',gzipSync(JSON.stringify({date,rows}),{level:9}));
