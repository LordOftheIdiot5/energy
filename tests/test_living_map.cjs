// The living map's sums: the same places as the build script, more dots for more power, and texts that never cross or leave the map.
// Run: node tests/test_living_map.cjs
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), M = require('../living-map.js');
let n = 0; const test = (name, fn) => { fn(); n++; console.log('ok -', name); };
test('places are the same as in scripts/build_living_map.py', () => {
  const at = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/living-map-v1.json'))).at, src = fs.readFileSync(path.join(__dirname, '../scripts/build_living_map.py'), 'utf8');
  const places = [...src.matchAll(/"([A-Z]{2})": \((-?[\d.]+), ([\d.]+)\)/g)]; assert.ok(places.length > 35);
  for (const [, k, lon, lat] of places) { const p = M.project(+lon, +lat); assert.ok(Math.abs(p[0] - at[k][0]) <= .51 && Math.abs(p[1] - at[k][1]) <= .51, `${k}: ${p} and ${at[k]}`); }
});
test('dots: more power, more dots, and always one', () => {
  assert.equal(M.dots(1, 10), 1); assert.ok(M.dots(3000, 200) > M.dots(500, 200)); assert.ok(M.dots(4000, 300) < 60);
});
test('a line starts and ends in its two countries', () => {
  const c = M.curve([0, 0], [100, 0]); assert.deepEqual(M.along(c, 0), [0, 0]); assert.deepEqual(M.along(c, 1), [100, 0]); assert.ok(M.along(c, .5)[1] > 0, 'bent');
});
test('texts: none crosses another, none leaves the map', () => {
  const taken = [], W = 390, H = 430; let put = 0;
  for (let i = 0; i < 400; i++) if (M.room(taken, (i * 53) % 420 - 10, (i * 97) % 460 - 10, 50, 20, W, H)) put++;
  assert.equal(put, taken.length); assert.ok(put > 20);
  for (const [i, a] of taken.entries()) { assert.ok(a[0] - 25 >= 0 && a[0] + 25 <= W && a[1] - 10 >= 0 && a[1] + 10 <= H); for (const b of taken.slice(i + 1)) assert.ok(Math.abs(a[0] - b[0]) >= 50 || Math.abs(a[1] - b[1]) >= 20); }
});
test('a ring never gets a negative size, also when its place lies left of the map', () => {
  for (const x of [-2000, -485, -1, 0, 300, 5000]) for (let t = 0; t < 4000; t += 37) { const u = M.pulse(t, x); assert.ok(u >= 0 && u < 1, `${x} ${t} ${u}`); }
});
console.log(`PASS ${n} tests of the living map`);
