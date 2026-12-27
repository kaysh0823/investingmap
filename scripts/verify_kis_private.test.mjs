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
test('site, data and API deny anonymous access even with missing secret',async()=>{
  crypto.subtle.timingSafeEqual ??= timingSafeEqual;
  for(const path of ['/','/data/hub_return_refs.json','/api/quotes','/js/app.js']){
    for(const env of [{},{SITE_PASSWORD:'foo'}]){
      const r=await onRequest({env,request:new Request('https://example.org'+path)});
      assert.equal(r.status,401);
    }
  }
  const request=new Request('https://example.org/',{headers:{authorization:'Basic '+btoa('owner:foo')}});
  const r=await onRequest({request,env:{SITE_PASSWORD:'foo'},next:req=>{
    assert.equal(req.headers.has('authorization'),false);
    return new Response('ok');
  }});
  assert.equal(r.status,200);
  assert.match(r.headers.get('Cache-Control'),/no-store/);
});
