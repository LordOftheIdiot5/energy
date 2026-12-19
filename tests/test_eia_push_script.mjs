// CE16: the GitHub EIA push script splits ranges, retries transient errors and never prints the key.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chunks, fetchSeries} from '../scripts/eia_push.mjs';

test('ranges split into chunks of at most 366 days', () => {
  assert.deepEqual(chunks('2025-01-01', '2025-01-14'), [['2025-01-01', '2025-01-14']]);
  const c = chunks('2023-12-20', '2026-12-18');
  assert.equal(c.length, 3);
  assert.equal(c[0][0], '2023-12-20'); assert.equal(c.at(-1)[1], '2026-12-18');
  for (const [a, b] of c) assert.ok((Date.parse(b) - Date.parse(a)) / 86400000 <= 365);
  for (let i = 1; i < c.length; i++) assert.equal(Date.parse(c[i][0]) - Date.parse(c[i - 1][1]), 86400000);
});

test('fetches the right route and series, retries 429, never shows the key', async () => {
  const calls = [];
  const ok = {response: {data: []}};
  const fetcher = async url => { calls.push(url); return calls.length === 1 ? {ok: false, status: 429} : {ok: true, json: async () => ok}; };
  const realTimeout = globalThis.setTimeout; globalThis.setTimeout = f => realTimeout(f, 0);
  try { assert.deepEqual(await fetchSeries('FUEL-JET-USGC', '2025-01-01', '2025-01-31', 'SECRETKEY', fetcher), ok); }
  finally { globalThis.setTimeout = realTimeout; }
  const u = new URL(calls[1]);
  assert.equal(u.pathname, '/v2/petroleum/pri/spt/data/');
  assert.equal(u.searchParams.get('facets[series][]'), 'EER_EPJK_PF4_RGC_DPG');
  assert.equal(u.searchParams.get('start'), '2025-01-01');
  await assert.rejects(fetchSeries('GAS-HENRY-HUB', '2025-01-01', '2025-01-31', 'SECRETKEY', async () => ({ok: false, status: 403})),
    e => e.message === 'EIA GAS-HENRY-HUB: HTTP 403' && !e.message.includes('SECRETKEY'));
});
