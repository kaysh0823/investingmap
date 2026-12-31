// Reproduce the obsolete transformation only when diagnosing existing keys.
export function legacyAliases(bars){
  const aliases=new Map();
  for(const [code,bar] of bars){
    if(!/[A-Z]/.test(code))continue;
    const digits=code.replace(/\D/g,'');
    if(!digits)continue;
    const legacy=digits.padStart(6,'0');
    if(bars.has(legacy))continue;
    if(!aliases.has(legacy))aliases.set(legacy,[]);
    aliases.get(legacy).push({code,bar});
  }
  return aliases;
}

export function verifiedAliases(rows,bars){
  const byCode=new Map(rows.map(r=>[r.ticker,r]));
  const verified=[];
  for(const [legacy,choices] of legacyAliases(bars)){
    const old=byCode.get(legacy);
    if(!old||old.source!=null||!(old.close>0))continue;
    // Old intraday totals may differ. Require unique OHL and share count,
    // and the entire official bar already present at the canonical key.
    const matches=choices.filter(({bar:b})=>old.open===b.open&&old.high===b.high&&old.low===b.low&&
      old.close*b.shares===old.mcap_won&&old.volume!=null&&old.volume<=b.volume);
    if(matches.length!==1)continue;
    const {code,bar:b}=matches[0],r=byCode.get(code);
    if(!r||r.trade_date!==old.trade_date||r.close!==b.close||r.open!==b.open||r.high!==b.high||
      r.low!==b.low||r.volume!==b.volume||r.turnover_won!==b.turnover||r.mcap_won!==b.cap)continue;
    verified.push({old,canonical:r});
  }
  return verified;
}
