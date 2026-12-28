import fs from 'node:fs';
import {gunzipSync,gzipSync} from 'node:zlib';
import {iso} from './portal_hub.mjs';

export function readPriceSeed(){
  return JSON.parse(gunzipSync(fs.readFileSync(new URL('../portal_prices.json.gz',import.meta.url))));
}

// Each row is date, open, high, low, close, volume and exchange reference close.
// Work backwards using the same adjustment basis as the public return series.
export function adjustedBars(rows){
  let factor=1;
  const bars=[];
  for(let i=rows.length-1;i>=0;i--){
    const [t,o,h,l,c,v,prev]=rows[i];
    if(!(c>0))break;
    const price=n=>n>0?Math.round(n*factor*100)/100:null;
    bars.push({t,o:price(o),h:price(h),l:price(l),c:price(c),v});
    if(i&&prev>0)factor*=prev/rows[i-1][4];
  }
  return bars.reverse();
}

export function range52(bars,date){
  const start=new Date(date);
  start.setUTCDate(start.getUTCDate()-364);
  const cutoff=start.toISOString().slice(0,10);
  const sample=bars.filter(b=>b.t>cutoff&&b.t<=date&&b.h>0&&b.l>0);
  if(!sample.length)return null;
  return [Math.max(...sample.map(b=>b.h)),Math.min(...sample.map(b=>b.l))];
}

export function extendPrices(seed,data,indices,days,prior){
  const old=prior?.priceTail?JSON.parse(gunzipSync(Buffer.from(prior.priceTail,'base64'))):{};
  const tail={};
  const begin=indices.findIndex(x=>iso(x.date)>seed.date);
  const first=begin<0?indices.length:Math.max(begin,indices.length-51);
  if(begin>=0&&first>begin&&(!prior?.priceTail||prior.date<iso(indices[first-1].date)))throw Error('Public prices need a newer seed');
  for(const [code,stock] of Object.entries(data.stocks)){
    const extra=(old[code]||[]).filter(r=>r[0]>seed.date&&r[0]<iso(indices[first]?.date||'99991231'));
    for(let i=first;i<indices.length;i++){
      const r=days[i].get(code);
      if(r)extra.push([iso(indices[i].date),r.open,r.high,r.low,r.close,r.volume,r.prev]);
    }
    if(extra.length)tail[code]=extra.slice(-1500);
    const bars=adjustedBars([...(seed.rows[code]||[]).slice(-275),...extra].slice(-275));
    stock.range52=range52(bars,data.date);
  }
  return gzipSync(JSON.stringify(tail)).toString('base64');
}

// ECB reference rates are quoted per EUR. Cross both legs on the same date.
export async function publicFx(previous){
  try{
    const res=await fetch('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml',{redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!res.ok)throw Error();
    const xml=await res.text();
    const date=xml.match(/time=['"]([0-9-]+)['"]/)?.[1];
    const usd=Number(xml.match(/currency=['"]USD['"]\s+rate=['"]([\d.]+)/)?.[1]);
    const krw=Number(xml.match(/currency=['"]KRW['"]\s+rate=['"]([\d.]+)/)?.[1]);
    if(date&&usd>0&&krw>0)return {date,rate:krw/usd,source:'ECB'};
  }catch{}
  return previous?.source==='ECB'?previous:null;
}
