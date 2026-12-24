// Before and after a change to a real thing (world-map-change.js), against cases worked out by hand. The things are made up.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..');
require('../world-map-result.js'); require('../world-map-change.js');
const R = globalThis.NordlResult, N = globalThis.NordlChange, climate = JSON.parse(fs.readFileSync(path.join(root, 'data/world-map/nordic-climate-v1.json'), 'utf8'));
const near = (a, b, d, m) => assert.ok(a !== null && Math.abs(a - b) <= d, `${m || ''} ${a}, expected ${b} within ${d}`);
const world = structuredClone(climate); world.plants = { year: 2025, gramsPerKwh: { wind: 10, gas: 600, hydro: 20, nuclear: 5 } }; world.countries.Norway = { year: 2025, demandTwh: 100, madeTwh: 120, gramsPerKwh: 30, fullPowerShare: { wind: 30, hydro: 50 } };
const c = { climate: world, country: () => 'Norway' }, base = { source: 'Test source', date: '2026-09' };
const change = (of, was, now, more) => ({ id: 'x1', of, state: now ? 'changed' : 'closed', gone: false, was, now, ...base, ...more });
const one = (...a) => N.explain([change(...a)], c), rows = r => Object.fromEntries(r.changes[0].rows.map(x => [x.id, x])), v = x => [x.before.v, x.after.v, x.diff.v], kinds = x => [x.before.kind, x.after.kind, x.diff.kind];

{ // a wind farm from 100 to 150 MW: 100 × 8.76 × 30% = 262.8 GWh, 394.2 after; at 10 g per kWh 2,628 and 3,942 tonnes
  const r = one('plant', { kind: 'turbine', name: 'Test Hill', mw: 100 }, { kind: 'turbine', name: 'Test Hill', mw: 150 }), q = rows(r);
  v(q.energy).forEach((x, i) => near(x, [262.8, 394.2, 131.4][i], 1e-9)); v(q.climate).forEach((x, i) => near(x, [2628, 3942, 1314][i], 1e-6));
  assert.deepEqual(kinds(q.energy), ['estimated', 'estimated', 'estimated']);
  assert.equal(r.answer, 'Test Hill would make about 131 GWh more a year, and its CO₂ would rise by about 1,310 tonnes a year.');
  assert.ok(r.why.some(w => /0\.131% of the power Norway used in 2025/.test(w)));      // 131.4 of 100,000 GWh
  assert.deepEqual(v(q.ground), [null, null, null]); assert.equal(q.ground.diff.kind, 'not known'); assert.equal(q.energy.line, 'From 263 to 394 GWh a year'); assert.equal(q.energy.diff.text, '131 GWh a year more'); assert.equal(q.ground.line, 'Not known');
}
{ // a gas plant of 400 MW closed: 400 × 8.76 × 50% = 1,752 GWh and 1,051,200 tonnes gone. What replaces it is not claimed
  const r = one('plant', { kind: 'gas', name: 'Test Bay', mw: 400 }, null), q = rows(r);
  v(q.energy).forEach((x, i) => near(x, [1752, 0, -1752][i], 1e-9)); near(q.climate.diff.v, -1051200, 1e-3);
  assert.equal(r.answer, 'Without Test Bay, about 1,750 GWh a year is no longer made, and its CO₂ would fall by about 1.05 million tonnes a year.');
  assert.ok(r.why.some(w => /What would make the power instead is not known/.test(w)) && r.why.some(w => /closing it does not undo that/.test(w))); assert.equal(q.climate.line, 'From 1.05 million to 0 tonnes a year');
}
{ // gas becomes wind: 1,752 GWh at 600 g, then 1,051.2 GWh at 10 g
  const q = rows(one('plant', { kind: 'gas', name: 'A', mw: 400 }, { kind: 'turbine', name: 'A', mw: 400 })); near(q.energy.diff.v, -700.8, 1e-9); near(q.climate.diff.v, 10512 - 1051200, 1e-3);
}
{ // a real yearly figure is used before, and follows the size after; it says nothing about another kind of plant
  const real = { ...c, energy: () => ({ gwh: 500, year: 2025, source: 'Meter' }) }, was = { kind: 'nuclear', name: 'B', mw: 100 };
  let q = rows(N.explain([change('plant', was, { ...was, mw: 120 })], real)); assert.deepEqual(kinds(q.energy), ['source', 'estimated', 'estimated']); near(q.energy.after.v, 600, 1e-9);
  q = rows(N.explain([change('plant', was, null)], real)); assert.equal(q.energy.diff.v, -500);
  q = rows(N.explain([change('plant', was, { ...was, kind: 'turbine' })], real)); near(q.energy.after.v, 262.8, 1e-9);
  q = rows(N.explain([change('plant', was, null)], { ...c, energy: () => ({ gwh: 0, year: 2025, source: 'Meter' }) })); assert.deepEqual([q.energy.before.v, q.energy.before.kind], [0, 'source']);      // a plant that stood still
  for (const gwh of [null, NaN, -1]) { q = rows(N.explain([change('plant', was, null)], { ...c, energy: () => ({ gwh, year: 2025, source: 'Meter' }) })); assert.equal(q.energy.before.kind, 'estimated'); }
}
{ // hydro: more MW brings no more water. 51 to 102 MW is certain; the year after is not known, also when a real yearly figure is held
  const was = { kind: 'hydro', name: 'Test Falls', mw: 51 }, real = { ...c, energy: () => ({ gwh: 200, year: 2025, source: 'Meter' }) };
  let r = one('plant', was, { ...was, mw: 102 }), q = rows(r); assert.deepEqual(v(q.power), [51, 102, 51]); assert.deepEqual(kinds(q.power), ['source', 'yours', 'calculated']);
  near(q.energy.before.v, 51 * 8.76 * .5, 1e-9); for (const x of [q.energy, q.climate]) { assert.deepEqual([x.after.v, x.diff.v, x.after.kind], [null, null, 'not known']); assert.match(x.line, /before, then not known$/); }
  assert.equal(r.answer, 'Test Falls could give up to 102 MW at a time instead of 51 MW. How much more it would make in a year is not known.'); assert.ok(r.why.some(w => /depends on the water/.test(w)) && r.why.some(w => /no more water from a larger plant/.test(w))); assert.ok(!r.why.some(w => /size is not in our source|worked out from its size/.test(w)));
  q = rows(N.explain([change('plant', was, { ...was, mw: 102 })], real)); assert.deepEqual([q.energy.before.v, q.energy.after.v], [200, null]);
  // the normal year of NVE, as the page hands it over: only for today, never scaled, named with its period, and the CO₂ from it an estimate
  { const nve = { ...c, energy: x => x.was.gwh ? { gwh: x.was.gwh, year: 'a normal year (1991–2020)', source: x.source } : null }, small = { ...was, mw: 5, gwh: 20 }, ask = (a, b) => N.explain([change('plant', a, b)], nve);
    for (const mw of [10, 3]) { const { gwh, ...now } = { ...small, mw }; r = ask(small, now); q = rows(r); assert.deepEqual([q.energy.before.v, q.energy.after.v, q.climate.after.v], [20, null, null]); assert.deepEqual([q.energy.before.kind, q.climate.before.kind], ['source', 'estimated']); near(q.climate.before.v, 400, 1e-9); }
    assert.deepEqual(r.changes[0].facts.find(f => /^Made in/.test(f[0])), ['Made in a normal year (1991–2020)', '20 GWh', 'source', 'Test source']); assert.equal(rows(ask(small, null)).energy.diff.v, -20);
    assert.deepEqual(ask(was, null), one('plant', was, null)); assert.deepEqual(ask({ ...small, gwh: null }, null).changes[0].rows, one('plant', { ...was, mw: 5 }, null).changes[0].rows, 'without the figure: exactly as before'); }
  // smaller: not more than today, by the same water; no number is claimed
  r = one('plant', was, { ...was, mw: 30 }); assert.equal(rows(r).energy.diff.v, null); assert.equal(r.answer, 'Test Falls could give up to 30 MW at a time instead of 51 MW. It would not make more in a year than today, and how much less is not known.'); assert.ok(r.why.some(w => /cannot make more than today/.test(w)));
  // another kind made into hydro: the water there is not known; hydro made into another kind, or closed, is worked out as before
  r = one('plant', { kind: 'gas', name: 'D', mw: 400 }, { kind: 'hydro', name: 'D', mw: 400 }); q = rows(r); assert.deepEqual([q.energy.before.v, q.energy.after.v, q.climate.after.v], [1752, null, null]); assert.equal(r.answer, 'As a hydro plant, D could still give up to 400 MW at a time. What it would make in a year is not known.'); assert.ok(r.why.some(w => /needs a river/.test(w))); assert.ok(!r.changes[0].facts.some(f => /hydro plant runs at full power/.test(f[0])));
  r = one('plant', was, { ...was, kind: 'turbine' }); q = rows(r); near(q.energy.after.v, 51 * 8.76 * .3, 1e-9); assert.equal(q.power, undefined); near(rows(one('plant', was, null)).energy.diff.v, -51 * 8.76 * .5, 1e-9);
  // its size not known before: nothing can be compared, and no year is made up
  r = one('plant', { ...was, mw: null }, { ...was, mw: 50 }); q = rows(r); assert.deepEqual([q.power.diff.v, q.energy.after.v], [null, null]); assert.equal(r.changes[0].calculated, false); assert.match(r.answer, /not known/);
  r = N.explain([change('plant', was, { ...was, mw: 102 }), change('plant', { kind: 'gas', name: 'B', mw: 400 }, null)], c); assert.equal(r.total[0].diff.v, null); assert.match(r.answer, /not known: one plant has no known figure/);
}
{ // an unknown size gives an unknown answer, never 0
  let r = one('plant', { kind: 'hydro', name: 'C', mw: null }, null), q = rows(r); assert.deepEqual(v(q.energy), [null, 0, null]); assert.equal(q.energy.diff.kind, 'not known'); assert.match(r.answer, /How much that is, is not known/);
  r = one('plant', { kind: 'gas', name: 'C', mw: null }, { kind: 'gas', name: 'C', mw: 50 }); q = rows(r); assert.equal(q.energy.before.v, null); near(q.energy.after.v, 219, 1e-9); assert.equal(q.energy.diff.v, null); assert.match(r.answer, /is not known/);
  for (const mw of [undefined, NaN, 0, -5, '40']) assert.equal(rows(one('plant', { kind: 'hydro', name: 'C', mw }, null)).energy.before.v, null, String(mw));
  q = rows(one('plant', { kind: 'peat', name: 'C', mw: 80 }, null)); assert.equal(q.energy.before.v, null);
  q = rows(one('plant', { kind: 'geothermal', name: 'C', mw: 10 }, null)); near(q.energy.before.v, 74.46, 1e-9); assert.equal(q.climate.before.v, null);      // power known, CO₂ not
  assert.equal(rows(N.explain([change('plant', { kind: 'gas', name: 'C', mw: 10 }, null)], {})).climate.before.v, null);      // no climate file
}
{ // a 132 kV line of 50 km with one circuit gets a second: 186.6 MW, then 373.1. At the same 186.6 MW the loss halves
  const was = { type: 'line', kv: 132, circuits: 1, km: 50 }, r = one('line', was, { ...was, circuits: 2 }), q = rows(r), can = .85 * Math.sqrt(3) * 132 * .96, lost = can * can / (132 * 132) * .059 * 50;
  v(q.carry).forEach((x, i) => near(x, [can, 2 * can, can][i], 1e-9)); v(q.lose).forEach((x, i) => near(x, [lost, lost / 2, -lost / 2][i], 1e-9)); assert.deepEqual(kinds(q.carry), ['estimated', 'estimated', 'estimated']); assert.equal(q.land.line, 'No change: 150 hectares'); assert.ok(r.why.some(w => /also says 1 when it does not know/.test(w)));
  near(lost, 5.89, .01); assert.deepEqual(v(q.land), [150, 150, 0]);      // 50 km × 30 m, on the same pylons
  assert.equal(r.answer, 'This power line could carry about 373 MW instead of 187 MW.');
}
{ // to 420 kV: 40 m instead of 30 m over 50 km is 50 hectares more; the loss is compared at what the old one can carry
  const q = rows(one('line', { type: 'line', kv: 132, circuits: 1, km: 50 }, { type: 'line', kv: 420, circuits: 1, km: 50 })), can = R.cap('line', 132);
  assert.deepEqual(v(q.land), [150, 200, 50]); near(q.lose.after.v, can * can / (420 * 420) * .0295 * 50, 1e-9); assert.equal(q.land.diff.kind, 'estimated');
}
{ // two circuits are said by the map; a line pieced together says so
  const r = one('line', { type: 'line', kv: 132, circuits: 2, km: 50, pieces: 3 }, null); assert.ok(!r.why.some(w => /also says 1/.test(w)) && r.why.some(w => /from 3 pieces/.test(w))); assert.equal(r.changes[0].facts[0][2], 'source');
  assert.equal(one('line', { type: 'line', kv: 132, circuits: 1, km: 50 }, null).changes[0].facts[0][2], 'estimated');
}
{ // under the ground: no strip under overhead wires, and the digging is named as not counted. From 200 kV the cable figures are our estimate
  const r = one('line', { type: 'line', kv: 300, circuits: 1, km: 10 }, { type: 'cable', kv: 300, circuits: 2, km: 10 }), q = rows(r); assert.deepEqual(v(q.land), [40, 0, -40]); assert.equal(q.carry.after.kind, 'estimated'); assert.ok(r.why.some(w => /Digging/.test(w)));
}
{ // closed, and missing parts: length unknown -> loss and land unknown, but not what it can carry; circuits unknown -> neither
  let r = one('line', { type: 'line', kv: 132, circuits: 1, km: 50 }, null), q = rows(r); near(q.carry.diff.v, -R.cap('line', 132), 1e-9); assert.match(r.answer, /no longer carries power/); assert.ok(r.why.some(w => /instead, and what is lost there, is not known/.test(w)));
  q = rows(one('line', { type: 'line', kv: 132, circuits: 1, km: null }, { type: 'line', kv: 132, circuits: 2, km: null })); assert.ok(q.carry.diff.v > 0); assert.deepEqual([...v(q.lose), ...v(q.land)], [null, null, null, null, null, null]);
  r = one('line', { type: 'line', kv: 132, circuits: null, km: 50 }, { type: 'line', kv: 132, circuits: 2, km: 50 }); q = rows(r); assert.deepEqual([q.carry.before.v, q.carry.diff.v, q.lose.before.v, q.lose.after.v], [null, null, null, null]); assert.match(r.answer, /not known/); assert.equal(q.land.diff.v, 0);
  q = rows(one('line', { type: 'line', kv: null, circuits: 1, km: 50 }, null)); assert.deepEqual([q.carry.before.v, q.land.before.v], [null, null]);
  q = rows(one('line', { type: 'gas', kv: 132, circuits: 1, km: 50 }, null)); assert.equal(q.carry.before.v, null);
}
{ // a station: its real transformers are not known; the visitor's own number is said as theirs
  const was = { name: 'Secret yard', kvs: [420, 132], mva: null };
  let r = one('station', was, { ...was, mva: 600 }), q = rows(r); assert.deepEqual(v(q.yard), [null, 600, null]); assert.equal(q.yard.after.kind, 'yours'); assert.match(r.answer, /How much it has today is not known/);
  r = one('station', { ...was, mva: 300 }, { ...was, mva: 600 }); assert.equal(rows(r).yard.diff.v, 300); assert.match(r.answer, /300 MVA larger/);
  r = one('station', was, { ...was, kvs: [420, 300] }); assert.match(r.answer, /420\/300 kV instead of 420\/132 kV/);
  r = one('station', was, null); assert.match(r.answer, /closed\. What that leads to is not known/);
}
{ // no station or line is ever named, and nothing is claimed about price or whether the grid holds
  const all = N.explain([change('station', { name: 'Secret yard', kvs: [420], mva: null }, null), change('line', { name: 'Secret line', type: 'line', kv: 132, circuits: 1, km: 5 }, null), change('plant', { kind: 'gas', name: 'Test Bay', mw: 400 }, null)], c), said = JSON.stringify(all);
  assert.ok(!said.includes('Secret')); assert.ok(said.includes('Test Bay'));
  const claims = JSON.stringify({ ...all, open: [] }); assert.doesNotMatch(claims, /price|€|overload|weak|too small|blackout|holds/i); assert.ok(all.open.some(x => /price/.test(x)) && all.open.some(x => /grid holds/.test(x)));
}
{ // several together: 131.4 GWh more and 1,752 less is 1,620.6 less; lines are not added in
  const wind = change('plant', { kind: 'turbine', name: 'A', mw: 100 }, { kind: 'turbine', name: 'A', mw: 150 }), gas = change('plant', { kind: 'gas', name: 'B', mw: 400 }, null), wire = change('line', { type: 'line', kv: 132, circuits: 1, km: 5 }, null), blank = change('plant', { kind: 'hydro', name: 'C', mw: null }, null);
  let r = N.explain([wind, gas, wire], c); near(r.total[0].diff.v, -1620.6, 1e-9); near(r.total[1].diff.v, 1314 - 1051200, 1e-3); assert.equal(r.answer, 'Together, the plants you changed would make about 1,620 GWh less a year, and their CO₂ would fall by about 1.05 million tonnes a year.'); assert.equal(r.total.length, 2); assert.ok(r.why.some(w => /not added together/.test(w)));
  r = N.explain([wind, gas, blank], c); assert.equal(r.total[0].diff.v, null); assert.equal(r.total[0].unknown, 1); assert.match(r.answer, /not known: one plant has no known figure/);
  r = N.explain([wire, wire], c); assert.deepEqual(r.total, []); assert.match(r.answer, /2 parts of the grid/);
}
{ // the panel: the answer first, every figure with its label; where nothing could be worked out it says so, and names in the data cannot add anything to the page
  const esc = s => String(s).replace(/[&<>"]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]), page = (list, all) => N.html(N.explain(list, c), N.explain(all || list, c), esc);
  const wind = change('plant', { kind: 'turbine', name: '<img src=x>', mw: 100 }, { kind: 'turbine', name: '<img src=x>', mw: 150 }), gas = change('plant', { kind: 'gas', name: 'B', mw: 400 }, null), yard = change('station', { name: 'Y', kvs: [132], mva: null }, { name: 'Y', kvs: [132], mva: 50 }), blank = change('plant', { kind: 'gas', name: 'B', mw: null }, null);
  let t = page([wind]); assert.ok(t.indexOf('would make about 131 GWh more') < t.indexOf('Difference') && t.includes('Estimated') && !t.includes('<img') && !t.includes('not calculated yet') && !t.includes('All your changes')); assert.doesNotMatch(t, /undefined|null|NaN|€/);
  assert.match(page([wind], [wind, gas]), /All your changes to real plants:.* 1,620 GWh less a year/);
  for (const x of [yard, blank]) { t = page([x]); assert.match(t, /The effect of this change is not calculated yet\. .*not in our source/); assert.ok(!t.includes('Before and after')); assert.doesNotMatch(t, /undefined|null|NaN/); }
  assert.equal(N.html(N.explain([], c), null, esc), '');
}
{ // nothing changed, broken input, and a thing that has left its source
  for (const x of [[], null, undefined, [{}], [null], [change('plant', { kind: 'gas', mw: 1 }, { kind: 'gas', mw: 1 }, { state: 'same' })], [change('ship', {}, {})]]) assert.equal(N.explain(x, c).answer, 'Nothing real is changed yet.');
  assert.ok(one('plant', { kind: 'gas', name: 'D', mw: 5 }, null, { gone: true }).why.some(w => /no longer in the newest version/.test(w)));
  const input = [change('plant', { kind: 'gas', name: 'D', mw: 5 }, { kind: 'gas', name: 'D', mw: 7 })], copy = JSON.stringify(input); N.explain(input, c); assert.equal(JSON.stringify(input), copy);
}
{ // every figure has one of the agreed words, and only 'not known' goes without a number
  const r = N.explain([change('plant', { kind: 'gas', name: 'D', mw: 5 }, null), change('station', { kvs: [], mva: null }, { kvs: [132], mva: 50 }), change('line', { type: 'dc', kv: 525, circuits: 1, km: 600 }, null)], c);
  for (const x of [...r.total, ...r.changes.flatMap(y => y.rows)]) for (const k of ['before', 'after', 'diff']) { assert.ok(['source', 'calculated', 'estimated', 'not known', 'yours'].includes(x[k].kind)); assert.equal(x[k].v === null, x[k].kind === 'not known'); }
  for (const f of r.changes.flatMap(y => y.facts)) assert.ok(f.length === 4 && f.every(z => typeof z === 'string' && z), JSON.stringify(f));
}
{ // the same method as world-map-result.js: a plant of the visitor's own and a real one of the same kind and size give the same figures
  const near1 = (kind, size) => { const item = { id: 1, kind, size, name: 'x', lon: 10, lat: 60 }, b = { items: [item], links: [], role: () => 'make', length: () => 0, name: () => '' };
    return R.answer({ item, role: 'make', build: b, flows: R.flows(b), faults: [], found: null, area: { country: 'Sweden' }, climate, nature: 'ask', fmt: x => String(x), far: String }).rows; };
  for (const kind of Object.keys(N.PLANT)) {
    if (kind === 'hydro') { assert.match(near1(kind, 100).find(r => r.id === 'energy').line, /not known. The water decides/); continue; }      // a new one has no known river; a real one has shown that it has water
    const q = rows(N.explain([change('plant', { kind, name: 'x', mw: 100 }, null)], { climate, country: () => 'Sweden' })), theirs = near1(kind, 100);
    near(q.energy.before.v, parseFloat(theirs.find(r => r.id === 'energy').line), 1e-6, kind);
    const air = theirs.find(r => r.id === 'climate'); assert.equal(!!air, q.climate.before.v !== null, kind); if (air) near(q.climate.before.v / q.energy.before.v, parseFloat(air.facts[0][1]), 1e-9, kind);
  }
}
console.log('PASS before and after a change to a real thing');
