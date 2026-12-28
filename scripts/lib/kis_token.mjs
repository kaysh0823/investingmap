import {createHmac,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';

export const endpoint='https://www.investingmap.kr/_private/kis-vault';
export function codec(env){
  if(!env.KIS_APP_SECRET||!env.KIS_APP_KEY)throw Error('Missing KIS credentials');
  const derive=label=>createHmac('sha256',env.KIS_APP_SECRET)
    .update('kis-prod-v1/'+label+'/'+env.KIS_APP_KEY).digest();
  const key=derive('box');
  return {
    auth:derive('access').toString('hex'),
    seal(token){
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
      return Buffer.concat([iv,cipher.update(token,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64');
    },
    open(box){
      const b=Buffer.from(box,'base64'),cipher=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
      cipher.setAuthTag(b.subarray(-16));
      return Buffer.concat([cipher.update(b.subarray(12,-16)),cipher.final()]).toString('utf8');
    }
  };
}
export async function sharedToken(env,issue,invalid){
  const c=codec(env);
  async function call(body){
    const res=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{'X-KIS-Vault':c.auth,'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!res.ok)throw Error('KIS vault HTTP '+res.status);
    return res.json();
  }
  for(let n=0;n<45;n++){
    const state=await call({op:'get',invalid});
    if(state.box){
      const token=c.open(state.box);
      console.log('KIS shared token reused');
      return {token,version:state.version};
    }
    if(state.lease){
      const {token,expires}=await issue();
      const {version}=await call({op:'save',lease:state.lease,box:c.seal(token),expires});
      console.log('KIS shared token renewed');
      return {token,version};
    }
    await sleep(2000);
  }
  throw Error('KIS refresh busy');
}
