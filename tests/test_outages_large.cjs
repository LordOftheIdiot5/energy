// outages-large.js: what may the map say about large outages? Uses a real file of 24 December 2026, kept as a fixed sample,
// because the live file changes every hour; the live file is only checked for what must always be true.
const assert = require('node:assert/strict');
const O = require('../outages-large.js'), doc = require('./fixtures/outages-large-sample.json'), live = require('../data/outages-large-v1.json'), outlines = require('../data/world-map/europe-countries-v1.json'), plants = require('../data/europe-large-plants-v1.json');
const made = Date.parse(doc.generatedAt), soon = made + 5 * 60e3, hour = 3600e3;
const get = async u => u === O.URL ? doc : u.includes('countries') ? outlines : plants;
const row = (more) => ({ id: 'x' + Math.random(), source: 'entsoe-plants', what: 'plant', name: 'Unit 1', fuel: 'Gas', country: 'PL', zone: 'PL', mwOut: 100, mwTotal: 200, kind: 'planned', start: new Date(made - hour).toISOString(), end: new Date(made + 9 * hour).toISOString(), updated: doc.generatedAt, plantRef: 'P', lon: 20, lat: 52, ...more });
const withRows = (outages, more = {}) => ({ ...doc, outages, unplaced: [], ...more });
const words = L => JSON.stringify(L.data.features.map(f => f.properties));
(async () => {
  assert.equal(await O.load(async () => { throw new Error('offline'); }), null);
  await O.load(get);
  // every area in the file has an outline, and names no visitor would have to look up
  const C = O.covered(doc, soon), codes = new Set(outlines.features.map(f => f.properties.code));
  doc.coverage.plants.forEach(z => (({ 'DE-LU': ['DE', 'LU'], 'IE-SEM': ['IE', 'NIR'] })[z.zone] || [z.zone.replace(/[0-9]+$/, '')]).forEach(c => assert.ok(codes.has(c), c)));
  assert.equal(C.find(c => c.code === 'GB').state, 'no source'); assert.equal(C.find(c => c.code === 'IT').state, 'ok');

  const holds = (code, [x, y]) => outlines.features.find(f => f.properties.code === code).geometry.coordinates.some(([r]) => r.reduce((on, [a, b], i) => { const [c, d] = r[(i || r.length) - 1]; return (b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a ? !on : on; }, false));
  assert.ok(holds('UA', [34.2, 45.2]) && holds('CY', [33.4, 35.28]) && holds('CY', [32.9, 34.9]), 'recognised borders');

  // the live file, whatever is in it: it can be read, one mark for each plant with a unit out, and no broken words
  const t = Date.parse(live.generatedAt) + 60e3, shown = O.layer(live, t), all = O.html(live, t) + O.lists(live, t) + words(shown); assert.ok(O.usable(live, t));
  assert.equal(shown.data.features.filter(f => f.properties.is === 'plant').length, new Set(live.outages.filter(o => o.plantRef && Date.parse(o.start) <= t && Date.parse(o.end) > t).map(o => o.plantRef)).size); assert.ok(!/undefined|\bNaN\b|Invalid Date/.test(all));

  // too old, missing, broken or from the future: nothing is known, and no country looks readable
  for (const [d, now] of [[null, soon], [{}, soon], [doc, made + O.MAX_AGE], [doc, made - hour], [{ ...doc, coverage: null }, soon]]) {
    assert.ok(!O.usable(d, now)); const L = O.layer(d, now); assert.equal(L.count, 0);
    assert.ok(L.data.features.every(f => f.properties.is === 'cover' && !f.properties.read)); assert.match(O.html(d, now), /don’t know right now/); assert.equal(O.lists(d, now), ''); assert.doesNotMatch(words(L), /no outages/i);
  }
  // the real file: one mark for one plant, never a sum, and the words are "no outages reported"
  const L = O.layer(doc, soon), P = O.placed(doc, soon), everything = O.html(doc, soon) + O.lists(doc, soon) + words(L);
  const out = new Set(doc.outages.filter(o => o.plantRef && Date.parse(o.start) <= soon && Date.parse(o.end) > soon).map(o => o.plantRef));
  assert.equal(L.count, out.size); assert.equal(new Set(P.map(p => p.id)).size, P.length);
  P.forEach(p => assert.equal(p.big, Math.max(...p.list.filter(o => o.now).map(o => o.mwOut))));
  for (const bad of [/no outages(?! reported)/i, /undefined|\bNaN\b|Invalid Date/, /weak|vulnerab|critical/i]) assert.ok(!bad.test(everything), String(bad));
  assert.match(O.html(doc, soon), /No source: .*Great Britain/); assert.match(O.credit(), /ENTSO-E Transparency Platform/);
  doc.unplaced.forEach(u => assert.ok(O.lists(doc, soon).includes(`: ${u.units}</li>`)));
  assert.ok(L.data.features.every(f => f.geometry.type !== 'LineString'), 'lines are not drawn');
  const lines = O.borders(doc, soon); assert.ok(lines.length); assert.equal(new Set(lines.map(b => b.key)).size, lines.length); assert.ok(O.lists(doc, soon).includes(lines[0].name));

  // ended is gone; announced is no mark; two messages about one unit stay two lines and are not added
  assert.equal(O.placed(withRows([row({ end: new Date(made).toISOString() })]), soon).length, 0);
  const later = withRows([row({ start: new Date(made + 2 * hour).toISOString() })]); assert.equal(O.placed(later, soon).length, 0); assert.match(O.html(later, soon), /No outages reported at the plants we can place in the areas we could read, as of/);
  const two = O.placed(withRows([row({}), row({ kind: 'fault', mwOut: 60 })]), soon); assert.equal(two.length, 1); assert.equal(two[0].kind, 'fault'); assert.equal(two[0].big, 100); assert.equal(two[0].list.length, 2);
  const shut = O.layer(withRows([row({ kind: 'closed or long-term', end: '2099-01-01T00:00:00Z' })]), soon), mark = shut.data.features.find(f => f.properties.is === 'plant').properties;
  assert.equal(mark.cut, 'closed'); assert.match(mark.list, /closed or long-term/); assert.doesNotMatch(mark.list, /2099/);
  // an area that was not read says so, also when a message of it is listed
  const state = (s, d = doc) => { const x = { ...d, coverage: { ...d.coverage, plants: d.coverage.plants.map(z => z.zone === 'PL' ? { ...z, status: s, readAt: s === 'old' ? z.readAt : null } : z) } }; return O.layer(x, soon).data.features.find(f => f.properties.is === 'cover' && f.properties.name === 'Poland').properties; };
  assert.match(state('not read').list, /we don’t know/); assert.doesNotMatch(state('not read').list, /no outages reported/); assert.equal(state('not read').read, 0); assert.match(state('old').list, /older data/);
  assert.match(state('ok', withRows([])).list, /no outages reported/);
  const part = { ...doc, coverage: { ...doc.coverage, plants: doc.coverage.plants.map(z => z.zone === 'NO1' ? { ...z, status: 'not read', readAt: null } : z) } }; assert.equal(O.covered(part, soon).find(c => c.code === 'NO').state, 'part');
  // plants switched off in the file: everything about plants is gone, and a country shows whether its borders were read
  const only = { ...doc, unplaced: [], outages: doc.outages.filter(o => o.what === 'line'), coverage: { ...doc.coverage, plants: doc.coverage.plants.map(z => ({ zone: z.zone, status: 'no source', readAt: null })) } };
  const l = O.layer(only, soon), text = O.html(only, soon) + O.lists(only, soon) + O.fold(only) + words(l) + l.attribution, at = n => l.data.features.find(f => f.properties.name === n).properties;
  assert.equal(text.match(/.{0,30}(plant|units?\b|MW|undefined).{0,20}/i), null, 'nothing about plants'); assert.ok(l.count > 0 && l.count <= lines.length); assert.ok(l.data.features.every(f => f.properties.is === 'cover'));
  assert.equal(at('Germany').read, 1); assert.match(at('Germany').list, /the lines below/); assert.equal(at('Great Britain').state, 'no source'); assert.match(at('Great Britain').list, /we don’t know/);
  assert.match(O.html({ ...only, outages: [] }, soon), /No outages reported for lines between countries, as of/);
  let names = 0; await O.load(async u => { if (u.includes('plants')) names++; return u === O.URL ? { ...only, generatedAt: new Date().toISOString() } : outlines; }); assert.equal(names, 0);
  // nothing was read: "we don't know", for plants and for lines, and no marks to explain; a mix of "not read" and "no source" is the same
  const blind = (list, how) => list.map((z, i) => ({ ...z, status: how(i), readAt: null })), onlyLines = doc.outages.filter(o => o.what === 'line');
  for (const how of [() => 'not read', i => i % 2 ? 'not read' : 'no source']) { const d = { ...only, coverage: { ...doc.coverage, plants: blind(doc.coverage.plants, how) } }, said = O.html(d, soon) + O.lists(d, soon) + words(O.layer(d, soon)).replace(/"Lines, .*?]/g, '');
    assert.match(O.html(d, soon), /Large plants: we don’t know right now/); assert.ok(!/no outages/i.test(said.replace('Borders that are not listed have no outages reported', '')), 'nothing read, nothing claimed'); assert.ok(!/large-fault|large-planned/.test(O.html(d, soon)), 'no marks in the key'); assert.match(O.html(d, soon), /reported out on \d+ borders/); }
  for (const plantZones of [doc.coverage.plants, only.coverage.plants]) { const d = { ...doc, outages: [], unplaced: [], coverage: { ...doc.coverage, plants: plantZones, lines: blind(doc.coverage.lines, () => 'not read') } };
    assert.match(O.html(d, soon), /Lines between countries: we don’t know right now/); assert.ok(!/no outages reported(?! at the plants)/i.test(O.html(d, soon) + O.lists(d, soon))); }
  // details: messages stand under their border or unit, the first ones only
  const pl = JSON.parse(O.layer(doc, soon).data.features.find(f => f.properties.name === 'Poland').properties.list), about = pl.filter(r => /^Lines, /.test(r[0]));
  assert.ok(about.length && about.every(r => Array.isArray(r[1]))); assert.equal(about.flatMap(r => r[1]).length, 5); assert.ok(pl.some(r => r[0] === 'And' && /^\d+ more about lines/.test(r[1])));
  assert.ok(about.some(r => /Sweden/.test(r[0])) && about.some(r => /Germany/.test(r[0])), 'every border before a second message about one');
  // words from the file are text, not code
  assert.doesNotMatch(O.lists(withRows([row({ what: 'line', source: 'entsoe-lines', zone: 'PL>DE-LU', name: '<img src=x>', plantRef: null })]), soon), /<img/);
  console.log('Large outages: one mark for a plant, nothing added up, lines by border, grey where nothing was read, old data gone');
})().catch(e => { console.error(String(e.stack || e).slice(0, 2500)); process.exit(1); });
