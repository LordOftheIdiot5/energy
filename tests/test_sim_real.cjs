// Real things on the Simulated map, the part without drawing: how rows become things, the copy and its memory, its state, and finding it again.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..');
require('../world-map-find.js'); require('../world-map-real.js'); require('../world-map-result.js');
const F = globalThis.NordlFind, L = globalThis.NordlReal, R = globalThis.NordlResult, MAKES = new Set(['turbine', 'offshore', 'solar', 'hydro', 'nuclear', 'gas', 'coal', 'bio']);
const square = [[5, 58], [12, 58], [12, 64], [5, 64], [5, 58]], line = (kv, cable, circuits, ...p) => { const s = p.map(q => [Math.round(q[0] * 1e4), Math.round(q[1] * 1e4)]); return [kv, cable, circuits, ...s[0], ...s.slice(1).flatMap((q, i) => [q[0] - s[i][0], q[1] - s[i][1]])]; };
const small = () => ({ schemaVersion: 1, generated: '2026-12-23T01:16:59Z', sources: { grid: 'Grid source (2026-12-16.0)', plants: 'Plant source (2026-09), CC BY 4.0' }, areas: [{ zone: 'NO1', country: 'Norway', rings: [square] }], outside: [],
  stations: [[10, 60, '420/132', 'Alfa', 'Company A', 0], [10.002, 60, '300', '', '', 0], [10.5, 60, '132', '', '', 0]],
  plants: [[10.1, 60.1, 'hydro', 200, 'Falls'], [10.2, 60.1, 'wind', null, 'Hill'], [10.3, 60.1, 'fusion', 9, 'Odd']],
  // two pieces that continue each other to Alfa and the station without a name; a third with another voltage; a short bit; a branch of three
  lines: [line(132, 0, 1, [10, 60], [10.2, 60.01]), line(132, 0, 1, [10.5, 60], [10.2, 60.01]), line(420, 0, 2, [10, 60], [10, 60.3]), line(132, 0, 1, [10, 60], [10.001, 60]),
    line(66, 0, 1, [11, 61], [11.1, 61]), line(66, 0, 1, [11.1, 61], [11.2, 61]), line(66, 1, 1, [11.1, 61], [11.1, 61.1])] });

(async () => {
  assert.ok(await F.use(small())); assert.ok(await L.load(() => assert.fail('nothing to fetch')));
  const { plant, station, line: lines } = L.all;
  assert.deepEqual(plant.map(p => [p.kind, p.mw, p.name]), [['hydro', 200, 'Falls'], ['turbine', null, 'Hill']], 'an unknown size stays unknown, an unknown kind is left out');
  assert.deepEqual(station.map(s => [s.name, s.kvs]), [['Alfa', [420, 300, 132]], ['', [132]]], 'yards next to each other are one substation');
  assert.deepEqual(lines.map(l => [l.kv, l.type, l.circuits, l.path.length, l.ends.map(s => s && s.name)]), [[132, 'line', 1, 3, ['Alfa', '']], [420, 'line', 2, 2, ['Alfa', null]],
    [66, 'line', 1, 2, [null, null]], [66, 'line', 1, 2, [null, null]], [66, 'cable', 1, 2, [null, null]]], 'pieces are joined, but not past a branch or to another voltage; short bits are left out');
  assert.deepEqual(lines.map(l => l.pieces), [2, 1, 1, 1, 1]); assert.deepEqual(L.all.joins, { made: 1, sharp: 0 });
  assert.equal(L.title(lines[0]), '132 kV line Alfa – a substation'); assert.equal(L.title(lines[1]), '420 kV line from Alfa'); assert.equal(L.title(lines[4]), '66 kV cable'); assert.equal(L.title(station[1]), 'Substation without a name');

  // the copy: the original values, source and date go with it
  const p = L.copy(plant[0]); assert.deepEqual(p, { kind: 'hydro', name: 'Falls', lon: 10.1, lat: 60.1, size: 200, turn: 0, real: { of: 'plant', source: 'Plant source (2026-09), CC BY 4.0', date: '2026-09', was: { kind: 'hydro', name: 'Falls', mw: 200 } } });
  const before = JSON.stringify(L.all.plant); assert.equal(L.state(p), 'same'); assert.equal(L.words(p), 'Real'); p.size = 300; assert.equal(L.state(p), 'changed'); assert.equal(L.words(p), 'Real, changed by you'); p.size = 200; p.kind = 'solar'; assert.equal(L.state(p), 'changed'); p.kind = 'hydro'; assert.equal(L.state(p), 'same');
  p.closed = true; assert.equal(L.state(p), 'closed'); assert.equal(L.words(p), 'Real, closed by you'); assert.equal(JSON.stringify(L.all.plant), before, 'our data is untouched');
  assert.deepEqual([L.state({ kind: 'gas' }), L.words({ kind: 'gas' })], ['', 'New']);
  const none = L.copy(plant[1]); assert.deepEqual([none.size, none.real.was.mw, L.state(none)], [null, null, 'same']);
  const s = L.copy(station[0]); assert.deepEqual([s.kind, s.size, s.real.date, s.real.was], ['substation', null, '2026-12-16', { name: 'Alfa', kvs: [420, 300, 132], operator: 'Company A', mva: null }]);
  const l = L.copy(lines[0]); assert.deepEqual([l.a, l.b.name, l.via.length], [{ at: [10, 60], name: 'Alfa', kvs: [420, 300, 132] }, 'Substation without a name', 3]); l.kv = 420; assert.equal(L.state(l), 'changed');
  const loose = L.copy(lines[1]); assert.deepEqual([loose.b, loose.via.length], [{ at: [10, 60.3], name: 'End of the mapped line', kvs: [] }, 1]);
  const words = L.original('station', s.real.was, k => k); assert.deepEqual(words.find(r => r[0] === 'Size'), ['Size', '', 'unknown']); assert.deepEqual(L.original('line', l.real.was, k => k).filter(r => r[2] !== 'source').map(r => [r[0], r[2]]), [['Circuits', 'estimated'], ['Load today', 'unknown']]);

  // the shape for "before and after"
  assert.deepEqual(L.entry({ id: 4, ...p }), { id: 4, of: 'plant', state: 'closed', gone: false, was: { kind: 'hydro', name: 'Falls', mw: 200 }, now: null, source: 'Plant source (2026-09), CC BY 4.0', date: '2026-09' });
  assert.deepEqual(L.entry({ id: 2, ...l }, lines[0].path).now, { type: 'line', kv: 420, circuits: 1, km: l.real.was.km });

  s.size = 500; assert.deepEqual([L.state(s), L.entry({ id: 1, ...s }).now.mva, L.entry({ id: 1, ...s }).was.mva], ['changed', 500, null], 'a size typed by the visitor is a change'); s.size = null; assert.equal(L.state(s), 'same');

  // masts with several voltages: only the circuits at the highest are counted, and the card says what else hangs there
  const mast = small(); mast.lines[2] = line(420, 0, 1, [10, 60], [10, 60.3]); mast.lines.push(line(132, 0, 2, [11, 60], [11, 60.2])); mast.shared = [[2, '132/66', 0], [7, '66', 1], [99, '66', 1]]; await F.use(mast); await L.load();
  const [hang, two] = [420, 132].map((kv, i) => L.all.line.find(x => x.kv === kv && x.shared)), saysOf = x => L.original('line', L.copy(x).real.was, k => k).slice(1, 3);
  assert.deepEqual([hang.shared.kvs, hang.shared.known, two.shared.kvs, two.shared.known, L.all.line.filter(x => x.shared).length], [[132, 66], false, [66], true, 2]);
  assert.deepEqual(saysOf(hang), [['Circuits', 'At least 1 at 420 kV. The map does not say how many', 'estimated'], ['On the same masts', '132 and 66 kV', 'source']]); assert.deepEqual(saysOf(two), [['Circuits', '2 at 132 kV', 'source'], ['On the same masts', '66 kV', 'source']]);
  const kept = L.copy(hang).real; assert.deepEqual(L.clean(kept, MAKES), kept, 'kept in a saved plan'); assert.equal(L.clean({ ...kept, was: { ...kept.was, shared: { kvs: ['<b>'], km: 1 } } }, MAKES).was.shared, undefined); await F.use(small()); await L.load();
  // three real lines, in the file the site reads. Until 24 December 2026 all circuits on the masts were counted at the highest voltage: 2, 3 and 2
  await F.use(JSON.parse(fs.readFileSync(path.join(root, 'data/world-map/nordic-power-v1.json')))); await L.load();
  for (const [name, at, kv, other] of [['Seinäjoki–Tuovila, Finland', [22.273, 62.9162], 400, 110], ['Trige, Denmark', [10.0914, 56.2098], 400, 150], ['Ådal–Frogner, Norway', [11.0199, 60.0229], 420, 300]]) {
    const l = L.all.line.filter(x => x.kv === kv && F.off(x.path, ...at) < .05)[0]; assert.ok(l, name); assert.equal(l.circuits, 1, `${name}: one circuit at ${kv} kV`); assert.deepEqual(l.shared.kvs, [other], name); assert.ok(R.cap(l.type, l.kv) * l.circuits < 1200, name); }
  await F.use(small()); await L.load();

  // from a file: only whole and sensible copies
  for (const [what, r] of [['line', l.real], ['station', s.real], ['plant', p.real]]) assert.deepEqual(L.clean(r, MAKES), r, what);
  for (const r of [null, 7, {}, { of: 'plant' }, { of: 'toString', was: {} }, { of: 'plant', was: { kind: 'castle' } }, { of: 'plant', was: { kind: 'town' } }, { of: 'line', was: { type: 'gas', kv: 132, circuits: 1 } }, { of: 'line', was: { type: 'line', kv: 'x', circuits: 1 } }]) assert.equal(L.clean(r, MAKES), null, JSON.stringify(r));
  assert.deepEqual(L.clean({ of: 'plant', source: 5, date: '<b>', was: { kind: 'gas', mw: -4, name: 3, more: 1 } }, MAKES), { of: 'plant', source: 'Source not named', date: '', was: { kind: 'gas', name: 'Power plant', mw: null } });

  // found again after an update of the data, and said when it is gone
  const full = [L.copy(plant[0]), L.copy(station[0]), L.copy(lines[0])], paths = [null, null, lines[0].path], gone = () => full.map((x, i) => L.gone(x, paths[i]));
  assert.deepEqual(gone(), [false, false, false]); const next = small(); next.plants.shift(); next.stations.splice(0, 2); next.lines.splice(0, 2); await F.use(next); await L.load(); assert.deepEqual(gone(), [true, true, true]);
  const moved = small(); moved.plants[0] = [10.13, 60.1, 'hydro', 210, 'Falls']; moved.stations[0][0] = 10.001; moved.lines[0] = line(130, 0, 1, [10, 60], [10.2, 60.01]); moved.lines[1] = line(130, 0, 1, [10.5, 60], [10.2, 60.01]); await F.use(moved); await L.load(); assert.deepEqual(gone(), [false, false, false], 'moved a little, or 130 instead of 132 kV: still the same');
  // two that fit count as not found, never the nearest; the very same line next to another is still that line
  const twin = small(); twin.lines.push(line(132, 0, 1, [10, 60.001], [10.2, 60.011], [10.5, 60.001])); await F.use(twin); await L.load(); assert.equal(L.gone(full[2], paths[2]), false); twin.lines[0] = line(132, 0, 1, [10, 60.0005], [10.2, 60.0105]); twin.lines[1] = line(132, 0, 1, [10.5, 60.0005], [10.2, 60.0105]); twin.stations[0][3] = ''; await F.use(twin); await L.load(); assert.equal(L.gone(full[2], paths[2]), true, 'two lines side by side fit');
  const pair = small(); pair.plants[0] = [10.1, 60.1, 'hydro', 200, 'New name']; pair.plants.push([10.105, 60.1, 'hydro', 90, 'Next to it']); await F.use(pair); await L.load(); assert.equal(L.gone(full[0]), true, 'two plants fit');

  // a real plant is not judged on what we do not know
  const b = real => ({ items: [{ id: 1, kind: 'hydro', name: 'Falls', size: 200, ...(real ? { real: p.real } : {}) }], links: [{ id: 1, type: 'line', a: { item: 1 }, b: { at: [10, 60], name: 'Alfa', kvs: [132] }, via: [], kv: 132, circuits: 2 }], role: () => 'make', length: () => 10, name: () => 'Line' });
  assert.equal(R.faults(b(false)).filter(f => f.fix === 'yard').length, 1); assert.deepEqual(R.faults(b(true)), []);
  // joined to a real plant only: neither "good" nor "not on the real grid", because we know neither
  const joined = real => { const build = { items: [{ id: 1, kind: 'hydro', name: 'Falls', size: 200, ...(real ? { real: p.real } : {}) }, { id: 2, kind: 'factory', name: 'Works', size: 10 }], links: [{ id: 1, type: 'cable', a: { item: 1 }, b: { item: 2 }, via: [], kv: 33, circuits: 1 }], role: k => k === 'hydro' ? 'make' : 'use', length: () => 2, name: () => 'Cable' }, flows = R.flows(build);
    return R.answer({ item: build.items[1], role: 'use', build, flows, faults: R.faults(build, flows), area: null, fmt: (v, d) => v.toFixed(d || 0), far: String, now: Date.now() }).rows.find(r => r.id === 'grid'); };
  assert.match(joined(false).line, /Not on the real grid/); assert.deepEqual([joined(true).dot, joined(true).line], ['look', 'Connected to Falls, a real plant. How much it can spare is not known']);
  const curve = Array.from({ length: 900 }, (q, i) => [10 + i / 1000, 60 + Math.sin(i / 60) / 20]), t = L.thin(curve, 120), km = a => a.slice(1).reduce((v, q, i) => v + F.km(a[i], q), 0); assert.ok(t.length <= 120 && t[0] === curve[0] && t[t.length - 1] === curve[899] && Math.abs(km(t) / km(curve) - 1) < .01, 'fewer corners, the same line');

  // the live file: only what must always be true
  await F.use(JSON.parse(fs.readFileSync(path.join(root, 'data/world-map/nordic-power-v1.json'), 'utf8'))); const t0 = Date.now(); await L.load(); const ms = Date.now() - t0, a = L.all;
  assert.ok(a.plant.length > 800 && a.station.length > 2500 && a.line.length > 6000, [a.plant.length, a.station.length, a.line.length].join()); assert.ok(ms < 5000, ms + ' ms');
  assert.ok(a.plant.every(x => x.mw === null || x.mw > 0) && a.line.every(x => x.km >= .3 && x.circuits >= 1 && x.path.every(q => q.every(Number.isFinite))));
  let twins = 0; for (const x of a.line.filter((l, i) => i % 20 === 0)) { const c = L.copy(x); assert.ok(c.via.length <= 120 && L.clean(c.real, MAKES)); const m = L.fits(c, [c.a.at, ...c.via, c.b.at]); assert.ok(m.includes(x), 'found again: ' + L.title(x)); if (m.length > 1) { twins++; assert.ok(m.every(y => y.kv === x.kv && y.circuits === x.circuits && Math.abs(y.km - x.km) < .05)); const both = L.taken([c, c], () => [c.a.at, ...c.via, c.b.at]); assert.equal(both.size, 2, 'each copy takes its own'); } } assert.ok(twins < 60);
  for (const x of [...a.plant, ...a.station]) assert.equal(L.gone(L.copy(x)), false, L.title(x));
  const v = L.within([10, 59.5, 11.5, 60.3], 6); assert.equal(v.min, 200); assert.ok(v.line.every(x => x.kv >= 200) && v.line.length < L.within([10, 59.5, 11.5, 60.3], 9).line.length);
  { // Norway's small hydro plants, from NVE: their own credit and date, only when zoomed in, each found again, and never mixed up with the other source
    const file = JSON.parse(fs.readFileSync(path.join(root, 'data/world-map/norway-small-hydro-v1.json'), 'utf8')), before = a.plant.length, asked = [], old = L.copy(a.plant.find(x => x.kind === 'hydro')); assert.ok(a.plant.every(x => x.from === 'gem'));
    const nve = { ...L.copy(a.plant[0]), real: { of: 'plant', source: file.source, date: file.generated, was: { kind: 'hydro', name: 'X', mw: 5, gwh: 20 } } }; assert.equal(L.gone(nve), null, 'not loaded is not the same as gone');
    assert.equal(await L.load(async () => null), true, 'without the small ones the rest is still there'); assert.equal(L.all.plant.length, before); assert.equal(await L.load(async u => { asked.push(u); return file; }), true); assert.deepEqual(asked, ['data/world-map/norway-small-hydro-v1.json']);
    const s = L.all.plant.filter(x => x.from === 'nve'); assert.equal(s.length, file.plants.length); assert.equal(L.all.plant.length, before + s.length); assert.ok(s.every(x => x.kind === 'hydro' && x.mw >= .1 && x.mw < 20 && x.name));
    const c = L.copy(s[0]); assert.match(c.real.source, /^NVE, .*NLOD 1\.0$/); assert.equal(c.real.date, file.generated); assert.deepEqual(L.clean(c.real, MAKES), c.real); assert.equal(c.real.was.gwh, s[0].gwh);
    // the normal year: from the source with its period; none is "not known", never 0; a copy from another source, or from an older plan, has no such row
    L.attach({ on() {} }, { fmt: (v, d) => v.toFixed(d) }, {}); const year = was => L.original('plant', was, k => k).find(r => r[0] === 'Makes in a normal year'); assert.deepEqual(year({ kind: 'hydro', mw: 5, gwh: 20.1 }).slice(1), ['20.1 GWh, average of 1991–2020', 'source']); assert.deepEqual(year({ kind: 'hydro', mw: 5, gwh: null }).slice(1), ['', 'unknown']); assert.equal(year(old.real.was), undefined);
    const damaged = L.clean({ ...c.real, was: { ...c.real.was, gwh: 'much' } }, MAKES); assert.equal(damaged.was.gwh, null); assert.deepEqual(L.clean(old.real, MAKES), old.real, 'an older plan keeps exactly its values'); assert.equal(L.state(old), 'same'); for (const x of L.all.plant) assert.equal(L.gone(L.copy(x)), false, L.title(x)); assert.equal(L.gone(old), false, 'a copy from before is still found'); assert.equal(L.gone(nve), true);
    const box = [6, 60, 8, 62]; assert.ok(L.within(box, 7).plant.every(x => x.from === 'gem') && L.within(box, 9).plant.some(x => x.from === 'nve'));
  }
  console.log(`Real things: ${a.plant.length} plants, ${a.station.length} substations, ${a.line.length} lines, read in ${ms} ms; ${a.joins.made} joins of pieces, ${a.joins.sharp} with a sharp turn; ${twins} of ${Math.ceil(a.line.length / 20)} lines mapped twice between the same ends; copies, states, files and finding again are right`);
})().catch(e => { console.error(e); process.exit(1); });
