import {query} from './lib/portal_api.mjs';
import {reconcile,capChanges,tradingChanges,syncTurnoverRanks} from './lib/portal_reconcile.mjs';
import {iso,stockDay} from './lib/portal_hub.mjs';
import {verifiedAliases} from './lib/legacy_aliases.mjs';
import {checkInvestorKeys} from './lib/investor_keys.mjs';
import {database} from './lib/kis_market.mjs';
import {readSession,planSession} from './lib/history_recovery.mjs';

let stage='index';
async function check(){
  const beginBasDt=new Date(Date.now()-30*86400000).toISOString().slice(0,10).replaceAll('-','');
  const calendar=await query('index',{idxNm:'코스피',beginBasDt});
  const sessions=[...new Set(calendar.map(r=>String(r.basDt)))].sort().slice(-9);
  const dates=sessions.slice(-5);
  if(sessions.length!==9)throw Error('Short calendar');
  for(const date of dates){
    stage='stocks '+date;
    const raw=await query('stock',{basDt:date});
    stage='reconcile '+date;
    if(process.argv.includes('--repair'))await reconcile(process.env,date,raw);
    const existing=await readSession(process.env,date);
    const {inserts,updates,conflicts,extras}=planSession(date,existing,raw);
    const missing=existing.filter(r=>r.turnover_won==null).length;
    const bars=stockDay(raw,date);
    const duplicateCodes=verifiedAliases(existing,bars).length;
    stage='investor keys '+date;
    await checkInvestorKeys(database(process.env),iso(date),bars);
    const totals=[...tradingChanges(existing,bars).values()];
    console.log(date,{missingStocks:inserts.length,unmatched:extras.length,duplicateCodes,missingTurnover:missing,
      volumeDiff:totals.filter(r=>'volume' in r).length,turnoverDiff:totals.filter(r=>'turnover_won' in r).length,
      fillable:updates.length,conflicts:conflicts.length});
    if(extras.length||inserts.length||missing||conflicts.length||capChanges(existing,bars).length||totals.length)process.exitCode=1;
  }
  stage='turnover ranks';
  if(!process.exitCode&&process.argv.includes('--repair'))await syncTurnoverRanks(process.env,sessions.map(iso));
}
check().catch(e=>{
  const code=String(e.cause?.code||'');
  const reason=['Unexpected legacy numeric ticker','Unexpected legacy investor ticker'].includes(e.message)?e.message:code;
  console.error('History coverage check failed',stage,/^[A-Za-z_0-9 ]{2,40}$/.test(reason)?reason:'');
  process.exitCode=1;
});
