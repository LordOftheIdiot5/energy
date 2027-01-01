// Attacks and security: the two files and the sentences made from them. node tests/test_security_page.cjs
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8'), P = require('../security.js');
const D = JSON.parse(read('data/infrastructure-attacks-v1.json')), W = JSON.parse(read('data/security-warnings-v1.json')), page = read('security.html');

// the events: each has a date, a source we have credited, a status the source can carry, and a country or a reason why there is none
const ids = new Set();
for (const e of D.events) {
  assert.ok(!ids.has(e.id), e.id); ids.add(e.id); assert.match(e.when, /^\d{4}-(0[1-9]|1[0-2])$/); if (e.until) assert.ok(e.until > e.when, e.id);
  assert.ok(['cyber', 'physical'].includes(e.kind) && ['disrupted', 'none', 'unknown'].includes(e.effect) && P.STATUS[e.status], e.id); assert.ok(D.sources[e.source], e.id);
  assert.ok(e.where.length ? e.where.every(k => /^[A-Z]{2}$/.test(k)) : e.place, e.id + ' has a country, or says why not'); assert.match(e.url, /^https:\/\//);
  assert.equal(e.status === 'documented', e.source === 'mitre', e.id + ': the Leiden file calls itself speculative, so its events are never called documented');
  if (e.status === 'open') assert.ok(e.later && /^https:\/\//.test(e.later.url), e.id + ' says what is not settled, with a source');
  // blame is the source's; coordinates and names of sites are never given
  assert.ok(!/\b(Russia|China|Iran|Sandworm)/.test(e.what), e.id + ' puts no blame in our words'); assert.ok(!('lat' in e) && !('lon' in e) && !('at' in e), e.id);
}
assert.deepEqual([...D.events].sort((a, b) => b.when.localeCompare(a.when)).map(e => e.when), D.events.map(e => e.when), 'newest first'); assert.ok(D.leftOut.length > 3 && D.leftOut.every(r => r.length === 3 && /^https:/.test(r[2])));
for (const s of Object.values(D.sources)) assert.ok(s.licence && /^https:/.test(s.licenceUrl));
assert.ok(page.includes('This work is reproduced and distributed with the permission of The MITRE Corporation') && page.includes('CC BY 4.0') && page.includes('speculative'), 'credits and the author\'s own warning stand on the page');

// counting: none is null (grey), never zero
assert.equal(P.count(D, 'all', 'ZZ'), null); assert.equal(P.count(D, 'all', 'UA'), D.events.filter(e => e.where.includes('UA')).length); assert.equal(P.count(D, 'physical', 'UA'), null);
const [t0, l0] = P.headline(D, 'all', 'ES', 'Spain'); assert.equal(t0, 'Spain: none in our sources'); assert.match(l0, /does not mean/);
const [t1, l1] = P.headline(D, 'all', '', ''); assert.equal(t1, `${D.events.length} events against energy, cables and water`); assert.match(l1, /not that a country is safe/);
assert.equal(P.headline(D, 'cyber', 'UA', 'Ukraine')[0], 'Ukraine: 4 cyberattacks'); assert.equal(P.headline(D, 'all', 'US', 'United States')[0], 'United States: 1 event');
assert.match(P.headline(D, 'all', 'US', 'United States')[1], /In 2026\./); assert.equal(P.when({ when: '2022-06', until: '2022-10' }), 'June to October 2022'); assert.equal(P.when({ when: '2015-12', until: '2016-01' }), 'December 2015 to January 2016'); assert.equal(P.day('2026-12-17'), '17 December 2026');
for (const k of ['all', 'cyber', 'physical']) for (const c of ['', 'FI', 'DE', 'PL', 'ES']) assert.ok(!/undefined|NaN|null|Infinity/.test(P.headline(D, k, c, c).join(' ')), k + c);

// the warnings: one row each, inside the time the file says, with a link to CISA
const start = new Date(Date.parse(W.generated) - W.days * 864e5).toISOString().slice(0, 10), seen = new Set();
for (const r of W.rows) { assert.ok(!seen.has(r.id)); seen.add(r.id); assert.ok(r.date >= start && r.date <= W.generated.slice(0, 10), r.id); assert.ok(r.score === null || r.score > 0 && r.score <= 10, r.id); assert.ok(r.url.startsWith('https://www.cisa.gov/news-events/ics-') && r.url.endsWith(r.id.toLowerCase())); assert.ok(Array.isArray(r.used) && r.used.every(c => /^CVE-\d{4}-\d{4,}$/.test(c))); }
assert.ok(W.rows.length > 50); const made = (n, used) => ({ generated: '2026-12-31T00:00:00Z', days: 365, rows: Array.from({ length: n }, (_, i) => ({ date: '2026-12-30', product: 'Pump ' + i, id: 'X' + i, score: 9, used: i < used ? ['CVE-2026-1'] : [] })) });
assert.match(P.warningsSay(made(3, 1)), /3 warnings in a year .*3 of them in the last 30 days.*1 warning is about/); assert.match(P.warningsSay(made(3, 0)), /None is about/);
assert.equal(P.search(made(3, 1), 'pump 2', 'all').length, 1); assert.equal(P.search(made(3, 1), '', 'used').length, 1); assert.equal(P.level(null), 'No score'); assert.equal(P.level(9), 'Critical'); assert.equal(P.level(8.9), 'High');
assert.equal(P.stale(made(1, 0), Date.parse('2027-01-10T00:00:00Z')), true); assert.equal(P.stale(made(1, 0), Date.parse('2027-01-02T00:00:00Z')), false);
// the daily file: taken when it is newer and whole, never when it is older, empty or something else
const newer = { ...W, generated: new Date(Date.parse(W.generated) + 864e5).toISOString() };
assert.equal(P.better(newer, W), true); assert.equal(P.better(W, W), false); assert.equal(P.better(newer, null), true); assert.equal(P.better({ ...newer, rows: [] }, W), false); assert.equal(P.better(null, W), false);
assert.equal(P.better({ ...newer, rows: newer.rows.map((r, i) => i ? r : { ...r, url: 'javascript:alert(1)' }) }, W), false);
console.log(`PASS attacks and security: ${D.events.length} events, ${W.rows.length} warnings`);
