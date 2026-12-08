/** Verify the published holdings map and its single-sector membership. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SECTOR_META } from '../lib/sector_meta.mjs';
import { FINANCE_04G, HOLDINGS_CHAINS } from '../lib/finance_04g_chain_ui.mjs';
import { extractCompaniesFromHtml } from '../lib/map_company_serialize.mjs';

const read = file => fs.readFileSync(new URL('../dist/' + file, import.meta.url), 'utf8');
const { rows } = JSON.parse(read('data/holdings_migration.json'));
const hub = JSON.parse(read('data/hub_index.json'));
const search = JSON.parse(read('data/search_index.json'));
const runtime = read(SECTOR_META.holdings.map);
const companies = extractCompaniesFromHtml(runtime);
assert.equal(companies.length, rows.length);
assert.equal(hub.sectors.holdings.companies.length, rows.length);
assert.deepEqual(new Set(companies.map(c => c.chain)), new Set(HOLDINGS_CHAINS));
const all = Object.entries(hub.sectors).flatMap(([sector, group]) => group.companies.map(c => ({ ...c, sector })));
assert.equal(all.length, new Set(all.map(c => c.ticker)).size, 'unique hub membership');
assert.equal(all.length, hub.meta.totalCompanies);

for (const { ticker, company } of rows) {
  const entry = companies.find(c => c.ticker === ticker);
  assert.equal(entry?.id, company.id, ticker + ' stable ID');
  assert.equal(entry.chain, company.chain, ticker + ' primary business');
  assert.deepEqual(all.filter(c => c.ticker === ticker).map(c => c.sector), ['holdings'], ticker);
  assert.deepEqual(search.filter(c => c.t === ticker).map(c => c.s), ['holdings'], ticker);
}
for (const chain of HOLDINGS_CHAINS) {
  assert.ok(runtime.includes(FINANCE_04G.holdings.labelEn[chain]), chain + ' English label');
}
for (const file of ['js/sector_nav.js', 'js/global_bottom_nav.js', 'js/desktop_sidebar_nav.js']) {
  assert.match(read(file), /id:\s*['"]holdings['"]/, file);
}
assert.match(read('index.html'), /id="hub-link-holdings"/);
assert.match(read('sitemap.xml'), /\/holdings\/korea_holdings_map\.html/);
assert.doesNotMatch(read('_redirects'), /\/holdings\/\S*\s+\/index\.html/);
console.log('verify:holdings OK — primary businesses, unique aggregation, search and navigation');
