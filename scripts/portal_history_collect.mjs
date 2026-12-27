import {gzipSync} from 'node:zlib';
import fs from 'node:fs';
import {query,readDay} from './lib/portal_api.mjs';
const dir=process.env.PORTAL_CACHE_DIR;
if(!dir)throw Error('Set PORTAL_CACHE_DIR outside repository');
fs.mkdirSync(dir,{recursive:true});
const dates=new Set();
for(let year=2020;year<=new Date().getFullYear();year++){
  const rows=await query('index',{idxNm:'코스피',beginBasDt:year+'0101',endBasDt:(year+1)+'0101'});
  for(const r of rows)if(r.basDt>=20200102&&/^\d{8}$/.test(r.basDt))dates.add(String(r.basDt));
}
const all=[...dates].sort();
console.log('calendar',all.length,all[0],all.at(-1));
fs.writeFileSync(dir+'/dates.json',JSON.stringify(all));
const queue=all.filter(d=>!fs.existsSync(dir+'/'+d+'.json.gz')).reverse();
let done=0,errors=0;
async function worker(){
  while(queue.length&&errors<6){
    const d=queue.shift();
    try{if(d==='20230125'){
      const rows=await query('stock',{basDt:d});
      fs.writeFileSync(dir+'/'+d+'.json.gz',gzipSync(JSON.stringify(rows)));
    }else await readDay(d,false);if(++done%100===0)console.log('Downloaded',done,'remaining',queue.length);}
    catch(e){console.log('Failed',d,/^(Incomplete universe|Market cap mismatch|HTTP \d+)$/.test(e.message)?e.message:'check data');errors++;}
  }
}
await Promise.all([worker(),worker(),worker()]);
console.log({done,errors});if(errors)process.exitCode=1;
