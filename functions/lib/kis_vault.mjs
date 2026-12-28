// The broker never receives the KIS credentials or a plaintext access token.
// Only the hash of a separate scope-specific bearer is provisioned in D1.
export async function vault(db, req) {
  const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
  const deny=()=>reply(null,404);
  const auth=req.headers.get('X-KIS-Vault');
  if(req.method!=='POST'||!db||!auth||!/^[a-f0-9]{64}$/.test(auth))return deny();
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(auth));
  const id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  try{
    const first=(sql,...args)=>db.prepare(sql).bind(...args).first();
    const state=await first('SELECT version,box,expires,lease_until FROM kis_vault WHERE id=?',id);
    if(!state)return deny();
    if(Number(req.headers.get('content-length'))>8192)return deny();
    const {op,lease,box,expires,invalid,rows,batch}=await req.json();
    const now=Math.floor(Date.now()/1000);
    if(op==='observe'){
      if(now>Date.parse('2026-12-29T16:30:00+09:00')/1000||!/^\d{6,16}-\d{1,4}-\d{1,7}$/.test(batch)||
         !Array.isArray(rows)||!rows.length||rows.length>100||
         !rows.every(a=>Array.isArray(a)&&a.length===4&&Number.isSafeInteger(a[0])&&
           /^(token|other|[A-Z0-9]{5,16})$/.test(a[1])&&Number.isInteger(a[2])&&
           /^(ok|error|network|EGW[0-9]{5})$/.test(a[3])))return deny();
      await db.prepare('INSERT OR IGNORE INTO kis_observe(batch,events) VALUES(?,?)')
        .bind(batch,JSON.stringify(rows)).run();
      return reply(true);
    }
    if(op==='save'){
      if(typeof box!=='string'||!/^[a-zA-Z0-9+/=]{48,6000}$/.test(box)||
         !Number.isSafeInteger(expires)||expires<=now+1800||expires>now+86500||
         typeof lease!=='string'||!lease)return deny();
      const saved=await first("UPDATE kis_vault SET box=?,expires=?,version=version+1,lease=NULL WHERE id=? AND lease=? AND lease_until>? RETURNING version",box,expires,id,lease,now);
      return saved?reply(saved):reply(null,409);
    }
    if(op!=='get')return deny();
    if(state.box&&state.expires>now+1800&&invalid!==state.version)
      return reply({box:state.box,expires:state.expires,version:state.version});
    if(state.lease_until<=now){
      const owner=crypto.randomUUID();
      const claimed=await first('UPDATE kis_vault SET lease=?,lease_until=? WHERE id=? AND version=? AND lease_until<=? RETURNING version',
        owner,now+70,id,state.version,now);
      if(claimed)return reply({lease:owner});
    }
    return reply({wait:true});
  }catch{return reply(null,503);}
}
