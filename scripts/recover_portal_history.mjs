import fs from 'node:fs';
import path from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {setTimeout as sleep} from 'node:timers/promises';
import {readSession,planSession,repairSession} from './lib/history_recovery.mjs';
const env=process.env,root=env.HISTORY_BACKUP_DIR,portal=env.PORTAL_CACHE_DIR;
if(!root||!portal||path.resolve(root).startsWith(process.cwd()))throw Error('Use private directories outside repo');
const read=file=>JSON.parse(gunzipSync(fs.readFileSync(file)));
const save=(file,rows)=>{
  fs.writeFileSync(file+'.tmp',gzipSync(JSON.stringify(rows),{level:2}));
  fs.renameSync(file+'.tmp',file);
};
const dates=JSON.parse(fs.readFileSync(path.join(portal,'dates.json')));
const start=process.argv.find(s=>s.startsWith('--from='))?.slice(7)||'20170825';
const end=process.argv.find(s=>s.startsWith('--to='))?.slice(5)||dates.at(-1);
const apply=process.argv.includes('--apply');
const phase=process.argv.includes('--backup')?'backup':apply?'apply':'audit';
const queue=[];
for(let t=Date.UTC(2017,7,25);t<=Date.now();t+=86400000){
  const d=new Date(t),key=d.toISOString().slice(0,10).replaceAll('-','');
  if(key>=start&&key<=end&&d.getUTCDay()%6!==0&&(phase==='backup'||dates.includes(key)))queue.push(key);
}
const stat={sessions:0,records:0,missingTurnover:0,insert:0,update:0,conflicts:0,extras:0,errors:0};
fs.mkdirSync(path.join(root,phase),{recursive:true});
const backup=d=>path.join(root,'backup',d+'.gz');
async function handle(d){
  if(phase==='apply'&&fs.existsSync(path.join(root,phase,d+'.json')))return;
  const file=backup(d);
  if(phase==='backup'){
    if(fs.existsSync(file))return;
    const rows=await readSession(env,d);
    save(file,rows);
    stat.records+=rows.length;stat.missingTurnover+=rows.filter(r=>r.turnover_won==null).length;
    return;
  }
  const source=path.join(portal,d+'.json.gz');
  if(process.argv.includes('--follow')){
    for(let i=0;!fs.existsSync(source)&&i<90;i++)await sleep(2000);
  }
  const raw=read(source);
  const old=read(file),plan=planSession(d,old,raw);
  const {inserts,updates,conflicts,extras,reasons,matched}=plan;
  const summary={d,existing:old.length,insert:inserts.length,update:updates.length,conflicts,extras,reasons,matched};
  stat.records+=old.length;stat.insert+=inserts.length;stat.update+=updates.length;
  stat.conflicts+=conflicts.length;stat.extras+=extras.length;
  if(apply){
    const result=await repairSession(env,d,raw,old);
    summary.filled=result.updated;summary.created=result.inserted;
  }
  fs.writeFileSync(path.join(root,phase,d+'.json'),JSON.stringify(summary));
}
let active=true;
async function worker(){
  while(active&&queue.length){
    const d=queue.pop();
    try{
      await handle(d);
      stat.sessions++;
      if(stat.sessions%150===0)console.log(d,JSON.stringify(stat));
    }catch(e){
      console.error(d,e.message.slice(0,80));stat.errors++;
      if(apply||stat.errors>=5)active=false;
    }
    if(phase!=='audit')await sleep(60);
  }
}
await Promise.all(Array.from({length:phase==='backup'?6:4},worker));
console.log(stat);
if(stat.errors)process.exitCode=1;
