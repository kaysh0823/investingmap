import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const context = { localStorage: { getItem: () => null } };
vm.createContext(context);
vm.runInContext(fs.readFileSync(new URL('../js/map_volatility_candles.js', import.meta.url), 'utf8'), context);
const aggregate = context.InvestingMapVolatilityCandles._test.volatilityBar;
const metrics = context.InvestingMapVolatilityCandles._test.volatilityMetrics;
assert.deepEqual(Array.from(context.InvestingMapVolatilityCandles._test.metricLabels(false)), ['고가−저가','시가→종가','시가→고가','시가→저가','저가→종가','고가→종가']);
const { preserveViewport } = context.InvestingMapVolatilityCandles._test;
let scrollRegion = {scrollTop:350,scrollLeft:80};
const scrollPanel = {style:{minHeight:''},getBoundingClientRect:()=>({height:1800}),querySelector:()=>scrollRegion};
context.scrollX=0; context.scrollY=900;
context.scrollTo=(x,y)=>{context.scrollX=x;context.scrollY=y;};
preserveViewport(scrollPanel,()=>{
  assert.equal(scrollPanel.style.minHeight,'1800px','document height must not collapse during replacement');
  context.scrollY=0; scrollRegion={scrollTop:0,scrollLeft:0};
});
assert.equal(context.scrollY,900,'refresh preserves the document reading position');
assert.deepEqual(scrollRegion,{scrollTop:350,scrollLeft:80},'refresh preserves both table scroll axes');
assert.equal(scrollPanel.style.minHeight,'');
const { dailyMetricSummary, sortMetricRows } = context.InvestingMapVolatilityCandles._test;
const dailyFixture = [
  {t:'2026-11-02',o:100,h:120,l:80,c:110},
  {t:'2026-11-03',o:200,h:220,l:180,c:180},
  {t:'2026-11-04',o:100,h:130,l:90,c:120},
];
const dailySummary = dailyMetricSummary(dailyFixture,3);
assert.equal(dailySummary.metrics.length,6,'keep all existing metrics and add both downward excursions');
assert.ok(Math.abs(dailySummary.metrics[3].mean + 40/3) < 1e-9,'open-to-low uses each day open as its base');
assert.ok(Math.abs(dailySummary.metrics[5].mean - ((110/120-1)+(180/220-1)+(120/130-1))*100/3) < 1e-9,'high-to-close uses each day high as its base');
assert.ok(Math.abs(dailySummary.metrics[1].mean - 20/3) < 1e-9, 'daily 10%, -10%, 20% use arithmetic mean, not accumulated return');
assert.ok(Math.abs(dailySummary.metrics[1].min + 10) < 1e-9);
assert.ok(Math.abs(dailySummary.metrics[1].max - 20) < 1e-9);
assert.equal(dailyMetricSummary(dailyFixture,5),null,'do not average fewer than requested sessions');
assert.equal(dailyMetricSummary([dailyFixture[0],{...dailyFixture[1],h:null}],2),null);
const sortingRows = [
 {company:{chain:'A',ticker:'a'},summary:dailyMetricSummary([dailyFixture[1]],1)},
 {company:{chain:'B',ticker:'b'},summary:dailyMetricSummary([dailyFixture[2]],1)},
 {company:{chain:'A',ticker:'c'},summary:dailyMetricSummary([dailyFixture[0]],1)},
 {company:{chain:'A',ticker:'d'},summary:null},
];
assert.deepEqual(Array.from(sortMetricRows(sortingRows,1),r=>r.company.ticker),['c','a','d','b'],'sort means descending within each chain with missing values last');
const { metricScales, metricBarGeometry } = context.InvestingMapVolatilityCandles._test;
const comparisonScales = metricScales([{ bar: { o: 0, h: 20, l: -20, c: -10 } }, { bar: { o: 0, h: 10, l: -10, c: 5 } }, { bar: null }]);
assert.deepEqual(Array.from(comparisonScales), [50, 10, 20, 20, 17, 25], 'column scales include all stocks and keep direction out of the magnitude');
assert.equal(metricBarGeometry(-5, 10, true).left, 25);
assert.equal(metricBarGeometry(-5, 10, true).width, 25);
assert.equal(metricBarGeometry(5, 10, true).left, 50);
assert.equal(metricBarGeometry(5, 10, true).width, 25, 'equal rise/fall magnitudes have equal length');
assert.equal(metricBarGeometry(10, 20, false).width, 50);
assert.equal(metricBarGeometry(0, 20, false).width, 0, 'zero must have no bar');
const measurement = metrics(aggregate([{ t: '2026-11-03', c: 80 }, { t: '2026-11-04', o: 100, h: 120, l: 90, c: 110 }], 1));
for (const [index, expected] of [100 / 3, 10, 20, -10, 200 / 9, -25 / 3].entries()) assert.ok(Math.abs(measurement[index] - expected) < 1e-9, 'metrics use price ratios, not percentage-point differences');
assert.equal(metrics(null), null);
assert.ok(metrics({ o: 0, h: 20, l: -10, c: -5 })[1] < 0, 'open-close retains falling direction');
const candleRows = context.InvestingMapVolatilityCandles._test.candleRows;
const companies = Array.from({ length: 89 }, (_, i) => ({ ticker: String(i), chain: String(Math.floor(i / 8)) }));
for (const width of [240, 375, 960, 1600]) {
  assert.equal(candleRows(companies, width, 'overview').length, 1);
  const bands = candleRows(companies, width, 'readable');
  assert.deepEqual(Array.from(bands.flat(), c => c.ticker), companies.map(c => c.ticker));
  const chainRows = new Map();
  bands.forEach((band, index) => band.forEach(c => {
    if (chainRows.has(c.chain)) assert.equal(chainRows.get(c.chain), index, 'a chain must never span multiple rows');
    chainRows.set(c.chain, index);
  }));
  assert.ok(bands.every(band => band.length <= Math.max(1, Math.floor((width - 58) / 48)) || new Set(band.map(c => c.chain)).size === 1));
}
assert.equal(candleRows([], 375, 'overview').length, 0);
const fixture = ['A', 'A', 'A', 'B', 'B', 'C', 'C', 'C', 'C', 'C', 'C', 'D'].map((chain, i) => ({ company: { chain, ticker: String(i) } }));
const grouped = candleRows(fixture, 298, 'readable'); // capacity = 5
assert.deepEqual(Array.from(grouped, band => band.map(r => r.company.chain).join('')), ['AAABB', 'CCCCCC', 'D']);
assert.equal(candleRows(fixture, 100, 'readable').length, 4, 'oversized chains remain intact even on narrow screens');
const bars = Array.from({ length: 21 }, (_, i) => ({
  t: '2026-10-' + String(i + 1).padStart(2, '0'), o: 100 + i, h: 110 + i, l: 90 + i, c: 105 + i,
}));
for (const days of [1, 3, 5, 10, 20]) {
  const result = aggregate(bars.slice().reverse(), days);
  const base = bars[20 - days].c;
  const expected = { o: bars[21 - days].o, h: 130, l: bars[21 - days].l, c: 125 };
  for (const key of Object.keys(expected)) assert.ok(Math.abs(result[key] - (expected[key] / base - 1) * 100) < 1e-9);
  const expectedMetrics = [expected.h / expected.l - 1, expected.c / expected.o - 1, expected.h / expected.o - 1, expected.l / expected.o - 1, expected.c / expected.l - 1, expected.c / expected.h - 1];
  metrics(result).forEach((value, i) => assert.ok(Math.abs(value - expectedMetrics[i] * 100) < 1e-9, 'period metrics use aggregated OHLC'));
  assert.equal(result.start, bars[21 - days].t);
  assert.equal(result.end, bars[20].t);
}
assert.equal(aggregate(bars.slice(0, 20), 20), null);
assert.equal(aggregate([{ ...bars[0], c: 0 }, bars[1]], 1), null);
assert.equal(aggregate([bars[0], { ...bars[1], h: null }], 1), null);
assert.equal(aggregate([bars[0], { ...bars[1], h: 1 }], 1), null);
console.log('Volatility candles: all five periods, preceding-close normalization, sorting and missing/invalid OHLC passed.');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] ? path.resolve(root, process.argv[2]) : root;
const groups = JSON.parse(fs.readFileSync(path.join(target, 'data/hub_index.json'), 'utf8')).sectors;
for (const map of new Set(Object.values(groups).map(g => g.meta.map))) {
  const html = fs.readFileSync(path.join(target, map), 'utf8');
  const { document } = parseHTML(html);
  const button = document.getElementById('tab-btn-volatility-candles');
  assert.ok(button, map);
  assert.ok(/변동성 (캔들|측정)/.test(button.textContent), map + ': volatility candles tab');
  const supplyButton = document.getElementById('tab-btn-momentum').nextElementSibling;
  assert.equal(supplyButton?.id, 'tab-btn-supply-matrix', map + ': supply follows momentum');
  assert.equal(supplyButton.nextElementSibling?.id, button.id, map + ': volatility follows supply');
  assert.ok(document.querySelector('#tab-volatility-candles #mm-volatility'), map + ': standalone panel');
  assert.equal(document.querySelector('#tab-momentum #mm-volatility'), null);
  assert.equal(document.querySelectorAll('script[src*="map_volatility_candles.js"]').length, 1);
  const runtime = html + (map.startsWith('bio/') ? fs.readFileSync(path.join(target, 'bio/korea_bio_map.inline.js'), 'utf8') : '');
  assert.match(runtime, /if \(tab === 'volatility-candles'\) setTimeout\(renderVolatilityCandles, 40\)/);
}
const { document } = parseHTML('<html><head></head><body><button id="tab-btn-volatility-candles"></button></body></html>');
const values = new Map();
const sandbox = { document, URL, URLSearchParams,
  location: { search: '?tab=volatility-candles', pathname: '/semiconductor/korea_semiconductor_map.html', href: 'https://test/semiconductor/korea_semiconductor_map.html?tab=volatility-candles' },
  localStorage: { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) } };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(target, 'js/map_tab_state.js'), 'utf8'), sandbox);
assert.equal(sandbox.InvestingMapTabState.getTab(), 'volatility-candles');
let selected;
sandbox.InvestingMapTabState.applyInitialTab((tab, button) => { selected = tab; assert.equal(button.id, 'tab-btn-volatility-candles'); });
assert.equal(selected, 'volatility-candles');
sandbox.InvestingMapTabState.onTabChange('volatility-candles');
sandbox.location.search = '';
assert.equal(sandbox.InvestingMapTabState.getTab(), 'volatility-candles');
assert.equal(values.get('im_map_tab'), 'volatility-candles');
console.log('Standalone tab: all active sector layouts, tab order, routing, initial selection and persistence passed.');
