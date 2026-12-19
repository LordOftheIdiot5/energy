// CE16: POST /import/eia stores EIA API responses pushed from GitHub through the normal collection path.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../workers/nordl-market-data/worker.js';

const TOKEN = 'ingest-token', ADMIN = 'admin-token';
function setup({eiaAllowed = 1} = {}) {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('./fixtures/economics-schema.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('./fixtures/market-run-tables.sql', import.meta.url), 'utf8'));
  sql.prepare("INSERT INTO market_sources (source_id,name,collection_allowed,retention_allowed,publication_allowed,enabled) VALUES ('eia','EIA',?,1,1,1)").run(eiaAllowed);
  const ms = sql.prepare("INSERT INTO market_series (series_id,source_id,name,category,unit,frequency,observation_type,enabled) VALUES (?,'eia',?,'x','x','daily','x',1)");
  for (const id of ['FUEL-JET-USGC', 'OIL-BRENT']) ms.run(id, id);
  const stmt = (q, args = []) => ({
    bind: (...a) => stmt(q, a),
    first: async () => sql.prepare(q).get(...args) ?? null,
    all: async () => ({results: sql.prepare(q).all(...args)}),
    run: async () => { const r = sql.prepare(q).run(...args); return {meta: {changes: Number(r.changes)}, success: true}; }
  });
  const DB = {prepare: q => stmt(q), batch: async list => Promise.all(list.map(s => s.run()))};
  return {sql, env: {DB, EIA_INGEST_TOKEN: TOKEN, ADMIN_TOKEN: ADMIN}};
}
const eia = (series, units, rows) => ({response: {data: rows.map(([period, value]) => ({period, series, units, value}))}});
const post = (env, body, token = TOKEN) => worker.fetch(new Request('https://x/import/eia', {
  method: 'POST', headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}, body: JSON.stringify(body)}), env);

test('stores pushed rows for each series and records the run', async () => {
  const {sql, env} = setup();
  const r = await post(env, {from: '2025-01-01', to: '2025-01-31', series: {
    'FUEL-JET-USGC': eia('EER_EPJK_PF4_RGC_DPG', '$/GAL', [['2025-01-02', '2.10'], ['2025-01-03', null], ['2025-01-06', '2.25']]),
    'OIL-BRENT': eia('RBRTE', '$/BBL', [['2025-01-02', '76.5'], ['2025-01-03', '77']])}});
  assert.equal(r.status, 200);
  const out = await r.json();
  assert.deepEqual(out.results.map(x => x.status), ['success', 'success']);
  assert.deepEqual(sql.prepare("SELECT series_id,observation_date,value FROM market_observations ORDER BY series_id,observation_date").all().map(x => ({...x})),
    [{series_id: 'FUEL-JET-USGC', observation_date: '2025-01-02', value: 2.1}, {series_id: 'FUEL-JET-USGC', observation_date: '2025-01-06', value: 2.25},
     {series_id: 'OIL-BRENT', observation_date: '2025-01-02', value: 76.5}, {series_id: 'OIL-BRENT', observation_date: '2025-01-03', value: 77}]);
  assert.equal(sql.prepare("SELECT count(*) n FROM market_run_details WHERE trigger_type='push'").get().n, 2);
});

test('rows outside the range are dropped; wrong series or unit fails that series only', async () => {
  const {sql, env} = setup();
  const out = await (await post(env, {from: '2025-01-05', to: '2025-01-31', series: {
    'FUEL-JET-USGC': eia('EER_EPJK_PF4_RGC_DPG', '$/GAL', [['2025-01-02', '2.10'], ['2025-01-06', '2.25'], ['2025-01-07', '2.3']]),
    'OIL-BRENT': eia('RBRTE', '$/GAL', [['2025-01-06', '76.5'], ['2025-01-07', '77']])}})).json();
  assert.deepEqual(out.results.map(x => x.status), ['success', 'failed']);
  assert.match(JSON.stringify(out.results[1]), /unit mismatch/);
  assert.deepEqual(sql.prepare("SELECT observation_date FROM market_observations").all().map(x => x.observation_date), ['2025-01-06', '2025-01-07']);
});

test('auth, method, range and series checks', async () => {
  const {sql, env} = setup();
  const ok = {from: '2025-01-01', to: '2025-01-31', series: {'OIL-BRENT': eia('RBRTE', '$/BBL', [['2025-01-02', '76'], ['2025-01-03', '77']])}};
  assert.equal((await post(env, ok, 'wrong')).status, 401);
  assert.equal((await post(env, ok, ADMIN)).status, 401);
  assert.equal((await post({...env, EIA_INGEST_TOKEN: undefined}, ok, 'undefined')).status, 401);
  assert.equal((await post({...env, EIA_INGEST_TOKEN: ADMIN}, ok, ADMIN)).status, 401);
  assert.equal((await worker.fetch(new Request('https://x/import/eia', {headers: {Authorization: 'Bearer ' + TOKEN}}), env)).status, 405);
  for (const bad of [{...ok, from: '2023-01-01'}, {...ok, to: '2999-01-01'}, {...ok, from: '2025-02-01'}, {...ok, from: 'x'}])
    assert.equal((await post(env, bad)).status, 400);
  for (const series of [{}, [], null, {'FUEL-XYZ': ok.series['OIL-BRENT']}])
    assert.equal((await post(env, {...ok, series})).status, 400);
  assert.equal(sql.prepare("SELECT count(*) n FROM market_observations").get().n, 0);
});

test('a source without collection permission stores nothing', async () => {
  const {sql, env} = setup({eiaAllowed: 0});
  const out = await (await post(env, {from: '2025-01-01', to: '2025-01-31', series: {'OIL-BRENT': eia('RBRTE', '$/BBL', [['2025-01-02', '76'], ['2025-01-03', '77']])}})).json();
  assert.equal(out.results[0].status, 'disabled');
  assert.equal(sql.prepare("SELECT count(*) n FROM market_observations").get().n, 0);
});
