// CE02: Nordl industrial economics engine. Pure functions, no I/O: callers pass series rows and receive
// provenance-carrying results. Shared by the Energy page, the Market Data Worker and the export.
//
// Rules enforced here:
//  - Results align to the coarsest input frequency; nothing is interpolated.
//  - A period is computed only when every input has at least one usable observation inside it.
//  - Observations dated after `asOf` are ignored (no look-ahead); an unfinished period is flagged.
//  - Zero, negative or non-finite values are treated as missing (Eurostat withholds with 0).
//  - Every result says what it is (observed / estimated / scenario) and is never called profit.
export const ENGINE_VERSION = '1.0.0';

const RANK = {day: 0, month: 1, half: 2, year: 3};
export const MMBTU_PER_MWH = 3.412142;
const GAL_PER_BBL = 42;
const LB_PER_T = 2204.62262;  // avoirdupois pounds per metric tonne

// ---------------------------------------------------------------- periods
export function periodOf(key, frequency) {
  // key: 'YYYY-MM-DD' | 'YYYY-MM' | 'YYYY-S1' | 'YYYY'
  const y = key.slice(0, 4);
  if (frequency === 'year') return y;
  if (/^\d{4}-S[12]$/.test(key)) { if (frequency === 'half') return key; throw Error('cannot refine ' + key + ' to ' + frequency); }
  if (key.length === 4) throw Error('cannot refine ' + key + ' to ' + frequency);
  const m = Number(key.slice(5, 7));
  if (frequency === 'half') return y + (m <= 6 ? '-S1' : '-S2');
  if (frequency === 'month') return key.slice(0, 7);
  if (frequency === 'day' && key.length === 10) return key;
  throw Error('cannot map ' + key + ' to ' + frequency);
}

export function periodEnd(period) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(period)) return period;
  if (/^\d{4}-\d{2}$/.test(period)) {
    const [y, m] = period.split('-').map(Number);
    return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  }
  if (/^\d{4}-S1$/.test(period)) return period.slice(0, 4) + '-06-30';
  if (/^\d{4}-S2$/.test(period)) return period.slice(0, 4) + '-12-31';
  if (/^\d{4}$/.test(period)) return period + '-12-31';
  throw Error('bad period ' + period);
}

function frequencyOfKey(key) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(key)) return 'day';
  if (/^\d{4}-\d{2}$/.test(key)) return 'month';
  if (/^\d{4}-S[12]$/.test(key)) return 'half';
  if (/^\d{4}$/.test(key)) return 'year';
  throw Error('bad period ' + key);
}

export function coarsest(frequencies) {
  return frequencies.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'day');
}

// ---------------------------------------------------------------- units
// Convert a value in `from` to `to`. `fx` is USD per EUR for the same period when currencies differ.
export function convert(value, from, to, fx) {
  if (from === to) return value;
  const [fc, fu] = from.split('/'), [tc, tu] = to.split('/');
  let v = value;
  if (fu !== tu) {
    const per = {
      'gal>bbl': GAL_PER_BBL, 'lb>t': LB_PER_T, 'kWh>MWh': 1000, 'MMBtu>MWh': MMBTU_PER_MWH, 'GJ>MWh': 3.6, 'MWh>MMBtu': 1 / MMBTU_PER_MWH
    }[fu + '>' + tu];
    if (per == null) throw Error('no unit conversion ' + from + ' -> ' + to);
    v *= per;
  }
  if (fc === 'USc' && tc === 'USD') return v / 100;  // US cents to dollars, no FX
  if (fc !== tc) {
    if (!Number.isFinite(fx) || fx <= 0) throw Error('FX required for ' + from + ' -> ' + to);
    if (fc === 'EUR' && tc === 'USD') v *= fx; else if (fc === 'USD' && tc === 'EUR') v /= fx;
    else throw Error('no currency conversion ' + fc + ' -> ' + tc);
  }
  return v;
}

// ---------------------------------------------------------------- alignment
// rows: [{period|date, value}] in the benchmark's native frequency. Returns Map period -> {value, n, first, last}.
export function aggregate(rows, frequency, asOf, {knownAt = false, signed = false} = {}) {
  const out = new Map();
  for (const r of rows) {
    const key = r.period ?? r.date;
    const v = r.value;
    if (typeof key !== 'string' || typeof v !== 'number' || !Number.isFinite(v) || (!signed && v <= 0)) continue;  // only signed benchmarks (power prices) may be <= 0
    if (asOf && periodEnd(key) > asOf && frequencyOfKey(key) !== 'day') continue;  // coarse period not yet complete at asOf
    if (asOf && frequencyOfKey(key) === 'day' && key > asOf) continue;
    if (knownAt && asOf && typeof r.retrieved_at === 'string' && r.retrieved_at.slice(0, 10) > asOf) continue;  // published later
    const p = periodOf(key, frequency);
    const a = out.get(p) || {sum: 0, n: 0, first: key, last: key};
    a.sum += v; a.n += 1;
    if (key < a.first) a.first = key;
    if (key > a.last) a.last = key;
    out.set(p, a);
  }
  return new Map([...out].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([p, a]) => [p, {value: a.sum / a.n, n: a.n, first: a.first, last: a.last}]));
}

// ---------------------------------------------------------------- formulas (linear in each input)
const FORMULAS = {
  'refining.crack321': (x) => (2 * x.gasoline + x.distillate - 3 * x.crude) / 3,
  'upstream.benchmark_revenue': (x, a) => (1 - a.gas_share) * x.oil + a.gas_share * x.gas * a.mmbtu_per_boe,
  'fertiliser.urea_gas': (x, a) => x.urea - a.gas_per_t * x.gas,
  'aluminium.power_contribution': (x, a) => x.aluminium - a.mwh_per_t * x.power * x.fx,
  'steel.input_cost': (x, a) => a.ore_per_t * x.iron_ore + a.coal_per_t * x.coal,
  'datacentre.power_cost': (x, a) => x.power * a.pue,
  'power.spark_spread': (x, a) => x.power - x.gas / a.efficiency,
  'power.clean_spark': (x, a) => x.power - x.gas / a.efficiency - x.carbon * a.emission_factor / a.efficiency,
  'airlines.jet_fuel': (x) => x.jet,
  'power.capture_price': (x) => x.wind,
  'silicon.metal_power': (x, a) => x.silicon - a.mwh_per_t * x.power * x.fx,
  'silicon.ferrosilicon_power': (x, a) => a.si_share * x.fesi - a.mwh_per_t * x.power * x.fx,
  'aluminium.smelter_contribution': (x, a) => x.aluminium - a.alumina_per_t * x.alumina - a.mwh_per_t * x.power * x.fx,
  'steel.eaf_input_cost': (x, a) => a.scrap_per_t * x.scrap + a.mwh_per_t * x.power * x.fx,
  'mining.metal_basket': (x, a, base) => 100 * ['copper', 'zinc', 'lead', 'nickel'].reduce((s, k) => s + a['w_' + k] * x[k] / base[k], 0)
};

export function assumptionsOf(model, overrides = {}) {
  const out = {};
  for (const a of model.assumptions) out[a.key] = Object.hasOwn(overrides, a.key) ? Number(overrides[a.key]) : a.value;
  return out;
}

// ---------------------------------------------------------------- compute
// series: {benchmarkId: {rows, meta}} where meta comes from benchmarks.json (unit, frequency, source, licence, series_id).
export function computeHistory(model, series, {asOf, frequency, from, to, overrides = {}, computedAt, knownAt = false} = {}) {
  const envelopeBase = {
    model_id: model.id, model_version: model.version, engine_version: ENGINE_VERSION,
    label: model.label, industry: model.industry, unit: model.unit,
    status: model.status, limitations: model.limitations || [], missing: model.missing || [],
    computed_at: computedAt || new Date().toISOString(), as_of: asOf || null
  };
  const fn = FORMULAS[model.id];
  if (model.status === 'blocked' || !fn) return {...envelopeBase, coverage: 'blocked', periods: []};
  // An input is one benchmark, or a cross rate of two (`ratio: [a, b]` = a / b per observation date).
  const metas = model.inputs.map(i => {
    if (i.ratio) {
      const [a, b] = i.ratio.map(id => series[id]);
      if (!a || !b) return null;
      return {...i, benchmark: i.ratio.join('/'), meta: {series_id: a.meta.series_id + ' / ' + b.meta.series_id, source: a.meta.source,
        licence: a.meta.licence, unit: i.unit, frequency: coarsest([a.meta.frequency, b.meta.frequency])}, rows: crossRows(a.rows, b.rows)};
    }
    const s = series[i.benchmark];
    if (!s) return null;
    return {...i, meta: s.meta, rows: s.rows};
  });
  const absent = model.inputs.flatMap((i, k) => metas[k] ? [] : (i.ratio ? i.ratio.filter(id => !series[id]) : [i.benchmark]));
  if (absent.length) return {...envelopeBase, coverage: 'missing_inputs', missing_inputs: absent, periods: []};
  const freq = frequency || coarsest(metas.map(m => m.meta.frequency));
  if (metas.some(m => RANK[m.meta.frequency] > RANK[freq])) throw Error('frequency finer than an input');
  const aligned = metas.map(m => aggregate(m.rows, freq, asOf, {knownAt, signed: m.meta.signed === true}));
  const fxIdx = metas.findIndex(m => m.key === 'fx');
  const assumptions = assumptionsOf(model, overrides);
  const overridden = Object.keys(overrides).length > 0;
  const periods = [...aligned[0].keys()].filter(p => aligned.every(a => a.has(p)) && (!from || p >= from) && (!to || p <= to));
  // Index models use a fixed base period from the registry, so the value does not depend on the query window;
  // without one (or when it has no common observation) the first period in the window is the base.
  const common = p => aligned.every(a => a.has(p));
  const basePeriod = model.index ? (model.base_period && common(model.base_period) ? model.base_period : periods[0]) : undefined;
  const valuesAt = p => Object.fromEntries(metas.map((m, k) => {
    const a = aligned[k].get(p), fx = fxIdx >= 0 ? aligned[fxIdx].get(p).value : undefined;
    return [m.key, m.key === 'fx' ? a.value : convert(a.value, m.meta.unit, m.unit, fx)];
  }));
  const base = basePeriod ? valuesAt(basePeriod) : null;
  const out = [];
  for (const p of periods) {
    const x = {}, inputs = [];
    for (const [k, m] of metas.entries()) {
      const a = aligned[k].get(p);
      const fx = fxIdx >= 0 ? aligned[fxIdx].get(p).value : undefined;
      x[m.key] = m.key === 'fx' ? a.value : convert(a.value, m.meta.unit, m.unit, fx);
      inputs.push({key: m.key, benchmark: m.benchmark, series_id: m.meta.series_id, source: m.meta.source, licence: m.meta.licence,
        native_unit: m.meta.unit, unit: m.unit, value: round(x[m.key]), observations: a.n, first_observed: a.first, last_observed: a.last});
    }
    const value = fn(x, assumptions, base);
    if (!Number.isFinite(value)) continue;
    out.push({period: p, value: round(value), inputs,
      complete: !asOf || periodEnd(p) <= asOf});
  }
  return {
    ...envelopeBase, frequency: freq,
    kind: overridden ? 'scenario' : model.kind,
    assumptions: model.assumptions.map(a => ({...a, value: assumptions[a.key], overridden: Object.hasOwn(overrides, a.key)})),
    coverage: out.length ? (model.status === 'partial' ? 'partial' : 'complete') : 'no_common_period',
    base_period: model.index && out.length ? basePeriod : undefined,
    base_values: model.index && out.length ? Object.fromEntries(Object.entries(base).map(([k, v]) => [k, round(v)])) : undefined,
    periods: out
  };
}

// Cross rate on matching keys only (no carrying forward).
export function crossRows(a, b) {
  const den = new Map(b.map(r => [r.period ?? r.date, r.value]));
  return a.flatMap(r => {
    const k = r.period ?? r.date, d = den.get(k);
    return typeof d === 'number' && d > 0 && typeof r.value === 'number' && r.value > 0 ? [{date: r.date, period: r.period, value: r.value / d}] : [];
  });
}

export const latest = (result) => result.periods.at(-1) || null;

// ±pct sensitivity of the latest value to each input and each assumption, holding the rest.
export function sensitivity(model, result, pct = 0.1) {
  const fn = FORMULAS[model.id];
  const last = latest(result);
  if (!fn || !last) return [];
  const x = Object.fromEntries(last.inputs.map(i => [i.key, i.value]));
  const a = Object.fromEntries(result.assumptions.map(r => [r.key, r.value]));
  const baseVals = model.index ? result.base_values : null;
  const v0 = fn(x, a, baseVals);
  const rows = [];
  for (const k of Object.keys(x)) {
    const up = fn({...x, [k]: x[k] * (1 + pct)}, a, baseVals);
    rows.push({key: k, kind: 'input', change_pct: pct * 100, delta: round(up - v0)});
  }
  for (const k of Object.keys(a)) {
    if (!a[k]) continue;
    const up = fn(x, {...a, [k]: a[k] * (1 + pct)}, baseVals);
    rows.push({key: k, kind: 'assumption', change_pct: pct * 100, delta: round(up - v0)});
  }
  return rows.sort((p, q) => Math.abs(q.delta) - Math.abs(p.delta));
}

// Value of one input at which the latest result is zero (formulas are linear in each input).
export function breakEven(model, result, key) {
  const fn = FORMULAS[model.id];
  const last = latest(result);
  if (!fn || !last || model.index) return null;
  const x = Object.fromEntries(last.inputs.map(i => [i.key, i.value]));
  const a = Object.fromEntries(result.assumptions.map(r => [r.key, r.value]));
  const f0 = fn({...x, [key]: 0}, a), f1 = fn({...x, [key]: 1}, a);
  const slope = f1 - f0;
  if (!slope) return null;
  return round(-f0 / slope);
}

// CE07: deterministic explanation of the change between two periods, ranked by contribution.
export function explainChange(model, result, fromPeriod, toPeriod) {
  const fn = FORMULAS[model.id];
  const A = result.periods.find(p => p.period === fromPeriod), B = result.periods.find(p => p.period === toPeriod);
  if (!fn || !A || !B) return null;
  const a = Object.fromEntries(result.assumptions.map(r => [r.key, r.value]));
  const baseVals = model.index ? result.base_values : null;
  const xa = Object.fromEntries(A.inputs.map(i => [i.key, i.value]));
  const xb = Object.fromEntries(B.inputs.map(i => [i.key, i.value]));
  const v0 = fn(xa, a, baseVals);
  const parts = Object.keys(xa).map(k => ({key: k, from: xa[k], to: xb[k], change_pct: xa[k] ? round(100 * (xb[k] - xa[k]) / xa[k], 2) : null,
    contribution: round(fn({...xa, [k]: xb[k]}, a, baseVals) - v0)})).sort((p, q) => Math.abs(q.contribution) - Math.abs(p.contribution));
  const delta = round(B.value - A.value);
  const lead = parts[0];
  const dir = delta > 0 ? 'rose' : delta < 0 ? 'fell' : 'was unchanged';
  const text = `${model.label} ${dir} from ${fmt(A.value)} to ${fmt(B.value)} ${model.unit} between ${fromPeriod} and ${toPeriod}` +
    (lead && delta ? `; the largest contribution was ${lead.key} (${lead.change_pct > 0 ? '+' : ''}${lead.change_pct}%), worth ${lead.contribution > 0 ? '+' : ''}${fmt(lead.contribution)} ${model.unit}.` : '.');
  return {from: fromPeriod, to: toPeriod, delta, parts, text, interaction: round(delta - parts.reduce((s, p) => s + p.contribution, 0))};
}

function round(v, d = 6) { const f = 10 ** d; return Math.round(v * f) / f; }
function fmt(v) { return Number(v).toLocaleString('en-GB', {maximumFractionDigits: 2}); }
