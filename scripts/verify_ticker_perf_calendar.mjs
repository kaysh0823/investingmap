import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';
import { buildTickerYearLines, tickerPerfYears } from '../functions/lib/ticker_perf_calendar.mjs';

assert.deepEqual(tickerPerfYears(new Date('2026-11-03T10:00:00Z')), [2026, 2025, 2024, 2023, 2022]);
assert.deepEqual(tickerPerfYears(new Date('2026-12-31T16:00:00Z')), [2027, 2026, 2025, 2024, 2023]);
const closes = [{ t: '2024-12-30', c: 100 }, { t: '2025-01-02', c: 120 }, { t: '2025-12-30', c: 150 }, { t: '2026-01-02', c: 90 }, { t: '2026-11-03', c: 105 }];
const lines = buildTickerYearLines('005930', closes, [{ effective_date: '2026-01-02', ratio: 2 }], [2026, 2025, 2024, 2023]);
assert.equal(lines[0].baseDate, '2025-12-30');
assert.equal(lines[0].points[0].v, 120, 'split-adjusted prior year-end baseline');
assert.equal(lines[0].points.at(-1).v, 140);
assert.equal(lines[1].points[0].v, 120, 'each year must reset its own baseline');
assert.equal(lines[1].points.at(-1).v, 150);
assert.ok(lines[0].points.every(p => p.t <= '2026-11-03'), 'current year must not extend to December');
assert.equal(lines[2].baseMode, 'first_available');
assert.equal(lines[3].points.length, 0);

const source = fs.readFileSync(new URL('../js/map_perfcalendar_years.js', import.meta.url), 'utf8');
const { document, Event } = parseHTML('<html><head></head><body><div class="perfcalendar-wrap"><p id="perfcalendar-hint"></p><div class="perf-tab-search-row"></div><div id="perfcalendar-root"></div><div id="perfcalendar-legend"></div></div></body></html>');
const opts = { container: document.getElementById('perfcalendar-root'), legend: document.getElementById('perfcalendar-legend'), lang: 'ko', companies: [{ ticker: '005930', name: '삼성전자', chain: '메모리' }, { ticker: '000990', name: 'DB하이텍', chain: '파운드리' }, { ticker: '000660', name: 'SK하이닉스', chain: '메모리' }, { ticker: '999999', name: '미분류' }] };
let fetches = 0;
const intersections = [];
const context = { document, console,
  IntersectionObserver: class { constructor(callback) { this.callback = callback; this.cards = []; intersections.push(this); } observe(card) { this.cards.push(card); } disconnect() {} },
  fetch: async url => { fetches++; return { ok: true, json: async () => ({ ticker: new URL(url, 'https://test').searchParams.get('code'), years: [] }) }; } };
context.window = context;
vm.createContext(context); vm.runInContext(source, context);
const api = context.InvestingMapPerfCalendarYears;
context.InvestingMapPerfCalendar = { render: () => api.mount(opts) };
assert.equal(api.mount(opts), false, 'original view is default');
assert.equal(opts.container.style.display, '');
document.querySelectorAll('#perf-comparison-modes button')[1].dispatchEvent(new Event('click'));
assert.equal(opts.container.style.display, 'none');
assert.equal(document.getElementById('perf-stock-years').hidden, false);
assert.equal(document.querySelectorAll('.perf-stock-select option').length, 4);
assert.equal(document.querySelectorAll('.perf-stock-card').length, 4, 'all members get cards without selecting them');
assert.equal(document.querySelectorAll('.perf-stock-chain').length, 3);
assert.deepEqual(Array.from(document.querySelector('[data-chain="메모리"]').querySelectorAll('.perf-stock-card'), el => el.getAttribute('data-ticker')), ['005930', '000660'], 'interleaved input members must share a chain section');
assert.match(document.querySelector('[data-chain="메모리"] .perf-stock-chain-title').textContent, /메모리.*2종목/);
assert.ok(document.querySelector('[data-chain="기타"]'), 'unclassified members are retained');
assert.equal(document.querySelector('.perf-stock-single').hidden, true);
assert.equal(fetches, 0, 'do not fetch off-screen stocks eagerly');
const gallerySearch = document.querySelector('.perf-stock-gallery input');
gallerySearch.value = '000660'; gallerySearch.dispatchEvent(new Event('input'));
assert.equal(document.querySelector('[data-ticker="005930"]').hidden, true);
assert.equal(document.querySelector('[data-ticker="000660"]').hidden, false);
assert.equal(document.querySelector('[data-chain="파운드리"]').hidden, true, 'search hides empty groups');
assert.match(document.querySelector('[data-chain="메모리"] .perf-stock-chain-title').textContent, /1종목/);
intersections.at(-1).callback([{ isIntersecting: true, target: document.querySelector('[data-ticker="000660"]') }]);
await Promise.resolve();
assert.equal(fetches, 1);
const filter = document.querySelector('.perf-stock-gallery .perf-year-tabs button');
filter.dispatchEvent(new Event('click'));
assert.equal(filter.getAttribute('aria-pressed'), 'false', 'one year filter controls the gallery');
document.querySelector('[data-ticker="000660"] .perf-stock-card-title button').dispatchEvent(new Event('click'));
assert.equal(document.querySelector('.perf-stock-single').hidden, false, 'company title expands to the large chart');
assert.equal(document.querySelector('.perf-stock-gallery').hidden, true);
document.querySelectorAll('.perf-stock-views button')[0].dispatchEvent(new Event('click'));
assert.equal(document.querySelector('.perf-stock-gallery input').value, '000660', 'search survives switching back to all stocks');
document.querySelectorAll('#perf-comparison-modes button')[0].dispatchEvent(new Event('click'));
assert.equal(opts.container.style.display, '');
assert.equal(document.getElementById('perf-stock-years').hidden, true);
const leap = api._test.alignedDay('2024-02-29');
assert.equal(leap.getMonth(), 1); assert.equal(leap.getDate(), 29);
assert.equal(api._test.alignedDay('2025-06-10').getTime(), api._test.alignedDay('2026-06-10').getTime());
const series = api._test.yearSeries({ years: lines });
assert.equal(series[0].points[0].value, 20);
assert.equal(series[1].points[0].value, 20);
console.log('Stock annual comparison: year reset, split adjustment, missing years, IPO baseline, month alignment/leap day, original view preservation and mode switching passed.');
const root = new URL('../', import.meta.url);
const sectors = JSON.parse(fs.readFileSync(new URL('data/hub_index.json', root), 'utf8')).sectors;
for (const map of new Set(Object.values(sectors).map(group => group.meta.map))) {
  const html = fs.readFileSync(new URL(map, root), 'utf8');
  const page = parseHTML(html).document;
  assert.equal(page.querySelectorAll('script[src*="map_perfcalendar_years.js"]').length, 1, map + ': annual comparison must be wired exactly once');
  const scripts = Array.from(page.querySelectorAll('script[src]'), el => el.getAttribute('src'));
  assert.ok(scripts.findIndex(src => src.includes('map_perfcalendar_years.js')) < scripts.findIndex(src => src.includes('map_perfcalendar.js')), map + ': load comparison module first');
  const runtime = html + (map.startsWith('bio/') ? fs.readFileSync(new URL('bio/korea_bio_map.inline.js', root), 'utf8') : '');
  if (map.startsWith('bio/')) {
    assert.match(runtime, /InvestingMapPerfCalendar\.render\(\{\s*container: el,\s*companies: bioCompanies\(\),/, map + ': use filtered biotech companies');
    continue;
  }
  assert.match(runtime, /InvestingMapPerfCalendar\.render\(\{\s*container: el,\s*companies: koreanCompanies,/, map + ': include sector stock pool');
}
assert.match(fs.readFileSync(new URL('js/map_perfcalendar.js', root), 'utf8'), /InvestingMapPerfCalendarYears\.mount\(opts\)/);
console.log('Annual comparison wiring: all active sector pages, script order and stock pools passed.');
