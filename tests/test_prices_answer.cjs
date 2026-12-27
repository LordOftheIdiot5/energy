// The figures behind the Prices page (prices-answer.js), without a browser.
const assert = require('node:assert/strict');
const P = require('../prices-answer.js');
const HOUR = 3600e3, iso = t => new Date(t).toISOString();
const start = Date.parse('2026-12-23T23:00:00Z'), now = start + 17.4 * HOUR;   // 24 December, 17:24 in Oslo
const eu = (zone, from, n, cents, step = 3600) => ({ zone, marketType: 'day_ahead', intervalSeconds: step, retrievedAt: iso(now - 7 * HOUR), startsUtc: Array.from({ length: n }, (_, i) => iso(from + i * step * 1000)), cents: Array.from({ length: n }, (_, i) => cents(i)) });
const no = (from, eur) => ({ hourStartsUtc: eur.map((_, i) => iso(from + i * HOUR)), eur, local: eur.map(v => v * 10) });
const ramp = Array.from({ length: 24 }, (_, i) => (i + 1) / 100);

// Norway: its own feed, krone price kept, and the day's rank
let d = { zones: [{ zone: 'NO1', currency: 'NOK', today: no(start, ramp), tomorrow: no(start + 24 * HOUR, ramp.map(v => v * 2)) }], europe: [] }, V = P.view(d, 'NO1', now);
assert.equal(Math.round(V.hour.eur), 180); assert.equal(V.hour.cur, 'NOK'); assert.ok(Math.abs(V.hour.local - 1.8) < 1e-9);
assert.equal(P.clock(V.hour.t, V.tz), '17:00'); assert.equal(V.today.length, 24); assert.equal(V.left.length, 7);
assert.deepEqual([V.level.kind, V.level.lower, V.level.higher], ['dear', 17, 6]);
assert.deepEqual(V.ends.cheap.map(h => P.clock(h.t, V.tz)), ['17:00', '18:00', '19:00']); assert.deepEqual(V.ends.dear.map(h => P.clock(h.t, V.tz)), ['23:00', '22:00', '21:00']);
assert.equal(V.tomorrow.length, 24); assert.equal(P.view(d, 'NO1', start + 2.5 * HOUR).level.kind, 'cheap'); assert.equal(P.view(d, 'NO1', start + 13 * HOUR).level.kind, 'middle');
assert.equal(P.view(d, 'NO1', start + 12 * HOUR).level.kind, 'near');
{ const day = [147, ...Array(20).fill(145), 105, 118, 119].map(eur => ({ eur })), L = P.level(day[0], day); assert.deepEqual([L.kind, L.higher], ['near', 0], 'the dearest hour, but only a little above the average');
  assert.match(P.levelText(L), /Close to today.s average:<\/b> 4 % over the 14\d EUR\/MWh\. Today goes from 105 to 147\./); assert.doesNotMatch(P.levelText(L), /dearest/); }
{ const day = [147, 137, ...Array(22).fill(140)].map(eur => ({ eur })), say = i => P.levelText(P.level(day[i], day)).replace(/<[^>]+>/g, '');
  assert.equal(say(0), 'About the same all day: 137 to 147 EUR/MWh. This is the highest hour, 5 % over the average.'); assert.equal(say(1), 'About the same all day: 137 to 147 EUR/MWh. This is the lowest hour, 2 % under the average.');
  assert.equal(say(2), 'About the same all day: 137 to 147 EUR/MWh. This hour is at the average.'); }
{ const day = [-1, ...Array(23).fill(1)].map(eur => ({ eur })); assert.match(P.levelText(P.level(day[0], day)), /\u22121\.0 to 1\.0 EUR.*lowest hour, 1\.9 EUR\/MWh under/); }
// midnight: the stored tomorrow is the day in force
V = P.view(d, 'NO1', start + 24.5 * HOUR); assert.equal(Math.round(V.hour.eur), 20); assert.equal(V.yesterday.length, 24); assert.equal(V.tomorrow.length, 0);
// after the last hour we have: no price, not an old one and not zero
V = P.view(d, 'NO1', start + 49 * HOUR); assert.equal(V.hour, null); assert.equal(V.level, null); assert.equal(V.today.length, 0);

// quarter-hours: the hour is their mean, and an hour with one missing is no hour
d = { zones: [], europe: [eu('FR', start, 96, i => i % 4 * 2, 900)] }; V = P.view(d, 'FR', now);
assert.equal(V.hour.eur, 30); assert.deepEqual(V.hour.q, [0, 20, 40, 60]); assert.equal(V.quarter.eur, 20); assert.equal(P.clock(V.quarter.t, V.tz), '17:15');
assert.equal(V.level.kind, 'flat', 'the same every hour');
d.europe[0].cents[17 * 4 + 2] = null; V = P.view(d, 'FR', now); assert.equal(V.hour, null); assert.equal(V.today.length, 23);
// zero and negative prices are prices
d = { europe: [eu('ES', start, 24, i => (i === 17 ? 0 : i === 18 ? -2 : 5))] }; V = P.view(d, 'ES', now); assert.equal(V.hour.eur, 0); assert.equal(V.level.kind, 'cheap'); assert.equal(V.ends.cheap[0].eur, -20);
// Finland and Portugal in their own time; the market's day starts an hour off, so today has 23 hours of this day
d = { europe: [eu('FI', start, 24, i => i), eu('PT', start, 24, i => i)] };
assert.equal(P.clock(P.view(d, 'FI', now).hour.t, 'Europe/Helsinki'), '18:00'); assert.equal(P.view(d, 'FI', now).today.length, 23); assert.equal(P.clock(P.view(d, 'PT', now).hour.t, 'Europe/Lisbon'), '16:00');
// Cyprus trades half-hours by its own clock: the hour is the mean of two, and the day is whole
d = { europe: [eu('CY', start - HOUR, 48, i => i, 1800), eu('XK', start, 24, i => i)] }; V = P.view(d, 'CY', now);
assert.deepEqual([P.clock(V.hour.t, V.tz), V.hour.eur, V.today.length, V.quarter.len], ['18:00', 365, 24, HOUR / 2]); assert.equal(P.view(d, 'XK', now).hour.eur, 170); assert.deepEqual(P.nextTo('XK').sort(), ['AL', 'ME', 'MK', 'RS']);
// a country has a price area or a reason why not, never both
assert.ok(Object.entries(P.NONE).every(([k, why]) => /^[A-Z]{2}$/.test(k) && !P.Z[k] && /\.$/.test(why))); assert.deepEqual(Object.keys(P.NONE).sort(), ['BA', 'BY', 'IS', 'MD', 'MT', 'TR', 'UA']);
// a British market index is not a day-ahead price
assert.equal(P.view({ europe: [{ ...eu('GB', start, 24, i => i), marketType: 'market_index' }] }, 'GB', now).hour, null);
// too few hours for a verdict; the last hours of a day
assert.equal(P.view({ europe: [eu('AT', start + 10 * HOUR, 14, i => i)] }, 'AT', now).level, null);
assert.equal(P.ends([{ t: 1, eur: 1 }]).cheap.length, 0); { const e = P.ends([1, 2, 3].map(x => ({ t: x, eur: x }))); assert.deepEqual([e.cheap.map(x => x.t), e.dear.map(x => x.t)], [[1], [3]]); }

// neighbours: only zones with a line between them, only the same hour
d = { zones: [{ zone: 'NO1', today: no(start, ramp) }, { zone: 'NO5', today: no(start, ramp) }, { zone: 'SE3', today: no(start, ramp.map(v => v / 2)) }, { zone: 'NO4', today: no(start, ramp) }] };
const N = P.neighbours(d, 'NO1', P.view(d, 'NO1', now).hour); assert.deepEqual([N.same.map(x => x.zone), N.cheaper.map(x => x.zone), N.dearer.length], [['NO5'], ['SE3'], 0]);
assert.ok(P.LINES.every(([a, b]) => P.Z[a] && P.Z[b] && a !== b)); assert.equal(new Set(P.LINES.map(p => p.slice().sort().join())).size, P.LINES.length);
assert.ok(Object.keys(P.Z).every(z => ['GB', 'IE-SEM', 'CY'].includes(z) || P.nextTo(z).length));

// generation: whole hours only, nothing older than a day, no average from few hours
const row = (back, wind, gap = []) => ({ h: iso(now - back * HOUR).slice(0, 13), mix: { windOnshore: wind, solar: 0 }, load: 100, gap, src: 'ENTSO-E' });
let G = P.generation([...Array.from({ length: 20 }, (_, i) => row(22 - i, 1000)), row(2, 3000), row(1, 9000, ['hydro'])], now); assert.equal(G.last.wind, 3000); assert.equal(G.n, 21); assert.ok(G.avg.wind > 1090 && G.avg.wind < 1100);
assert.equal(P.generation([row(30, 1)], now), null); assert.equal(P.generation([row(1, 1)], now).avg.wind, null); assert.equal(P.generation(undefined, now), null);

assert.deepEqual(['Europe/Oslo', 'Europe/Stockholm', 'Europe/Berlin', 'Europe/Luxembourg', 'Asia/Tokyo'].map(P.guess), ['NO1', 'SE3', 'DE-LU', 'DE-LU', null]);
const C = P.forChart({ europe: [eu('FR', start, 24, i => i)] }, 'FR', now); assert.equal(C.today.local.length, 24); assert.equal(C.today.date, '2026-12-24'); assert.equal(C.tomorrow, null);
console.log('prices answer figures ok');
