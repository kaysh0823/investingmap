import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeKrxCode} from '../functions/lib/krx_code.mjs';
import {normalizeTicker} from '../functions/lib/hub_dashboard_core.mjs';
import {legacyAliases,verifiedAliases} from './lib/legacy_aliases.mjs';
import {saveSession} from './lib/kis_session.mjs';
import {investorRows,checkInvestorKeys,pendingFlows} from './lib/investor_keys.mjs';
test('resume flow imports per ticker and investor type, including zero amounts',()=>{
  const bars=['33626K','33626L','033626'].map((ticker,i)=>({ticker,volume:i===2?0:1}));
  const saved=['3000','9000'].map(invst_tp_cd=>({ticker:'33626K',invst_tp_cd,net_val:0}));
  saved.push({ticker:'33626L',invst_tp_cd:'3000',net_val:1});
  assert.deepEqual(pendingFlows(bars,saved,['3000','9000']),[bars[1]]);
  saved.push({ticker:'33626L',invst_tp_cd:'9000',net_val:0});
  assert.deepEqual(pendingFlows(bars,saved,['3000','9000']),[]);
});
import {dedupeInvestorNetByTicker} from './lib/investor_net_supabase.mjs';
import {dedupeForeignRatioByTicker} from './lib/foreign_ratio_supabase.mjs';
test('KRX imports reject conflicting observations instead of overwriting the first value',()=>{
  for(const [dedupe,field] of [[dedupeInvestorNetByTicker,'net_val'],[dedupeForeignRatioByTicker,'hold_ratio']]){
    const row={trade_date:'2026-09-14',ticker:'000680',[field]:0};
    assert.equal(dedupe([row,{...row,ticker:'00680K'}]).length,2);
    assert.throws(()=>dedupe([row,{...row,[field]:1}]),/Conflicting investor/);
  }
});
test('investor keys keep letters, dates and types and reject conflicting duplicates',()=>{
  const row={trade_date:'2026-09-15',ticker:'33626K',invst_tp_cd:'9000',net_val:0};
  assert.equal(investorRows([row,row,{...row,ticker:'33626L'},{...row,invst_tp_cd:'3000'},
    {...row,trade_date:'2026-09-14'}],'net_val').length,4);
  assert.throws(()=>investorRows([row,{...row,net_val:10}],'net_val'),/Conflicting/);
  assert.throws(()=>investorRows([{...row,ticker:'33626'}],'net_val'),/Invalid/);
  assert.throws(()=>investorRows([{...row,hold_ratio:0},{...row,hold_ratio:1}],'hold_ratio'),/Conflicting/);
});
test('daily investor audit distinguishes numeric listings from phantom codes',async()=>{
  const bars=new Map([['33626K',{}],['33626L',{}],['0015G0',{}],['000150',{}]]);
  for(const table of ['stock_foreign_ratio','stock_investor_net']){
    const db={read:async q=>{
      assert.match(q,/in\.\(033626\)/);
      return q.startsWith(table)?[{ticker:'033626'}]:[];
    }};
    await assert.rejects(checkInvestorKeys(db,'2026-09-15',bars),/legacy investor/);
  }
});
test('KRX, hub and KIS preserve distinct stock identifiers',async()=>{
  for(const normalize of [normalizeKrxCode,normalizeTicker]){
    assert.equal(normalize('00088K'),'00088K');
    assert.equal(normalize('A0001a0'),'0001A0');
    assert.equal(normalize('A00010'),'A00010');
    assert.equal(normalize('150'),'000150');
    assert.equal(normalize('0015G0'),'0015G0');
    for(const malformed of ['0001-A0','0123456','001G0','0015G0X'])assert.equal(normalize(malformed),null);
  }
  await assert.rejects(saveSession({},new Map([['001G0',{}]]),'2026-09-16'),/Invalid KIS history ticker/);
});
test('legacy aliases need an exact surviving official bar and a unique share count and OHL',()=>{
  const bar={open:11,high:12,low:10,close:12,shares:100,cap:1200,volume:50,turnover:550};
  const real={ticker:'0011A0',trade_date:'2026-09-16',...bar,mcap_won:1200,turnover_won:550};
  const old={...real,ticker:'000110',close:11,mcap_won:1100,volume:45};
  const bars=new Map([[real.ticker,bar],['0011T0',{...bar,shares:120}]]);
  assert.equal(verifiedAliases([real,old],bars).length,1);
  assert.equal(verifiedAliases([old],bars).length,0);
  assert.equal(verifiedAliases([{...real,volume:49},old],bars).length,0);
  bars.set('0011T0',bar);
  assert.equal(verifiedAliases([real,old],bars).length,0);
  bars.set(old.ticker,bar);
  assert.equal(legacyAliases(bars).size,0);
});
import {planSession,repairSession} from './lib/history_recovery.mjs';
import {capChanges,tradingChanges,turnoverRanks} from './lib/portal_reconcile.mjs';
test('rebuild only the original turnover rank universe using the five trading days',()=>{
  const days=['01','02','03','04','07'].map(d=>'2026-09-'+d);
  const history=days.flatMap(trade_date=>['000001','000002','000003'].map((ticker,i)=>({ticker,trade_date,turnover_won:i+1})));
  const old=['000001','000002'].map((ticker,i)=>({ticker,trade_date:days.at(-1),metric:'turnover5d',rank:i+1,value:9-i}));
  const fixed=turnoverRanks(old,history,days);
  assert.deepEqual(fixed.map(r=>[r.ticker,r.value,r.rank]),[['000002',10,1],['000001',5,2]]);
  assert.deepEqual(turnoverRanks(fixed,history,days),[]);
  assert.throws(()=>turnoverRanks(old,[],days),/Incomplete/);
});
test('replace partial session volume and rounded turnover only on the same close',()=>{
  const row={ticker:'0271H0',close:1000,volume:950,turnover_won:1000000};
  const bars=new Map([[row.ticker,{close:1000,volume:1001,turnover:1001000}]]);
  const fields=tradingChanges([row],bars).get(row.ticker);
  assert.deepEqual(fields,{volume:1001,turnover_won:1001000});
  assert.equal(tradingChanges([{...row,...fields},{...row,close:995}],bars).size,0);
  assert.deepEqual(tradingChanges([{...row,volume:1001}],bars).get(row.ticker),{turnover_won:1001000});
  bars.get(row.ticker).turnover=0;
  assert.throws(()=>tradingChanges([row],bars),/Invalid trading totals/);
  bars.get(row.ticker).volume=0;
  assert.deepEqual(tradingChanges([row],bars).get(row.ticker),{volume:0,turnover_won:0});
});
test('only correct verified same-close caps and ignore unrelated symbols',()=>{
  const bars=new Map([['0271H0',{close:10,shares:50,cap:500}]]);
  const row={ticker:'0271H0',close:10,mcap_won:400};
  assert.deepEqual(capChanges([row],bars),[{ticker:'0271H0',close:10,old:400,cap:500}]);
  assert.deepEqual(capChanges([{...row,close:9},{...row,mcap_won:500},{...row,ticker:'000000'}],bars),[]);
  bars.get(row.ticker).shares=49;
  assert.throws(()=>capChanges([row],bars),/Invalid market cap/);
});
const d='20260630';
const raw=Array.from({length:2000},(_,i)=>({
  basDt:d,srtnCd:['005930','00001A'][i]||String(i).padStart(6,'0'),
  mrktCtg:i===2?'KONEX':'KOSPI',clpr:'10',hipr:'10',lopr:'10',mkp:'10',
  lstgStCnt:'50',mrktTotAmt:'500',trqu:'2',trPrc:'20',vs:'0',
}));
const old={trade_date:'2026-06-30',ticker:'005930',close:10,turnover_won:null};
test('one benchmark cannot mask missing alphanumeric or KONEX stocks',()=>{
  const plan=planSession(d,[old],raw);
  assert.equal(plan.inserts.length,1999);
  assert.equal(plan.reasons.alpha,1);
  assert.equal(plan.reasons.KONEX,1);
  assert.deepEqual(plan.updates,[{...old,turnover_won:20}]);
  for(const change of [{close:11},{turnover_won:0},{turnover_won:22}]){
    assert.equal(planSession(d,[{...old,...change}],raw).updates.length,0);
  }
  assert.throws(()=>planSession(d,[old],raw.slice(1)),/Incomplete/);
});
test('changed rows block recovery before writing',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json([{...old,turnover_won:21}]));
  await assert.rejects(repairSession({SUPABASE_URL:'https://example.invalid'},d,raw,[old]),/changed since backup/);
  assert.equal(mock.mock.callCount(),1);
});
