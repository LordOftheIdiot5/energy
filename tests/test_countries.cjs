/* Rules of countries.html, without a browser: CO2 factors as on the front page, a country's hours, missing stays missing. */
const a = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), C = require('../countries.js'), G = require('../grid-answer.js'), X = require('../overview-insights.js');
const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8')), front = fs.readFileSync(path.join(__dirname, '..', 'overview-v2.js'), 'utf8');
const EF = Object.fromEntries(front.match(/const EF = [{]([^}]*)[}]/)[1].split(',').map(p => p.split(':').map(s => s.trim())).map(([k, v]) => [k, +v])); a.deepEqual(C.EF, EF, 'the same CO2 factors as the front page');
a.equal(C.co2({}), null); a.equal(C.co2({ hydro: 0 }), null, 'nothing made has no CO2 figure'); a.equal(C.co2({ hydro: 100, coal: 100 }), 422); a.equal(C.co2({ solar: -5, wind: 10 }), 11);
a.deepEqual(Object.keys(C.ISO).sort(), Object.keys(G.C).sort(), 'every country has its yearly figures’ code');
const H = 3600e3, T = Date.parse('2026-12-27T12:00:00Z'); a.equal(C.priceAt({ A: [] }, T), null); a.deepEqual(C.priceAt({ A: [{ t: T, eur: 10 }], B: [{ t: T, eur: 30 }], C: [] }, T + 5), { mean: 20, lo: 10, hi: 30, n: 2, of: 3 });
const empty = C.day('NO', null, null, T + 1); a.equal(empty.length, 24); a.equal(empty[23].t, T); a.ok(empty.every(r => r.price === null && r.use === null && r.ren === null && r.co2 === null));
const en = read('energy.json'), eg = read('europe-grid-v1.json'), now = Date.parse(en.generated) + 60000, A = C.all(en, eg, read('gb-fuel-mix-v1.json'), now), D = C.day('NO', en, X.hourRows(eg).NO, now);
a.equal(A.GB.price, null, 'the British index is not a price set the day before'); a.ok(D.some(r => r.price != null) && D.every((r, i) => !i || r.t - D[i - 1].t === H));
Object.entries(C.all(null, null, null, now)).forEach(([k, r]) => a.ok(r.price === null && r.ren === null && r.use === null && r.co2 === null, k + ': no file, no figures')); Object.values(C.all(en, eg, null, now + 400 * H)).forEach(r => a.ok(r.ren === null && r.use === null, 'old is not now'));
const P = C.plants({ plants: [[0, 0, 5, 1, 'a', 'NO'], [0, 0, 7, 2, 'b', 'NO'], [0, 0, 9, 2, 'c', 'SE']] }, 'NO'); a.deepEqual([P.n, P.mw, P.kinds, P.top[0][4]], [2, 12, [[2, 7], [1, 5]], 'b']);
const Y = C.years(read('ember-renewables-v1.json'), 'NO'); a.ok(Y.length > 5 && Y.every((r, i) => !i || r.y > Y[i - 1].y)); a.deepEqual(C.years(null, 'NO'), []);
console.log('Countries: CO2, prices, hours, plants and years are right; missing stays missing');
