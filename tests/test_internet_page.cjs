// internet.js: what the page says and draws, worked out from the figures alone. Small made-up files for the rules, the real files for what the visitor sees.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), I = require('../internet.js');
const root = path.join(__dirname, '..'), text = f => fs.readFileSync(path.join(root, f), 'utf8'), read = f => JSON.parse(text(f)), near = (a, b, t) => assert.ok(Math.abs(a - b) < t, `${a} is not ${b}`);
const two = (total, rural) => ({ total, rural }), none = two([null, null], [null, null]);
const D = { years: [2024, 2025], rows: [
  { code: 'EU', name: 'European Union', figures: { fibre: two([60, 70], [40, 50]), '5g': two([80, 90], [60, 65]) } },
  { code: 'NL', name: 'Netherlands', figures: { fibre: two([50, 80.4], [20, 60]), '5g': none } },
  { code: 'DK', name: 'Denmark', figures: { fibre: two([90, 90], [91, 92.5]), '5g': two([null, 100], [null, null]) } },
  { code: 'AA', name: 'Aland', figures: { fibre: two([30, null], [10, 0]), '5g': two([null, 0], [null, 0]) } } ] };
const H = (k, name, t, a) => I.headline(D, k, name, t, a);
// the headline: the figure, the other figures, the year; a missing figure is said and never zero, and zero is a figure
assert.deepEqual(H('EU', 'EU', 'fibre', 'total'), ['Fibre reaches 70% of homes in the EU', 'In rural areas it is 50%. 5G reaches 90% of homes. Figures for 2025.']);
assert.deepEqual(H('NL', 'Netherlands', 'fibre', 'total'), ['Fibre reaches 80.4% of homes in the Netherlands', 'In rural areas it is 60%. Figures for 2025.']);
assert.deepEqual(H('NL', 'Netherlands', 'fibre', 'rural'), ['Fibre reaches 60% of rural homes in the Netherlands', 'In the whole country it is 80.4%. Figures for 2025.']);
assert.equal(H('EU', 'EU', '5g', 'rural')[1], 'In the whole area it is 90%. Fibre reaches 70% of homes. Figures for 2025.');
assert.deepEqual(H('NL', 'Netherlands', '5g', 'total'), ['Eurostat gives no 5G figure for the Netherlands', 'Fibre reaches 80.4% of homes. Figures for 2025.']);
assert.equal(H('DK', 'Denmark', '5g', 'rural')[0], 'Eurostat gives no rural 5G figure for Denmark');
assert.deepEqual(H('XX', 'Ukraine', 'fibre', 'total'), ['Eurostat gives no fibre figure for Ukraine', 'The file ends in 2025.']);
assert.equal(H('AA', 'Aland', '5g', 'total')[0], '5G reaches 0% of homes in Aland');
assert.equal(I.figure(D, 'AA', 'fibre', 'total'), null, 'an older figure is not shown as the newest'); assert.equal(I.figure(D, 'AA', 'fibre', 'rural'), 0);
// change over the years, from the first to the last figure there is
assert.equal(I.change(D, 'NL', 'Netherlands', 'fibre'), 'The Netherlands went from 50% in 2024 to 80.4% in 2025.');
assert.equal(I.change(D, 'DK', 'Denmark', 'fibre'), 'Denmark had 90% in both 2024 and 2025.'); assert.equal(I.change(D, 'DK', 'Denmark', '5g'), 'Denmark has one figure: 100% in 2025.');
assert.equal(I.change(D, 'NL', 'Netherlands', '5g'), 'Eurostat gives no 5G figures for the Netherlands.');
// town and country: largest first, rural ahead stays below zero, a missing figure is listed by name and gets no gap, the EU is not a country
{ const G = I.gaps(D, 'fibre'); assert.deepEqual(G.rows.map(r => [r.code, r.gap]), [['NL', 20.4], ['DK', -2.5]]); assert.deepEqual(G.without, ['Aland']); assert.deepEqual(I.gaps(D, '5g').without, ['Netherlands', 'Denmark']); }
assert.deepEqual(I.place(D, 'DK', 'fibre'), { place: 1, of: 2 }); assert.deepEqual(I.place(D, 'NL', 'fibre'), { place: 2, of: 2 }); assert.equal(I.place(D, 'EU', 'fibre'), null); assert.equal(I.place(D, 'AA', 'fibre'), null);
assert.deepEqual(I.sorted(D, 'fibre', '').map(r => r.code), ['DK', 'NL', 'EU', 'AA'], 'no figure stands last'); assert.deepEqual(I.sorted(D, 'name', ' LAND').map(r => r.code), ['AA', 'NL']);
assert.equal(I.guess('Europe/Oslo'), 'NO'); assert.equal(I.guess('Atlantic/Reykjavik'), 'IS'); assert.equal(I.guess('Asia/Nicosia'), 'CY'); assert.equal(I.guess('America/New_York'), ''); assert.equal(I.guess(undefined), '');
// masts: half-degree squares join to whole ones, also west and south of zero; a square without masts is left out; the density is for the whole square
near(I.area(0, 1), 12364, 5); near(I.area(-61, 1), I.area(60, 1), .001);
{ const Q = I.squares({ rows: [[-1, -1, 2], [-.5, -.5, 3], [0, 0, 0], [10, 60, 1], [10.5, 60.5, 4]] }, 1); assert.deepEqual(Q.map(q => q.slice(0, 3)), [[-1, -1, 5], [10, 60, 5]]); near(Q[1][3], 5 / I.area(60, 1) * 1000, .001); }
assert.deepEqual([0, .99, 1, 2.9, 3, 10, 39.9, 40, 900].map(I.step), [0, 0, 1, 1, 2, 3, 3, 4, 4]);
{ const doc = { rows: [[10, 60, 1, 0, 0, .3], [100, 10, 9, 0, 0, 3]] }, m = I.mastMarks(doc, true); assert.equal(m.length, 1, 'only squares near Europe on the flat map'); assert.equal(m[0].kind, 'area'); assert.deepEqual(m[0].path, [[10, 60], [10.5, 60], [10.5, 60.5], [10, 60.5]]); assert.match(m[0].html, /Under 1 mast per 1,000 km²<\/b>1 mapped/); assert.equal(I.mastMarks(doc, false).length, 2); }
// cables: a name from volunteers is text and not html; a line without a name says so
{ const doc = { rows: [{ name: '<b>x', from: 1997, disused: true, km: 1234, line: [[1, 50], [2, 51]] }, { name: null, from: null, disused: false, km: 5, line: [[150, 0], [151, 0]] }] }, all = I.cableMarks(doc, false);
  assert.equal(all.length, 2); assert.match(all[0].html, /^<b>&#60;b&#62;x<\/b>1,234 km mapped, first year 1997, no longer in use$/); assert.match(all[1].html, /without a name on the map<\/b>5 km mapped$/); assert.notEqual(all[0].colour, all[1].colour); assert.equal(I.cableMarks(doc, true).length, 1); assert.equal(I.cableRows(doc, '').length, 1); assert.equal(I.cableRows(doc, 'zz').length, 0); }

// Norway, place by place: the right field, two places with one name, sorting with a missing figure last, and nearly all is not all
{ const N = { fields: { fibre: '', gigabit: '', home5g: '', home5g100: '', land5g: '', land: '' }, norway: { name: 'Norway', all: [90, 95, 99.98, 70, 60, 65], rural: [80, 81, 98, 20, null, null] },
    counties: [{ name: 'Nord', all: [85, 90, 100, 40, 30, 35], rural: [70, 71, 97, 10, null, null] }, { name: 'Sør', all: [97.5, 98, 99.5, 80, null, 95], rural: [90, 91, 99, 30, null, null] }], municipalities: [['Bø', 'Nord', 0, 1, 2, 3, 4, 5], ['Bø', 'Sør', 50, 51, 52, 53, 54, 55], ['Ås', 'Sør', null, 61, 62, 63, 64, 65]] };
  assert.equal(I.norwaySays(N, 'fibre'), 'Fibre reaches 90% of homes in Norway. By county it goes from 85% in Nord to 97.5% in Sør.'); assert.equal(I.norwaySays(N, 'land5g'), '5G covers 60% of the land area in Norway.', 'one county has no figure, so there is no range');
  assert.match(I.norwaySays(N, 'home5g'), /^5G reaches over 99\.9% of homes/); assert.deepEqual([null, 0, .01, 99.94, 99.95, 100].map(I.share), ['No figure', '0%', 'under 0.1%', '99.9%', 'over 99.9%', '100%']);
  const P = I.places(N); assert.deepEqual(P.map(p => p.key), ['Norway', 'Nord', 'Sør', 'Bø,Nord', 'Bø,Sør', 'Ås,Sør']); assert.equal(I.value(N, P[0], 'home5g100', 'rural'), 20); assert.equal(I.value(N, P[0], 'land', 'rural'), null); assert.equal(I.value(N, P[3], 'fibre'), 0); assert.equal(I.value(N, P[5], 'fibre'), null); assert.equal(I.value(N, P[3], 'fibre', 'rural'), null);
  assert.deepEqual(I.towns(N, 'fibre', '').map(p => p.key), ['Bø,Sør', 'Bø,Nord', 'Ås,Sør']); assert.deepEqual(I.towns(N, 'name', 'sør').map(p => p.key), ['Bø,Sør', 'Ås,Sør']); assert.deepEqual(I.counties(N, 'fibre').map(p => p.name), ['Sør', 'Nord']); }

// the real files
const cover = read('data/internet/broadband-coverage-v1.json'), cables = read('data/internet/sea-cables-v1.json'), masts = read('data/internet/mast-density-v1.json');
for (const r of cover.rows) for (const t of ['fibre', '5g']) for (const a of ['total', 'rural']) { const [title, more] = I.headline(cover, r.code, r.name, t, a); assert.doesNotMatch(title + more, /NaN|undefined|null/); assert.equal(/no .*figure/.test(title), I.figure(cover, r.code, t, a) == null); }
const norway = read('data/internet/norway-coverage-v1.json'); assert.deepEqual(Object.keys(I.NORWAY).sort(), Object.keys(norway.fields).sort()); assert.equal(I.places(norway).length, 1 + 15 + 357); for (const f in I.NORWAY) { assert.equal(I.counties(norway, f).length, 15); assert.doesNotMatch(I.norwaySays(norway, f), /NaN|undefined|null|No figure/); }
assert.equal(I.gaps(cover, 'fibre').rows.length + I.gaps(cover, 'fibre').without.length, cover.rows.length - 1);
assert.equal(I.cableMarks(cables, false).length, cables.lines); assert.ok(I.cableMarks(cables, true).length > 100); assert.equal(I.squares(masts, 1).reduce((a, q) => a + q[2], 0), masts.totals.towers, 'no mast is lost when squares are joined');
for (const q of masts.rows.filter((r, i) => i % 97 === 0 && r[2])) near(q[2] / I.area(q[1], .5) * 1000, q[5], Math.max(.02, q[5] * .01));      // the same density as the file has
// the page: outages are said in words, without a figure; every file it reads is on the public site; the shares are of homes that can get it
const page = text('internet.html'), out = page.slice(page.indexOf('<h2 id="imOutTitle"'), page.indexOf('aria-labelledby="imCompareTitle"')).replace(/<[^>]*>/g, ' ');
assert.match(out, /We have no source for internet outages that we may use\./); assert.doesNotMatch(out, /\d/); assert.doesNotMatch(page + text('internet.js'), /ioda|peeringdb/i);
const build = text('scripts/build_public_site.py'), list = n => new RegExp(n + '="([^"]*)"').exec(build)[1].split(' ');
const files = [...page.matchAll(/(?:src|href)="([\w./-]+\.(?:js|css))\?/g)].map(m => m[1]), data = [...text('internet.js').matchAll(/'data\/([\w./-]+\.json)'/g)].map(m => m[1]); assert.ok(files.length > 7); assert.equal(data.length, 4);
for (const f of ['internet.html', ...files]) assert.ok(list('SITE').includes(f), f + ' is on the public site');
for (const f of [...data, 'living-map-v1.json', 'living-map-world-v1.json']) assert.ok(list('DATA').includes(f), f + ' is on the public site');
assert.match(page, /share of homes that can get the service/); assert.match(page, /ODbL/);
assert.match(page, /Nkom, the Norwegian Communications Authority/); assert.match(page, /We found no licence text with the files/); assert.match(text('internet.js'), /Source: <a href="\$\{esc\(D\.source\)\}">Nkom<\/a>/); assert.equal(norway.licence, null);
console.log('PASS the page Internet and mobile: words, gaps, squares and cables');
