import {assertClosingSession} from './lib/closing_session.mjs';
import fs from 'node:fs';
import {files} from '../functions/lib/private_assets.mjs';
const host='https://www.investingmap.kr';
const token=process.env.SITE_CHECK_TOKEN;
if (!token) throw Error('Missing site token');
const headers={'X-Site-Check':token};
const mode=process.argv[2];
const selected=[...files].filter(name=>mode==='valuation'?name==='/data/hub_valuation_snapshot.json':mode!=='refs'||!/(after_hours|fx_usd)/.test(name));
if(mode==='restore'){
  for(const name of selected){
    const r=await fetch(host+name,{headers,redirect:'error',signal:AbortSignal.timeout(30000)});
    if(!r.ok) throw Error('Private read '+name+' '+r.status);
    const body=await r.text();
    JSON.parse(body);
    fs.writeFileSync('.'+name,body);
  }
}else if(mode==='valuation'||mode==='refs'||mode==='publish'){
  const docs=Object.fromEntries(selected.map(name=>[name,fs.readFileSync('.'+name,'utf8')]));
  if(mode!=='valuation')console.log('Verified closing session',assertClosingSession(docs));
  const r=await fetch(host+'/_private/publish',{method:'POST',headers,redirect:'error',body:JSON.stringify(docs)});
  if(!r.ok)throw Error('Private snapshot update '+r.status);
  for(const name of selected){
    const check=await fetch(host+name,{headers,redirect:'error'});
    if(!check.ok||await check.text()!==docs[name])throw Error('Private readback mismatch '+name);
  }
  console.log('Verified private snapshots:',selected.length);
}else throw Error('Expected restore, refs or publish');
