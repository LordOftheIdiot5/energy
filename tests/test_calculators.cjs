// The sums of the Calculators page are those the front page has had, and a day with too few prices has no average
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), C = require('../calculators.js'), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is ${b}`), read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
near(C.home(1000, 1.5, 49), 1549); near(C.car(1000, 18, 90), 200);
{ const s = C.solar(8, 850, 60, 1.5, .5); near(s.made, 6800); near(s.used, 4080); near(s.benefit, 4080 * 1.5 + 2720 * .5); } { const h = C.heat(15000, 3, 1.5); near(h.kwh, 5000); near(h.saved, 15000); }
near(C.battery(10, 90, .5, 1.5, 250), 10 * (1.5 - .5 / .9) * 250); assert.ok(C.battery(10, 50, 1, 1.5, 250) < 0, 'the loss can be more than the gain');
near(C.years(30000, 15000), 2); assert.equal(C.years(30000, 0), null); assert.equal(C.years(30000, -5), null); assert.equal(C.years(0, 100), 0); assert.deepEqual(C.path(100, 40, 3), [-100, -60, -20, 20]);
// the same answers as the functions on the front page, for as long as they are there
{ const old = read('portal.js') + read('energy-map.js'), take = n => { const a = old.indexOf('function ' + n + '('); assert.ok(a >= 0, n); let i = old.indexOf('{', old.indexOf(')', a)), d = 0; const from = i; do { d += old[i] === '{' ? 1 : old[i] === '}' ? -1 : 0; i++; } while (d); return new Function('return function' + old.slice(old.indexOf('(', a), from) + old.slice(from, i))(); };
  near(take('calc')(730, .87, 39), C.home(730, .87, 39)); near(take('evEnergy')(1234, 21, 88), C.car(1234, 21, 88)); near(take('battery')(7, 85, .3, 2.1, 300), C.battery(7, 85, .3, 2.1, 300)); near(take('heating')(12000, 3.4, 1.1).savings, C.heat(12000, 3.4, 1.1).saved);
  const s = take('solar')(6, 900, 40, 1.2, .4), t = C.solar(6, 900, 40, 1.2, .4); near(s.gen, t.made); near(s.benefit, t.benefit); }
// today's average: whole day, day with too few hours, another day, and kroner only when every hour has them
const H = 3600e3, T = Date.parse('2026-12-27T00:00:00+01:00'), day = (n, f) => Array.from({ length: n }, (_, i) => ({ t: T + i * H, eur: i * 10, local: i * .1, cur: 'NOK', src: 'A', url: 'https://a', ...(f ? f(i) : {}) }));
let d = C.today(day(24), 'Europe/Oslo', T + 5 * H); near(d.eur, .115); near(d.local, 1.15); assert.equal(d.cur, 'NOK'); assert.equal(d.n, 24); assert.equal(C.today(day(19), 'Europe/Oslo', T), null); assert.equal(C.today(day(24), 'Europe/Oslo', T + 25 * H), null, 'yesterday’s prices are not today’s');
d = C.today(day(24, i => (i === 7 ? { local: null } : {})), 'Europe/Oslo', T); assert.equal(d.cur, null); assert.equal(d.local, null); near(d.eur, .115);
const c = C.country({ NO1: { eur: .06 }, NO4: { eur: 0 }, 'DE-LU': { eur: .09 } }, 'NO'); near(c.eur, .03); assert.deepEqual([c.n, c.of], [2, 5]); near(C.country({ 'DE-LU': { eur: .09 } }, 'LU').eur, .09); assert.equal(C.country({}, 'SE'), null);
// every field of today's page is here, with the same limits
const now = read('index.html'), page = read('calculators.html'), tag = (s, id) => (new RegExp(`<input id="${id}"[^>]*>`).exec(s) || [''])[0], at = (t, k) => (new RegExp(`${k}="([^"]*)"`).exec(t) || [])[1];
for (const id of ['usageIn', 'rateIn', 'fixedIn', 'distanceIn', 'efficiencyIn', 'lossIn', 'solarKwp', 'solarYield', 'solarSelf', 'solarExport', 'solarCost', 'heatDemand', 'heatScop', 'heatCost', 'batteryKwh', 'batteryEff', 'batteryLow', 'batteryHigh', 'batteryCycles', 'batteryCost'])
  for (const k of ['value', 'min', 'max']) { assert.ok(tag(page, id), id); assert.equal(at(tag(page, id), k), at(tag(now, id), k), `${id} ${k}`); }
for (const x of ['NOK', 'EUR', 'SEK', 'DKK', 'GBP', 'USD']) assert.ok(page.includes(`<option>${x}</option>`)); console.log('PASS sums of the Calculators page');
