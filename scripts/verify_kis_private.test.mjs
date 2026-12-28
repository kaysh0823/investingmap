import assert from 'node:assert/strict';
import test from 'node:test';
import {timingSafeEqual} from 'node:crypto';
import {flowRows,parseQuote,combine} from './lib/kis_market.mjs';
import {overlayQuotes} from './lib/kis_session.mjs';
import {naverRegularQuotePair} from '../functions/lib/regular_quote_pair.mjs';
import {onRequest} from '../functions/_middleware.js';

test('KIS price and base stay paired, after hours only cumulative fields change',()=>{
  const bar=parseQuote({inter2_prpr:'100',inter2_sdpr:'90',inter2_oprc:'91',inter2_hgpr:'102',inter2_lwpr:'90',acml_vol:'10',acml_tr_pbmn:'965'});
  assert.equal(bar.base,90);
  const total=combine(bar,{close:111,volume:12,turnover_won:1187});
  assert.equal(total.close,100);
  assert.equal(total.volume,12);
  assert.throws(()=>combine(bar,{volume:9,turnover_won:1000}));
  const quotes={'000001':{}};
  overlayQuotes(quotes,new Map([['000001',bar]]),true,'2026-12-24');
  const q=quotes['000001'];
  q.regularQuote.asOf='2026-12-24T02:00:00Z';
  assert.equal(naverRegularQuotePair(q,'20261224',new Date(q.regularQuote.asOf)).prevClose,90);
  assert.equal(naverRegularQuotePair(q,'20261223',new Date(q.regularQuote.asOf)),null);
});
test('KIS registered foreign and institution net amounts use signed millions',()=>{
  const row={stck_bsop_date:'20261224',orgn_ntby_tr_pbmn:'2',frgn_reg_ntby_pbmn:'-3',
    fund_ntby_tr_pbmn:'0',pe_fund_ntby_tr_pbmn:'1',ivtr_ntby_tr_pbmn:'-1'};
  const rows=flowRows(row,'000001','2026-12-24');
  assert.equal(rows.find(x=>x.invst_tp_cd==='9000').net_val,-3000000);
  assert.equal(rows.find(x=>x.invst_tp_cd==='7050').net_val,2000000);
  assert.throws(()=>flowRows(row,'000001','2026-12-23'));
  assert.throws(()=>flowRows({...row,fund_ntby_tr_pbmn:''},'000001','2026-12-24'));
});

crypto.subtle.timingSafeEqual ??= timingSafeEqual;
const origin='https://example.org';
const secrets={SITE_PASSWORD:'foo',SITE_CHECK_TOKEN:'machine'};
function visit(path,options={},env=secrets) {
  const request=new Request(origin+path,options);
  return onRequest({request,env,next:clean=>{
    for(const name of ['authorization','cookie','x-site-check']) assert.equal(clean.headers.has(name),false);
    return new Response('private');
  }});
}
const post=(password,next,source=origin)=>({
  method:'POST',headers:{origin:source},body:new URLSearchParams({password,next}),
});
test('public hub contains the original menu and only the public chart script',async()=>{
  const {readFileSync}=await import('node:fs');
  const {layout}=await import('./lib/public_layout.mjs');
  const shell=layout(readFileSync('index.html','utf8')).html;
  const html=await (await visit('/',{},{ASSETS:{fetch:async()=>new Response(shell)}})).text();
  const links=[...readFileSync('index.html','utf8').matchAll(/class="hub-card"[^>]+href="([^?]+)/g)];
  assert.ok(links.length>=29);
  for(const [,path] of links) assert.ok(html.includes('href="'+path),path);
  assert.deepEqual(html.match(/<script[^>]*>/g),['<script defer src="/js/d3.v7.min.js">','<script defer src="/public/layout/home.js">']);
  assert.doesNotMatch(html,/(?:src|href)="\/(?:data|api)\/|name="username"/i);
  assert.match(html,/data-login/);
  assert.match(await (await visit('/login')).text(),/type="password"/);
});
test('private paths fail closed, automation still works',async()=>{
  for(const path of ['/data/hub_return_refs.json','/api/quotes','/js/app.js','/auto/korea_auto_map.inline.js']){
    for(const env of [{},secrets]){
      const r=await visit(path,{headers:{authorization:'Basic '+btoa('owner:foo')}},env);
      assert.equal(r.status,401);
      assert.equal(r.headers.has('WWW-Authenticate'),false);
    }
  }
  assert.equal((await visit('/_private/publish',{method:'POST'})).status,404);
  assert.equal(await (await visit('/api/quotes',{headers:{'x-site-check':'machine'}})).text(),'private');
});
test('password login, signed cookie, redirect allowlist and logout',async()=>{
  assert.equal((await visit('/login',post('foo','/'),{})).status,401);
  assert.equal((await visit('/login',post('foo','/','https://other.test'))).status,403);
  const bad=await visit('/login',post('wrong','/'));
  assert.equal(bad.status,401);
  assert.equal(bad.headers.has('set-cookie'),false);
  assert.equal((await visit('/login',post('foo','//example.net'))).headers.get('location'),'/');
  const r=await visit('/login',post('foo','/auto/korea_auto_map'));
  assert.equal(r.status,303);
  assert.equal(r.headers.get('location'),'/auto/korea_auto_map?tab=heatmap');
  const raw=r.headers.get('set-cookie');
  assert.match(raw,/Secure; HttpOnly; SameSite=Lax/);
  const cookie=raw.split(';')[0];
  const ok=await visit('/',{headers:{cookie}});
  assert.match(ok.headers.get('cache-control'),/no-store/);
  assert.equal(await ok.text(),'private');
  for(const invalid of [cookie+'x',cookie.replace(/\d{13}/,'1000000000000')])
    assert.equal((await visit('/api/quotes',{headers:{cookie:invalid}})).status,401);
  assert.equal((await visit('/logout',post('','/'))).headers.get('set-cookie').includes('Max-Age=0'),true);
});

import {toSupabaseRow,stockReturnFieldsFromRefs} from './sync_quotes_to_supabase.mjs';
import {storedRegularCloseDate} from '../functions/lib/session_price_policy.mjs';
import {regularQuotePair} from '../functions/lib/regular_quote_pair.mjs';

test('verified KIS auction remains a regular price even when collected after close',()=>{
  const date='2026-12-28',at=date+'T06:30:00.000Z';
  const quotes={'005930':{last:120,overMarket:true,marketSessionType:'afterMarket'}};
  overlayQuotes(quotes,new Map([['005930',{close:100,base:95,volume:30}]]),false,date);
  const build=()=>toSupabaseRow('005930',quotes['005930'],{},at,false,true,null,90);
  const row=build();
  const refs={recentDd:'20261224',tradingDates:['20261224'],quotes:{'005930':{closes:[90]}}};
  const rf=stockReturnFieldsFromRefs('005930',quotes['005930'],refs,false,null,new Date(date+'T06:50:00Z'));
  assert.equal(rf.chg_1d_pct,5.26);
  const pair={regularSession:row.regular_session,asOf:row.as_of,prevClose:row.prev_close,last:row.last};
  assert.equal(storedRegularCloseDate(pair),'20261228');
  assert.equal(regularQuotePair(pair,'20261228',new Date(at)).prevClose,95);
  assert.equal(row.last,100);
  quotes['005930'].regularQuote.asOf=date+'T06:29:00Z';
  assert.equal(build().regular_session,false);
  quotes['005930'].regularQuote.asOf=at;
  quotes['005930'].krxCloseToday=101;
  assert.equal(build().regular_session,false);
});

test('valuation reprices stored closes without KIS credentials', async t => {
  const oldEnv=process.env, oldArgs=process.argv;
  t.after(()=>{ process.env=oldEnv; process.argv=oldArgs; });
  process.env={SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'test'};
  process.argv=['node','sync_kis_private.mjs','valuation','--from-refs'];
  let written=0;
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    const u=new URL(url);
    assert.equal(u.hostname,'db.invalid');
    if(opts.method==='POST'){
      const rows=JSON.parse(opts.body);
      assert.equal(rows[0].per,10);
      written+=rows.length;
      return Response.json([]);
    }
    if(u.searchParams.has('ticker'))return Response.json([{trade_date:'2020-01-01'}]);
    const offset=Number(u.searchParams.get('offset'));
    if(offset>=2000||u.searchParams.has('select'))return Response.json([]);
    return Response.json(Array.from({length:1000},(_,i)=>({
      ticker:String(offset+i),close:100,eps:10,source:'mdcstat',trade_date:'2020-01-01'
    })));
  });
  await import('./sync_kis_private.mjs');
  assert.equal(written,2000);
});
