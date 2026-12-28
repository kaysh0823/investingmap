// Temporary, metadata-only observation. Each fetch attempt gets a separate row.
import {appendFileSync} from 'node:fs';
import {join} from 'node:path';
const end=Date.parse('2026-12-29T18:27:12+09:00');
if(process.env.GITHUB_ACTIONS==='true' && process.env.RUNNER_TEMP && Date.now()<end){
  const file=join(process.env.RUNNER_TEMP,'kis-events.ndjson');
  const send=globalThis.fetch;
  globalThis.fetch=async function(url,opts){
    const u=String(url);
    if(!u.startsWith('https://openapi.koreainvestment.com:9443/')||Date.now()>=end)return send(url,opts);
    const started=Date.now(),kind=u.endsWith('/oauth2/tokenP')?'token':opts?.headers?.tr_id;
    let code='network',status=0;
    try{
      const res=await send(url,opts);
      status=res.status;
      const body=await res.clone().json().catch(()=>({}));
      code=(kind==='token'?!!body?.access_token:body?.rt_cd==='0')?'ok':
        [body?.msg_cd,body?.error_code].find(v=>/^EGW[0-9]{5}$/.test(v))||'error';
      return res;
    }finally{
      try{appendFileSync(file,JSON.stringify([started,/^[A-Z0-9]{5,16}$/.test(kind)?kind:kind==='token'?'token':'other',status,code])+'\n',{mode:0o600});}
      catch{console.warn('::warning::KIS observation write failed');}
    }
  };
}
