import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {readEconomics, ROUTES, benchmarksOf} from '../workers/nordl-market-data/economics.mjs';
import worker from '../workers/nordl-market-data/worker.js';

const MODELS = JSON.parse(readFileSync(new URL('../models/economics/models.json', import.meta.url), 'utf8')).models;
const COMPANIES = JSON.parse(readFileSync(new URL('../models/economics/companies.json', import.meta.url), 'utf8')).companies;
const DIRECTORY_IDS = ['ref:XOSL:EQNR', 'AKRBP.OL', 'ref:XOSL:VAR', 'YAR.OL', 'NHY.OL', 'BOL.ST', 'registry:XSTO:BBG000BGD8Q1',
  'registry:XOSL:BBG00K64JXC4', 'ref:XHEL:FORTUM', 'ORSTED.CO'];

function setup({wbPublish = 1, eiaPublish = 1} = {}) {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('./fixtures/economics-schema.sql', import.meta.url), 'utf8'));
  const src = sql.prepare("INSERT INTO market_sources (source_id,name,collection_allowed,retention_allowed,publication_allowed,enabled) VALUES (?,?,1,1,?,1)");
  src.run('world-bank', 'World Bank', wbPublish); src.run('eurostat', 'Eurostat', 1); src.run('eia', 'EIA', eiaPublish);
  const ds = sql.prepare("INSERT INTO market_datasets VALUES (?,?,?,?,?,'json',1)");
  ds.run('WB-MONTHLY', 'world-bank', 'Pink Sheet', 'monthly', 'https://x'); ds.run('nrg_pc_205', 'eurostat', 'Power', 'S', 'https://x');
  const ss = sql.prepare("INSERT INTO statistical_series (series_id,dataset_id,geography,frequency,unit,dimensions_json,name) VALUES (?,?,'XX',?,?,'{}',?)");
  const perm = sql.prepare("INSERT INTO commodity_series_permissions (dataset_id,series_key,series_name,unit,collection_allowed,retention_allowed,publication_allowed) VALUES ('WB-MONTHLY',?,?,?,1,1,1)");
  const so = sql.prepare("INSERT INTO statistical_observations (series_id,period,value,retrieved_at) VALUES (?,?,?,'2026-12-17T00:00:00Z')");
  for (const [key, unit, vals] of [['price|urea', '$/mt', [380, 400]], ['price|natural gas, europe', '$/mmbtu', [12, 10]]]) {
    const id = 'WB-MONTHLY|' + key;
    ss.run(id, 'WB-MONTHLY', 'M', unit, key); perm.run(key, key, unit);
    so.run(id, '2026-10', vals[0]); so.run(id, '2026-11', vals[1]);
  }
  const power = 'nrg_pc_205|currency=EUR|freq=S|geo=NO|nrg_cons=MWH_GE150000|siec=E7000|tax=X_VAT|unit=KWH';
  ss.run(power, 'nrg_pc_205', 'S', 'KWH', 'NO power');
  so.run(power, '2025-S2', 0.04); so.run(power, '2026-S1', 0.05);
  const ms = sql.prepare("INSERT INTO market_series (series_id,source_id,name,category,unit,frequency,observation_type,enabled) VALUES (?,'eia',?,'x','x','daily','x',1)");
  const mo = sql.prepare("INSERT INTO market_observations (series_id,observation_date,value,retrieved_at) VALUES (?,?,?,'2026-12-16T00:00:00Z')");
  for (const [id, a, b] of [['OIL-BRENT', 80, 82], ['FUEL-GASOLINE', 2.1, 2.2], ['FUEL-HEATING-OIL', 2.5, 2.4]]) {
    ms.run(id, id); mo.run(id, '2026-12-14', a); mo.run(id, '2026-12-15', b);
  }
  const DB = {prepare(q) {
    const run = args => ({first: async () => sql.prepare(q).get(...args), all: async () => ({results: sql.prepare(q).all(...args)})});
    return {bind: (...args) => run(args), ...run([])};
  }};
  return DB;
}
const call = async (db, path) => {
  const r = await readEconomics(new URL('https://x.test/api/v1/economics/' + path), db, null);
  return {status: r.status, cache: r.headers.get('Cache-Control'), body: await r.json()};
};
const AS_OF = 'as_of=2026-12-18';

test('company map: directory ids exactly, every exposure names a registered model', () => {
  assert.deepEqual(COMPANIES.map(c => c.id), DIRECTORY_IDS);
  const ids = new Set(MODELS.map(m => m.id));
  for (const c of COMPANIES) {
    for (const x of c.exposures) assert.ok(ids.has(x.model), c.name + ' -> ' + x.model);
    if (!c.exposures.length) assert.ok(c.gaps?.length, c.name + ' needs a stated gap');
  }
});

test('overview computes from gated store rows with provenance', async () => {
  const {status, cache, body} = await call(setup(), 'overview?' + AS_OF);
  assert.equal(status, 200);
  assert.equal(cache, 'private, max-age=600');
  assert.equal(body.schema, 'nordl.economics.overview.v1');
  const urea = body.models.find(m => m.model_id === 'fertiliser.urea_gas');
  assert.equal(urea.latest.period, '2026-11');
  assert.equal(urea.latest.value, 400 - 22 * 10);
  assert.equal(urea.previous.value, 380 - 22 * 12);
  assert.equal(urea.change, 180 - 116);
  assert.match(urea.explanation.text, /rose from 116 to 180 USD\/t/);
  assert.equal(urea.freshness.state, 'current');
  assert.deepEqual(urea.latest.inputs.map(i => i.series_id), ['WB-MONTHLY|price|urea', 'WB-MONTHLY|price|natural gas, europe']);
  const crack = body.models.find(m => m.model_id === 'refining.crack321');
  assert.equal(crack.latest.period, '2026-12-15');
  assert.equal(crack.kind, 'observed');
  // inputs not in the fixture: reported missing, never fabricated
  const steel = body.models.find(m => m.model_id === 'steel.input_cost');
  assert.equal(steel.coverage, 'missing_inputs');
  assert.equal(steel.latest, null);
  assert.equal(body.models.find(m => m.model_id === 'shipping.tc_bunker').coverage, 'blocked');
  assert.equal(body.models.find(m => m.model_id === 'power.clean_spark').coverage, 'missing_inputs');
  assert.equal(body.companies.length, 10);
  assert.ok(body.benchmarks.find(b => b.id === 'urea').spark.length === 2);
  assert.doesNotMatch(JSON.stringify(body.models.map(m => m.label)), /profit|EBITDA|forecast/i);
});

test('publication gate: a source not cleared for publication is treated as missing', async () => {
  const {body} = await call(setup({wbPublish: 0}), 'overview?' + AS_OF);
  const urea = body.models.find(m => m.model_id === 'fertiliser.urea_gas');
  assert.equal(urea.coverage, 'missing_inputs');
  assert.equal(body.benchmarks.find(b => b.id === 'urea'), undefined);
  const {body: b2} = await call(setup({eiaPublish: 0}), 'overview?' + AS_OF);
  assert.equal(b2.models.find(m => m.model_id === 'refining.crack321').latest, null);
});

test('no look-ahead: as_of before November drops the November value', async () => {
  const {body} = await call(setup(), 'history?model=fertiliser.urea_gas&from=2026&as_of=2026-11-20');
  assert.deepEqual(body.result.periods.map(p => p.period), ['2026-10']);
});

test('company panel carries sensitivity, break-even and the segment', async () => {
  const {status, body} = await call(setup(), 'company?id=YAR.OL&' + AS_OF);
  assert.equal(status, 200);
  const p = body.panels[0];
  assert.equal(p.segment, 'Nitrogen fertiliser');
  assert.equal(p.break_even.input, 'urea');
  assert.equal(p.break_even.value, 220);
  assert.equal(p.sensitivity.find(s => s.key === 'urea').delta, 40);
  const elkem = await call(setup(), 'company?id=' + encodeURIComponent('registry:XOSL:BBG00K64JXC4') + '&' + AS_OF);
  // CE13: Elkem maps to the two USGS silicon models; without USGS rows in the fixture they report missing inputs, never a value.
  assert.deepEqual(elkem.body.panels.map(p => p.model_id), ['silicon.metal_power', 'silicon.ferrosilicon_power']);
  assert.ok(elkem.body.panels.every(p => p.coverage === 'missing_inputs'));
  assert.ok(elkem.body.company.gaps.length);
});

test('scenario returns the baseline only; model_status and coverage need no computation', async () => {
  const {body} = await call(setup(), 'scenario?model=fertiliser.urea_gas&' + AS_OF);
  assert.equal(body.baseline.period, '2026-11');
  assert.equal(body.assumptions[0].key, 'gas_per_t');
  const ms = await call(setup(), 'model_status');
  assert.equal(ms.body.models.length, MODELS.length);
  const cov = await call(setup(), 'coverage?' + AS_OF);
  const urea = cov.body.benchmarks.find(b => b.id === 'urea');
  assert.deepEqual([urea.observations_3y, urea.first, urea.last], [2, '2026-10', '2026-11']);
  assert.ok(cov.body.models.find(m => m.id === 'steel.input_cost').missing_benchmarks.includes('iron_ore'));
});

test('validation: bad parameters and unknown ids', async () => {
  const db = setup();
  for (const [path, code] of [['history?model=nope', 404], ['history?model=fertiliser.urea_gas&from=1990', 400],
    ['history?model=fertiliser.urea_gas&from=2026-13', 400], ['history?model=fertiliser.urea_gas&from=2026&to=2025', 400],
    ['overview?as_of=2999-01-01', 400], ['overview?as_of=x', 400], ['company?id=TSLA', 404], ['industry?id=nope', 404], ['nope', 404]]) {
    const r = await call(db, path);
    assert.equal(r.status, code, path);
    assert.equal(r.cache, 'no-store', path);
  }
});

test('reproducible and cached by URL', async () => {
  const store = new Map();
  const cache = {match: async k => store.get(k.url)?.clone(), put: async (k, v) => { store.set(k.url, v); }};
  const url = new URL('https://x.test/api/v1/economics/model_status?as_of=2026-12-18');
  const a = await (await readEconomics(url, setup(), cache)).json();
  assert.equal(store.size, 1);
  assert.match(store.get(url.toString()).headers.get('Cache-Control'), /s-maxage=3600/);
  const b = await (await readEconomics(url, {prepare() { throw Error('db must not be hit'); }}, cache)).json();
  assert.deepEqual(a, b);
});

test('worker: read token reaches the economics routes, GET only; others are refused', async () => {
  const read = 'r'.repeat(40), admin = 'a'.repeat(40);
  const env = {ADMIN_TOKEN: admin, ENERGY_READ_TOKEN: read};
  const go = (path, t, method = 'GET') => worker.fetch(new Request('https://x.test' + path, {method, headers: {Authorization: 'Bearer ' + t}}), env);
  for (const r of ROUTES) assert.notEqual((await go(r, read)).status, 403, r);
  assert.equal((await go('/api/v1/economics/model_status', read)).status, 200);  // needs no database
  assert.equal((await go('/api/v1/economics/overview', read, 'POST')).status, 403);
  assert.equal((await go('/api/v1/economics/overview', 'x'.repeat(40))).status, 401);
  assert.equal((await go('/api/v1/economics/other', read)).status, 403);
});

test('every computable model only needs inventory benchmarks', () => {
  for (const m of MODELS.filter(x => x.status !== 'blocked')) assert.ok(benchmarksOf(m).length);
});
