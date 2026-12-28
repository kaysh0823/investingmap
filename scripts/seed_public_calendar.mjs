// Offline bootstrap from the public portal cache. No private quote fallback.
import fs from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {query} from './lib/portal_api.mjs';
import {indexHistory} from './lib/portal_hub.mjs';
import {calendarYear} from './lib/portal_charts.mjs';
if(!process.env.PORTAL_CACHE_DIR)throw Error('Set PORTAL_CACHE_DIR');
const hub=JSON.parse(fs.readFileSync('data/hub_index.json'));
const codes=new Set(Object.values(hub.sectors).flatMap(s=>s.companies.map(c=>c.ticker)));
const year=new Date().getUTCFullYear();
const rows=[];
for(const idxNm of ['코스피','코스닥'])rows.push(...await query('index',{idxNm,beginBasDt:(year-5)+'1201'}));
const indices=indexHistory(rows),history={};
for(let y=year-4;y<year;y++){
  const subset=indices.filter(r=>r.date>=(y-1)+'1201'&&r.date<y+'1232');
  const days=[];
  for(const {date} of subset){
    const rows=JSON.parse(gunzipSync(fs.readFileSync(process.env.PORTAL_CACHE_DIR+'/'+date+'.json.gz')));
    const day=new Map();
    for(const row of rows){
      if(row.basDt!==date)throw Error('Wrong date');
      const code=row.srtnCd.replace(/^A(?=.{6}$)/,'');
      if(!codes.has(code))continue;
      const close=Number(row.clpr),prev=close-Number(row.vs);
      if(day.has(code)||!Number.isFinite(close)||!Number.isFinite(prev))throw Error('Invalid close');
      if(close>0)day.set(code,{close,prev});
    }
    days.push(day);
  }
  history[y]=calendarYear(y,subset,days,codes);
  console.log(y,subset.length,Object.keys(history[y].rows).length);
}
fs.writeFileSync('scripts/portal_years.json.gz',gzipSync(JSON.stringify(history)));
