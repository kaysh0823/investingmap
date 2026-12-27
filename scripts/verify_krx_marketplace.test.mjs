import test from 'node:test';
import assert from 'node:assert/strict';
import { supplementMarketDay, planMarketplaceCorrections } from './sync_quotes_to_supabase.mjs';

const date = '2026-12-24';
const bar = { open: 800, high: 811, low: 781, close: 811, volume: 8310,
  turnover_won: 6738695, mcap_won: 10289858515 };

test('a partial Open API day keeps confirmed bars and adds marketplace-only tickers', () => {
  const confirmed = { TDD_CLSPRC: 183700 };
  const api = new Map([['005930', confirmed]]);
  const market = new Map([['005930', bar], ['086220', bar], ['116100', { close: null }]]);
  assert.deepEqual([...supplementMarketDay(api, market)], ['086220']);
  assert.equal(api.get('005930'), confirmed);
  assert.equal(api.get('086220').TDD_CLSPRC, 811);
  assert.equal(supplementMarketDay(api, market).size, 0);
});

test('next session repairs prices and volume-only differences once, preserving confirmed data', () => {
  const old = { ...bar, source: 'mdcstat' };
  const db = new Map([
    ['086220', { ...old, close: 789 }], ['116100', { ...old, volume: 1 }],
    ['447690', { ...old, turnover_won: 1 }], ['005930', { source: 'apihub' }],
  ]);
  const market = new Map([...db.keys()].map(t => [t, bar]));
  const changes = planMarketplaceCorrections(db, market, date);
  assert.deepEqual(changes.map(row => row.ticker), ['086220', '116100', '447690']);
  for (const row of changes) db.set(row.ticker, row);
  assert.deepEqual(planMarketplaceCorrections(db, market, date), []);
  assert.deepEqual(planMarketplaceCorrections(db, new Map([['086220', { close: 5 }]]), date), []);
});
