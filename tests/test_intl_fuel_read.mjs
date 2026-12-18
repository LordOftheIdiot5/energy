import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {readInternational, quantile} from '../workers/nordl-market-data/intl-fuel-read.mjs';

function setup({publish = 1} = {}) {
  const sql = new DatabaseSync(':memory:');
  for (const f of ['fuel-international-pilot.sql', 'fuel-benchmarks-pilot.sql'])
    sql.exec(readFileSync(new URL('../workers/nordl-market-data/' + f, import.meta.url), 'utf8'));
  sql.exec('UPDATE intl_fuel_sources SET collection_allowed=1,retention_allowed=1,publication_allowed=' + publish);
  const a = 'a'.repeat(64);
  for (const s of ['EU-WOB', 'FR-GOV']) sql.prepare('INSERT INTO intl_fuel_archives VALUES (?,?,?,?)').run(s, a, '2026-12-18T00:00:00Z', 'k');
  const bench = sql.prepare("INSERT INTO intl_fuel_benchmarks VALUES ('EU-WOB',?,?,?,?,'EUR','litre',?,?)");
  bench.run('FR', 'euro95', '2026-12-07', 'inclusive', 1800000, a);
  bench.run('FR', 'euro95', '2026-12-14', 'inclusive', 1810000, a);
  bench.run('FR', 'euro95', '2026-12-14', 'exclusive', 900000, a);
  bench.run('DE', 'diesel', '2026-12-14', 'inclusive', 1700000, a);
  const st = sql.prepare("INSERT INTO intl_fuel_stations (source_id,station_id,country) VALUES ('FR-GOV',?,'FR')");
  const ob = sql.prepare("INSERT INTO intl_fuel_observations VALUES ('FR-GOV',?,?,?,'EUR',?,?)");
  for (let i = 1; i <= 10; i++) {
    st.run('FR:' + i);
    ob.run('FR:' + i, 'diesel', '2026-12-18T09:00:00+00:00', 1700000 + i * 10000, a);
  }
  ob.run('FR:1', 'diesel', '2026-12-10T09:00:00+00:00', 1500000, a);   // older price for the same station: ignored
  ob.run('FR:2', 'e10', '2026-12-01T09:00:00+00:00', 1600000, a);      // outside the 7-day window: ignored
  const DB = {prepare(q) {
    const run = args => ({first: async () => sql.prepare(q).get(...args), all: async () => ({results: sql.prepare(q).all(...args)})});
    return {bind: (...args) => run(args), ...run([])};
  }};
  return {sql, DB};
}
const get = (DB, path) => readInternational(new URL('https://x' + path), DB);

test('latest: newest EU week and France per-fuel station summary', async () => {
  const {sql, DB} = setup();
  try {
    const r = await get(DB, '/api/v1/fuel/international/latest');
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.europe.observed_date, '2026-12-14');
    assert.equal(d.europe.items.length, 3);
    assert.deepEqual(d.europe.items.find(x => x.region === 'FR' && x.tax_basis === 'inclusive').price, 1.81);
    assert.equal(d.france.items.length, 1);
    const diesel = d.france.items[0];
    assert.equal(diesel.stations, 10);
    assert.equal(diesel.min, 1.71);
    assert.equal(diesel.max, 1.8);
    assert.equal(diesel.median, 1.75);
    assert.equal(diesel.p90, 1.79);
  } finally { sql.close(); }
});

test('europe history: newest first, filtered, validated', async () => {
  const {sql, DB} = setup();
  try {
    const d = await (await get(DB, '/api/v1/fuel/international/europe?region=FR&fuel=euro95&tax_basis=inclusive&since=2026-01-01')).json();
    assert.deepEqual(d.items.map(x => [x.date, x.price]), [['2026-12-14', 1.81], ['2026-12-07', 1.8]]);
    assert.equal((await get(DB, '/api/v1/fuel/international/europe?region=fr&fuel=euro95')).status, 400);
    assert.equal((await get(DB, '/api/v1/fuel/international/europe?region=FR&fuel=petrol')).status, 400);
    assert.equal((await get(DB, "/api/v1/fuel/international/europe?region=FR&fuel=euro95&since=2026'")).status, 400);
  } finally { sql.close(); }
});

test('unpublished sources are withheld', async () => {
  const {sql, DB} = setup({publish: 0});
  try {
    const d = await (await get(DB, '/api/v1/fuel/international/latest')).json();
    assert.equal(d.europe, null);
    assert.equal(d.france, null);
    assert.equal((await get(DB, '/api/v1/fuel/international/europe?region=FR&fuel=euro95')).status, 403);
  } finally { sql.close(); }
});

test('nearest-rank quantile', () => {
  assert.equal(quantile([1, 2, 3, 4], .5), 2);
  assert.equal(quantile([1, 2, 3, 4], .9), 4);
  assert.equal(quantile([], .5), null);
});
