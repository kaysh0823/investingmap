import { tokenProvider } from './kis_token.mjs';
import {investorRows} from './investor_keys.mjs';
import { KIS_BASE_URL } from '../../functions/lib/kis_credit_balance.mjs';
import { setTimeout as wait } from 'node:timers/promises';
import { kstYmd } from '../../functions/lib/krx_session.mjs';

export const number = raw => raw == null || String(raw).trim()==='' || !Number.isFinite(Number(raw)) ? null : Number(raw);
export const topics = {
  '3000':'ivtr_ntby_tr_pbmn','3100':'pe_fund_ntby_tr_pbmn','6000':'fund_ntby_tr_pbmn',
  '7050':'orgn_ntby_tr_pbmn','9000':'frgn_reg_ntby_pbmn',
};
export function flowRows(row, ticker, trade_date) {
  if (row?.stck_bsop_date!==trade_date.replaceAll('-','')) throw Error('Wrong KIS flow date');
  return Object.entries(topics).map(([invst_tp_cd,key])=>{
    const value=number(row[key]);
    if(value==null) throw Error('Missing KIS flow field '+key);
    return {ticker,trade_date,invst_tp_cd,net_val:value*1000000};
  });
}
export function parseQuote(q) {
  const positive=x=>number(x)>0?Number(x):null;
  const bar={open:positive(q.inter2_oprc),high:positive(q.inter2_hgpr),low:positive(q.inter2_lwpr),
    close:positive(q.inter2_prpr),volume:number(q.acml_vol),turnover_won:number(q.acml_tr_pbmn),
    base:positive(q.inter2_sdpr) || positive(q.inter2_prdy_clpr)};
  if(!bar.close || !(bar.volume>=0) || bar.volume===null || bar.turnover_won===null || bar.turnover_won<0 ||
    (bar.volume>0 && !(bar.low>0 && bar.low<=Math.min(bar.open,bar.close) && bar.high>=Math.max(bar.open,bar.close)))) return null;
  return bar;
}
export function combine(early,late) {
  if(!early?.close || late?.volume==null || late?.turnover_won==null ||
    late.volume<early.volume || late.turnover_won<early.turnover_won) throw Error('Invalid KIS closing pair');
  return {...early,volume:late.volume,turnover_won:late.turnover_won};
}
export function client(env) {
  const auth=tokenProvider(env);

  async function request(path,tr_id,params) {
    let token=await auth();
    for(let i=0;i<5;i++){
      await auth.pace();
      try {
        const response=await fetch(KIS_BASE_URL+'/uapi/domestic-stock/v1/quotations/'+path+'?'+new URLSearchParams(params),{
          signal:AbortSignal.timeout(15000),redirect:'error',
          headers:{authorization:'Bearer '+token,appkey:env.KIS_APP_KEY,appsecret:env.KIS_APP_SECRET,custtype:'P',tr_id}});
        const json=await response.json();
        if(response.ok && json.rt_cd==='0')return json;
        if(json.msg_cd==='EGW00201'||response.status===429)await auth.cooldown();
        if(json.msg_cd==='EGW00123' && i===0){token=await auth(token);continue;}
        if(json.msg_cd!=='EGW00201' && response.status!==429 && response.status<500)
          throw Error('KIS rejected '+tr_id+' '+json.msg_cd);
      }catch(e){
        if(e.message.startsWith('KIS rejected'))throw e;
        const cause=e.cause?.code ?? e.name;
        const reason=['TimeoutError','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','ECONNRESET',
          'EAI_AGAIN','ENOTFOUND','ECONNREFUSED','SyntaxError'].includes(cause)?cause:'transport';
        console.warn('KIS transport attempt '+(i+1)+' '+reason);
        if(i===4){
          if(process.env.GITHUB_OUTPUT){
            const {appendFileSync}=await import('node:fs');
            appendFileSync(process.env.GITHUB_OUTPUT,'kis_transport_failed=true\n');
          }
          throw e;
        }
      }
      await wait(800*2**i+Math.random()*250);
    }
    throw Error('KIS retry limit '+tr_id);
  }
  return {
    async quotes(tickers,date){
      const map=new Map();
      for(let i=0;i<tickers.length;i+=30){
        const group=tickers.slice(i,i+30),params={};
        group.forEach((t,j)=>{params['FID_INPUT_ISCD_'+(j+1)]=t;params['FID_COND_MRKT_DIV_CODE_'+(j+1)]='J'});
        const rows=(await request('intstock-multprice','FHKST11300006',params)).output;
        if(kstYmd()!==date.replaceAll('-',''))throw Error('Undated KIS response outside session date');
        for(const q of rows){
          const code=q.inter_shrn_iscd, bar=parseQuote(q);
          if(!group.includes(code)||map.has(code))throw Error('KIS batch membership mismatch');
          if(bar)map.set(code,bar);
        }
      }
      return map;
    },
    async daily(ticker,date){
      const day=date.replaceAll('-','');
      const j=await request('inquire-daily-itemchartprice','FHKST03010100',{
        FID_COND_MRKT_DIV_CODE:'J',FID_INPUT_ISCD:ticker,FID_INPUT_DATE_1:day,
        FID_INPUT_DATE_2:day,FID_PERIOD_DIV_CODE:'D',FID_ORG_ADJ_PRC:'1'});
      const row=j.output2.find(x=>x.stck_bsop_date===day);
      if(!row)return null;
      return parseQuote({...row,inter2_prpr:row.stck_clpr,inter2_oprc:row.stck_oprc,
        inter2_hgpr:row.stck_hgpr,inter2_lwpr:row.stck_lwpr});
    },
    async detail(ticker){
      const q=(await request('inquire-price','FHKST01010100',{FID_COND_MRKT_DIV_CODE:'J',FID_INPUT_ISCD:ticker})).output;
      return q?.stck_shrn_iscd===ticker ? q : null;
    },
    async flow(ticker,date){
      const day=date.replaceAll('-','');
      const j=await request('investor-trade-by-stock-daily','FHPTJ04160001',{
        FID_COND_MRKT_DIV_CODE:'J',FID_INPUT_ISCD:ticker,FID_INPUT_DATE_1:day,FID_ORG_ADJ_PRC:'',FID_ETC_CLS_CODE:''});
      return j.output2.find(x=>x.stck_bsop_date===day);
    },
    async indices(date){
      const day=date.replaceAll('-',''), result={};
      for(const [name,code] of [['KOSPI','0001'],['KOSDAQ','1001']]){
        const j=await request('inquire-daily-indexchartprice','FHKUP03500100',{
          FID_COND_MRKT_DIV_CODE:'U',FID_INPUT_ISCD:code,FID_INPUT_DATE_1:day,FID_INPUT_DATE_2:day,FID_PERIOD_DIV_CODE:'D'});
        const close=number(j.output2.find(x=>x.stck_bsop_date===day)?.bstp_nmix_prpr);
        if(!close)throw Error('Missing KIS index date');
        result[name]={date,close};
      }
      return result;
    },
  };
}
export function database(env) {
  const base=env.SUPABASE_URL.replace(/\/$/,'')+'/rest/v1/',key=env.SUPABASE_SERVICE_ROLE_KEY;
  const headers={apikey:key,Authorization:'Bearer '+key};
  return {
    async read(query){
      const rows=[];
      for(let offset=0;;offset+=1000){
        const r=await fetch(base+query+'&offset='+offset+'&limit=1000',{headers,signal:AbortSignal.timeout(30000)});
        if(!r.ok)throw Error('DB read '+r.status);
        const page=await r.json(); rows.push(...page); if(page.length<1000)return rows;
      }
    },
    async put(table,rows,ignore=false){
      if(table==='stock_foreign_ratio')rows=investorRows(rows,'hold_ratio');
      if(table==='stock_investor_net')rows=investorRows(rows,'net_val');
      for(let i=0;i<rows.length;i+=400){
        const r=await fetch(base+table,{method:'POST',headers:{...headers,'Content-Type':'application/json',
          Prefer:'resolution='+(ignore?'ignore':'merge')+'-duplicates'},body:JSON.stringify(rows.slice(i,i+400))});
        if(!r.ok)throw Error('DB write '+table+' '+r.status);
      }
    },
  };
}
