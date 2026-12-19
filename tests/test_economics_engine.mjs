import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {computeHistory, aggregate, convert, periodOf, periodEnd, sensitivity, breakEven, explainChange, latest, MMBTU_PER_MWH}
  from '../economics-engine.mjs';

const MODELS = JSON.parse(readFileSync(new URL('../models/economics/models.json', import.meta.url), 'utf8')).models;
const BENCH = JSON.parse(readFileSync(new URL('../models/economics/benchmarks.json', import.meta.url), 'utf8')).benchmarks;
const model = id => MODELS.find(m => m.id === id);
const meta = id => BENCH.find(b => b.id === id);
const S = (id, rows) => ({[id]: {meta: meta(id), rows}});
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('registry: every model input resolves to a benchmark with a known unit path', () => {
  const ids = new Set(BENCH.map(b => b.id));
  assert.equal(ids.size, BENCH.length, 'duplicate benchmark id');
  for (const m of MODELS) {
    assert.match(m.id, /^[a-z_]+\.[a-z_0-9]+$/);
    assert.ok(['ready', 'partial', 'blocked'].includes(m.status));
    for (const i of m.inputs) {
      for (const id of i.ratio || [i.benchmark]) assert.ok(ids.has(id), m.id + ' -> ' + id);
      if (!i.ratio && i.key !== 'fx') convert(1, meta(i.benchmark).unit, i.unit, 1.1);  // throws if no path
    }
    for (const a of m.assumptions) assert.ok(a.label, m.id + ' assumption without label');
    if (m.status !== 'ready') assert.ok((m.missing || []).length, m.id + ' must name what is missing');
    assert.doesNotMatch(m.label + ' ' + (m.method || ''), /profit|EBITDA|forecast/i, m.id + ' wording');
  }
});

test('periods and units', () => {
  assert.equal(periodOf('2026-07-03', 'month'), '2026-07');
  assert.equal(periodOf('2026-07', 'half'), '2026-S2');
  assert.equal(periodOf('2026-S1', 'year'), '2026');
  assert.throws(() => periodOf('2026-S1', 'month'));
  assert.equal(periodEnd('2024-02'), '2024-02-29');
  assert.equal(periodEnd('2026-S1'), '2026-06-30');
  close(convert(2, 'USD/gal', 'USD/bbl'), 84);
  close(convert(0.05, 'EUR/kWh', 'EUR/MWh'), 50);
  close(convert(10, 'USD/MMBtu', 'USD/MWh'), 10 * MMBTU_PER_MWH);
  close(convert(50, 'EUR/MWh', 'USD/MWh', 1.1), 55);
  assert.throws(() => convert(1, 'EUR/MWh', 'USD/MWh'));
  assert.throws(() => convert(1, 'USD/t', 'USD/bbl'));
});

test('aggregate: daily to monthly mean, missing and withheld values skipped, no look-ahead', () => {
  const rows = [{date: '2026-11-02', value: 10}, {date: '2026-11-03', value: 20}, {date: '2026-11-04', value: 0},
    {date: '2026-11-05', value: NaN}, {date: '2026-12-01', value: 99}];
  const m = aggregate(rows, 'month', '2026-11-30');
  assert.deepEqual([...m.keys()], ['2026-11']);
  assert.deepEqual(m.get('2026-11'), {value: 15, n: 2, first: '2026-11-02', last: '2026-11-03'});
  // a monthly value is not usable before its month has ended
  assert.equal(aggregate([{period: '2026-11', value: 5}], 'month', '2026-11-20').size, 0);
  // known-at: published after asOf is excluded only when asked
  const pub = [{period: '2026-10', value: 5, retrieved_at: '2026-11-04T00:00:00Z'}];
  assert.equal(aggregate(pub, 'month', '2026-11-01', {knownAt: true}).size, 0);
  assert.equal(aggregate(pub, 'month', '2026-11-01').size, 1);
});

test('refining 3:2:1 matches a hand calculation and carries provenance', () => {
  const r = computeHistory(model('refining.crack321'), {
    ...S('brent', [{date: '2026-12-15', value: 80}]),
    ...S('gasoline', [{date: '2026-12-15', value: 2.1}]),
    ...S('heating_oil', [{date: '2026-12-15', value: 2.5}])
  }, {computedAt: '2026-12-19T00:00:00Z'});
  // (2*88.2 + 105 - 240)/3 = 13.8
  close(latest(r).value, 13.8);
  assert.equal(r.frequency, 'day');
  assert.equal(r.kind, 'observed');
  assert.equal(r.coverage, 'complete');
  const g = latest(r).inputs.find(i => i.key === 'gasoline');
  assert.deepEqual([g.native_unit, g.unit, g.value, g.series_id, g.source], ['USD/gal', 'USD/bbl', 88.2, 'FUEL-GASOLINE', 'EIA']);
  assert.ok(r.limitations.length);
});

test('mixed frequencies align to the coarsest; partial periods never computed', () => {
  const r = computeHistory(model('aluminium.power_contribution'), {
    ...S('aluminium', [{period: '2026-01', value: 2600}, {period: '2026-02', value: 2700}, {period: '2026-07', value: 2800}]),
    ...S('ind_power_no', [{period: '2026-S1', value: 0.05}]),
    // EUR/USD = (NOK per EUR) / (NOK per USD); 11 / 10 = 1.1. A date with only one leg is dropped.
    ...S('eur_nok', [{date: '2026-01-05', value: 11}, {date: '2026-05-05', value: 11}, {date: '2026-05-06', value: 50}, {date: '2026-08-05', value: 12}]),
    ...S('usd_nok', [{date: '2026-01-05', value: 10}, {date: '2026-05-05', value: 10}, {date: '2026-08-05', value: 10}])
  }, {asOf: '2026-12-19'});
  assert.equal(r.periods[0].inputs.find(i => i.key === 'fx').benchmark, 'eur_nok/usd_nok');
  assert.equal(r.frequency, 'half');
  assert.deepEqual(r.periods.map(p => p.period), ['2026-S1']);  // S2 has no power observation
  // 2650 - 14.5 * 50 * 1.1 = 1852.5
  close(r.periods[0].value, 1852.5);
  assert.equal(r.coverage, 'partial');
  assert.ok(r.missing.includes('alumina'));
});

test('scenario overrides are labelled; break-even and sensitivity are linear', () => {
  const m = model('fertiliser.urea_gas');
  const series = {...S('urea', [{period: '2026-11', value: 400}]), ...S('gas_eu', [{period: '2026-11', value: 10}])};
  const base = computeHistory(m, series, {asOf: '2026-12-19'});
  close(latest(base).value, 400 - 22 * 10);
  assert.equal(base.kind, 'estimated');
  assert.ok(base.assumptions.every(a => a.label));
  const sc = computeHistory(m, series, {asOf: '2026-12-19', overrides: {gas_per_t: 25}});
  assert.equal(sc.kind, 'scenario');
  close(latest(sc).value, 150);
  close(breakEven(m, base, 'gas'), 400 / 22);
  const sens = sensitivity(m, base);
  close(sens.find(s => s.key === 'urea').delta, 40);
  close(sens.find(s => s.key === 'gas').delta, -22);
});

test('index model uses the first period as base; explanation is reproducible', () => {
  const m = model('mining.metal_basket');
  const rows = (a, b) => [{period: '2026-10', value: a}, {period: '2026-11', value: b}];
  const series = {...S('copper', rows(10000, 11000)), ...S('zinc', rows(3000, 3000)), ...S('lead', rows(2000, 2000)), ...S('nickel', rows(16000, 16000))};
  const r = computeHistory(m, series, {asOf: '2026-12-19'});
  assert.equal(r.base_period, '2026-10');
  close(r.periods[0].value, 100);
  close(r.periods[1].value, 102.5);
  const e1 = explainChange(m, r, '2026-10', '2026-11'), e2 = explainChange(m, r, '2026-10', '2026-11');
  assert.deepEqual(e1, e2);
  assert.equal(e1.parts[0].key, 'copper');
  assert.match(e1.text, /rose from 100 to 102\.5 index/);
  assert.doesNotMatch(e1.text, /profit|EBITDA|forecast/i);
});

test('airline jet fuel cost converts USD/gal to USD/bbl and keeps its EIA provenance', () => {
  const r = computeHistory(model('airlines.jet_fuel'), S('jet_fuel', [
    {date: '2026-12-12', value: 2.0}, {date: '2026-12-15', value: 2.25}
  ]), {computedAt: '2026-12-19T00:00:00Z'});
  close(latest(r).value, 94.5);
  assert.equal(r.periods.length, 2);
  assert.equal(r.kind, 'observed');
  const j = latest(r).inputs[0];
  assert.deepEqual([j.native_unit, j.unit, j.series_id, j.source], ['USD/gal', 'USD/bbl', 'FUEL-JET-USGC', 'EIA']);
  assert.equal(computeHistory(model('airlines.jet_fuel'), {}).coverage, 'missing_inputs');
});

test('signed power prices keep negative days; spark spread before carbon by hand', () => {
  assert.equal(meta('power_dk1').signed, true);
  const r = computeHistory(model('power.spark_spread'), {
    ...S('power_dk1', [{date: '2026-05-04', value: 60}, {date: '2026-05-05', value: -20}, {date: '2026-05-06', value: 80}]),
    ...S('gas_eu', [{period: '2026-05', value: 10}]),
    ...S('eur_nok', [{date: '2026-05-04', value: 11.5}]),
    ...S('usd_nok', [{date: '2026-05-04', value: 10.0}])
  }, {computedAt: '2026-12-19T00:00:00Z'});
  // power mean (60 - 20 + 80) / 3 = 40; gas 10 USD/MMBtu x 3.412142 / 1.15 = 29.6708 EUR/MWh_th; / 0.5 = 59.3416
  close(latest(r).value, 40 - 10 * MMBTU_PER_MWH / 1.15 / 0.5, 1e-6);
  assert.equal(r.frequency, 'month');
  // an unsigned benchmark still drops non-positive values
  const crack = computeHistory(model('refining.crack321'), {
    ...S('brent', [{date: '2026-12-15', value: -1}]), ...S('gasoline', [{date: '2026-12-15', value: 2}]), ...S('heating_oil', [{date: '2026-12-15', value: 2}])});
  assert.equal(crack.periods.length, 0);
});

test('clean spark spread: carbon cost per MWh of power from the auction price, by hand', () => {
  assert.equal(meta('eua_auction').api, 'carbon');
  const r = computeHistory(model('power.clean_spark'), {
    ...S('power_dk1', [{date: '2026-05-04', value: 60}, {date: '2026-05-05', value: 20}]),
    ...S('gas_eu', [{period: '2026-05', value: 10}]),
    ...S('eur_nok', [{date: '2026-05-04', value: 11.5}]),
    ...S('usd_nok', [{date: '2026-05-04', value: 10.0}]),
    ...S('eua_auction', [{date: '2026-05-04', value: 70}, {date: '2026-05-06', value: 80}])
  }, {computedAt: '2026-12-19T00:00:00Z'});
  // power 40; gas 10 x 3.412142 / 1.15 / 0.5; carbon mean 75 EUR/t x 0.202 t/MWh_th / 0.5 = 30.3 EUR/MWh_e
  close(latest(r).value, 40 - 10 * MMBTU_PER_MWH / 1.15 / 0.5 - 75 * 0.202 / 0.5, 1e-6);
  assert.equal(r.frequency, 'month');
  assert.equal(r.coverage, 'complete');
  assert.equal(computeHistory(model('power.clean_spark'), {...S('power_dk1', [{date: '2026-05-04', value: 60}])}).coverage, 'missing_inputs');
});

test('USGS cents per pound convert to USD per tonne; annual silicon model by hand', () => {
  close(convert(100, 'USc/lb', 'USD/t'), 2204.62262);
  const r = computeHistory(model('silicon.metal_power'), {
    ...S('silicon_metal', [{period: '2024', value: 150}]),
    ...S('ind_power_no', [{period: '2024-S1', value: 0.06}, {period: '2024-S2', value: 0.08}]),
    ...S('eur_nok', [{date: '2024-06-03', value: 11.5}]),
    ...S('usd_nok', [{date: '2024-06-03', value: 10.0}])
  }, {computedAt: '2026-12-19T00:00:00Z'});
  // 1.5 USD/lb x 2204.62262 = 3306.93; power mean 70 EUR/MWh x 12 x 1.15 = 966
  close(latest(r).value, 3306.93393 - 966, 1e-3);
  assert.equal(r.frequency, 'year');
  assert.equal(latest(r).period, '2024');
});

test('missing benchmark and blocked models do not fabricate values', () => {
  const r = computeHistory(model('refining.crack321'), S('brent', [{date: '2026-12-15', value: 80}]));
  assert.equal(r.coverage, 'missing_inputs');
  assert.deepEqual(r.missing_inputs, ['gasoline', 'heating_oil']);
  assert.equal(r.periods.length, 0);
  const b = computeHistory(model('shipping.tc_bunker'), {});
  assert.equal(b.coverage, 'blocked');
  assert.ok(b.missing.length);
});

test('reproducible: same inputs give an identical envelope', () => {
  const m = model('steel.input_cost');
  const series = {...S('iron_ore', [{period: '2026-11', value: 100}]), ...S('coal_aus', [{period: '2026-11', value: 120}])};
  const opts = {asOf: '2026-12-19', computedAt: '2026-12-19T00:00:00Z'};
  assert.equal(JSON.stringify(computeHistory(m, series, opts)), JSON.stringify(computeHistory(m, series, opts)));
  close(latest(computeHistory(m, series, opts)).value, 1.6 * 100 + 0.8 * 120);
});

test('index with a fixed base period does not depend on the query window', () => {
  const m = model('mining.metal_basket');
  assert.equal(m.base_period, '2025-01');
  const rows = (a, b, c) => [{period: '2025-01', value: a}, {period: '2026-10', value: b}, {period: '2026-11', value: c}];
  const series = {...S('copper', rows(10000, 11000, 12000)), ...S('zinc', rows(3000, 3000, 3000)),
    ...S('lead', rows(2000, 2000, 2000)), ...S('nickel', rows(16000, 16000, 16000))};
  const all = computeHistory(m, series, {asOf: '2026-12-19'});
  const late = computeHistory(m, series, {asOf: '2026-12-19', from: '2026-11'});
  assert.equal(late.base_period, '2025-01');
  assert.equal(latest(all).value, latest(late).value);
  close(latest(late).value, 105);
  assert.deepEqual(late.base_values, {copper: 10000, zinc: 3000, lead: 2000, nickel: 16000});
  close(sensitivity(m, late).find(s => s.key === 'copper').delta, 0.25 * 100 * 1200 / 10000);
});
