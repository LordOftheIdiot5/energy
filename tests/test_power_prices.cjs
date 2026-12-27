// The rules of the Power prices page: only hours still to come count as the cheapest three, a gap is never bridged, missing is never zero
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), P = require('../power-prices.js'), R = require('../prices-answer.js');
const H = 3600e3, T = Date.parse('2026-12-27T00:00:00Z'), hours = v => v.map((eur, i) => ({ t: T + i * H, eur })).filter(h => h.eur != null);
// the cheapest three hours: the very cheapest have passed, and the hour that runs now has begun
const day = [1, 1, 1, 5, 50, 40, 30, 20, 90, 95, 99, 10]; let r = P.run(hours(day), T + 3.5 * H, 3, 1);
assert.deepEqual([r.t, r.end, r.eur], [T + 5 * H, T + 8 * H, 30], 'hours 5 to 8: not 0 to 3, which have passed, and not hour 3, which runs now');
assert.equal(P.run(hours(day), T + 3 * H, 3, 1).t, T + 5 * H); assert.equal(P.run(hours(day), T + 3 * H - 1, 3, -1).t, T + 8 * H, 'the dearest three'); assert.equal(P.run(hours([9, 1, 1, 1]), T, 3, 1).t, T + H, 'an hour that begins now counts as still to come');
assert.equal(P.run(hours([5, 5, 5, 5]), T, 3, 1).t, T, 'the first when all are equal'); assert.equal(P.run(hours([1, 2, 3]), T + 1, 3, 1), null, 'only two hours are left'); assert.equal(P.run([], T, 3, 1), null);
r = P.run(hours([1, 1, null, 1, 60, 60, 60]), T, 3, 1); assert.equal(r.t, T + 3 * H, 'three hours in a row, never across an hour without a price'); assert.ok(Math.abs(r.eur - 121 / 3) < 1e-9); assert.equal(P.run(hours([-5, -9, -1, 4]), T, 3, 1).eur, -5);
// all areas in one hour, and one country
const A = { NO1: hours([60]), NO2: hours([null, 7]), NO4: hours([-2]), 'DE-LU': hours([90]), DK1: hours([-2]) };
assert.deepEqual(P.areasAt(A, T).map(x => x.z), ['DK1', 'NO4', 'NO1', 'DE-LU']); assert.deepEqual(P.areasAt(A, T + 9 * H), []);
let c = P.countryAt(A, 'NO', T); assert.deepEqual([c.eur, c.n, c.of], [29, 2, 5], 'the average of the areas with a price, and how many they are'); assert.equal(P.countryAt(A, 'LU', T).eur, 90); assert.equal(P.countryAt(A, 'SE', T), null); assert.equal(P.countryAt(A, 'NO', T + 5 * H), null);
// the archive: quarter-hours become hours, an hour with a quarter missing is missing, and a day with a gap has no average
const row = (o) => ({ zone: 'NO1', unit: 'EUR/MWh', interval_seconds: 900, start_utc: '2026-12-26T23:00:00+00:00', attribution: 'A', source: 'https://a', license: 'L', ...o });
let k = P.kept([row({ prices: [1, 2, 3, 6, 4, null, 4, 4, 0, 0, 0, 0] }), row({ zone: 'NO2', prices: [9, 9, 9, 9] })], 'NO1'); assert.deepEqual(k.map(h => [h.t, h.eur]), [[T - H, 3], [T + H, 0]], 'a price of zero is a price'); assert.equal(k[0].src, 'A');
k = P.kept([row({ interval_seconds: 3600, prices: Array(24).fill(10) }), row({ interval_seconds: 3600, start_utc: '2026-12-28T23:00:00+00:00', prices: [5, ...Array(22).fill(1), null] })], 'NO1');
const D = P.days(k, 'Europe/Oslo'); assert.deepEqual(D.map(d => [d.day, d.n, d.avg]), [['2026-12-27', 24, 10], ['2026-12-28', 0, null], ['2026-12-29', 23, null]], 'a day without prices keeps its place'); assert.equal(D[2].cells[0], 5); assert.equal(D[2].cells[23], null); assert.equal(D[1].cells.filter(v => v !== null).length, 0); assert.deepEqual(P.days([], 'Europe/Oslo'), []);
assert.deepEqual(['2026-10-25', '2027-03-28', '2026-12-27'].map(d => P.lengthOf(d, 'Europe/Oslo')), [25, 23, 24], 'the days when the clocks change');
assert.equal(P.cost(100, 50), 5); assert.equal(P.cost(100, -20), -2);
// the real files: every area on the page can be read, and the archive gives 24 hours for a whole day
const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')), ix = read('data/archive/index-v1.json'), last = ix.partitions.filter(p => p.kind === 'day-ahead').sort((a, b) => (a.month < b.month ? 1 : -1))[0], real = P.days(P.kept(read('data/' + last.path).rows, 'DE-LU'), 'Europe/Berlin');
assert.ok(real.length && real.some(d => d.avg != null) && real.every(d => d.cells.length === 24)); assert.ok(Object.keys(R.Z).every(z => R.Z[z].length === 3));
// what today's page has must be found on this one: its parts keep their names, so old links still lead there
const html = fs.readFileSync(path.join(__dirname, '../power-prices.html'), 'utf8'); for (const id of ['prices', 'priceNow', 'day', 'priceZones', 'priceZonesFold', 'paZone', 'paTableFold', 'paWeeks', 'gbMarketIndex', 'priceModelFold', 'priceModelRows']) assert.equal(html.split(`id="${id}"`).length, 2, id);
for (const t of [/hvakosterstrommen[.]no/, /elprisetjustnu[.]se/, /not a day-ahead price/, /Iceland/, /Elexon Limited copyright/]) assert.match(html, t);
console.log('PASS rules of the Power prices page');
