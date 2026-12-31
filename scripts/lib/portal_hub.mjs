import {buildSectorReturnRankings} from '../../functions/lib/sector_trend_core.mjs';
import {buildSectorRs,rsComparisonCodes,ranksWithComparisons,compositeRs,isOrdinaryShareForRs,periodReturn,RS_PERIODS} from '../../functions/lib/krx_rs.mjs';
import {aggregateSectorReturns} from '../../functions/lib/returns_core.mjs';

import {loadListedShareMeta3557} from '../../lib/krx_data_sources.mjs';
import {fileURLToPath} from 'node:url';
import {normalizeKrxCode} from '../../functions/lib/krx_code.mjs';

export const endpoints = {
  stock:'GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3',
  index:'GetMarketIndexInfoService_V3/getStockMarketIndex_V3',
};
export const iso = d=>d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6);
const num = x=>x==null || x==='' ? NaN : Number(String(x).replaceAll(',',''));
const round = x=>Math.round(x*100)/100;
export function stockDay(rows,date) {
  const day = new Map();
  for(const r of rows) {
    if(String(r.basDt)!==date) throw Error('Unexpected stock date');
    if(!['KOSPI','KOSDAQ','KONEX'].includes(r.mrktCtg)) continue;
    const code=normalizeKrxCode(r.srtnCd);
    const [close,high,low,cap,shares,turnover,vs] =
      [r.clpr,r.hipr,r.lopr,r.mrktTotAmt,r.lstgStCnt,r.trPrc,r.vs].map(num);
    if(!code||day.has(code)) throw Error('Invalid stock code');
    if(!(close>0&&shares>0&&cap>0)) continue;
    if(!Number.isSafeInteger(cap)||cap!==close*shares) throw Error('Market cap mismatch');
    day.set(code,{market:r.mrktCtg,volume:num(r.trqu),open:num(r.mkp),close,high,low,cap,shares,turnover,prev:close-vs,name:String(r.itmsNm)});
  }
  return day;
}

export function indexHistory(rows) {
  const days = new Map();
  for(const r of rows){
    const code=({'코스피':'KOSPI','코스닥':'KOSDAQ',KOSPI:'KOSPI',KOSDAQ:'KOSDAQ'})[String(r.idxNm).trim()];
    const d=String(r.basDt);
    if(!code||!/^\d{8}$/.test(d)||!(num(r.clpr)>0)) continue;
    if(!days.has(d)) days.set(d,{});
    days.get(d)[code]=num(r.clpr);
  }
  for(const pair of days.values()) if(!pair.KOSPI||!pair.KOSDAQ) throw Error('Incomplete index pair');
  return [...days.keys()].sort().map(date=>({date,...days.get(date)}));
}

// Only membership and editorial labels come from the local map. Never read its prices.
export function chartSnapshot(hub,indices,days) {
  if(indices.length<201||days.length!==indices.length) throw Error('Insufficient trading history');
  const dates=indices.map(x=>x.date), last=days.at(-1), quotes={}, recentDd=dates.at(-1);
  const members=new Set(Object.values(hub.sectors).flatMap(s=>s.companies.map(c=>c.ticker)));
  const listing = loadListedShareMeta3557(fileURLToPath(new URL('../../data/',import.meta.url)));
  const comparisons = rsComparisonCodes(hub.sectors, listing);
  const rs=RS_PERIODS.map(({days:n})=>['KOSPI','KOSDAQ'].map(index=>({
    code:'__'+index,ret:periodReturn(indices.at(-1)[index],indices.at(-1-n)[index]),
  })));
  const points=[],stocks={};
  const membership=Object.fromEntries(Object.entries(hub.sectors).map(([id,s])=>
    [id,[...new Set(s.companies.map(c=>c.ticker))]]));
  for(const [code,bar] of last) {
    // Chain daily base prices, keeping the latest close as the reference for corporate actions.
    const closes=Array(days.length).fill(null);
    closes[days.length-1]=bar.close;
    for(let j=days.length-1;j>0;j--){
      const r=days[j].get(code);
      if(!r||!days[j-1].has(code)||!(r.prev>0)) break;
      closes[j-1]=closes[j]*(r.prev/r.close);
    }
    const ret=n=>closes.at(-1-n)>0 ? (bar.close/closes.at(-1-n)-1)*100 : null;
    const meta=listing.get(code);
    if(comparisons.has(code)||isOrdinaryShareForRs(code,bar.name,meta && {...meta,SECUGRP_NM:meta.secu})){
      for(const [i,{days:n}] of RS_PERIODS.entries()){
        rs[i].push({code,ret:periodReturn(bar.close,closes.at(-1-n))});
      }
    }
    if(!members.has(code)) continue;
    quotes[code]={closes,shares:bar.shares,numerator:bar.close};
    const box={};
    for(const n of [5,10,20,50]){
      const window=days.slice(-n).map((day,i)=>{
        const r=day.get(code),adjusted=closes.at(i-n);
        if(!(adjusted>0&&r?.low>0&&r.high>=r.low))return null;
        return [r.low*adjusted/r.close,r.high*adjusted/r.close];
      });
      if(window.every(Boolean)){
        box['low'+n+'d']=Math.min(...window.map(r=>r[0]));
        box['high'+n+'d']=Math.max(...window.map(r=>r[1]));
      }
    }
    // Public trading activity is unsigned. Never infer investor net flows from price moves.
    const activity={};
    let total=0;
    for(let n=1;n<=50;n++){
      const amount=days.at(-n).get(code)?.turnover;
      if(!Number.isFinite(amount)||amount<0||ret(n)==null)break;
      total+=amount;
      if([5,10,20,50].includes(n))activity[n]={turnover:total,returnPct:round(ret(n))};
    }
    stocks[code]={activity,name:bar.name,market:bar.market,turnoverWon:bar.turnover,box,cap:bar.cap,closes:closes.map(v=>v==null?null:round(v))};
    const five=days.slice(-5).map(d=>d.get(code));
    if(!five.every(r=>r?.low>0&&r.high>=r.low&&r.turnover>=0)||ret(5)==null) continue;
    const adjusted=(r,i)=>closes.at(i-5)/r.close;
    const hi=Math.max(...five.map((r,i)=>r.high*adjusted(r,i)));
    const lo=Math.min(...five.map((r,i)=>r.low*adjusted(r,i)));
    points.push({code,name:bar.name,cap:bar.cap,range:round((hi-lo)/bar.close*100),
      gain:round(ret(5)),turnover:five.reduce((sum,r)=>sum+r.turnover,0)});
  }
  const ranks=rs.map(items=>ranksWithComparisons(items,comparisons));
  const scores=code=>Object.fromEntries(RS_PERIODS.map(({key},i)=>[key,ranks[i].get(code)]));
  for(const [code,stock] of Object.entries(stocks)){
    const values=scores(code);
    stock.strength={...values,rs:compositeRs(values)};
  }
  for(const p of points)p.rs=stocks[p.code].strength.rs;
  const pools=Object.fromEntries(RS_PERIODS.map(({key},i)=>[key,rs[i].filter(x=>!comparisons.has(x.code))]));
  const caps=Object.fromEntries(RS_PERIODS.filter(p=>p.days<=50).map(({key,days:n})=>
    [key,new Map([...days.at(-1-n)].map(([code,bar])=>[code,bar.cap]))]));
  const marketRs={sectors:buildSectorRs(hub.sectors,pools,caps)};
  for(const index of ['KOSPI','KOSDAQ']){
    const values=scores('__'+index);
    for(const [key,value] of Object.entries({...values,rs:compositeRs(values)})){
      marketRs[index.toLowerCase()+'Rs'+key.slice(2)]=value;
    }
  }
  const refs={tradingDates:dates,recentDd,quotes};
  const data={source:'data.go.kr/15094808+15094807',date:iso(recentDd),marketRs,points,stocks,membership,sessions:dates.map(iso),universe:members.size,
    dates:dates.slice(-201).map(iso),indices:{},modes:{}};
  for(const index of ['KOSPI','KOSDAQ']) data.indices[index]=indices.slice(-201).map(x=>x[index]);
  for(const weight of ['cap','equal']){
    const {daily,weekly,monthly,sectors}=buildSectorReturnRankings(hub,refs,weight);
    const rows=sectors.map(({id,ko})=>{
      const stocks=[...new Set(hub.sectors[id].companies.map(c=>c.ticker))].map(c=>quotes[c]).filter(Boolean);
      const v=aggregateSectorReturns(stocks,weight);
      // Fixed latest share counts for cap mode. Equal mode averages individual relative prices.
      const lines={};
      for(const n of [5,20,50,120,200]){
        const valid=stocks.filter(q=>q.closes.at(-1-n)>0);
        const factors=valid.map(q=>weight==='cap'?q.shares:1/q.closes.at(-1-n));
        const sum=i=>valid.reduce((s,q,j)=>s+q.closes.at(i)*factors[j],0);
        const base=sum(-1-n);
        lines[n]=base?Array.from({length:n+1},(_,i)=>round(100*sum(i-n-1)/base)):[];
      }
      const cap=stocks.reduce((sum,q)=>sum+q.numerator*q.shares,0);
      return {id,name:ko,count:stocks.length,cap,lines,returns:[v.chg1dPct,v.ret5dPct,v.ret20dPct,v.ret50dPct,v.ret120dPct,v.ret200dPct]};
    });
    data.modes[weight]={rows,daily,weekly,monthly};
  }
  return data;
}
