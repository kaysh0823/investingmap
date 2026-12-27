import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planSession,repairSession} from './lib/history_recovery.mjs';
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
