import {query} from './lib/portal_api.mjs';
import {reconcile,capChanges} from './lib/portal_reconcile.mjs';
import {stockDay} from './lib/portal_hub.mjs';
import {readSession,planSession} from './lib/history_recovery.mjs';

async function check(){
  const beginBasDt=new Date(Date.now()-30*86400000).toISOString().slice(0,10).replaceAll('-','');
  const calendar=await query('index',{idxNm:'코스피',beginBasDt});
  const dates=[...new Set(calendar.map(r=>String(r.basDt)))].sort().slice(-5);
  if(dates.length!==5)throw Error('Short calendar');
  for(const date of dates){
    const raw=await query('stock',{basDt:date});
    if(process.argv.includes('--repair'))await reconcile(process.env,date,raw);
    const existing=await readSession(process.env,date);
    const {inserts,updates,conflicts}=planSession(date,existing,raw);
    const missing=existing.filter(r=>r.turnover_won==null).length;
    console.log(date,{missingStocks:inserts.length,missingTurnover:missing,fillable:updates.length,conflicts:conflicts.length});
    if(inserts.length||missing||capChanges(existing,stockDay(raw,date)).length)process.exitCode=1;
  }
}
check().catch(()=>{console.error('History coverage check failed');process.exitCode=1;});
