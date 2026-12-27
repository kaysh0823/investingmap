import { files, privateAsset, publish } from './lib/private_assets.mjs';

async function equal(value, secret) {
  if (!value || !secret) return false;
  const digest = s => crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
  const [a,b] = await Promise.all([digest(value),digest(secret)]);
  return crypto.subtle.timingSafeEqual(a,b);
}
export async function onRequest({request,env,next}) {
  const url = new URL(request.url);
  const headers = {'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow, noarchive',
    'Referrer-Policy':'same-origin','Vary':'Authorization'};
  const automation = await equal(request.headers.get('X-Site-Check'),env.SITE_CHECK_TOKEN);
  if (url.pathname === '/_private/publish') {
    if (!automation || request.method !== 'POST') return new Response(null,{status:404,headers});
    return publish(env.PRIVATE_DB,request);
  }
  if (!automation && !(env.SITE_PASSWORD && await equal(request.headers.get('Authorization'),
    'Basic ' + btoa('owner:' + env.SITE_PASSWORD)))) {
    return new Response('Private site',{status:401,headers:{...headers,'WWW-Authenticate':'Basic realm="InvestingMap"'}});
  }
  const clean = new Request(request);
  clean.headers.delete('Authorization');
  clean.headers.delete('X-Site-Check');
  const response = files.has(url.pathname) ? await privateAsset(env,clean) : await next(clean);
  const out = new Response(response.body,response);
  for (const [key,value] of Object.entries(headers)) out.headers.set(key,value);
  out.headers.delete('Access-Control-Allow-Origin');
  out.headers.delete('Access-Control-Allow-Credentials');
  return out;
}
