import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const source = read('korea_bio_map.inline.js');
assert.ok(source.endsWith(read('bio_inline_tail.js')));
assert.match(read('korea_bio_map.html'), /<section id="bio-filters"/);
assert.doesNotMatch(source, /panel\.open = false/);
assert.match(source, /InvestingMapHeatmap\.render\(\{[^}]*companies: koreanCompanies,/);
const highlights = {};
const options = { querySelector: () => ({focus() {}}) };
const summary = {};
const panel = { querySelector: key => key === '.bio-heading' ? summary : options };
const document = { addEventListener() {}, getElementById: id => id === 'bio-tile-highlights' ? highlights : panel, querySelector: () => null };
const noop = () => {};
const views = ['Table','Heatmap','Momentum','SupplyMatrix','Volatility','VolatilityCandles','PerfCalendar','Valuation'];
const context = {document, assert, highlights, ...Object.fromEntries(views.map(name => ['render'+name, noop]))};
runInNewContext(source.slice(0,source.indexOf('    let selectedChains')) + `
  for (const c of koreanCompanies.filter(c => c.chain === '신약개발')) assert.ok(c.bioTags[0].length,c.name);
  for (const tag of bioGroups.flat()) {
    for (const ticker of tag[2].split(' ')) assert.ok(koreanCompanies.some(c=>c.ticker===ticker),ticker);
  }
  buildBioFilters();
  const choose = key => document.getElementById().querySelector('.bio-options').onclick({target:{dataset:{key}}});
  const has = ticker => bioCompanies().some(c=>c.ticker===ticker);
  assert.equal(highlights.textContent, '');
  choose('0-0');
  assert.ok(highlights.textContent.includes('028300') && !highlights.textContent.includes('087010'));
  assert.ok(has('028300') && !has('087010'));
  choose('0-1');
  assert.ok(has('028300') && has('087010'));
  choose('1-0');
  assert.ok(has('068270') && has('141080') && !has('087010') && !has('028300'));
  choose('1-2');
  assert.ok(has('372320') && has('141080'));
  lang = 'en';
  buildBioFilters();
  assert.match(document.getElementById().querySelector('.bio-heading').textContent,/Oncology, Obesity, ADC, CAR-T/);
  choose('reset');
  assert.equal(highlights.textContent, '');
  assert.equal(bioCompanies().length,koreanCompanies.length);
`, context);
