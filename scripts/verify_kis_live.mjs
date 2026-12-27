// Read-only production check. No market values or credentials in public Actions output.
import {client,database,flowRows} from './lib/kis_market.mjs';
import {kstYmd} from '../functions/lib/krx_session.mjs';
import assert from 'node:assert/strict';
let stage='history anchor';
process.on('uncaughtException',err=>{
  const code=String(err.cause?.code || err.code || err.name);
  const detail=/^[A-Za-z0-9_]+$/.test(code) ? code : 'error';
  const status=/^(?:KIS token failed \(\d+\)|KIS rejected [A-Z0-9]+ [A-Z0-9]+|DB read \d+)/.exec(err.message)?.[0]||'';
  console.error('Verification failed:',stage,detail,status);
  process.exit(1);
});
const api=client(process.env),db=database(process.env);
const anchor=(await db.read('market_index_daily?index_code=eq.KOSPI&select=trade_date&order=trade_date.desc'))[0].trade_date;
stage='KIS index read';
const indices=await api.indices(anchor);
stage='database index comparison';
const saved=await db.read('market_index_daily?trade_date=eq.'+anchor+'&order=index_code');
assert.equal(saved.length,2);
for(const x of saved)assert.equal(indices[x.index_code].close,x.close);
stage='batch coverage';
const codes=['005930','086220','116100','447690'];
assert.equal((await api.quotes(codes,kstYmd())).size,codes.length);
stage='listed shares';
assert.ok(Number((await api.detail(codes[0])).lstn_stcn)>0);
stage='dated totals';
const prices=await db.read('stock_price_history?ticker=eq.005930&trade_date=eq.'+anchor+'&select=close,volume,turnover_won');
// A dated KIS close can equal the after-hours print. Only totals are comparable.
const daily=await api.daily('005930',anchor);
assert.equal(daily.volume,prices[0].volume);
assert.equal(daily.turnover_won,prices[0].turnover_won);
if(daily.close!==prices[0].close)console.log('Late close differs; preserved regular auction');
stage='investor groups';
const flows=flowRows(await api.flow(codes[0],anchor),codes[0],anchor);
assert.equal(flows.length,5);
console.log('KIS read-only checks passed');
