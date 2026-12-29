// The sums behind History and charts, Demand scenarios and Research assistant, with figures made here.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), H = require('../history.js'), HOUR = 36e5, has = f => fs.existsSync(path.join(__dirname, '..', f));

/* ---------- history ---------- */
assert.equal(new Date(H.monday(2026, 1)).toISOString().slice(0, 10), '2025-12-29'); assert.equal(H.monday(2025, 53), null, 'a year with 52 weeks has no week 53'); assert.ok(H.monday(2026, 53));
const w = (year, week, fill_pct, zone = 'NO1') => ({ year, week, zone, fill_pct, normal_pct: null, stored_twh: 1 }), W = H.weeks([w(2026, 10, 40), w(2025, 10, 50), w(2024, 10, 30), w(2026, 9, 101), w(2026, 8, null), w(2026, 10, 9, 'NO2')], 'NO1');
assert.deepEqual(W.map(x => x.fill), [30, 50, 40], 'one area, in order, without impossible or missing weeks'); assert.deepEqual([H.sameWeek(W, W[2]).before, H.sameWeek(W, W[2]).lower], [2, 1]);
const G = H.grid([{ rows: [[0, 1], [HOUR, 2], [3 * HOUR, 4]] }, { rows: [[HOUR, 10], [3 * HOUR, 30], [3.5 * HOUR, 99]] }].map((l, i) => (i ? { rows: l.rows.slice(0, 2) } : l)), HOUR); assert.deepEqual(G.v, [[1, 2, null, 4], [null, 10, null, 30]], 'an hour without a figure stays empty'); assert.deepEqual(H.shared(G), { n: 2, means: [3, 20] }, 'averages only over the times that both have');
assert.equal(H.shared(H.grid([{ rows: [[0, 1]] }, { rows: [[HOUR, 2]] }], HOUR)).means, null); assert.deepEqual(H.until([[0, 1], [5, 2], [9, 3]], 5), [[5, 2], [9, 3]]);
const day = (prices, got, more) => ({ zone: 'NO2', delivery_date: '2026-12-01', unit: 'EUR/MWh', interval_seconds: 900, start_utc: '2026-11-30T23:00:00+00:00', prices, attribution: 'Test', first_retrieved_at: got, ...more });
let P = H.prices([day([1, 2, 3, 6, 5, null, 5, 5, 8, 8], '2'), day([9, 9, 9, 9], '1'), day([1, 1, 1, 1], '3', { zone: 'XX' })], null); assert.deepEqual(P.NO2.rows, [[Date.parse('2026-11-30T23:00:00Z'), 3]], 'the newest reading of a day; an hour needs all four quarters'); assert.deepEqual(Object.keys(P), ['NO2']);
P = H.prices([day([4, 4, 4, 4], '1')], { zones: [{ zone: 'NO2', currency: 'NOK', displaySource: 'New', today: { hourStartsUtc: ['2026-11-30T23:00:00Z', '2026-12-01T00:00:00Z'], eur: [.05, .06], local: [] } }] }); assert.deepEqual(P.NO2.rows.map(r => r[1]), [4, 60], 'the newest file only fills hours that the archive does not have');
assert.deepEqual(H.gas([{ code: 'DE', name: 'Germany', date: '2026-12-01', fullPct: 50, first_retrieved_at: '1' }, { code: 'DE', name: 'Germany', date: '2026-12-01', fullPct: 51, first_retrieved_at: '2' }]).DE.rows.map(r => r[1]), [51]);
const f = (time, value, got, more) => ({ datasetId: 192, unit: 'MW', time, endTime: new Date(Date.parse(time) + 18e4).toISOString(), value, retrievedAt: got, ...more }), lic = 'https://creativecommons.org/licenses/by/4.0/', A = '2026-12-01T00:00:00Z', B = '2026-12-01T00:03:00Z';
assert.deepEqual(H.fingrid({ license: lic, rows: [f(A, 1, A), f(A, 2, B), f(B, 5, A), f(B, 6, A), f(B, 7, A, { unit: 'x' })] })[192].map(r => r[1]), [2], 'the newest reading counts, and two different values from one reading are not used'); assert.deepEqual(H.fingrid({ license: 'other', rows: [f(A, 1, A)] }), {});

/* ---------- demand scenarios ---------- */
if (has('demand-scenarios.js')) {
  const D = require('../demand-scenarios.js');
  // Energy-Charts has gone quiet: the country comes whole from ENTSO-E, with ENTSO-E's credit; without a backup nothing changes
  { const row = (h, x) => [`2026-12-29T0${h}:00:00Z`, x], eg = { attribution: 'EC', countries: { NO: { name: 'Norway', timezone: 'Europe/Oslo', hourly: [row(1, 5)] }, SE: { name: 'Sweden', hourly: [row(1, 7)] } }, backup: { attribution: 'ENTSO-E', countries: { NO: { hourly: [row(2, 10), row(4, 30)] } } } };
    const no = D.hours(eg, 'NO'); assert.deepEqual([no.v, no.name, no.tz, no.by], [[10, null, 30], 'Norway', 'Europe/Oslo', 'ENTSO-E']); assert.deepEqual([D.hours(eg, 'SE').v, D.hours(eg, 'SE').by], [[7], 'EC']); assert.equal(D.hours(eg, 'XX'), null); }
  assert.deepEqual(D.home(300, .2, 3), { heat: 60, power: 20 }); assert.equal(D.home(-1, .2, 3), null); assert.equal(D.home(300, .2, .5), null); assert.equal(D.home(300, NaN, 3), null); assert.equal(D.home(undefined, .2, 3), null);
  const use = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100], sum = a => a.reduce((x, y) => x + y, 0); assert.deepEqual(D.country(use, 0, 0, 0), use); assert.deepEqual(D.country([100, null], 10, 5, 0).map(v => v && Math.round(v)), [115, null], 'an hour without a figure stays empty');
  const moved = D.country(use, 0, 0, 50); assert.ok(Math.abs(sum(moved) - sum(use)) < 1e-9, 'moving use does not change the sum'); assert.deepEqual(moved.slice(6), [35, 40, 45, 50]); assert.equal(moved[0], 10 + 170 / 4);
  const g = { countries: { NO: { name: 'Norway', hourly: [['2026-12-27T00:00:00Z', 5], ['2026-12-27T02:00:00Z', 7]] } } }; assert.deepEqual(D.hours(g, 'NO').v, [5, null, 7], 'a missing hour is an empty place'); assert.equal(D.hours(g, 'XX'), null);
}

/* ---------- research assistant ---------- */
if (has('research-assistant.js')) {
  const Q = require('../research-assistant.js'), find = s => { const x = Q.find(s); return x && [x.topic, x.country]; };
  assert.deepEqual(find('What is the price in Norway now?'), ['prices', 'NO']); assert.deepEqual(find('how full are gas stores in germany'), ['gas', 'DE']); assert.deepEqual(find('reservoirs'), ['hydro', null]); assert.deepEqual(find('who sends the most power'), ['trade', null]); assert.equal(find('tell me a joke'), null); assert.equal(find(''), null);
  assert.deepEqual(find('how cold is it'), ['weather', null]); assert.deepEqual(find('share of renewable power in Sweden'), ['renewable', 'SE']); assert.deepEqual(find('which figures are missing'), ['health', null]); assert.deepEqual(find('Sweden'), ['prices', 'SE'], 'only a country: its price');
  const now = Date.parse('2026-12-27T12:00:00Z'), hours = (day, v) => ({ date: day, hourStartsUtc: Array.from({ length: 24 }, (_, i) => new Date(Date.parse(day + 'T00:00:00+01:00') + i * HOUR).toISOString()), eur: Array(24).fill(v), local: [], complete: true }), zone = (z, day, v) => ({ zone: z, country: z.slice(0, 2), currency: 'NOK', displaySource: 'Test', today: hours(day, v) });
  const en = { generated: '2026-12-27T11:00:00Z', zones: [zone('NO1', '2026-12-27', .1), zone('SE3', '2026-12-27', .05), zone('NO2', '2026-12-25', .9)], europe: [], weather: {}, reservoirs: { zones: {} }, gasStorage: { countries: [] }, grid: {} }, a = Q.answer('prices', { en, eg: null, now, country: 'NO' });
  assert.deepEqual(a.rows.map(r => [r[0], r[1]]), [['SE3, Stockholm', 50], ['NO1, Oslo & the south-east', 100]].map(([n, v]) => [a.rows.find(r => r[1] === v)[0], v]), 'cheapest first, and yesterday’s prices are left out'); assert.match(a.own, /Norway/); assert.match(Q.answer('prices', { en: { ...en, zones: [zone('NO1', '2026-12-27', .1), zone('NO2', '2026-12-27', .1), zone('SE3', '2026-12-27', .05)] }, eg: null, now }).say, /and 1 other area/, 'a shared highest price is told as shared'); assert.match(a.src, /Test/);
  for (const k of Object.keys(Q.TOPICS)) { const x = Q.answer(k, { en, eg: null, now, country: 'XX' }); assert.ok(x.say, k); assert.doesNotMatch(JSON.stringify(x), /NaN|undefined|Infinity/, k); }
}
console.log('PASS the sums behind the research pages');
