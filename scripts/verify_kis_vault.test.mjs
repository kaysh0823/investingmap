import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {codec,endpoint,tokenProvider} from './lib/kis_token.mjs';
import {vault} from '../functions/lib/kis_vault.mjs';
const env={KIS_APP_KEY:'test',KIS_APP_SECRET:'only-a-fixture'};

test('shared token is encrypted, scoped and refreshed once across clients',async t=>{
  const sql=new DatabaseSync(':memory:');
  sql.exec(fs.readFileSync('scripts/kis-vault.sql','utf8'));
  const db={prepare:q=>({bind:(...args)=>({first:()=>sql.prepare(q).get(...args)})})};
  const c=codec(env);
  sql.prepare('INSERT INTO kis_vault(id) VALUES(?)').run(createHash('sha256').update(c.auth).digest('hex'));
  let issued=0;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url===endpoint)return vault(db,new Request(url,opts));
    assert.equal(url,'https://openapi.koreainvestment.com:9443/oauth2/tokenP');
    return Response.json({access_token:'sensitive value '+(++issued),expires_in:86400});
  });
  const a=tokenProvider(env),b=tokenProvider(env);
  const [x,y]=await Promise.all([a(),b()]);
  assert.equal(x,y);
  assert.equal(issued,1);
  const {box}=sql.prepare('SELECT box FROM kis_vault').get();
  assert.ok(!box.includes(x));
  assert.throws(()=>codec({...env,KIS_APP_KEY:'other'}).open(box));
  await assert.rejects(tokenProvider({...env,KIS_APP_KEY:'other'})(),/404/);
  sql.exec('UPDATE kis_vault SET lease_until=0');
  const fresh=await a(x);
  assert.notEqual(fresh,x);
  assert.equal(await b(x),fresh);
  assert.equal(issued,2);
  sql.exec('UPDATE kis_vault SET expires=1,lease_until=0');
  assert.notEqual(await tokenProvider(env)(),fresh);
  assert.equal(issued,3);
  sql.close();
});

test('expired market authorization renews and retries the same read',async t=>{
  const {client}=await import('./lib/kis_market.mjs');
  const c=codec(env);
  const seen=[];
  const expires=Math.floor(Date.now()/1000)+3600;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url===endpoint){
      const {invalid,op}=JSON.parse(opts.body);
      if(op==='pace')return Response.json({start:Date.now()-30000,server:Date.now()-30000,gap:220,count:5});
      seen.push(invalid??0);
      return Response.json({box:c.seal(invalid?'new':'old'),expires,version:invalid?2:1});
    }
    if(opts.headers.authorization==='Bearer old')return Response.json({msg_cd:'EGW00123'},{status:403});
    assert.equal(opts.headers.authorization,'Bearer new');
    return Response.json({rt_cd:'0',output:{stck_shrn_iscd:'005930'}});
  });
  assert.equal((await client(env).detail('005930')).stck_shrn_iscd,'005930');
  assert.deepEqual(seen,[0,1]);
});

test('concurrent account reservations never overlap and cooldown applies across clients',async()=>{
  const sql=new DatabaseSync(':memory:');
  sql.exec(fs.readFileSync('scripts/kis-vault.sql','utf8'));
  const db={prepare:q=>({bind:(...args)=>({first:()=>sql.prepare(q).get(...args)})})};
  const {auth}=codec(env);
  sql.prepare('INSERT INTO kis_vault(id) VALUES(?)').run(createHash('sha256').update(auth).digest('hex'));
  const call=async op=>(await vault(db,new Request(endpoint,{method:'POST',
    headers:{'X-KIS-Vault':auth},body:JSON.stringify({op})}))).json();
  const grants=(await Promise.all([call('pace'),call('pace'),call('pace')])).sort((a,b)=>a.start-b.start);
  assert.equal(grants[0].gap,220);
  for(let i=1;i<3;i++)assert.ok(grants[i].start>=grants[i-1].start+1100);
  await call('cooldown');
  const slow=await call('pace');
  assert.equal(slow.gap,400);
  assert.ok(slow.start>=slow.server+3800);
  sql.close();
});
