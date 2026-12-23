// outages-now.js: when may a page show power cuts, and what may it say? Uses the committed sample of a real run.
const assert = require('node:assert/strict');
const O = require('../outages-now.js'), doc = require('../data/outages-live-v1.json');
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
assert.ok(s.line.startsWith(`${rows.length} power cuts now in the parts of the UK we can read`));
assert.match(s.line, /at least [\d,]+/); assert.match(s.gaps, /^Not known: .*Northern Ireland/);
assert.doesNotMatch(s.gaps, /United States|California/);

// a company that failed takes its power cuts with it, and its area joins the list of what is not known
const one = { ...doc, sources: doc.sources.map(x => x.id === 'npg' ? { ...x, status: 'failed' } : x) }, area = doc.sources.find(x => x.id === 'npg').area;
assert.ok(O.summary(one, soon).gaps.includes(area)); assert.ok(!s.gaps.includes(area));
assert.ok(O.rows(one, soon).every(o => o.company !== 'Northern Powergrid'));
// no power cuts at all may be said only of the parts we can read
assert.equal(O.summary({ ...doc, outages: [] }, soon).line, 'No power cuts reported now in the parts of the UK we can read.');
assert.equal(O.rows({ ...doc, outages: [{ ...doc.outages[0], lon: null, lat: null }] }, soon)[0].at, null);
O.load(async () => { throw new Error('offline'); }).then(d => { assert.equal(d, null); console.log('Power cuts now: old, broken and missing files say "we don\'t know"; missing numbers stay missing'); });
