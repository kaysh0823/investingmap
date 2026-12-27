import fs from 'node:fs';
import path from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {setTimeout as sleep} from 'node:timers/promises';
import {endpoints,stockDay} from './portal_hub.mjs';
const env=process.env,cache=env.PORTAL_CACHE_DIR;
function check(ok,reason){if(!ok)throw Error(reason);}
async function page(kind,params) {
  const url=new URL('https://apis.data.go.kr/1160100/'+endpoints[kind]);
  const key=env.DATA_GO_KR_KEY.trim();
  url.search=new URLSearchParams({...params,serviceKey:key.includes('%')?decodeURIComponent(key):key,resultType:'json'});
  for(let attempt=0;attempt<4;attempt++) {
    await sleep(attempt?2500*attempt:450);
    try{
      const r=await fetch(url,{signal:AbortSignal.timeout(55000),redirect:'error'});
      if(!r.ok) throw Error('HTTP '+r.status);
      const text=await r.text();
      if(!text.trim().startsWith('{')) throw Error('Unexpected portal response');
      const {header,body}=JSON.parse(text).response;
      if(!['00','0','0000'].includes(String(header.resultCode))) throw Error('Portal response rejected');
      return body;
    }catch(e){if(attempt===3)throw e;}
  }
}
export async function query(kind,params) {
  const rows=[];
  for(let pageNo=1;pageNo<=50;pageNo++){
    const body=await page(kind,{...params,pageNo,numOfRows:4000});
    const items=body.items?.item;
    if(items)rows.push(...(Array.isArray(items)?items:[items]));
    if(rows.length===Number(body.totalCount))return rows;
    check(items&&rows.length<Number(body.totalCount),'Incomplete page');
  }
  throw Error('Excess pages');
}

export async function readDay(date,fresh){

  const file=cache&&path.join(cache,date+'.json.gz');
  if(!fresh&&file&&fs.existsSync(file)){
    const rows=JSON.parse(gunzipSync(fs.readFileSync(file)));
    return stockDay(rows,date);
  }
  const rows=await query('stock',{basDt:date});
  const bars=stockDay(rows,date);
  check(bars.size>=2000&&bars.has('005930'),'Incomplete universe');
  if(file){
    fs.mkdirSync(cache,{recursive:true});
    fs.writeFileSync(file+'.tmp',gzipSync(JSON.stringify(rows)));
    fs.renameSync(file+'.tmp',file);
  }
  return bars;
}
