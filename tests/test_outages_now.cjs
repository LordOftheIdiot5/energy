// outages-now.js: when may a page show power cuts, and what may it say? Uses the committed sample of a real run.
const assert = require('node:assert/strict');
const O = require('../outages-now.js'), doc = require('../data/outages-live-v1.json'), areas = require('../data/world-map/uk-grid-areas-v1.json'), norge = require('../data/world-map/no-live-outage-areas-v1.json'), suomi = require('../data/world-map/fi-live-outage-area-v1.json');
const made = Date.parse(doc.generatedAt), soon = made + 5 * 60e3, minute = 60e3;

assert.ok(O.usable(doc, soon));
assert.ok(O.usable(doc, Date.parse(doc.goodUntil) - 1));
assert.ok(!O.usable(doc, Date.parse(doc.goodUntil)), 'runs out at goodUntil');
assert.ok(!O.usable(doc, made - 11 * minute), 'a clock that is behind');
for (const bad of [null, {}, [], 'x', { ...doc, schemaVersion: 2 }, { ...doc, goodUntil: null }, { ...doc, goodUntil: 'soon' }, { ...doc, outages: null }, { ...doc, sources: doc.sources.map(s => ({ ...s, status: 'failed' })) }]) {
  assert.ok(!O.usable(bad, soon)); assert.deepEqual(O.rows(bad, soon), []);
  const s = O.summary(bad, soon); assert.equal(s.known, false); assert.match(s.line, /don’t know/); assert.doesNotMatch(s.line, /No power cuts/);
}
assert.deepEqual(O.rows(doc, made + 24 * 60 * minute), [], 'nothing old is drawn');

const rows = O.rows(doc, soon);
assert.equal(rows.length, doc.outages.length);
assert.ok(rows.every(o => o.customers === null || o.customers > 0), 'a missing number is never zero');
const s = O.summary(doc, soon);
assert.ok(s.line.startsWith(`${rows.length} power cuts in the UK areas we can read`));
assert.match(s.line, /at least [\d,]+ customers, as of \d\d:\d\d UTC\.$/); assert.match(s.gaps, /^No live source here: .*Northern Ireland.*everywhere outside the UK and Norway\.$/);
assert.doesNotMatch(s.gaps, /United States|California/);

// a company that failed takes its power cuts with it, and its area joins the list of what is not known
const one = { ...doc, sources: doc.sources.map(x => x.id === 'npg' ? { ...x, status: 'failed' } : x) }, area = doc.sources.find(x => x.id === 'npg').area;
assert.ok(O.summary(one, soon).gaps.startsWith('Not known right now: ' + area)); assert.ok(!s.gaps.includes(area));
assert.ok(O.rows(one, soon).every(o => o.company !== 'Northern Powergrid'));
// no power cuts at all may be said only of the parts we can read
assert.equal(O.summary({ ...doc, outages: [] }, soon).line, `No power cuts reported in the UK areas we can read, as of ${doc.generatedAt.slice(11, 16)} UTC.`);
assert.equal(O.rows({ ...doc, outages: [{ ...doc.outages[0], lon: null, lat: null }] }, soon)[0].at, null);

// every company in the live file has an area on the map; nobody else's area may look covered
assert.deepEqual([...new Set(areas.features.map(f => f.properties.source).filter(Boolean))].sort(), doc.sources.filter(x => x.country === 'GB').map(x => x.id).sort());
const states = (d, now) => { const o = {}; O.covered(d, now).forEach(a => { (o[a.state] = o[a.state] || new Set()).add(a.company); }); return o; };
// Norway: the companies we read, by municipality, the rest without a source
const cut = { kind: 'fault', municipality: 'Orkland', customers: 20, few: false, start: '2026-12-27T12:00:00Z', expectedEnd: '2026-12-27T14:30:00Z', cause: null };
const no = (o, at) => ({ ...doc, norway: { id: 'tensio', name: 'Tensio', credit: 'Source: Tensio', status: 'ok', readAt: at || doc.generatedAt, now: [], planned: [], ...o } });
const plan = { ...cut, kind: 'planned', customers: null, start: '2027-01-08T06:30:00Z', expectedEnd: '2027-01-08T10:30:00Z', cause: 'repair' };
assert.match(O.norwayWords(no({}), soon).line, /no power cuts reported in the area of Tensio, read /);
let w = O.norwayWords(no({ now: [cut, { ...cut, customers: null, few: true, municipality: null }], planned: [plan] }), soon);
assert.match(w.line, /2 power cuts, at least 20 customers in the area of Tensio, read/); assert.equal(w.silent, 'Not known right now: Elvia; Arva; and Linja. '); assert.match(w.now[0], /^Orkland: fault, .*20 customers\. Cause not given\. Tensio\./); assert.match(w.now[1], /^Municipality not given.*Fewer than 5 customers/); assert.match(w.planned[0], /^Rennebu|Orkland: planned work, 08 Jan, 06:30 UTC to 08 Jan, 10:30 UTC\. Number of customers not given\. Cause: repair/);
for (const bad of [doc, no({ status: 'failed', readAt: null }), no({}, new Date(soon - 121 * 60e3).toISOString())]) { const t = O.norwayWords(bad, soon); assert.equal(t.known, false); assert.match(t.line, /we don’t know right now/); assert.doesNotMatch(O.html(bad, soon).split('cut-no')[1], /no power cuts reported/i); }
assert.match(O.html(no({ planned: [plan] }), soon), /Sources: .*>Tensio<\/a>, .*>Elvia<\/a>, .*>Arva<\/a> and .*>Linja<\/a>\. We found no licence text/); assert.match(O.html(no({}), soon), /The rest of Norway: no source yet/);
// more companies in Norway: added together; one that failed is named as not known and takes its cuts with it
const party = (id, name, o) => ({ id, name, credit: 'Source: ' + name, status: 'ok', readAt: doc.generatedAt, now: [], planned: [], ...o });
const four = o => ({ ...no({ planned: [plan] }), norwayMore: [party('elvia', 'Elvia', { now: [{ ...cut, municipality: 'Ringsaker', customers: 168 }], ...o }), party('arva', 'Arva'), party('linja', 'Linja', { now: [cut] })] });
w = O.norwayWords(four(), soon); assert.match(w.line, /^Norway: 2 power cuts, 188 customers in the areas of Tensio, Elvia, Arva and Linja, read /); assert.match(w.now[0], /^Ringsaker: .* Elvia\.$/); assert.equal(w.silent, ''); assert.equal(w.planned.length, 1);
w = O.norwayWords(four({ status: 'failed', readAt: null, now: [] }), soon); assert.match(w.line, /1 power cut, 20 customers in the areas of Tensio, Arva and Linja/); assert.equal(w.silent, 'Not known right now: Elvia. ');
// Finland: by municipality; fewer than five is never a number, and companies that did not answer are named
const fin = (o, at) => ({ ...doc, finland: { id: 'finland', credit: 'Source: Energiateollisuus, Sähkökatkokartta', status: 'ok', readAt: at || doc.generatedAt, asOf: doc.generatedAt, areas: [], notAnswering: ['Small Oy'], ...o } });
w = O.finlandWords(fin({ areas: [{ municipality: 'Espoo', customers: 1200, few: false, kind: 'both' }, { municipality: 'Lohja', customers: null, few: true, kind: 'fault' }] }), soon);
assert.match(w.line, /^Finland: power cuts in 2 municipalities, at least 1,200 customers, as of /); assert.deepEqual(w.first, ['Espoo: 1,200 customers, faults and planned work.', 'Lohja: fewer than 5 customers, fault.']); assert.match(w.silent, /did not answer: Small Oy/);
assert.match(O.finlandWords(fin({}), soon).line, /no power cuts reported/); assert.match(O.credit(fin({})), /Finland: Source: Energiateollisuus/);
assert.equal(O.finlandWords(doc, soon).line, 'Finland: we don’t know. No live source yet.'); assert.match(O.html(doc, soon).split('cut-fi')[1], /No live source yet[^]*sahkokatkokartta\.fi/); assert.match(O.summary(fin({}), soon).gaps, /the UK, Norway and Finland/);
for (const bad of [fin({ status: 'failed', readAt: null }), fin({}, new Date(soon - 121 * 60e3).toISOString())]) { assert.equal(O.finlandWords(bad, soon).known, false); assert.match(O.html(bad, soon).split('cut-fi')[1], /Finland: we don’t know right now/); }
// Portugal: planned cuts only, and never a word about the cuts happening now
const ptCut = (municipality, h) => ({ municipality, start: new Date(+soon + h * 36e5).toISOString(), expectedEnd: new Date(+soon + (h + 2) * 36e5).toISOString() });
const pt = o => ({ ...doc, portugal: { id: 'e-redes', credit: 'E-REDES, CC BY 4.0', status: 'ok', readAt: doc.generatedAt, asOf: '2026-12-29', planned: [], ...o } });
w = O.portugalWords(pt({ planned: [ptCut('Gone', -3), ptCut('Mafra', -1), ...[1, 2, 3, 4, 5].map(h => ptCut('Braga', h))] }), soon);
assert.match(w.line, /: 6 planned power cuts in 2 municipalities\.$/); assert.match(w.first[0], /^Mafra: .*planned to be off now/); assert.deepEqual([w.first.length, w.later.length], [5, 1]);
assert.equal(O.portugalWords(pt({ planned: [{ municipality: 'Lisboa', start: '2027-07-03T05:00:00Z', expectedEnd: '2027-07-03T11:00:00Z' }] }), soon).first[0], 'Lisboa: 03 Jul, 06:00 to 03 Jul, 12:00', 'summer time');
for (const bad of [doc, pt({ status: 'failed', readAt: null }), pt({ readAt: new Date(soon - 121 * 60e3).toISOString() })]) { assert.equal(O.portugalWords(bad, soon).known, false); assert.match(O.html(bad, soon).split('cut-pt')[1], /we don’t know right now which power cuts are planned/); }
assert.match(O.html(pt({}), soon), /no planned power cuts listed.*happening now: no source yet.*E-REDES Open Data Portal.*CC BY 4\.0/); assert.match(O.credit(pt({})), /Portugal: E-REDES/);
(async () => {
  assert.equal(await O.load(async () => { throw new Error('offline'); }), null);
  await O.load(async u => u === O.URL ? null : u.includes('uk-grid') ? areas : u.includes('fi-live') ? suomi : norge);
  assert.equal(O.covered(doc, soon).length, areas.features.length + 6);
  assert.equal(states(doc, soon).live.size, 4); assert.equal(states(doc, soon).none.size, 4); assert.deepEqual([...states(doc, soon).unknown], ['Tensio', 'Elvia', 'Arva', 'Linja', 'Finland’s grid companies'], 'a file from before Norway');
  { const t = O.covered(no({ planned: [plan] }), soon).filter(a => /Tensio|Norway/.test(a.company)); assert.deepEqual(t.map(a => a.state), ['live', 'none']); assert.match(JSON.stringify(O.details({ ...t[0], is: 'cover' })), /none reported.*planned work.*by municipality only.*Source: Tensio/); assert.match(JSON.stringify(O.details({ ...t[1], is: 'cover' })), /No source yet/); }
  { const t = O.covered({ ...four(), finland: fin({}).finland }, soon).slice(-6); assert.deepEqual(t.map(a => a.state), ['live', 'live', 'live', 'live', 'none', 'live']);
    assert.match(JSON.stringify(O.details({ ...t[1], is: 'cover' })), /1 reported by this company.*Ringsaker.*Source: Elvia/); assert.match(JSON.stringify(O.details({ ...t[5], is: 'cover' })), /none reported.*Small Oy.*Sähkökatkokartta/); }
  assert.deepEqual([...states(one, soon).unknown], ['Northern Powergrid', 'Tensio', 'Elvia', 'Arva', 'Linja', 'Finland’s grid companies']);
  for (const [d, now] of [[null, soon], [doc, made + 24 * 60 * minute]]) {
    assert.ok(!states(d, now).live, 'no area looks covered without fresh data'); const L = O.layer(d, now);
    assert.equal(L.count, 0); assert.ok(L.data.features.every(f => f.properties.is === 'cover' && f.properties.state !== 'live')); assert.match(O.html(d, now), /don’t know right now/);
  }
  const said = (p) => Object.fromEntries(O.details(p));
  for (const state of ['none', 'unknown']) assert.doesNotMatch(said({ is: 'cover', state })['Power outages'], /none reported|No power cuts/i);
  assert.match(said({ is: 'cover', state: 'live', cuts: 0 })['Power outages'], /none reported by this company/);
  // the map's features: a rough area round each point, the credit of the company, and never a zero for a missing number
  const L = O.layer(doc, soon), at = rows.filter(o => o.at).length;
  assert.equal(L.data.features.filter(f => f.properties.is === 'round').length, at); assert.equal(L.data.features.filter(f => f.properties.is === 'cut').length, at);
  assert.equal(said({ customers: null })['Customers without power'], 'not counted yet');
  assert.ok(!/[<>]/.test(O.html({ ...doc, notRead: [{ country: 'GB', area: '<img src=x>' }] }, soon).split('No live source here')[1].split('<span class="cut-no"')[0]), 'words from the file are escaped');
  console.log('Power cuts now: old, broken and missing files say "we don\'t know"; missing numbers stay missing; covered areas are true');
})().catch(e => { console.error(e); process.exit(1); });
