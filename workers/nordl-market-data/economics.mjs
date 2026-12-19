// CE12: read-only industrial economics routes. Inputs come from the store through the same publication gates as
// the statistical and market routes; results are computed by the shared engine (economics-engine.mjs).
// Bounded: a fixed series set from the inventory, a bounded window, a row cap, and a 1 h cache.
import MODELS_DOC from '../../models/economics/models.json' with {type: 'json'};
import BENCH_DOC from '../../models/economics/benchmarks.json' with {type: 'json'};
import COMPANIES_DOC from '../../models/economics/companies.json' with {type: 'json'};
import * as E from '../../economics-engine.mjs';
import {STATISTICAL_PERMITTED} from './statistical-permitted.mjs';

const P = '/api/v1/economics/';
export const ROUTES = new Set(['overview', 'company', 'industry', 'history', 'scenario', 'coverage', 'model_status'].map(r => P + r));
const MODELS = MODELS_DOC.models, BENCH = BENCH_DOC.benchmarks, COMPANIES = COMPANIES_DOC.companies;
const BY_ID = new Map(BENCH.map(b => [b.id, b]));
const MODEL = new Map(MODELS.map(m => [m.id, m]));
const ROW_CAP = 20000, SPARK = 24, CACHE_SECONDS = 3600;
// Age in days after which a result counts as stale, by result frequency (publication lags included).
const STALE_DAYS = {day: 10, month: 75, half: 400, year: 550};

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = m => new HttpError(400, m);

export const benchmarksOf = model => model.inputs.flatMap(i => i.ratio || [i.benchmark]);
const computable = m => m.status !== 'blocked';

function body(data, status = 200, cache = true) {
  return new Response(JSON.stringify(data), {status, headers: {
    'Content-Type': 'application/json', 'Cache-Control': cache && status === 200 ? 'private, max-age=600' : 'no-store'}});
}

// ---------------------------------------------------------------- data
export async function loadSeries(db, ids, since) {
  const metas = [...new Set(ids)].map(id => BY_ID.get(id)).filter(Boolean);
  const stat = metas.filter(b => b.api === 'statistical'), mkt = metas.filter(b => b.api === 'market'), carb = metas.filter(b => b.api === 'carbon');
  const rows = [];
  if (stat.length) {
    const sql = 'SELECT o.series_id,o.period,o.value,o.retrieved_at FROM statistical_series s JOIN market_datasets d ON d.dataset_id=s.dataset_id ' +
      'JOIN market_sources p ON p.source_id=d.source_id JOIN statistical_observations o ON o.series_id=s.series_id WHERE ' + STATISTICAL_PERMITTED +
      ' AND s.series_id IN (' + stat.map(() => '?').join(',') + ') AND o.period>=? ORDER BY o.series_id,o.period LIMIT ?';
    rows.push(...(await db.prepare(sql).bind(...stat.map(b => b.series_id), since.slice(0, 4), ROW_CAP).all()).results);
  }
  if (mkt.length) {
    const sql = 'SELECT o.series_id,o.observation_date AS date,o.value,o.retrieved_at FROM market_observations o JOIN market_series s ON s.series_id=o.series_id ' +
      'JOIN market_sources p ON p.source_id=s.source_id WHERE s.enabled=1 AND p.enabled=1 AND p.retention_allowed=1 AND p.publication_allowed=1 ' +
      'AND o.series_id IN (' + mkt.map(() => '?').join(',') + ') AND o.observation_date>=? ORDER BY o.series_id,o.observation_date LIMIT ?';
    rows.push(...(await db.prepare(sql).bind(...mkt.map(b => b.series_id), since.slice(0, 4) + '-01-01', ROW_CAP).all()).results);
  }
  // CE20: EEX primary-auction clearing prices, approved rows only (carbon_reviewed_auction), behind the source's gates.
  for (const b of carb) {
    const sql = "SELECT a.auction_date AS date,a.price AS value,a.retrieved_at FROM carbon_reviewed_auction a JOIN market_sources p ON p.source_id='eex-carbon-review' " +
      "WHERE p.enabled=1 AND p.retention_allowed=1 AND p.publication_allowed=1 AND a.contract=? AND a.status='successful' AND a.price IS NOT NULL " +
      'AND a.auction_date>=? ORDER BY a.auction_date LIMIT ?';
    rows.push(...(await db.prepare(sql).bind(b.contract, since.slice(0, 4) + '-01-01', ROW_CAP).all()).results.map(r => ({...r, series_id: b.series_id})));
  }
  const out = {};
  for (const b of metas) out[b.id] = {meta: b, rows: []};
  const bySeries = new Map(metas.map(b => [b.series_id, b.id]));
  for (const r of rows) { const id = bySeries.get(r.series_id); if (id) out[id].rows.push(r); }
  for (const id of Object.keys(out)) if (!out[id].rows.length) delete out[id];  // absent or not publishable: the engine reports it missing
  return out;
}

// ---------------------------------------------------------------- summaries
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function freshness(result, asOf) {
  const last = E.latest(result);
  if (!last) return {state: 'none'};
  const observed = last.inputs.map(i => i.last_observed).sort()[0];  // the oldest input decides
  const age = days(E.periodEnd(observed), asOf);
  return {state: age > STALE_DAYS[result.frequency] ? 'stale' : 'current', oldest_input_observed: observed, age_days: age};
}

export function summarise(model, result, asOf) {
  const base = {model_id: model.id, version: model.version, label: model.label, industry: model.industry, unit: model.unit,
    status: model.status, kind: result.kind || model.kind, coverage: result.coverage, frequency: result.frequency || null,
    method: model.method, limitations: model.limitations || [], missing: model.missing || []};
  const ps = result.periods || [];
  const last = ps.at(-1), prev = ps.at(-2);
  if (!last) return {...base, latest: null};
  const explanation = prev ? E.explainChange(model, result, prev.period, last.period) : null;
  return {...base,
    latest: {period: last.period, value: last.value, complete: last.complete, inputs: last.inputs},
    previous: prev ? {period: prev.period, value: prev.value} : null,
    change: prev ? round(last.value - prev.value) : null,
    change_pct: prev && prev.value > 0 ? round(100 * (last.value - prev.value) / prev.value, 2) : null,
    spark: ps.slice(-SPARK).map(p => [p.period, p.value]),
    explanation: explanation ? {text: explanation.text, parts: explanation.parts} : null,
    assumptions: result.assumptions, base_period: result.base_period,
    freshness: freshness(result, asOf)};
}

function benchmarkStrip(series, asOf) {
  return Object.values(series).map(({meta, rows}) => {
    const freq = meta.frequency === 'day' ? 'month' : meta.frequency;  // daily benchmarks are shown as monthly means
    const agg = [...E.aggregate(rows, freq, asOf)];
    const keys = rows.map(r => r.period ?? r.date).sort();
    const lastRaw = rows.find(r => (r.period ?? r.date) === keys.at(-1));
    const prev = agg.at(-2), last = agg.at(-1);
    return {id: meta.id, label: meta.label, unit: meta.unit, source: meta.source, licence: meta.licence, series_id: meta.series_id,
      category: meta.category, frequency: meta.frequency,
      latest: lastRaw ? {date: keys.at(-1), value: lastRaw.value} : null,
      spark_frequency: freq, spark: agg.slice(-SPARK).map(([p, a]) => [p, round(a.value)]),
      change_pct: prev && last ? round(100 * (last[1].value - prev[1].value) / prev[1].value, 2) : null};
  });
}

// ---------------------------------------------------------------- params
function asOfParam(url) {
  const v = url.searchParams.get('as_of');
  const today = new Date().toISOString().slice(0, 10);
  if (v == null) return today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)) || v > today || v < '2000-01-01') throw bad('Invalid as_of');
  return v;
}
function periodParam(url, name) {
  const v = url.searchParams.get(name);
  if (v == null) return undefined;
  if (!/^\d{4}(-(0[1-9]|1[0-2]|S[12]))?$/.test(v) || v < '2000') throw bad('Invalid ' + name);
  return v;
}
function modelParam(url) {
  const m = MODEL.get(url.searchParams.get('model') || '');
  if (!m) throw new HttpError(404, 'Unknown model');
  return m;
}
const yearsBack = (asOf, n) => String(Number(asOf.slice(0, 4)) - n);

// ---------------------------------------------------------------- routes
async function compute(db, models, asOf, {from, to, knownAt = false, since} = {}) {
  const ids = models.filter(computable).flatMap(benchmarksOf);
  // Load from the earliest of the window and any index base period, so a fixed base is always available.
  const start = [since || from || yearsBack(asOf, 3), ...models.filter(m => m.index && m.base_period).map(m => m.base_period.slice(0, 4))].sort()[0];
  const series = ids.length ? await loadSeries(db, ids, start) : {};
  const computedAt = new Date().toISOString();
  return {series, results: models.map(m => [m, E.computeHistory(m, series, {asOf, from, to, knownAt, computedAt})])};
}

const envelope = (schema, asOf, extra) => ({schema, notice: MODELS_DOC.notice, engine_version: E.ENGINE_VERSION,
  as_of: asOf, computed_at: new Date().toISOString(), ...extra});

const companyCard = c => ({id: c.id, name: c.name, country: c.country,
  exposures: c.exposures.map(x => ({...x, status: MODEL.get(x.model)?.status || 'unknown'})), gaps: c.gaps || []});

export async function route(url, db) {
  const name = url.pathname.slice(P.length);
  const asOf = asOfParam(url);
  if (name === 'model_status') {
    return envelope('nordl.economics.model_status.v1', asOf, {models: MODELS.map(m => ({id: m.id, version: m.version, label: m.label,
      industry: m.industry, status: m.status, unit: m.unit, kind: m.kind, method: m.method, inputs: m.inputs, assumptions: m.assumptions,
      limitations: m.limitations || [], missing: m.missing || []}))});
  }
  if (name === 'overview') {
    const {series, results} = await compute(db, MODELS, asOf);
    const industries = [...new Set(MODELS.map(m => m.industry))];
    return envelope('nordl.economics.overview.v1', asOf, {
      benchmarks: benchmarkStrip(series, asOf),
      models: results.map(([m, r]) => summarise(m, r, asOf)),
      industries: industries.map(i => ({id: i, models: MODELS.filter(m => m.industry === i).map(m => m.id)})),
      companies: COMPANIES.map(companyCard)});
  }
  if (name === 'industry') {
    const id = url.searchParams.get('id') || '';
    const ms = MODELS.filter(m => m.industry === id);
    if (!ms.length) throw new HttpError(404, 'Unknown industry');
    const {results} = await compute(db, ms, asOf);
    return envelope('nordl.economics.industry.v1', asOf, {industry: id, models: results.map(([m, r]) => summarise(m, r, asOf))});
  }
  if (name === 'company') {
    const c = COMPANIES.find(x => x.id === url.searchParams.get('id'));
    if (!c) throw new HttpError(404, 'Unknown company');
    const ms = c.exposures.map(x => MODEL.get(x.model)).filter(Boolean);
    const {results} = await compute(db, ms, asOf);
    return envelope('nordl.economics.company.v1', asOf, {company: companyCard(c), panels: results.map(([m, r], k) => {
      const s = summarise(m, r, asOf);
      const main = m.inputs.find(i => i.key !== 'fx');
      return {...s, segment: c.exposures[k].segment, history: r.periods.slice(-36).map(p => [p.period, p.value]),
        sensitivity: E.sensitivity(m, r), break_even: main && s.latest ? {input: main.key, value: E.breakEven(m, r, main.key)} : null};
    })});
  }
  if (name === 'history') {
    const m = modelParam(url);
    const from = periodParam(url, 'from') || yearsBack(asOf, 5), to = periodParam(url, 'to');
    if (from < yearsBack(asOf, 15)) throw bad('from is more than 15 years back');
    if (to && to < from) throw bad('to before from');
    const knownAt = url.searchParams.get('known_at') === '1';
    const {results} = await compute(db, [m], asOf, {from, to, knownAt});
    const r = results[0][1];
    return envelope('nordl.economics.history.v1', asOf, {result: {...r, periods: r.periods.slice(-2000)}, freshness: freshness(r, asOf)});
  }
  if (name === 'scenario') {
    // Baseline inputs only; the scenario maths runs client-side with the same engine.
    const m = modelParam(url);
    const {results} = await compute(db, [m], asOf);
    const r = results[0][1], last = E.latest(r);
    return envelope('nordl.economics.scenario.v1', asOf, {model: {id: m.id, version: m.version, label: m.label, unit: m.unit,
      method: m.method, status: m.status, limitations: m.limitations || []},
      baseline: last ? {period: last.period, value: last.value, inputs: last.inputs} : null,
      assumptions: m.assumptions, coverage: r.coverage, missing: r.missing_inputs || m.missing || []});
  }
  if (name === 'coverage') {
    const used = new Set(MODELS.flatMap(benchmarksOf));
    const series = await loadSeries(db, BENCH.map(b => b.id), yearsBack(asOf, 3));
    return envelope('nordl.economics.coverage.v1', asOf, {
      benchmarks: BENCH.map(b => {
        const rows = series[b.id]?.rows || [];
        const keys = rows.map(r => r.period ?? r.date).sort();
        return {id: b.id, label: b.label, series_id: b.series_id, source: b.source, licence: b.licence, frequency: b.frequency,
          used_by_models: used.has(b.id), observations_3y: rows.length, first: keys[0] || null, last: keys.at(-1) || null};
      }),
      models: MODELS.map(m => ({id: m.id, status: m.status, missing: m.missing || [],
        missing_benchmarks: computable(m) ? benchmarksOf(m).filter(id => !series[id]) : []}))});
  }
  throw new HttpError(404, 'Not found');
}

export async function readEconomics(url, db, cache = globalThis.caches?.default) {
  // Cache key carries only the URL: callers are authorised before this point and responses hold no caller data.
  const key = new Request(url.toString(), {method: 'GET'});
  if (cache) { const hit = await cache.match(key); if (hit) return hit; }
  try {
    const res = body(await route(url, db));
    if (cache) {
      const copy = new Response(res.clone().body, {headers: {'Content-Type': 'application/json', 'Cache-Control': 's-maxage=' + CACHE_SECONDS}});
      await cache.put(key, copy);
    }
    return res;
  } catch (e) {
    if (e.status) return body({error: e.message}, e.status, false);
    throw e;
  }
}

function round(v, d = 6) { const f = 10 ** d; return Math.round(v * f) / f; }
