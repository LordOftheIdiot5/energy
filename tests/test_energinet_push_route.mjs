// CE18: POST /import/energinet stores pushed Energinet records through the normal collection path.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../workers/nordl-market-data/worker.js';

const TOKEN = 'ingest-token', ADMIN = 'admin-token';
function setup({allowed = 1} = {}) {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('./fixtures/economics-schema.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('./fixtures/market-run-tables.sql', import.meta.url), 'utf8'));
  sql.prepare("INSERT INTO market_sources (source_id,name,collection_allowed,retention_allowed,publication_allowed,enabled) VALUES ('energinet','Energinet',?,1,1,1)").run(allowed);
  const ms = sql.prepare("INSERT INTO market_series (series_id,source_id,name,category,unit,frequency,observation_type,enabled) VALUES (?,'energinet',?,'x','x','daily','x',1)");
  for (const id of ['POWER-DA-DK1', 'POWER-DA-DK2', 'POWER-CAPTURE-WIND-DK1', 'POWER-CAPTURE-WIND-DK2', 'POWER-CAPTURE-SOLAR-DK1', 'POWER-CAPTURE-SOLAR-DK2']) ms.run(id, id);
  const stmt = (q, args = []) => ({
    bind: (...a) => stmt(q, a),
    first: async () => sql.prepare(q).get(...args) ?? null,
    all: async () => ({results: sql.prepare(q).all(...args)}),
    run: async () => { const r = sql.prepare(q).run(...args); return {meta: {changes: Number(r.changes)}, success: true}; }
  });
  return {sql, env: {DB: {prepare: q => stmt(q), batch: async l => Promise.all(l.map(s => s.run()))}, EIA_INGEST_TOKEN: TOKEN, ADMIN_TOKEN: ADMIN}};
}
// n intervals of `step` minutes on `day` (local time == UTC here; DST is covered by the adapter test).
const recs = (day, n, step, area, price, dk = 'HourDK', utc = 'HourUTC', col = 'SpotPriceEUR') => Array.from({length: n}, (_, i) => {
  const t = day + 'T' + String(Math.floor(i * step / 60)).padStart(2, '0') + ':' + String((i * step) % 60).padStart(2, '0') + ':00';
  return {[utc]: t, [dk]: t, PriceArea: area, [col]: typeof price === 'function' ? price(i) : price};
});
const spot = (area, days, price) => ({records: days.flatMap(d => recs(d, 24, 60, area, price))});
const dayAhead = (area, days, price) => ({records: days.flatMap(d => recs(d, 96, 15, area, price, 'TimeDK', 'TimeUTC', 'DayAheadPriceEUR'))});
const post = (env, body, token = TOKEN) => worker.fetch(new Request('https://x/import/energinet', {
  method: 'POST', headers: {Authorization: 'Bearer ' + token}, body: JSON.stringify(body)}), env);
const stored = sql => sql.prepare("SELECT series_id,observation_date,value FROM market_observations ORDER BY series_id,observation_date").all().map(x => ({...x}));

test('stores daily means across the 15-minute switch, negatives kept', async () => {
  const {sql, env} = setup();
  const r = await post(env, {from: '2025-09-29', to: '2025-10-02', series: {
    'POWER-DA-DK1': {Elspotprices: spot('DK1', ['2025-09-28', '2025-09-29', '2025-09-30'], i => i), DayAheadPrices: dayAhead('DK1', ['2025-10-01', '2025-10-02', '2025-10-03'], 80)},
    'POWER-DA-DK2': {Elspotprices: spot('DK2', ['2025-09-29', '2025-09-30'], -4), DayAheadPrices: dayAhead('DK2', ['2025-10-01', '2025-10-02'], 50)}}});
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).results.map(x => x.status), ['success', 'success']);
  assert.deepEqual(stored(sql), [
    ...['2025-09-29', '2025-09-30'].map(d => ({series_id: 'POWER-DA-DK1', observation_date: d, value: 11.5})),
    ...['2025-10-01', '2025-10-02'].map(d => ({series_id: 'POWER-DA-DK1', observation_date: d, value: 80})),
    ...['2025-09-29', '2025-09-30'].map(d => ({series_id: 'POWER-DA-DK2', observation_date: d, value: -4})),
    ...['2025-10-01', '2025-10-02'].map(d => ({series_id: 'POWER-DA-DK2', observation_date: d, value: 50}))]);
  assert.equal(sql.prepare("SELECT count(*) n FROM market_run_details WHERE trigger_type='push'").get().n, 2);
});

test('wrong area, missing area or missing dataset fails that series only', async () => {
  const {sql, env} = setup();
  const ok = {Elspotprices: spot('DK1', ['2025-03-27', '2025-03-28'], 40)};
  const noArea = {Elspotprices: {records: spot('DK2', ['2025-03-27', '2025-03-28'], 40).records.map(({PriceArea, ...x}) => x)}};
  for (const [bad, msg] of [[{Elspotprices: spot('DK1', ['2025-03-27', '2025-03-28'], 40)}, /Price area mismatch/], [noArea, /Price area mismatch/], [{}, /not in Energinet push/]]) {
    const out = await (await post(env, {from: '2025-03-27', to: '2025-03-28', series: {'POWER-DA-DK1': ok, 'POWER-DA-DK2': bad}})).json();
    assert.deepEqual(out.results.map(x => x.status), ['success', 'failed']);
    assert.match(JSON.stringify(out.results[1]), msg);
  }
  assert.equal(sql.prepare("SELECT count(*) n FROM market_observations WHERE series_id='POWER-DA-DK2'").get().n, 0);
});

test('capture series share the area datasets carried by the price series in one push', async () => {
  const {sql, env} = setup();
  const g = d => Array.from({length: 24}, (_, i) => {
    const t = d + 'T' + String(i).padStart(2, '0') + ':00:00';
    return {HourUTC: t, HourDK: t, PriceArea: 'DK1', OffshoreWindGe100MW_MWh: i < 12 ? 10 : 0, SolarPowerGe40kW_MWh: i === 23 ? 4 : 0};
  });
  const days = ['2025-03-27', '2025-03-28'];
  const out = await (await post(env, {from: days[0], to: days[1], series: {
    'POWER-DA-DK1': {Elspotprices: spot('DK1', days, i => i), ProductionConsumptionSettlement: {records: days.flatMap(g)}},
    'POWER-CAPTURE-WIND-DK1': {}, 'POWER-CAPTURE-SOLAR-DK1': {}}})).json();
  assert.deepEqual(out.results.map(x => x.status), ['success', 'success', 'success']);
  const by = id => stored(sql).filter(x => x.series_id === id).map(x => x.value);
  assert.deepEqual(by('POWER-DA-DK1'), [11.5, 11.5]);
  assert.deepEqual(by('POWER-CAPTURE-WIND-DK1'), [5.5, 5.5]);
  assert.deepEqual(by('POWER-CAPTURE-SOLAR-DK1'), [23, 23]);
  // A capture series cannot borrow another area's datasets.
  const other = await (await post(env, {from: days[0], to: days[1], series: {
    'POWER-DA-DK1': {Elspotprices: spot('DK1', days, 1), ProductionConsumptionSettlement: {records: days.flatMap(g)}}, 'POWER-CAPTURE-WIND-DK2': {}}})).json();
  assert.deepEqual(other.results.map(x => x.status), ['success', 'failed']);
  assert.match(JSON.stringify(other.results[1]), /not in Energinet push/);
});

test('auth, range and series checks; disabled source stores nothing', async () => {
  const {sql, env} = setup();
  const ok = {from: '2025-03-27', to: '2025-03-28', series: {'POWER-DA-DK1': {Elspotprices: spot('DK1', ['2025-03-27', '2025-03-28'], 40)}}};
  assert.equal((await post(env, ok, 'wrong')).status, 401);
  assert.equal((await post(env, ok, ADMIN)).status, 401);
  for (const bad of [{...ok, from: '2023-01-01'}, {...ok, to: '2999-01-01'}, {...ok, series: {'POWER-DA-SE3': {}}}, {...ok, series: {'OIL-BRENT': {}}}])
    assert.equal((await post(env, bad)).status, 400);
  assert.equal(sql.prepare("SELECT count(*) n FROM market_observations").get().n, 0);
  const off = setup({allowed: 0});
  assert.equal((await (await post(off.env, ok)).json()).results[0].status, 'disabled');
});
