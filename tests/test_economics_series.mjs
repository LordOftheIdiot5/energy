import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker from '../workers/nordl-market-data/worker.js';
import {ECONOMICS_STATISTICAL_SERIES, ECONOMICS_MARKET_SERIES} from '../workers/nordl-market-data/economics-series.mjs';

const BENCH = JSON.parse(readFileSync(new URL('../models/economics/benchmarks.json', import.meta.url), 'utf8')).benchmarks;
const read = 'r'.repeat(40), admin = 'a'.repeat(40);
const env = {ADMIN_TOKEN: admin, ENERGY_READ_TOKEN: read};  // no DB: an allowed request reaches storage and fails 503
const get = (path, t = read) => worker.fetch(new Request('https://example.test' + path, {headers: {Authorization: 'Bearer ' + t}}), env);
const q = ids => ids.map(i => 'series=' + encodeURIComponent(i)).join('&');

test('allowlist equals the benchmark inventory', () => {
  assert.deepEqual([...ECONOMICS_STATISTICAL_SERIES].sort(), BENCH.filter(b => b.api === 'statistical').map(b => b.series_id).sort());
  assert.deepEqual([...ECONOMICS_MARKET_SERIES].sort(), BENCH.filter(b => b.api === 'market').map(b => b.series_id).sort());
});

test('read token: listed statistical series pass the gate, anything else is forbidden', async () => {
  const ok = 'WB-MONTHLY|price|urea';
  assert.notEqual((await get('/api/v1/statistical/history?' + q([ok]))).status, 403);
  assert.notEqual((await get('/api/v1/statistical/batch/latest?' + q([ok, 'WB-MONTHLY|price|aluminum']))).status, 403);
  assert.equal((await get('/api/v1/statistical/history?' + q(['WB-MONTHLY|price|cocoa']))).status, 403);
  assert.equal((await get('/api/v1/statistical/history?' + q([ok, 'WB-MONTHLY|price|aluminum']))).status, 403);
  assert.equal((await get('/api/v1/statistical/batch/latest?' + q([ok, 'WB-MONTHLY|price|cocoa']))).status, 403);
  assert.equal((await get('/api/v1/statistical/catalogue')).status, 403);
  assert.equal((await get('/api/v1/statistical/history?' + q([ok]), 'x'.repeat(40))).status, 401);
});

test('read token is GET only on statistical routes', async () => {
  const r = await worker.fetch(new Request('https://example.test/api/v1/statistical/history?' + q(['WB-MONTHLY|price|urea']),
    {method: 'POST', headers: {Authorization: 'Bearer ' + read}}), env);
  assert.equal(r.status, 403);
});
