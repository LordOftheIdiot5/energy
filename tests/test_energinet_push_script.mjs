// CE18: the GitHub Energinet push script requests the same windows as the Worker adapter and retries 429.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requests, fetchDataset} from '../scripts/energinet_push.mjs';

test('windows match the adapter: hourly before the switch, 15-minute after, one extra day each side', () => {
  assert.deepEqual(requests('2024-01-01', '2024-12-31').map(r => [r[0], r[2], r[3]]), [['Elspotprices', '2023-12-31', '2025-01-02']]);
  assert.deepEqual(requests('2025-12-01', '2025-12-14').map(r => [r[0], r[2], r[3]]), [['DayAheadPrices', '2025-11-30', '2025-12-16']]);
  assert.deepEqual(requests('2025-09-20', '2025-10-05').map(r => [r[0], r[2], r[3]]),
    [['Elspotprices', '2025-09-19', '2025-10-02'], ['DayAheadPrices', '2025-09-30', '2025-10-07']]);
  assert.match(requests('2024-01-01', '2024-01-02')[0][1], /^HourUTC,HourDK,PriceArea,SpotPriceEUR$/);
  // CE19: settled production rides along once per area, over the same window.
  const g = requests('2025-12-01', '2025-12-14', true);
  assert.deepEqual(g.map(r => [r[0], r[2], r[3]]), [['ProductionConsumptionSettlement', '2025-11-30', '2025-12-16'], ['DayAheadPrices', '2025-11-30', '2025-12-16']]);
  assert.match(g[0][1], /^HourUTC,HourDK,PriceArea,OffshoreWind/);
});

test('fetch filters by area, retries 429, fails on other errors', async () => {
  const calls = [];
  const fetcher = async url => { calls.push(url); return calls.length === 1 ? {ok: false, status: 429} : {ok: true, json: async () => ({records: [{a: 1}]})}; };
  const req = requests('2025-12-01', '2025-12-14')[0];
  assert.deepEqual(await fetchDataset('DK2', req, fetcher, async () => {}), {records: [{a: 1}]});
  assert.equal(calls.length, 2);
  assert.match(decodeURIComponent(calls[1]), /DayAheadPrices\?start=2025-11-30&end=2025-12-16&filter=\{"PriceArea":\["DK2"\]\}/);
  await assert.rejects(fetchDataset('DK1', req, async () => ({ok: false, status: 400}), async () => {}), /DayAheadPrices DK1: HTTP 400/);
  await assert.rejects(fetchDataset('DK1', req, async () => ({ok: true, json: async () => ({})}), async () => {}), /invalid response/);
});
