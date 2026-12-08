/** Publish the former holdings universe with its primary-business chains. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCE_MAP_PATHS, SECTOR_META } from '../lib/sector_meta.mjs';
import { HOLDINGS_CHAINS } from '../lib/finance_04g_chain_ui.mjs';
import { extractCompaniesFromHtml, patchKoreanCompaniesHtml } from '../lib/map_company_serialize.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const write = (file, content) => fs.writeFileSync(path.join(ROOT, file), content);
const migration = JSON.parse(read('data/holdings_migration.json'));
const rows = new Map(migration.rows.map(row => [row.ticker, row]));
const { map: holdingsMap } = SECTOR_META.holdings;
const maps = new Map([
  ...SOURCE_MAP_PATHS,
  ['machinery', 'machinery/korea_machinery_map.html'],
].filter(([, file]) => fs.existsSync(path.join(ROOT, file))).map(([id, file]) => {
  const source = read(file);
  return [id, { file, source, companies: extractCompaniesFromHtml(source) }];
}));
const businessByTicker = new Map(migration.rows.map(({ ticker, company }) => [ticker, company.chain]));
assert.equal(rows.size, migration.rows.length);
assert.deepEqual(new Set(businessByTicker.values()), new Set(HOLDINGS_CHAINS));

function remapRefs(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(remapRefs);
  const result = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, remapRefs(item)]));
  const row = rows.get(String(result.ticker || result.id?.replace(/^krx:/, '') || ''));
  if (!row) return result;

  for (const key of ['sector', 'sectorId']) {
    if (typeof result[key] === 'string' && SECTOR_META[result[key]]) result[key] = 'holdings';
  }
  for (const key of ['map', 'mapPath', 'href', 'url']) {
    if (typeof result[key] !== 'string') continue;
    for (const { map } of Object.values(SECTOR_META)) {
      if (!result[key].includes(map.replace(/\.html$/, ''))) continue;
      result[key] = result[key].includes(map)
        ? result[key].replace(map, holdingsMap)
        : result[key].replace(map.replace(/\.html$/, ''), holdingsMap.replace(/\.html$/, ''));
      break;
    }
  }
  return result;
}

const existingHoldings = new Map(maps.get('holdings').companies.map(company => [company.ticker, company]));
const holdings = migration.rows.map(({ ticker, sector, company }) => {
  const existing = existingHoldings.get(ticker) || maps.get(sector)?.companies.find(c => c.ticker === ticker);
  return {
    ...company,
    ...existing,
    id: company.id,
    chain: businessByTicker.get(ticker),
    extraChains: [],
    crossSectors: [],
  };
}).sort((a, b) => (b.mcapWon || 0) - (a.mcapWon || 0));

for (const [id, { file, source, companies }] of maps) {
  const next = remapRefs(id === 'holdings' ? holdings : companies.filter(c => !rows.has(c.ticker)));
  if (JSON.stringify(next) !== JSON.stringify(companies)) {
    write(file, patchKoreanCompaniesHtml(source, next));
  }
}

const holdingsGraph = 'data/netmap/holdings.json';
for (const file of [
  'data/cross_relations.json',
  ...['data/networks', 'data/netmap'].flatMap(dir =>
    fs.readdirSync(path.join(ROOT, dir)).filter(name => name.endsWith('.json')).map(name => dir + '/' + name)),
]) {
  const original = JSON.parse(read(file));
  const updated = remapRefs(original);
  if (file === holdingsGraph) {
    const chains = new Map(Object.entries(updated.chains).map(([key, label]) => [label, key]));
    for (const company of holdings) {
      let node = updated.nodes.find(n => n.ticker === company.ticker);
      if (!node) {
        node = { id: 'krx:' + company.ticker, ticker: company.ticker, country: 'kr' };
        updated.nodes.push(node);
      }
      Object.assign(node, {
        chain: chains.get(company.chain),
        type: 'kr_listed',
        nameKo: company.name,
        nameEn: company.nameEn,
        market: company.market,
        role: company.semType,
      });
    }
  }
  if (JSON.stringify(original) !== JSON.stringify(updated)) write(file, JSON.stringify(updated, null, 2) + '\n');
}

console.log(`OK holdings: ${holdings.length} companies across ${HOLDINGS_CHAINS.length} primary businesses`);
