// "Where can it go?" (world-map-where.js): the sums on a small made-up country, then the shipped grid against places we know and the plants that stand today.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const root = path.join(__dirname, '..'), W = require('../world-map-where.js'); require('../world-map-find.js'); require('../world-map-result.js');
const planes = ['zone', 'land', 'build', 'guard', 'slope', 'people', 'wind', 'sun'];
function made(width, height, fill) {      // a grid file in memory, near 60 degrees north
  const head = Buffer.from(JSON.stringify({ schemaVersion: 1, x0: 1000000, y1: 8400000, cell: 2000, width, height, planes, groups: [], zones: ['A1', 'B1'], countries: ['Norway', 'Sweden'], sources: {} })), n = Buffer.alloc(4); n.writeUInt32LE(head.length);
  const body = planes.map(p => Buffer.from(Array.from({ length: width * height }, (_, i) => fill(p, i % width, Math.floor(i / width))))), b = Buffer.concat([n, head, ...body]); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
const good = { zone: 1, land: 4, build: 90, guard: 0, slope: 2, people: 0, wind: 85, sun: 200 };

// distance: the same as measuring every pair, and only to stations of the same country with enough voltage
{
  const g = W.read(made(40, 30, (p, c) => p === 'zone' ? (c < 25 ? 1 : 2) : good[p])), at = (c, r, kv) => { const [lon, lat] = W.centre(g, r * 40 + c); return { lon, lat, kv, name: `S${c}-${r}` }; };
  const st = [at(3, 4, 132), at(20, 22, 420), at(26, 10, 420), at(10, 10, 66)], far = W.distance(g, st, 110);
  for (let i = 0; i < g.size; i++) { const c = i % 40, r = Math.floor(i / 40), own = c < 25 ? [[3, 4], [20, 22]] : [[26, 10]], want = Math.min(...own.map(([a, b]) => Math.hypot(a - c, b - r))) * g.km[r]; assert.ok(Math.abs(far[i] - want) < 1e-3, `distance at ${c},${r}: ${far[i]} for ${want}`); }
  assert.ok(Math.abs(W.km(W.centre(g, 0), W.centre(g, 1)) - g.km[0]) < .01, 'the width of a square');
}
// marks: one thing changed at a time
{
  const change = { 1: ['guard', 100], 2: ['guard', 20], 3: ['slope', 34], 4: ['build', 5], 5: ['people', 60], 6: ['wind', 0], 7: ['land', 3], 8: ['wind', 65], 9: ['wind', 120] };
  const g = W.read(made(12, 12, (p, c, r) => r === 0 && c === 11 && p === 'zone' ? 0 : r === 5 && change[c] && change[c][0] === p ? change[c][1] : good[p])), [lon, lat] = W.centre(g, 5 * 12 + 5), st = [{ lon, lat, kv: 420, name: 'Middle' }], row = s => [...s.level.slice(60, 70)];
  const wind = W.score(g, st, { kind: 'turbine', kv: 110 }), data = W.score(g, st, { kind: 'datacentre', kv: 110 });
  assert.deepEqual(row(wind), [4, 1, 3, 1, 1, 1, 1, 4, 3, 3], 'wind farm'); assert.deepEqual(row(data), [4, 1, 3, 1, 1, 1, 4, 4, 4, 4], 'a data centre does not ask for wind');
  assert.equal(wind.level[11], 0, 'the sea is not judged'); assert.equal(wind.count.reduce((a, b) => a + b), 143);
  assert.equal(W.score(g, st, { kind: 'datacentre', kv: 110, noForest: true }).level[60], 1); assert.equal(W.score(g, st, { kind: 'datacentre', kv: 110, noFarm: true }).level[67], 1); assert.equal(W.score(g, st, { kind: 'datacentre', kv: 110, noGuard: true }).level[62], 1, 'nothing protected at all');
  assert.equal(W.score(g, st, { kind: 'datacentre', kv: 110, country: 'Sweden' }).count.slice(1).reduce((a, b) => a + b), 0);
  assert.ok(W.score(g, [], { kind: 'datacentre', kv: 110 }).level.every(v => v < 2), 'no station, no place');
  const why = W.explain(g, st, { kind: 'turbine', kv: 110 }, ...W.centre(g, 66)); assert.equal(why.dot, 'bad'); assert.match(why.rows[0].line, /Not in the wind map/);
  assert.equal(W.explain(g, st, { kind: 'turbine', kv: 110 }, 0, 0), null);
  const c = W.paint(Uint8Array.from([0, 1, 4])); assert.deepEqual([c[3], c[7], c[11] > 0], [0, 0, true], 'no colour where it cannot go');
}
// the shipped grid
const raw = zlib.gunzipSync(fs.readFileSync(path.join(root, 'data/world-map/nordic-where-v1.bin'))), g = W.read(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), power = JSON.parse(fs.readFileSync(path.join(root, 'data/world-map/nordic-power-v1.json'), 'utf8')), st = W.stationsOf(power);
assert.throws(() => W.read(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length - 1)), 'a cut file is refused');
{
  const sum = {}, folk = {}; for (let i = 0; i < g.size; i++) { const z = g.p.zone[i]; if (z) { const c = g.countries[z - 1], v = g.p.people[i]; sum[c] = (sum[c] || 0) + g.km[Math.floor(i / g.width)] ** 2; folk[c] = (folk[c] || 0) + (v ? 2 ** ((v - 1) / 4) : 0); } }
  // land area in km2 (lakes partly in) and people in 2021, from the national statistics offices, within 12%
  for (const [c, area, n] of [['Norway', 323800, 5.39e6], ['Sweden', 447400, 10.45e6], ['Finland', 338500, 5.53e6], ['Denmark', 42950, 5.84e6]]) { assert.ok(Math.abs(sum[c] / area - 1) < .12, `${c} ${Math.round(sum[c])} km2`); assert.ok(Math.abs(folk[c] / n - 1) < .12, `${c} ${Math.round(folk[c])} people`); }
  const at = (x, y, p) => g.p[p][W.square(g, x, y)];
  assert.equal(at(10.74, 59.913, 'land'), 1, 'Oslo is town'); assert.ok(at(9.8, 61.95, 'guard') > 90, 'Rondane is protected'); assert.equal(g.zones[at(18.07, 59.33, 'zone') - 1], 'SE3'); assert.equal(g.zones[at(24.94, 60.2, 'zone') - 1], 'FI'); assert.equal(at(5, 57, 'zone'), 0, 'the North Sea is not land');
  assert.ok(at(8.31, 61.636, 'slope') / 2 > 12, 'Galdhøpiggen is steep'); assert.ok(at(9, 56, 'slope') / 2 < 3, 'Jutland is flat');
}
// the plants of today: most must stand where the map says possible, and clearly more often than any piece of land
for (const [kind, type, least] of [['turbine', 'wind', .8], ['solar', 'solar', .8]]) {
  const s = W.score(g, st, { kind, kv: NordlFind.need(W.KINDS[kind].mw).kv }), land = 1 - s.count[1] / (s.count[1] + s.count[2] + s.count[3] + s.count[4]), marks = power.plants.filter(p => p[2] === type && p[3] >= 10).map(p => W.square(g, p[0], p[1])).filter(i => i >= 0 && g.p.zone[i]).map(i => s.level[i]), hit = marks.filter(l => l > 1).length / marks.length;
  assert.ok(marks.length > 30 && hit >= least && hit > land * 1.5, `${kind}: ${hit.toFixed(2)} of ${marks.length} plants, ${land.toFixed(2)} of all land`);
  const top = W.best(g, s); assert.equal(top.length, 5); top.forEach((a, i) => { assert.ok(a.level === 4); top.slice(i + 1).forEach(b => assert.ok(W.km(a.at, b.at) >= 40)); });
  console.log(`${kind}: ${(hit * 100).toFixed(0)}% of ${marks.length} real plants stand where it says possible, against ${(land * 100).toFixed(0)}% of all land`);
}
// room on the grid: the published figures decide between the nearest stations, and a missing figure is never counted as room
(async () => {
  const cap = JSON.parse(fs.readFileSync(path.join(root, 'data/world-map/nordic-grid-capacity-v1.json'), 'utf8'));
  {
    const g = W.read(made(30, 12, (p, c) => good[p])), at = (c, name) => { const [lon, lat] = W.centre(g, 6 * 30 + c); return { lon: +lon.toFixed(4), lat: +lat.toFixed(4), kv: 132, name, operator: 'Nett' }; }, st = [at(3, 'Full'), at(14, 'Roomy'), at(25, 'Silent')], key = s => `${s.lon},${s.lat}`;
    const e = use => ({ source: 'x', by: 'Nett', url: 'https://example.org', date: '2026-12-01', use }), src = { x: { name: 'X', url: 'https://example.org', licence: 'open', says: '' } };
    await NordlFind.use(power, { schemaVersion: 1, sources: src, counties: [], countyOf: {}, stations: { [key(st[0])]: e([0, 0]), [key(st[1])]: e([80, 80]) } });
    const o = { kind: 'factory', mw: 50, kv: 110 }, row = 6 * 30, s = W.score(g, st, o), only = W.score(g, st, { ...o, room: true });
    assert.deepEqual([s.level[row + 3], s.level[row + 14], s.level[row + 25]], [3, 4, 4], 'too little is a thing to look at; no figure is not'); assert.ok(s.room.room > 0 && s.room.short > 0 && s.room[''] > 0);
    assert.ok(s.points[row + 14] > s.points[row + 25] + 1, 'published room comes first'); assert.ok(only.level[row + 14] === 4 && only.level[row + 3] < 4 && only.room.short === 0 && only.room[''] === 0);
    const say = c => W.explain(g, st, o, ...W.centre(g, row + c)), grid = c => say(c).rows.find(r => r.title === 'Room on the grid');
    assert.deepEqual([grid(3).dot, grid(14).dot, grid(25).dot], ['look', 'plain', 'unknown']); assert.match(grid(3).line, /full/); assert.match(grid(14).line, /80 MW/); assert.match(say(25).verdict, /not known/);
    assert.equal(W.score(g, st, { ...o, mw: 90 }).level[row + 14], 3, 'a bigger site needs more'); assert.ok(W.score(g, st, { ...o, mw: 90, room: true }).level.every(v => v < 2)); assert.match(W.explain(g, st, { ...o, mw: 90, room: true }, ...W.centre(g, row + 14)).rows.find(r => r.title === 'Power grid').line, /No substation/);
  }
  await NordlFind.use(power, cap); const st2 = W.stationsOf(power), o = { kind: 'datacentre', mw: 20, kv: NordlFind.need(20).kv }, s = W.score(g, st2, o), only = W.score(g, st2, { ...o, room: true }), t = W.rules(o);
  // a colour with the filter on always has published room behind it, and every best place says so in words
  for (const b of W.best(g, only)) { const r = W.explain(g, st2, { ...o, room: true }, ...b.at).rows.find(q => q.title === 'Room on the grid'); assert.equal(r.dot, 'plain'); assert.match(r.line, /^Published as having room/); }
  assert.ok(only.count[4] > 0 && s.room.room > 0 && s.room.short > 0 && s.room[''] > 0);
  { const old = st2.find(q => q.name === 'Sundsfjord trafostasjon'), r = W.explain(g, st2, { kind: 'turbine', mw: 20, kv: 110, room: true }, 14.31, 66.94).rows.find(q => q.title === 'Room on the grid'); assert.ok(old); assert.match(r.line, /Sundsfjord[^]*Much can have changed/, 'an old figure is called old'); }
  // Danish data centres: the national grid is closed to new ones, so no square there counts as having room
  const dk = W.score(g, st2, { ...o, country: 'Denmark' }); assert.equal(dk.room.room, 0);
  // the mark and the words on the Simulated map's own row agree for every station
  for (const q of st2.filter(q => q.kv >= t.kv).slice(0, 400)) { const p = W.published(q, t); assert.equal(p.mark === 'room', p.row.dot === '' ); if (p.mark === 'room') assert.match(p.row.line, /^Published as having room/); }
  console.log('where: ok');
})().catch(e => { console.error(e); process.exit(1); });
