// Cables, power lines and masts on the large map, and the sentences of the World and Internet buttons, on the files we publish.
// Run: node tests/test_map_extras.cjs
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), X = require('../map-extras.js');
const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '../data', f), 'utf8')), cables = read('internet/sea-cables-v1.json'), lines = read('living-map-lines-v1.json'), masts = read('internet/mast-density-v1.json'), homes = read('internet/broadband-coverage-v1.json'), world = read('living-map-world-v1.json');
let n = 0; const test = (name, fn) => { fn(); n++; console.log('ok -', name); };
test('power lines: real places, known voltage, the largest on top', () => {
  assert.ok(lines.rows.length > 3000); let was = 0;
  for (const r of lines.rows) { assert.ok(lines.groups[r[0]] && r[0] >= was); was = r[0]; assert.ok(r.length >= 5 && r.length % 2 === 1); for (let i = 1; i < r.length; i += 2) assert.ok(Math.abs(r[i]) <= 180 && Math.abs(r[i + 1]) < 85); }
  assert.match(lines.attribution, /OpenStreetMap/); assert.match(lines.license, /odbl/);
  const all = X.lineMarks(lines, false), eu = X.lineMarks(lines, true); assert.equal(all.length, lines.rows.length); assert.ok(eu.length > 500 && eu.length < all.length); assert.match(all[0].html, /300 to 499 kV/);
  const km = X.linesSay(lines).km.reduce((a, b) => a + b); assert.ok(km > 5e5 && km < 3e6, `${km} km`);
});
test('cables: a dead one looks different, and what is missing is said', () => {
  const m = X.cableMarks(cables, false); assert.ok(m.length > 900); assert.ok(new Set(m.map(o => o.colour)).size === 2); assert.match(m.find(o => o.colour === '#93a3b5').html, /no longer in use/);
  assert.match(X.cablesSay(cables).lead, /not complete: of \d+ well-known cables we looked for, \d+ are missing/);
});
test('masts: no light where none is mapped, more masts give a larger one', () => {
  const m = X.mastMarks({ rows: [[10, 60, 0], [10, 60, 1], [10, 60, 900]] }, true); assert.equal(m.length, 2); assert.ok(m[1].size > m[0].size); assert.match(m[0].html, /1 mast mapped here/); assert.ok(X.mastMarks(masts, true).length > 3000);
});
test('fibre: missing is null and never zero, and the countries are counted', () => {
  const doc = { years: [2024, 2025], rows: [['EU', 70], ['A', 90], ['B', null], ['C', 40], ['D', 60]].map(([c, v]) => ({ code: c, name: c, figures: { fibre: { total: [10, v], rural: [1, null] } } })) };
  assert.equal(X.reach(doc, 'B'), null); assert.equal(X.reach(doc, 'Q'), null); const s = X.saysFibre(doc); assert.match(s.title, /90% of homes in A and 40% in C/); assert.match(s.lead, /in the 3 countries with figures/); assert.deepEqual(s.figs[1].slice(0, 2), [2, 'of 3']);
  assert.ok(X.have(homes).length > 25);
});
test('plants: how many countries have figures, and what the list is', () => {
  const s = X.plantsSay(world.totals, world.sources.plants.year, world.sources.plants.smallest, k => k), count = Object.values(world.totals).filter(v => v[0] > 0).length;
  assert.match(s.title, new RegExp(`in ${count} countries`)); assert.match(s.lead, /from 2021/); assert.equal(s.rank.length, 10); assert.match(s.figs[2][2], /can make/);
});
console.log(`PASS ${n} tests of the extra map layers`);
