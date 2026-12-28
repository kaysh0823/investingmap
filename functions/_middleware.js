import {report} from './lib/kis_report.mjs';
import { vault } from './lib/kis_vault.mjs';
import { archivePath, chartsPath, portalPath, files, privateAsset, publish } from './lib/private_assets.mjs';
import { publicHub, destination, publicScripts, publicNetworks } from './lib/public_hub.mjs';

const encoder = new TextEncoder();
const cookie = '__Host-im_session';
const lifetime = 12 * 3600;
const headers = {
  'Cache-Control':'private, no-store', 'X-Robots-Tag':'noindex, nofollow, noarchive',
  'Referrer-Policy':'same-origin', 'Vary':'Cookie, X-Site-Check',
  'X-Content-Type-Options':'nosniff',
};

async function equal(value, secret) {
  if (!value || !secret) return false;
  const digest = s => crypto.subtle.digest('SHA-256',encoder.encode(s));
  const [a,b] = await Promise.all([digest(value),digest(secret)]);
  return crypto.subtle.timingSafeEqual(a,b);
}

async function signature(password, host, expiry) {
  const key = await crypto.subtle.importKey('raw',encoder.encode(password),
    {name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes = await crypto.subtle.sign('HMAC',key,encoder.encode('session:'+host+':'+expiry));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

async function signedIn(request, password, host) {
  const value = request.headers.get('Cookie')?.split(/;\s*/).find(s=>s.startsWith(cookie+'='));
  if (!password || !value) return false;
  const [expiry,mac] = value.slice(cookie.length+1).split('.');
  if (!/^\d{13}$/.test(expiry) || Number(expiry)<=Date.now()) return false;
  return equal(mac,await signature(password,host,expiry));
}

function redirect(location, token) {
  const out = new Headers({...headers,location});
  if (token !== undefined) out.set('Set-Cookie',
    cookie+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+(token?lifetime:0));
  if (token==='') out.set('Clear-Site-Data','"cache", "storage"');
  return new Response(null,{status:303,headers:out});
}

function hub(next, error=false) {
  return new Response(publicHub(next,error),{status:error?401:200,headers:{
    ...headers,'Content-Type':'text/html; charset=utf-8',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  }});
}

export async function onRequest({request,env,next}) {
  const url = new URL(request.url);
  const path = url.pathname;
  const read = ['GET','HEAD'].includes(request.method);
  const reject = status=>new Response(null,{status,headers});
  if(path==='/_private/kis-vault')return vault(env.PRIVATE_DB,request);
  const automation = await equal(request.headers.get('X-Site-Check'),env.SITE_CHECK_TOKEN);
  if (path === '/_private/publish') {
    if (!automation || request.method !== 'POST') return reject(404);
    return publish(env.PRIVATE_DB,request);
  }
  if (path===archivePath && !automation) return reject(404);
  if (read && (path===portalPath || path===chartsPath || path===archivePath)) {
    const {results}=await env.PRIVATE_DB.prepare(
      'SELECT payload FROM snapshots WHERE name=? ORDER BY part').bind(path).all();
    if (!results.length) return reject(503);
    return new Response(request.method==='HEAD'?null:results.map(r=>r.payload).join(''),{
      headers:{...headers,'Content-Type':'application/json; charset=utf-8'},
    });
  }
  if (read && (publicNetworks.has(path) || /^\/public\/prices\/[A-Z0-9]{6}\.json$/.test(path))) {
    const asset=await env.ASSETS.fetch(new Request(url.origin+path,{method:request.method}));
    if(!asset.ok||!asset.headers.get('content-type')?.includes('application/json'))return reject(404);
    return new Response(asset.body,{headers:{...headers,'Content-Type':'application/json'}});
  }
  if(read && path==='/js/map_supply_matrix.css'){
    const css=await env.ASSETS.fetch(new Request(url.origin+path,{method:request.method}));
    if(!css.ok||!css.headers.get('content-type')?.includes('text/css'))return reject(404);
    return new Response(css.body,{headers:{...headers,'Content-Type':'text/css; charset=utf-8'}});
  }
  if (read && (publicScripts.includes(path))) {
    const script=await env.ASSETS.fetch(new Request(url.origin+path,{method:request.method}));
    if (!script.ok||!script.headers.get('content-type')?.includes('javascript')) return reject(404);
    return new Response(script.body,{headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}});
  }
  if (path==='/login' || path==='/logout') {
    if (read && path==='/login') return hub(destination(url.searchParams.get('next')));
    if (request.method!=='POST') return reject(405);
    if (request.headers.get('Origin')!==url.origin) return reject(403);
    if (path==='/logout') return redirect('/','');
    if (request.headers.get('Content-Type')?.split(';')[0]!=='application/x-www-form-urlencoded'
      || Number(request.headers.get('Content-Length'))>4096) return reject(400);
    const data = new URLSearchParams(await request.text());
    const target = destination(data.get('next'));
    if (!await equal(data.get('password'),env.SITE_PASSWORD)) return hub(target,true);
    const expiry = Date.now()+lifetime*1000;
    return redirect(target,expiry+'.'+await signature(env.SITE_PASSWORD,url.host,expiry));
  }
  if (!automation && !await signedIn(request,env.SITE_PASSWORD,url.host)) {
    const info=path.match(/^\/(about|faq|privacy|disclaimer|authors|editorial-policy)(?:\.html)?$/);
    const home=['/','/index','/index.html'].includes(path);
    if(!read||(!home&&!info&&destination(path)==='/'))return reject(401);
    const name=info?'info-'+info[1]:home?'home':path.split('/korea_')[1].replace(/_map(?:\.html)?$/,'');
    const asset=await env.ASSETS.fetch(new Request(url.origin+'/public/layout/'+name+'.txt',{method:request.method}));
    if(!asset.ok||!asset.headers.get('content-type')?.includes('text/plain'))return reject(503);
    return new Response(asset.body,{headers:{...headers,'Content-Type':'text/html; charset=utf-8',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});

  }
  if(path==='/kis-report')return report(request,env.PRIVATE_DB,automation,headers);
  const clean = new Request(request);
  for (const key of ['Authorization','Cookie','X-Site-Check']) clean.headers.delete(key);
  const response = files.has(path) ? await privateAsset(env,clean) : await next(clean);
  const out = new Response(response.body,response);
  for (const [key,value] of Object.entries(headers)) out.headers.set(key,value);
  out.headers.delete('Access-Control-Allow-Origin');
  out.headers.delete('Access-Control-Allow-Credentials');
  return out;
}
