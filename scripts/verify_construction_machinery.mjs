import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extractCompaniesFromHtml } from '../lib/map_company_serialize.mjs';
import { loadMergedKrxMap } from '../lib/krx_data_sources.mjs';
import { passesMcapFloor } from '../lib/mcap_policy.mjs';
const krx=loadMergedKrxMap(fileURLToPath(new URL('../data',import.meta.url)));
const read=p=>fs.readFileSync(new URL('../dist/'+p,import.meta.url),'utf8');
const baseline=JSON.parse(fs.readFileSync(new URL('../data/construction_machinery_merge.json',import.meta.url),'utf8'));
const hub=JSON.parse(read('data/hub_index.json'));
const companies=extractCompaniesFromHtml(read('construction/korea_construction_map.html'));
assert.ok(!hub.sectors.machinery);
assert.ok(!fs.existsSync(new URL('../dist/machinery',import.meta.url)));
assert.equal(hub.sectors.construction.meta.ko,'건설/기계');
const all=Object.values(hub.sectors).flatMap(s=>s.companies);
const holdings = new Set(hub.sectors.holdings.companies.map(c => c.ticker));
for(const old of baseline.companies) {
 if(holdings.has(old.ticker)) {
   assert.ok(!companies.some(c => c.ticker === old.ticker), old.ticker + ' belongs to holdings');
   assert.equal(all.filter(c => c.ticker === old.ticker).length, 1, old.ticker + ' unique holdings membership');
   continue;
 }
 const current=companies.filter(c=>c.ticker===old.ticker);
 const mcap = krx.get(old.ticker)?.mcap;
 if (!current.length && mcap > 0 && !passesMcapFloor({ mcapWon: mcap })) {
   assert.ok(!all.some(c => c.ticker === old.ticker), old.ticker + ' below the market-cap floor');
   continue;
 }
 assert.equal(current.length,1,old.ticker+' unique unified membership');
 assert.equal(current[0].id,old.id,old.ticker+' stable identity');
 assert.equal(current[0].chain,old.chain,old.ticker+' preserved value chain');
 assert.equal(all.filter(c=>c.ticker===old.ticker).length,1,old.ticker+' no duplicate aggregate');
}
assert.equal(all.length,new Set(all.map(c=>c.ticker)).size);
assert.match(read('_redirects'),/\/machinery\/korea_machinery_map\.html\s+\/construction\/korea_construction_map\.html\s+301/);
for(const file of ['js/sector_nav.js','js/global_bottom_nav.js','js/desktop_sidebar_nav.js','js/global_search.js']) assert.ok(!/id:\s*'machinery'|machinery:\s*'machinery\//.test(read(file)),file+' retired menu');
assert.ok(!read('index.html').includes('id="hub-link-machinery"'));
assert.ok(!read('sitemap.xml').includes('/machinery/'));
console.log('verify:construction-machinery OK — eligible companies, unique membership, retired URL redirects');
