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
      return {token,version:state.version,expires:state.expires};
    }
    if(state.lease){
      const {token,expires}=await issue();
      const {version}=await call({op:'save',lease:state.lease,box:c.seal(token),expires});
      console.log('KIS shared token renewed');
      return {token,version,expires};
    }
    await sleep(2000);
  }
  throw Error('KIS refresh busy');
}

async function issue(env){
  const res=await fetch('https://openapi.koreainvestment.com:9443/oauth2/tokenP',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({grant_type:'client_credentials',appkey:env.KIS_APP_KEY,appsecret:env.KIS_APP_SECRET})
  });
  const j=await res.json().catch(()=>({}));
  if(!res.ok||!j.access_token)throw Error('KIS token failed ('+res.status+')');
  const expires=j.access_token_token_expired
    ? Date.parse(j.access_token_token_expired.replace(' ','T')+'+09:00')/1000
    : Math.floor(Date.now()/1000)+Number(j.expires_in);
  if(!Number.isSafeInteger(expires))throw Error('Missing KIS expiry');
  return {token:j.access_token,expires};
}

// Reserve five account-wide slots per D1 write. Discard expired slots instead
// of sending a burst after a delayed network response or a suspended worker.
export function sharedPacer(env){
  const {auth}=codec(env);
  let next=0,left=0,gap=0,last=-Infinity,queue=Promise.resolve();
  async function call(op){
    for(let i=0;i<5;i++){
      try{
        const r=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
          headers:{'X-KIS-Vault':auth,'Content-Type':'application/json'},body:JSON.stringify({op})});
        if(r.ok){
          const result=await r.json();
          if(!result.wait)return result;
        }
      }catch{}
      await sleep(500*(i+1));
    }
    throw Error('Shared KIS rate reservation unavailable');
  }
  async function acquire(){
    for(let n=0;n<5;n++){
      if(!left){
        const grant=await call('pace');
        if(grant.count!==5||![220,400].includes(grant.gap)||!Number.isSafeInteger(grant.start)
          ||!Number.isSafeInteger(grant.server)||Math.abs(grant.start-grant.server)>15000)throw Error('Invalid KIS reservation');
        // Translate a relative delay, not the broker's wall clock.
        next=performance.now()+(grant.start-grant.server);gap=grant.gap;left=grant.count;
      }
      while(left){
        const at=next;
        next+=gap;left--;
        const wait=Math.max(at,last+gap)-performance.now();
        if(wait>0)await sleep(wait);
        if(performance.now()-at>80)continue;
        last=performance.now();
        return;
      }
    }
    throw Error('Stale KIS reservations');
  }
  function enqueue(fn){
    const job=queue.then(fn);
    queue=job.catch(()=>{});
    return job;
  }
  return {pace:()=>enqueue(acquire),cooldown:()=>enqueue(async()=>{
    left=0;await call('cooldown');
  })};
}

export function tokenProvider(env){
  let current,inFlight;
  async function load(){
    for(let i=0;i<3;i++){
      try{
        return await sharedToken(env,()=>issue(env),current?.version);
      }catch(e){
        if(i===2||/HTTP 404/.test(e.message))throw e;
        // Always recheck the lease, even after a lost response to a successful save.
        await sleep(2500);
      }
    }
  }
  const get=async rejected=>{
    if(current&&rejected!==current.token&&current.expires>Date.now()/1000+120)return current.token;
    inFlight??=load().finally(()=>{inFlight=null;});
    current=await inFlight;
    return current.token;
  };
  return Object.assign(get,sharedPacer(env));
}
