// Real things country by country on the Simulated map, the part without drawing: which country a place is in, that only the asked file is fetched,
// that a copy remembers its country and is looked for only there, and that a failed or damaged file breaks nothing.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..');
require('../world-map-find.js'); require('../world-map-real.js'); require('../world-map-result.js');
const L = globalThis.NordlReal, MAKES = new Set(['turbine', 'offshore', 'solar', 'hydro', 'nuclear', 'gas', 'coal', 'bio']);
const file = u => JSON.parse(fs.readFileSync(path.join(root, u), 'utf8')), asked = [], get = async u => { asked.push(u.replace('data/world-map/', '')); return file(u); };
const pathOf = x => x.real.of === 'line' ? [x.a.at, ...x.via, x.b.at] : undefined;

(async () => {
  L.attach({ on() {} }, { fmt: (v, d) => v.toFixed(d) }, {});
  // without the list only the Nordic countries are known, as before
  assert.equal(L.where(10, 60), ''); assert.equal(L.where(10.5, 51), null); assert.equal(await L.list(async () => null), false); assert.equal(await L.list(async () => { throw new Error('offline'); }), false);
  assert.equal(await L.list(get), true); assert.equal(await L.list(() => assert.fail('once is enough')), true);
  const places = { DE: [[13.4, 52.5], [8.7, 50.1], [6.6, 54.0], [9.4, 54.7]], PL: [[21, 52.2], [18.6, 54.3]], EE: [[24.75, 59.4], [22.5, 58.4]], LV: [[24.1, 56.95]], LT: [[25.3, 54.7]], '': [[10.7, 59.9], [18, 59.3], [25, 60.3], [12.5, 55.7], [14.9, 55.15]] };
  for (const [land, list] of Object.entries(places)) for (const [x, y] of list) assert.equal(L.where(x, y), land, [x, y].join());
  for (const [x, y] of [[2.3, 48.8], [4.9, 52.3], [30.3, 59.9], [27.6, 53.9], [-30, 50]]) assert.equal(L.where(x, y), null, 'nothing of ours at ' + [x, y].join());

  // how much of a country is here, in plain words; nothing claimed for the Nordic countries or where we have nothing
  const says = [[24.75, 59.4], [24.1, 56.95], [25.3, 54.7], [21, 52.2], [13.4, 52.5]].map(q => L.share(...q)); if (process.env.SAY) console.log(says.join('\n'));
  assert.match(says[0], /^About \d+% of Estonia’s installed power is on this map\. Missing: most bioenergy and solar; about half of the gas and oil power\. The oil shale power plants near Narva \(Eesti, Balti and Auvere\) are missing: our source does not have them\.$/);
  assert.match(says[4], /^About \d+% of Germany’s installed power is on this map\. Missing: most solar, bioenergy and hydropower; about half of the wind\. The new wind farms at sea He Dreiht and Borkum Riffgrund 3 are missing/); assert.ok(says.every(t => t && !/undefined|null|NaN/.test(t)));
  assert.deepEqual([L.share(10.7, 59.9), L.share(2.3, 48.8)], ['', '']);

  // one country, and only its file; asked for twice at the same time it is still fetched once
  asked.length = 0; let t0 = Date.now(); assert.deepEqual(await Promise.all([L.load(get, ['EE']), L.load(get, ['EE'])]), [true, true]); assert.deepEqual(asked, ['real-ee-v1.json']); assert.deepEqual(L.lands, ['EE']);
  const ee = file('data/world-map/real-ee-v1.json'), first = L.all.plant.map(p => p.id + p.name); assert.equal(L.all.plant.length, ee.plants.filter(p => p[2] !== 'other').length); assert.ok(L.all.plant.every(p => p.land === 'EE') && L.all.line.length > 100 && L.all.station.length > 80);
  // a damaged file, another country's file, and none: the country stays unloaded, the rest stays, and the next press tries again
  for (const bad of [async () => null, async () => ({ schemaVersion: 1, country: 'LV' }), async () => ee, async () => { throw new Error('offline'); }]) { assert.equal(await L.load(bad, ['LV']), false); assert.deepEqual(L.lands, ['EE']); }
  assert.equal(await L.load(get, ['LV', 'LT', 'PL']), true); assert.deepEqual(L.all.plant.slice(0, first.length).map(p => p.id + p.name), first, 'numbers on the page stay what they were');
  t0 = Date.now(); assert.equal(await L.load(get, ['DE']), true); const ms = Date.now() - t0; assert.ok(ms < 6000, ms + ' ms');

  // every plant and substation, and every twentieth line, is found again in its own country; the copy says which, and survives storage
  const back = x => { const c = L.copy(x); assert.equal(c.real.land, x.land); assert.deepEqual(L.clean(JSON.parse(JSON.stringify(c.real)), MAKES), c.real); return c; }; let lost = 0;
  for (const x of [...L.all.plant, ...L.all.station]) if (L.gone(back(x)) !== false) lost++;
  for (const x of L.all.line.filter((l, i) => i % 20 === 0)) { const c = back(x); assert.ok(L.fits(c, pathOf(c)).includes(x) || (lost++, true)); }
  assert.ok(lost <= 12, lost + ' not found again');
  const c = back(L.all.plant.find(p => p.land === 'DE' && p.kind === 'coal' && !p.rough)); assert.match(c.real.source, /^Global Energy Monitor, /); assert.equal(L.state(c), 'same');
  assert.equal(L.gone({ ...c, real: { ...c.real, land: 'PL' } }), true, 'not looked for in another country'); assert.equal(L.gone({ ...c, real: { ...c.real, land: 'FR' } }), null, 'a country that is not here: we could not look'); const { land, ...older } = c.real; assert.equal(L.gone({ ...c, real: older }), null, 'without a country it is a Nordic copy, and those are not loaded'); assert.equal(land, 'DE');
  for (const wrong of ['de', '../x', 'DEU', 7, null]) assert.ok(!('land' in L.clean({ ...c.real, land: wrong }, MAKES)));

  // at sea and roughly known, as the file says; never "exact" for a rough place
  const sea = L.all.plant.filter(p => p.land === 'DE' && p.sea && p.kind === 'turbine'); assert.ok(sea.length > 15 && sea.every(p => L.copy(p).kind === 'offshore')); assert.equal(L.gone(L.copy(sea[0])), false);
  const rough = L.copy(L.all.plant.find(p => p.rough)), place = was => L.original('plant', was, k => k).find(r => r[0] === 'Place'); assert.deepEqual(place(rough.real.was).slice(1), ['About right, not exact. Distances from it are not exact either', 'source']); assert.equal(place(c.real.was), undefined); assert.equal(L.clean({ ...rough.real, was: { ...rough.real.was, rough: 'yes' } }, MAKES).was.rough, undefined);

  // the answer for a site, which the report prints too: how much is here, that empty is not nothing, and that a length to a roughly known plant is not exact
  const plan = (lon, lat, was) => { const items = [{ id: 1, kind: 'datacentre', name: 'Site', lon, lat, size: 50 }, { id: 2, kind: 'coal', name: 'Old plant', lon: lon + .1, lat, size: 300, real: { of: 'plant', was } }], links = [{ id: 1, type: 'line', a: { item: 1 }, b: { item: 2 }, via: [], kv: 110, circuits: 1 }];
    const build = { items, links, length: () => 7, name: () => 'Line', mw: () => 50 }, c = { item: items[0], role: 'use', area: null, climate: null, fmt: (v, d) => v.toFixed(d), far: v => v + ' km', faults: [], build, flows: { groups: [{ nodes: [1, 2], items, links, real: [], uses: 50, makes: 300, stores: 0 }], link: new Map([[1, 50]]) } };
    return globalThis.NordlResult.answer(c).rows.find(r => r.id === 'grid').more.join(' '); };
  let said = plan(13.4, 52.5, { rough: true }); assert.match(said, /About \d+% of Germany’s installed power is on this map\. .*An empty place on the map does not mean that nothing is there/); assert.match(said, /The place of Old plant is only roughly known, so the lengths of lines to it are not exact/); said = plan(10.7, 59.9, {}); assert.doesNotMatch(said, /installed power|roughly/);

  // copies in a plan ask for their own country and nothing else; the Nordic set beside the others is as it is alone
  asked.length = 0; const before = L.all.plant.length; assert.equal(await L.load(get, ['']), true); assert.deepEqual(asked, ['nordic-power-v1.json', 'norway-small-hydro-v1.json'].sort()); const north = L.all.plant.slice(before); assert.ok(north.length > 2000 && north.every(p => p.land === '')); assert.ok(!('land' in L.copy(north[0]).real)); assert.equal(L.gone(L.copy(north[0])), false);
  const doubles = new Set(L.all.station.filter(s => s.land === '').map(s => s.lon + ',' + s.lat)); assert.ok(L.all.station.every(s => s.land === '' || !doubles.has(s.lon + ',' + s.lat)), 'nothing twice at the border');
  console.log(`PASS real things country by country: ${L.lands.map(l => (l || 'Nordic') + ' ' + L.all.plant.filter(p => p.land === l).length + '/' + L.all.station.filter(p => p.land === l).length + '/' + L.all.line.filter(p => p.land === l).length).join(', ')}; Germany read in ${ms} ms; ${lost} rows cannot be told from a neighbour`);
})().catch(e => { console.error(e); process.exit(1); });
