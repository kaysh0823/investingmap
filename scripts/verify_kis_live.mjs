// Read-only production check. No market values or credentials in public Actions output.
import {client,database,flowRows} from './lib/kis_market.mjs';
import {kstYmd} from '../functions/lib/krx_session.mjs';
import assert from 'node:assert/strict';
const api=client(process.env),db=database(process.env);
const anchor=(await db.read('market_index_daily?index_code=eq.KOSPI&select=trade_date&order=trade_date.desc'))[0].trade_date;
const indices=await api.indices(anchor);
const saved=await db.read('market_index_daily?trade_date=eq.'+anchor+'&order=index_code');
assert.equal(saved.length,2);
for(const x of saved)assert.equal(indices[x.index_code].close,x.close);
const codes=['005930','086220','116100','447690'];
assert.equal((await api.quotes(codes,kstYmd())).size,codes.length);
assert.ok(Number((await api.detail(codes[0])).lstn_stcn)>0);
const prices=await db.read('stock_price_history?ticker=eq.005930&trade_date=eq.'+anchor+'&select=close,volume,turnover_won');
// A dated KIS close can equal the after-hours print. Only totals are comparable.
const daily=await api.daily('005930',anchor);
assert.equal(daily.volume,prices[0].volume);
assert.equal(daily.turnover_won,prices[0].turnover_won);
if(daily.close!==prices[0].close)console.log('Late close differs; preserved regular auction');
const flows=flowRows(await api.flow(codes[0],anchor),codes[0],anchor);
assert.equal(flows.length,5);
console.log('KIS read-only checks passed');
