import fs from 'node:fs';
import {join} from 'node:path';
import {codec,endpoint} from './lib/kis_token.mjs';
const file=join(process.env.RUNNER_TEMP,'kis-events.ndjson');
if(fs.existsSync(file)){
  const rows=fs.readFileSync(file,'utf8').trim().split('\n').map(x=>JSON.parse(x));
  const auth=codec(process.env).auth;
  for(let i=0;i<rows.length;i+=100){
    const batch=process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT+'-'+i;
    for(let n=1;n<=3;n++){
      const r=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
        headers:{'X-KIS-Vault':auth,'Content-Type':'application/json'},
        body:JSON.stringify({op:'observe',batch,rows:rows.slice(i,i+100)})}).catch(()=>null);
      if(r?.ok)break;
      if(n===3)throw Error('Observation upload failed');
      await new Promise(done=>setTimeout(done,2000*n));
    }
  }
  console.log('KIS observation delivered');
}
