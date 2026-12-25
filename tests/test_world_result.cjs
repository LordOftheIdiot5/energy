// What a build leads to (world-map-result.js): the arithmetic against cases worked out by hand, the faults, and the nature answers with the network replaced.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..');
require('../world-map-find.js'); require('../world-map-result.js');
const R = globalThis.NordlResult, F = globalThis.NordlFind, climate = JSON.parse(fs.readFileSync(path.join(root, 'data/world-map/nordic-climate-v1.json'), 'utf8'));
const near = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m || ''} ${a}, expected ${b} within ${d}`);
const ROLE = { turbine: 'make', hydro: 'make', gas: 'make', datacentre: 'use', battery: 'store' };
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
for (const r of a.rows) for (const x of r.facts) assert.ok(x.length === 4 && ['source', 'calculated', 'estimated', 'yours'].includes(x[2]) && x[3], 'every number says how sure it is and where it comes from: ' + x);
// room on the grid: what the grid company has published, against what the site needs. It is never green, and no figure stays "not known"
{
  const src = { w: { name: 'WattApp', url: 'https://w/', licence: 'CC', says: 'Not the grid above.' }, k: { name: 'Danish map', url: 'https://k/', licence: 'None stated', says: 'In steps.', above: { kinds: ['datacentre', 'battery'], text: 'No new data centres.', name: 'Notice', url: 'https://n/' } }, s: { name: 'National map', url: 'https://s/', licence: 'None stated', says: 'x' } };
  const now = Date.parse('2026-12-23'), entry = { name: 'Vik', source: 'w', by: 'Elvia', url: 'https://ask/', date: '2026-06-01' }, strong = [{ lon: 10.1, lat: 60, name: 'Vik', operator: 'Elvia', km: 5.6, kvs: [132] }, { lon: 10.2, lat: 60, name: 'Moen', operator: 'Elvia', km: 11, kvs: [132] }];
  const room = (e, o = {}) => { a = ask({ found: { strong }, now, room: (lon, lat) => ({ e: e && (o.at || 10.1) === lon ? { ...entry, ...e } : null, county: o.county || null, sources: src }) }, [o.item || site], []); return row('room'); };
  let r = room({ use: [120, 120], reservedUse: 30 }); assert.equal(r.dot, ''); assert.equal(r.line, 'Published as having room: 120 MW for more use at Vik (June 2026). Only Elvia can promise it'); assert.match(r.more.join(' '), /estimate, not a promise.*grid above may still be full/); assert.deepEqual(r.links, [['Ask Elvia', 'https://ask/'], ['Open the capacity map', 'https://w/']]);
  assert.deepEqual(r.facts.map(f => f.slice(0, 3)), [['Published for more use at Vik', '120 MW', 'estimated'], ['Already reserved for use at Vik', '30 MW', 'estimated']]);
  r = room({ use: [120, 120], queue: 5 }); assert.equal(r.dot, 'look'); assert.match(r.line, /queue in the national grid from 5 MW/);
  r = room({ use: [90, 109] }); assert.equal(r.dot, 'look'); assert.match(r.line, /^May be too little: 90 to 109 MW/); r = room({ use: [12.5, 12.5] }); assert.equal(r.dot, 'look'); assert.match(r.line, /^Too little published: 12\.5 MW .* needs 100 MW/);
  r = room({ use: [0, 0] }); assert.equal(r.dot, 'look'); assert.match(r.line, /^Published as full/); r = room({ use: [50, null] }); assert.equal(r.dot, 'look'); assert.match(r.line, /50 MW or more .*The map stops there/);
  r = room({ use: [120, 120], date: '2024-06-01' }); assert.match(r.line, /June 2024/); assert.match(r.more.join(' '), /from June 2024\. Much can have changed/);
  r = room({ use: [120, 129], source: 'k', by: 'the local grid company' }); assert.equal(r.dot, 'look'); assert.match(r.line, /closed to new ones/); assert.match(r.more[0], /Only Elvia can say/); assert.ok(r.links.some(l => l[1] === 'https://n/'));
  const slow = { use: [120, 120], years: { use: [['1-2', 5], ['3-5', 120]] } }; assert.match(room(slow).more.join(' '), /3 to 5 years/); assert.match(room(slow, { item: it(1, 'datacentre', 4) }).more.join(' '), /1 to 2 years/);
  // the figure for the right direction and type; a battery needs both
  const wind = { item: it(1, 'turbine', 40) }, cell = { item: it(1, 'battery', 40) }; r = room({ use: [120, 120] }, wind); assert.equal(r.dot, 'unknown', 'room for use says nothing about production'); r = room({ wind: [60, 60], solar: [10, 10] }, wind); assert.equal(r.dot, ''); assert.match(r.line, /60 MW for more production/);
  r = room({ use: [120, 120], make: [20, 20] }, cell); assert.equal(r.dot, 'look'); assert.match(r.line, /20 MW for a battery/); r = room({ use: [120, 120] }, cell); assert.equal(r.dot, 'unknown');
  // no figure: not known, also when the next substation has one; a county figure is said as such
  r = room(null); assert.deepEqual([r.dot, r.line], ['unknown', 'Not known for Vik. Only the grid company can say: ask Elvia']); r = room({ use: [500, 500] }, { at: 10.2 }); assert.equal(r.dot, 'unknown'); assert.match(r.more.join(' '), /Moen, 11.0 km away, is published with 500 MW/);
  const county = use => ({ county: { name: 'Uppsala län', source: 's', by: 'Svenska kraftnät', date: '2026-11-03', use, make: [0, 50], askedUse: 900 } }); r = room(null, county([500, null])); assert.equal(r.dot, 'unknown'); assert.match(r.line, /^Not known for Vik\. The national grid in Uppsala län is published with 500 MW or more/); r = room(null, county([0, 50])); assert.equal(r.dot, 'look');
  r = room({ use: [120, 120] }, county([0, 50])); assert.equal(r.dot, 'look', 'room below, too little above');
  // connected: the substation it is connected to counts, and everything on the connection together
  a = ask({ found: { strong }, now, room: lon => ({ e: lon === 5 ? { ...entry, use: [120, 120] } : null, county: null, sources: src }) }, [site, it(3, 'datacentre', 60)], [1, 3].map(n => ({ type: 'line', kv: 132, km: 5, a: to(n), b: { ...real([132]), at: [5, 60], name: 'Dal' } }))); r = row('room'); assert.match(r.line, /at Dal/); assert.equal(a.rows.filter(x => x.id === 'room').length, 1);
  a = ask({}); assert.equal(row('room').dot, 'unknown'); assert.match(row('room').more.join(), /not loaded/);
}
// no answer from the nature service is said as such, and never shown as good
a = ask({ nature: null }); assert.deepEqual([a.dot, row('nature').dot, row('land').dot], ['unknown', 'unknown', 'unknown']); a = ask({ nature: 'ask' }); assert.equal(a.dot, 'unknown'); assert.ok(row('nature').ask); a = ask({ nature: undefined }); assert.equal(a.dot, 'wait');
a = ask({ nature: { areas: [{ name: 'Park', kind: 'National protection', iucn: 'II', inside: true, edge: [.8, 'north'], lines: [] }], land: null, landKnown: true, cover: [], long: false } }); assert.equal(a.dot, 'bad'); assert.match(row('nature').more.join(), /0\.8 km to the north/);
a = ask({}, [site], []); assert.equal(a.verdict, 'Not connected yet'); a = ask({ area: null, price: null, nature: undefined }); assert.equal(a.dot, 'unknown'); assert.ok(!row('nature') && !row('climate'));
a = ask({}, [it(1, 'turbine', 100), yard]); assert.match(row('energy').line, /263 GWh/); assert.match(row('climate').line, /12 g/); a = ask({}, [it(1, 'battery', 50), yard]); assert.ok(!row('energy') && !row('money'));
// what we read somewhere is "from source"; nothing here was measured by anyone we could name
a = ask({}); assert.ok(a.rows.flatMap(r => r.facts).some(x => x[2] === 'source') && !JSON.stringify(a).includes('"measured"'));
{ // a NEW hydro plant: the river decides, so its size alone gives no year, no CO₂ and no "works", in every country and outside them
  for (const more of [{}, { area: { zone: 'SE2', country: 'Sweden' } }, { area: null, price: null }]) {
    a = ask(more, [it(1, 'hydro', 100), yard]); assert.equal(row('energy').dot, 'unknown'); assert.match(row('energy').line, /not known. The water decides/); assert.match(row('energy').more.join(' '), /up to 100 MW at a time/); assert.equal(a.share, '');
    assert.deepEqual([a.dot, a.verdict], ['unknown', 'The power line works. Whether the river has enough water is not known']); assert.ok(!/GWh|tonnes|% of/.test(JSON.stringify([a.rows.filter(r => r.id !== 'grid'), a.share])), JSON.stringify(a.rows)); assert.equal(row('climate').dot, 'unknown');
  }
  assert.match(ask({}, [it(1, 'hydro', 100), yard]).rows.find(r => r.id === 'money').more.join(' '), /only in hours with enough water/);
  // the visitor's own share is a basis: 100 MW × 8.76 × 40% = 350.4 GWh, marked as theirs
  a = ask({}, [it(1, 'hydro', 100, { load: 40 }), yard]); assert.match(row('energy').line, /^350 GWh a year.*if the river has the water$/); assert.equal(row('energy').facts[0][2], 'yours'); assert.match(row('climate').facts[1][1], /tonnes/); assert.equal(a.dot, 'good');
  a = ask({}, [it(1, 'turbine', 100), yard]); assert.ok(!/river|water/.test(JSON.stringify([row('energy'), row('money')])), 'only hydro speaks of water');
}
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
