// Company economics in words. No browser. Fixed figures for the sentences; the real file must also give a sentence for every figure it has.
const a = require('node:assert/strict'), C = require('../company-answer.js'), real = require('../data/economics-v1.json');
const M = (id, period, value, x, k = {}, more = {}) => ({ model_id: id, label: id, unit: 'u', latest: { period, value, inputs: Object.entries(x).map(([key, v]) => ({ key, value: v })) }, assumptions: Object.entries(k).map(([key, v]) => ({ key, value: v })), ...more });
const spark = M('power.clean_spark', '2026-11', 24.82, { power: 234.7, gas: 87.5, carbon: 86.33 }, { efficiency: .5, emission_factor: .202 }, { previous: { period: '2026-10', value: -48.5 } });
let s = C.say(spark); a.equal(s.period, 'November 2026'); a.equal(s.left.text, '24.8 EUR per MWh'); a.equal(s.left.after, 'left after gas and carbon'); a.equal(s.prev, 'October 2026: 48.5 short.'); a.match(s.note, /every hour of the month.*dear hours/); a.match(s.text, /234\.7.*175\.0.*34\.9/);
s = C.say(M('fertiliser.urea_gas', '2026-11', -209.74, { urea: 414.4, gas: 28.37 }, { gas_per_t: 22 })); a.equal(s.left.text + ' ' + s.left.after, '210 USD a tonne short after the gas');
s = C.say(M('refining.crack321', '2026-12-22', 18.082, { crude: 93.05, gasoline: 96.768, distillate: 139.86 })); a.match(s.text, /93\.05.*111\.13/); a.equal(s.left.text, '18.08 USD a barrel');
s = C.say(M('refining.crack321', '2026-12-22', 25, { crude: 93.05, gasoline: 96.768, distillate: 139.86 })); a.equal(s.left, null, 'parts that do not add up to the value are not told as a sum');
s = C.say(M('steel.input_cost', '2026-11', 262.08, {})); a.equal(s.left, null); a.match(s.note, /^A cost/); a.equal(C.say({ model_id: 'x', latest: null }), null);
// the cause: a part that pulled the other way is never the cause
const crack = { unit: 'USD/bbl', previous: { period: '2026-12-21', value: 17.722 }, latest: { period: '2026-12-22', value: 18.082 }, explanation: { parts: [{ key: 'crude', contribution: -1.04 }, { key: 'distillate', contribution: .756 }, { key: 'gasoline', contribution: .644 }] } };
a.equal(C.cause(crack), 'rose from 17.72 to 18.08 USD/bbl, from 21 December 2026 to 22 December 2026. Heating oil (+0.76) and petrol (+0.64) lifted it; crude oil (\u22121.04) pulled it down.');
a.equal(C.change({ change_pct: -2.98, spark: [['2026-11', 1], ['2026-12', 1]] }, '2026-12-25T10:00:00'), '\u22123.0 %: average of December 2026 so far against November 2026');
a.equal(C.change({ change_pct: 23, spark: [['2025-S2', 1], ['2026-S1', 1]] }, '2026-12-25T'), '+23.0 %: average of the first half of 2026 against the second half of 2025');
// the two parts with a figure that does not fit, and nothing else
const X = (id, segment) => ({ id, exposures: [{ segment, model: 'power.capture_price' }, { segment: 'Other', model: 'm' }], gaps: [] }), P = ['Hydropower', 'Other'].map((segment, i) => ({ segment, model_id: i ? 'm' : 'power.capture_price' }));
const r = C.repair({ overview: { companies: [X('NHY.OL', 'Hydropower'), X('ORSTED.CO', 'Offshore wind')] }, companies: { 'NHY.OL': { company: X('NHY.OL', 'Hydropower'), panels: P } } });
a.deepEqual(r.overview.companies.map(c => [c.exposures.length, c.gaps]), [[1, ['Hydropower: we have no fitting figure.']], [2, []]]); a.equal(r.companies['NHY.OL'].panels.length, 1);
// the real file
for (const m of real.overview.models) if (m.latest) { const t = C.say(m); a.ok(t && t.period, m.model_id); if (C.LEFT[m.model_id]) a.ok(t.left, m.model_id + ': the parts add up to the value'); a.doesNotMatch(JSON.stringify(t), /NaN|undefined|Infinity|\bprofit|\bbuy|\bsell/i, m.model_id); }
console.log('ok');
