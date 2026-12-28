import {buildLayouts} from './lib/public_layout.mjs';
/**
 * Cloudflare Pages build: copy static site assets into dist/
 * (Dashboard build output directory is often set to "dist".)
 *
 * Sector folders are discovered automatically: any immediate child of the
 * repo root that contains a file matching `korea_*_map.html` is copied.
 * Root `*.html` pages are likewise discovered so new trust pages are not omitted.
 */
import fs from 'fs';
import {publicNetworks} from '../functions/lib/public_hub.mjs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

import { signedQuotesSource, stampAssetVersions } from './asset_versions.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(repo, 'dist');

/** Non-HTML root assets that must ship with every deploy. */
const ROOT_STATIC_FILES = [
  'ads.txt',
  '_headers',
  '_redirects',
  '_routes.json',
  'robots.txt',
  'sitemap.xml',
  'llms.txt',
  'favicon.svg',
];

/** Always copy these trees (not sector maps). */
const ALWAYS_DIRS = ['js', 'data'];

function isKoreaMapHtml(name) {
  return /^korea_.+_map\.html$/i.test(name);
}

/** Immediate child dirs that contain at least one korea_*_map.html. */
function discoverMapDirs() {
  const dirs = [];
  for (const ent of fs.readdirSync(repo, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    if (ent.name === 'dist' || ent.name === 'machinery' || ent.name.startsWith('.')) continue;
    const dirPath = join(repo, ent.name);
    let hasMap = false;
    try {
      for (const name of fs.readdirSync(dirPath)) {
        if (isKoreaMapHtml(name)) {
          hasMap = true;
          break;
        }
      }
    } catch {
      continue;
    }
    if (hasMap) dirs.push(ent.name);
  }
  return dirs.sort();
}

/** All `*.html` files sitting at the repo root. */
function discoverRootHtml() {
  return fs
    .readdirSync(repo, { withFileTypes: true })
    .filter((ent) => ent.isFile() && ent.name.endsWith('.html'))
    .map((ent) => ent.name)
    .sort();
}

const rootFiles = [...new Set([...discoverRootHtml(), ...ROOT_STATIC_FILES])].sort();
const rootDirs = [...new Set([...ALWAYS_DIRS, ...discoverMapDirs()])].sort();

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const f of rootFiles) {
  const src = join(repo, f);
  if (!fs.existsSync(src)) {
    console.warn('skip missing', f);
    continue;
  }
  fs.copyFileSync(src, join(out, f));
}

for (const d of rootDirs) {
  const src = join(repo, d);
  if (!fs.existsSync(src)) {
    console.warn('skip missing dir', d);
    continue;
  }
  fs.cpSync(src, join(out, d), { recursive: true });
}

// Only editorial graph fields cross the public boundary.
fs.mkdirSync(join(out,'public/network'),{recursive:true});
const publicNames=new Map(Object.values(JSON.parse(fs.readFileSync(join(repo,'data/hub_index.json'))).sectors)
  .flatMap(s=>s.companies.map(c=>[c.ticker,c.nameEn])));
for(const path of publicNetworks){
  const raw=JSON.parse(fs.readFileSync(join(repo,'data/netmap',path.split('/').pop()),'utf8'));
  const {asOf,chains,edgeTypes}=raw;
  const nodes=raw.nodes.map(({id,type,ticker,nameKo,nameEn,market,country,chain,role,exchange})=>
    ({id,type,ticker,nameKo,nameEn:publicNames.get(ticker)||nameEn,market,country,chain,role,exchange}));
  const edges=raw.edges.map(({id,source,target,type,labelKo,confidence,evidence})=>
    ({id,source,target,type,labelKo,confidence,evidence:(evidence||[]).filter(e=>/^https?:\/\//i.test(e.url)).map(({url})=>({url}))}));
  fs.writeFileSync(join(out,path),JSON.stringify({asOf,chains,edgeTypes,nodes,edges}));
}

for(const name of rootFiles.filter(f=>f.endsWith('.html'))){
  const file=join(out,name);
  fs.writeFileSync(file,stampAssetVersions(fs.readFileSync(file,'utf8')));
}
for (const dir of rootDirs.filter((name) => !ALWAYS_DIRS.includes(name))) {
  for (const name of fs.readdirSync(join(out, dir)).filter(isKoreaMapHtml)) {
    const file = join(out, dir, name);
    const before = fs.readFileSync(file, 'utf8');
    const after = stampAssetVersions(before);
    if (after !== before) fs.writeFileSync(file, after);
  }
}

fs.writeFileSync(join(out,'js/live_quotes.js'),signedQuotesSource());
buildLayouts(repo,out);
console.log('OK pages build -> dist/');
console.log('  files:', rootFiles.join(', '));
console.log('  dirs:', rootDirs.join(', '));
