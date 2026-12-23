// What a build leads to (world-map-result.js): the arithmetic against cases worked out by hand, the faults, and the nature answers with the network replaced.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..');
require('../world-map-find.js'); require('../world-map-result.js');
const R = globalThis.NordlResult, F = globalThis.NordlFind, climate = JSON.parse(fs.readFileSync(path.join(root, 'data/world-map/nordic-climate-v1.json'), 'utf8'));
const near = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m || ''} ${a}, expected ${b} within ${d}`);
const ROLE = { turbine: 'make', gas: 'make', datacentre: 'use', battery: 'store' };
const build = (items, links) => ({ items, links: links.map((l, n) => ({ id: n + 1, circuits: 1, via: [], ...l })), role: k => ROLE[k] || '', length: l => l.km, name: l => `Line ${l.id}` });
const it = (id, kind, size, more) => ({ id, kind, size, name: `${kind} ${id}`, lon: 10 + id / 100, lat: 60, ...more }), to = id => ({ item: id }), real = (kvs, lon = 11) => ({ at: [lon, 60], name: 'Real', kvs });
const fmt = (v, d = 0) => v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }), far = v => v.toFixed(1) + ' km';

// what a line takes: 0.85 × √3 × kV × kA
near(R.cap('line', 420), .85 * 1.7320508 * 420 * 1.92, .01); near(R.cap('cable', 132), 114.3, .1); assert.equal(R.cap('dc', 525), 1400);
// losses: 3 I² R for 100 MW over 50 km at 132 kV: I = 437.4 A, R = 2.95 Ω -> 1.693 MW; a second circuit halves them
near(R.lost('line', 132, 1, 50, 100), 3 * (100e6 / (1.7320508 * 132e3)) ** 2 * .059 * 50 / 1e6, .001); near(R.lost('line', 132, 2, 50, 100), R.lost('line', 132, 1, 50, 100) / 2, 1e-9);
// NordLink, 1,400 MW over 623 km at 525 kV: converters about 2%, cable about 1.2%
near(R.lost('dc', 525, 1, 623, 1400) / 1400, .036, .008);

// two equal ways to the grid share the power; a way twice as long takes half as much
let b = build([it(1, 'datacentre', 90)], [{ type: 'line', kv: 33, km: 10, a: to(1), b: real([33]) }, { type: 'line', kv: 33, km: 20, a: to(1), b: real([33], 12) }]), f = R.flows(b);
near(f.link.get(1), 60, 1e-6); near(f.link.get(2), 30, 1e-6);
// a wind farm and a data centre on one line to the grid: the line must take the harder of "no wind" and "no use"
b = build([it(1, 'datacentre', 40), it(2, 'turbine', 100), it(3, 'substation', 240, { units: 2 })], [{ type: 'cable', kv: 33, circuits: 2, km: 1, a: to(1), b: to(3) }, { type: 'cable', kv: 33, circuits: 5, km: 1, a: to(2), b: to(3) }, { type: 'line', kv: 132, km: 20, a: to(3), b: real([132]) }]); f = R.flows(b);
near(f.link.get(1), 40, 1e-6); near(f.link.get(2), 100, 1e-6); near(f.link.get(3), 100, 1e-6); near(f.yard.get(3), 100, 1e-6); assert.deepEqual(R.faults(b, f), []);
// on its own, a plant feeds the site; without any plant nothing flows and nothing breaks
b = build([it(1, 'datacentre', 40), it(2, 'gas', 100)], [{ type: 'cable', kv: 33, circuits: 2, km: 1, a: to(1), b: to(2) }]); near(R.flows(b).link.get(1), 40, 1e-6);
b = build([it(1, 'datacentre', 40), it(2, 'datacentre', 40)], [{ type: 'cable', kv: 33, km: 1, a: to(1), b: to(2) }]); assert.equal(R.flows(b).link.get(1), 0);

// faults: each says what is missing, and the ones with a plain remedy name it
const faults = (items, links) => R.faults(build(items, links)).map(x => [x.link ? 'L' + x.link : x.item, x.bad, x.fix || '']);
assert.deepEqual(faults([it(1, 'datacentre', 100)], [{ type: 'line', kv: 132, km: 5, a: to(1), b: real([132]) }]), [[1, true, 'yard']]);
assert.deepEqual(faults([it(1, 'datacentre', 100)], [{ type: 'line', kv: 22, km: 5, a: to(1), b: real([132, 22]) }]), [['L1', true, 'more']]);
assert.deepEqual(faults([it(1, 'datacentre', 10)], [{ type: 'line', kv: 33, km: 5, a: to(1), b: real([132]) }]), [['L1', true, 'kv']]);
assert.deepEqual(faults([it(1, 'datacentre', 50), it(2, 'substation', 60)], [{ type: 'cable', kv: 33, circuits: 3, km: 1, a: to(1), b: to(2) }, { type: 'line', kv: 132, km: 5, a: to(2), b: real([132]) }]), [[2, false, 'spare']], 'one transformer is a warning');
assert.deepEqual(faults([it(1, 'datacentre', 90), it(2, 'substation', 60)], [{ type: 'cable', kv: 33, circuits: 5, km: 1, a: to(1), b: to(2) }, { type: 'line', kv: 132, km: 5, a: to(2), b: real([132]) }]), [[2, true, 'spare']]);
assert.deepEqual(faults([it(1, 'datacentre', 10), it(2, 'substation', 60, { hi: 300, lo: 33, units: 2 })], [{ type: 'cable', kv: 33, km: 1, a: to(1), b: to(2) }, { type: 'line', kv: 132, km: 5, a: to(2), b: real([132]) }]), [[2, true, 'free']]);
assert.deepEqual(faults([it(1, 'datacentre', 10), it(2, 'town', 900), it(3, 'pylon', 420)], [{ type: 'line', kv: 33, km: 1, a: to(1), b: to(3) }, { type: 'line', kv: 132, km: 1, a: to(3), b: to(2) }]), [[3, true, '']], 'two voltages need a transformer');
assert.deepEqual(faults([it(1, 'converter', 1400), it(2, 'converter', 1400)], [{ type: 'dc', kv: 525, km: 600, a: to(1), b: to(2) }]), []); assert.deepEqual(faults([it(1, 'datacentre', 10)], [{ type: 'dc', kv: 320, km: 9, a: to(1), b: real([132]) }]).map(x => x[1]), [true, true]);

// the answer for a 100 MW data centre in Norway, worked out by hand from Ember's 2025 figures: 876 GWh, 876 / 138,200 = 0.6%, 876 × 28.1 = 24,616 tonnes
const site = it(1, 'datacentre', 100), yard = it(2, 'substation', 240, { units: 2 });
const ask = (more, items = [site, yard], links = [{ type: 'cable', kv: 33, circuits: 5, km: .3, a: to(1), b: to(2) }, { type: 'line', kv: 132, km: 6, a: to(2), b: real([132]) }]) => { const b = build(items, links), flows = R.flows(b); return R.answer({ item: items[0], role: ROLE[items[0].kind], build: b, flows, faults: R.faults(b, flows), area: { zone: 'NO1', country: 'Norway' }, found: null, price: { mean: 150, min: 90, max: 210, source: 'x' }, climate, nature: { areas: [], land: { words: 'forest', group: 'forest' }, landKnown: true, cover: [['forest', 'forest', 5, 15]], long: false }, fmt, far, ...more }); };
let a = ask({}); const row = id => a.rows.find(r => r.id === id);
assert.deepEqual([a.dot, row('grid').dot, row('room').dot, row('nature').dot], ['good', 'good', 'unknown', 'good'], 'room on the grid is never green'); assert.equal(row('energy').line, '876 GWh a year, 0.6% of Norway’s use');
assert.match(row('climate').line, /24,600 tonnes/); assert.match(row('money').line, /€15,000 an hour/); assert.match(row('water').line, /61,300 to 1.1 million m³/); assert.match(row('land').line, /15 hectares of forest/);
for (const r of a.rows) for (const x of r.facts) assert.ok(x.length === 4 && ['measured', 'calculated', 'estimated', 'yours'].includes(x[2]) && x[3], 'every number says how sure it is and where it comes from: ' + x);
// no answer from the nature service is said as such, and never shown as good
a = ask({ nature: null }); assert.deepEqual([a.dot, row('nature').dot, row('land').dot], ['unknown', 'unknown', 'unknown']); a = ask({ nature: 'ask' }); assert.equal(a.dot, 'unknown'); assert.ok(row('nature').ask); a = ask({ nature: undefined }); assert.equal(a.dot, 'wait');
a = ask({ nature: { areas: [{ name: 'Park', kind: 'National protection', iucn: 'II', inside: true, edge: [.8, 'north'], lines: [] }], land: null, landKnown: true, cover: [], long: false } }); assert.equal(a.dot, 'bad'); assert.match(row('nature').more.join(), /0\.8 km to the north/);
a = ask({}, [site], []); assert.equal(a.verdict, 'Not connected yet'); a = ask({ area: null, price: null, nature: undefined }); assert.equal(a.dot, 'unknown'); assert.ok(!row('nature') && !row('climate'));
a = ask({}, [it(1, 'turbine', 100), yard]); assert.match(row('energy').line, /263 GWh/); assert.match(row('climate').line, /12 g/); a = ask({}, [it(1, 'battery', 50), yard]); assert.ok(!row('energy') && !row('money'));
a = ask({}, [{ ...site, load: 50 }, yard]); assert.match(row('energy').line, /438 GWh/); assert.equal(row('energy').facts[0][2], 'yours');

// nature: a square 0.02° wide around 10.05–10.07, 60; the site is outside it and the line runs through all of it
const square = [[[10.05, 59.99], [10.07, 59.99], [10.07, 60.01], [10.05, 60.01], [10.05, 59.99]]]; near(R.kmInside([[10, 60], [10.1, 60]], square, F.km), F.km([10.05, 60], [10.07, 60]), .03);
(async () => {
  {
    const sent = []; let fail = false;
    globalThis.fetch = async (url, o) => { const q = Object.fromEntries(o.body); sent.push([url, q]); if (fail) return { ok: false }; const point = q.geometryType === 'esriGeometryPoint';
      return { ok: true, json: async () => ({ features: url.includes('Corine') ? [{ attributes: { Code_18: point ? '312' : '412' }, geometry: { rings: square } }] : url.includes('CDDA') && !point ? [{ attributes: { siteName: 'Reserve', iucnCategory: 'Ia', natDAId: 7 }, geometry: { rings: square } }] : [] }) }; };
    const line = [{ id: 1, type: 'line', kv: 132, path: [[10, 60], [10.1, 60]] }]; let n = await R.nature([10, 60], line, F.km);
    assert.equal(sent.length, 6); assert.deepEqual(n.areas.map(x => [x.name, x.inside, x.lines.length]), [['Reserve', false, 1]]); near(n.areas[0].lines[0].km, 1.11, .03); assert.deepEqual([n.land.words, n.cover[0][0]], ['forest', 'bog or marsh']);
    for (const [, q] of sent) assert.deepEqual(Object.keys(q).filter(k => !['f', 'inSR', 'outSR', 'spatialRel', 'geometryPrecision', 'maxAllowableOffset', 'returnGeometry', 'geometry', 'geometryType', 'distance', 'units', 'outFields'].includes(k)), [], 'only the place is sent');
    await R.nature([10, 60], line, F.km); assert.equal(sent.length, 6, 'the same question is asked once'); fail = true; n = await R.nature([11, 61], [], F.km); assert.equal(n.areas, null); fail = false; n = await R.nature([11, 61], [], F.km); assert.deepEqual(n.areas, [], 'asked again after a failure');
  }
  console.log('PASS results');
})().catch(e => { console.error(e); process.exit(1); });
