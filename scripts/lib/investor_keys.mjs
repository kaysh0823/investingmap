import {legacyAliases} from './legacy_aliases.mjs';

// Reject ambiguous deliveries before any batch is sent to Supabase.
export function investorRows(rows,field){
  const byKey=new Map();
  for(const row of rows){
    if(typeof row.ticker!=='string'||!/^[0-9A-Z]{6}$/.test(row.ticker))
      throw Error('Invalid investor ticker');
    const key=[row.trade_date,row.ticker,row.invst_tp_cd].join('/');
    const previous=byKey.get(key);
    if(previous&&previous[field]!==row[field])throw Error('Conflicting investor observations');
    byKey.set(key,row);
  }
  return [...byKey.values()];
}

export async function checkInvestorKeys(db,day,bars){
  const aliases=[...legacyAliases(bars).keys()];
  if(!aliases.length)return;
  for(const table of ['stock_foreign_ratio','stock_investor_net']){
    const keys=await db.read(table+'?trade_date=eq.'+day+'&ticker=in.('+aliases.join(',')+')&select=ticker&order=ticker');
    if(keys.length)throw Error('Unexpected legacy investor ticker');
  }
  console.log('Verified investor ticker keys',day);
}
