import {query as portal} from './lib/portal_api.mjs';
import {planSession} from './lib/history_recovery.mjs';
import {database} from './lib/kis_market.mjs';
const env=process.env,db=database(env),url='https://www.investingmap.kr/kis-report';
const headers={'X-Site-Check':env.SITE_CHECK_TOKEN};
const now=Date.now(),start=Date.parse('2026-12-28T18:27:12+09:00'),end=start+86400000;
const checks=[];
let failed=false;
function check(message,ok=true){
  checks.push((ok?'':'확인 필요 · ')+message);
  if(!ok)failed=true;
}
async function query(path,opts={}){
  const r=await fetch(path,{...opts,redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('Monitor backend unavailable');
  return r.json();
}
async function run(){
  if(now>end+6*3600000)return;
  const r=await query(url,{headers});
  if(r.start!==start||r.end!==end)throw Error('Window mismatch');
  check('구버전 종료 후 제한 응답 '+r.settled.limited+'건 · 초당 최대 '+r.settled.peak+'건',!r.settled.limited&&r.settled.peak<=15);
  check('토큰 저장소 갱신 '+(r.version-1)+'회 · 발급 요청 '+r.total.tokens+'회 · 성공 응답 '+r.total.issued+'회',r.total.issued===r.total.tokens);
  check('호출 제한 응답 '+r.total.limited+'건 · 초당 최대 '+r.total.peak+'건',!r.total.limited&&r.total.peak<=15);
  check('오류 응답 및 통신 실패 '+r.total.errors+'건 (재시도 전 포함)',!r.total.errors);
  if(!r.sources[1].requests)check('tradingKRX 전송 기록 없음 · PC 미실행 또는 미전송 여부는 로컬 확인 필요');
  if(now>=start){
    try{
      const runs=[];
      for(let page=1;page<=6;page++){
        const response=await query('https://api.github.com/repos/'+env.GITHUB_REPOSITORY+'/actions/runs?per_page=100&page='+page+'&created=%3E%3D2026-12-28T09:27:12Z',{headers:{Authorization:'Bearer '+env.GH_TOKEN}});
        runs.push(...response.workflow_runs);
        if(response.workflow_runs.length<100)break;
      }
      const jobs=runs.filter(x=>/\/(sync-quotes|sync-foreign-ratio|sync-investor-net|verify-private|public-hub)\.yml$/.test(x.path)&&Date.parse(x.created_at)<end);
      const incomplete=jobs.filter(x=>x.status!=='completed').length;
      const bad=jobs.filter(x=>['failure','timed_out','action_required','cancelled'].includes(x.conclusion));
      check('수집·검증 실행 '+jobs.length+'회 · 실패/취소 '+bad.length+'회 · 진행 중 '+incomplete+'회',!bad.length);
      const absent=jobs.filter(x=>x.conclusion==='success'&&!x.path.includes('public-hub')&&!r.runs.includes(String(x.id)));
      check('요청 기록 없는 완료 작업 '+absent.length+'회 (중복 수집 생략 포함)',!absent.length);
      const slots=jobs.filter(x=>x.path.includes('sync-quotes')&&x.conclusion==='success').map(x=>Date.parse(x.created_at));
      for(const day of [28,29]){
        const t0=Math.max(start,Date.UTC(2026,11,day)),t1=Math.min(now,end,Date.UTC(2026,11,day,6,30));
        if(t1<=t0)continue;
        const times=[t0,...slots.filter(t=>t>=t0&&t<t1).sort((a,b)=>a-b),t1];
        const gap=Math.floor(Math.max(...times.slice(1).map((t,i)=>t-times[i]))/60000);
        check(day+'일 장중 성공 작업 시작 시각 최대 간격 '+gap+'분',gap<25);
      }
    }catch{check('수집 작업 이력 조회 실패',false);}
  }
  try{
    const latest=await db.read('stock_quotes_latest?select=as_of&order=as_of.desc&limit=1');
    check('최근 시세 갱신 '+new Date(Date.parse(latest[0].as_of)+32400000).toISOString().slice(5,19).replace('T',' ')+' KST');
    const cutoff=(h,m=0)=>now>=Date.UTC(2026,11,28,h-9,m);
    if(cutoff(16)){
      const read=(table,fields)=>db.read(table+'?trade_date=eq.2026-12-28&select='+fields+'&order=ticker');
      const bars=await read('stock_price_history','ticker,volume,turnover_won,close');
      const idx=await db.read('market_index_daily?trade_date=eq.2026-12-28&select=index_code,close');
      const missing=bars.filter(b=>b.turnover_won==null||!(b.close>0)).length;
      check('28일 종가 '+bars.length+'종목 · 종가/거래대금 공란 '+missing+'건 · 지수 '+idx.length+'개',!missing&&bars.length>=2700&&['KOSPI','KOSDAQ'].every(k=>idx.some(x=>x.index_code===k&&x.close>0)));
      if(cutoff(17,30)){
        const f=new Set((await read('stock_foreign_ratio','ticker,hold_ratio')).filter(x=>x.hold_ratio!=null).map(x=>x.ticker));
        const n=bars.filter(x=>!f.has(x.ticker)).length;
        check('28일 외국인 보유율 누락 '+n+'종목',bars.length>0&&!n);
      }
      if(cutoff(23,30)){
        const flows=await read('stock_investor_net','ticker,invst_tp_cd,net_val');
        const set=new Set(flows.filter(x=>x.net_val!=null).map(x=>x.ticker+'-'+x.invst_tp_cd));
        const n=bars.filter(x=>x.volume>0&&['3000','3100','6000','7050','9000'].some(k=>!set.has(x.ticker+'-'+k))).length;
        check('28일 거래 종목 중 투자자 수급 5개 항목 미완료 '+n+'종목',bars.length>0&&!n);
        const credit=await db.read('stock_credit_balance?select=trade_date&order=trade_date.desc&limit=1');
        check('신용잔고 최신 거래일 '+(credit[0]?.trade_date||'없음')+' (T+2 기준)',credit[0]?.trade_date>='2026-12-23');
      }
    }
  }catch{check('운영 데이터 대조 미완료',false);}
  if(now>=Date.UTC(2026,11,29,7)){
    try{
      const read=table=>db.read(table+'?trade_date=eq.2026-12-29&order=ticker');
      const bars=await read('stock_price_history');
      const indices=await db.read('market_index_daily?trade_date=eq.2026-12-29&select=index_code,close');
      const invalid=bars.filter(b=>!(b.close>0)||b.volume==null||b.turnover_won==null).length;
      check('29일 종가 '+bars.length+'종목 · 가격/거래량/거래대금 공란 '+invalid+'건 · 지수 '+indices.length+'개',
        bars.length>=2700&&!invalid&&['KOSPI','KOSDAQ'].every(k=>indices.some(x=>x.index_code===k&&x.close>0)));
      if(now>=Date.UTC(2026,11,29,8,30)){
        const foreign=new Set((await read('stock_foreign_ratio')).filter(x=>x.hold_ratio!=null).map(x=>x.ticker));
        const missing=bars.filter(x=>!foreign.has(x.ticker)).length;
        check('29일 외국인 보유율 누락 '+missing+'종목',bars.length>0&&!missing);
      }
    }catch{check('29일 운영 데이터 대조 미완료',false);}
  }
  if(now>=end){
    try{
      const raw=await portal('stock',{basDt:'20261228'});
      if(raw.length>2000){
        const history=await db.read('stock_price_history?trade_date=eq.2026-12-28&select=ticker,volume,close,mcap_won,turnover_won&order=ticker');
        const p=planSession('20261228',history,raw);
        check('28일 공공데이터 비교 · 누락 종목 '+p.inserts.length+'개 · 빈 거래대금 '+p.updates.length+'건 · 불일치 '+p.conflicts.length+'건',!(p.inserts.length+p.updates.length+p.conflicts.length));
      }else check('28일 공공데이터 공개 대기 중',false);
    }catch{check('28일 공공데이터 비교 미완료',false);}
  }
  if(now>=end)check('24시간 집계 종료 · 늦게 전송된 기록은 이후 점검에서 반영');
  await query(url,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({at:now,checks})});
  if(failed)process.exitCode=1;
}
run().catch(()=>{console.error('Private monitor unavailable');process.exitCode=1});
