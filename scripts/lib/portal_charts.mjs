import {buildPerfCalendarSampleDates} from '../../functions/lib/sector_perf_calendar.mjs';
import {isOrdinaryShareForRs} from '../../functions/lib/krx_rs.mjs';
import {volatilityQuote} from '../../lib/volatility_quote.mjs';
import {iso} from './portal_hub.mjs';

const round=v=>Math.round(v*1e5)/1e5;
export function calendarYear(year,indices,days,codes){
  const dates=indices.map(i=>iso(i.date));
  const sample=buildPerfCalendarSampleDates(dates,year+'-01-01',year+'-12-31');
  if(!sample.length||sample[0]>=year+'-01-01'||sample.length<2)throw Error('Missing calendar base');
  const start=dates.indexOf(sample[0]),end=dates.indexOf(sample.at(-1));
  const rows={};
  // Reinvest daily base-price changes before sampling, including corporate actions.
  for(const code of [...codes,'KOSPI','KOSDAQ']){
    const index=code==='KOSPI'||code==='KOSDAQ';
    let base=null,value=100,previous=null;
    const values=[];
    for(let i=start,j=1;i<=end;i++){
      const bar=index?{close:indices[i][code],prev:indices[i-1]?.[code]}:days[i].get(code);
      if(bar?.close>0){
        if(!base)base=dates[i];
        else if(bar.prev>0&&previous)value*=bar.close/bar.prev;
        else break;
        previous=bar.close;
      }else previous=null;
      if(dates[i]===sample[j]){
        values.push(previous?Math.round(value*10000)/10000:null);
        j++;
      }
    }
    if(values.some(Number.isFinite))rows[code]={base,values};
  }
  return {dates:sample.slice(1),rows};
}

export function publicCharts(data,indices,days,history){
  const year=Number(data.date.slice(0,4)),calendar={},candles={},quotes={};
  const codes=Object.keys(data.stocks);
  for(let y=year;y>year-5;y--){
    calendar[y]=indices[0].date<y+'0101'?calendarYear(y,indices,days,codes):history[y];
    if(!calendar[y]?.rows?.KOSPI||!calendar[y]?.rows?.KOSDAQ)throw Error('Incomplete calendar year');
  }
  for(const [code,last] of days.at(-1)){
    const stock=data.stocks[code];
    if(!stock&&!isOrdinaryShareForRs(code,last.name))continue;
    let close=last.close;
    const bars=[];
    for(let n=1;n<=24;n++){
      const r=days.at(-n).get(code);
      if(!r||!(close>0))break;
      const scale=close/r.close;
      const price=v=>v>0?round(v*scale):null;
      bars.unshift({t:iso(indices.at(-n).date),o:price(r.open),h:price(r.high),l:price(r.low),c:round(close)});
      close=r.prev*scale;
    }
    if(stock)candles[code]=bars.slice(-21);
    if(!isOrdinaryShareForRs(code,last.name))continue;
    const quote=volatilityQuote({mcap:last.cap,market:last.market,
      highs:bars.map(b=>b.h),lows:bars.map(b=>b.l),closes:bars.map(b=>b.c)});
    if(quote)quotes[code]=quote;
  }
  const shares=Object.fromEntries(codes.map(code=>{
    const stock=data.stocks[code], close=stock.closes?.at(-1);
    return [code,close>0 && stock.cap>0 ? stock.cap/close : null];
  }));
  return {source:data.source,date:data.date,calendar,candles,quotes,shares};
}
