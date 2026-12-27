// The rules behind power-plants.html, without a browser: the three lists in one shape, searching, sums, addresses, and weeks without a figure.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), P = require('../power-plants.js');
const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));
const L = P.large(read('europe-large-plants-v1.json')), N = P.norway(read('hydro-plants-v1.json')), A = P.archive(read('europe-plants-v1.json'));
for (const [name, rows, least] of [['large', L, 400], ['norway', N, 1500], ['archive', A, 9000]]) {
  assert.ok(rows.length >= least, name + ': ' + rows.length); assert.equal(new Set(rows.map(r => r.id)).size, rows.length, name + ': every plant has its own address');
  for (const r of rows) { assert.match(r.code, /^[A-Z]{2}$/, 'a country code we can name: ' + r.code); assert.ok(P.KINDS[r.kind]); assert.ok(r.mw === null || r.mw >= 0); assert.equal(P.route('#asset/' + r.id), r.id, 'its address opens it: ' + r.id); }
}
const pump = P.norway({ rows: [{ id: 1, name: 'P', capacity_mw: -4 }] })[0]; assert.deepEqual([pump.mw, pump.uses], [null, 4], 'a pump uses power, it does not make less than nothing');
assert.ok(L.every(r => r.mw >= 250), 'only large plants'); assert.equal(P.kindOf('windOffshore'), 'wind'); assert.equal(P.kindOf('Wave and Tidal'), 'other'); assert.equal(P.kindOf(null), 'other');

const some = [{ id: 'wri/a', name: 'Øvre Foss', code: 'NO', kind: 'hydro', mw: 12, owner: 'Kraft AS' }, { id: 'wri/b', name: 'Big', code: 'SE', kind: 'nuclear', mw: 1000 }, { id: 'wri/c', name: 'No size', code: 'NO', kind: 'hydro', mw: null }];
const ids = o => P.find(some, o).map(r => r.id).join(' ');
assert.equal(ids(), 'wri/b wri/a wri/c', 'largest first, without a size last'); assert.equal(ids({ q: ' øvre ' }), 'wri/a'); assert.equal(ids({ q: 'kraft' }), 'wri/a', 'by owner'); assert.equal(ids({ code: 'NO' }), 'wri/a wri/c');
assert.equal(ids({ min: 10, code: 'NO' }), 'wri/a', 'a plant without a size is not said to be large'); assert.equal(ids({ kind: 'nuclear', code: 'NO' }), '');
assert.deepEqual(P.sums(some, 'code'), { NO: [2, 12], SE: [1, 1000] });

assert.equal(P.route('#asset/nve/12'), 'nve/12', 'today’s addresses'); assert.equal(P.route('#asset/wri/WRI1002169'), 'wri/WRI1002169');
for (const bad of ['', '#plants', '#asset/nve/0', '#asset/nve/x', '#asset/gem/a%20b', '#asset/gem/%', '#asset/other/1', '#asset/nve/1/2']) assert.equal(P.route(bad), null, bad);
assert.deepEqual(P.linked([{ vannkraftverkNr: 5 }, { vannkraftverkNr: 0 }, {}, { vannkraftverkNr: '5' }], 'nve/5').length, 2);

const W = P.weeks([{ year: 2025, week: 52, zone: 'NO1', fill_pct: 60, normal_pct: 65 }, { year: 2026, week: 2, zone: 'NO1', fill_pct: 0 }, { year: 2026, week: 1, zone: 'NO2', fill_pct: 9 }], 'NO1', 4);
assert.deepEqual(W.map(q => q.fill), [null, 60, null, 0], 'a missing week is empty, a real zero is zero'); assert.deepEqual(W.map(q => q.normal), [null, 65, null, null]); assert.deepEqual(P.weeks([], 'NO1', 4), []);
console.log('Power plants: lists, search, sums, addresses and weeks are right');
