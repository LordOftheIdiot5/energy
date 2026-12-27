// The rules of the Map page: places, sums, the yearly share weighed by power, prices only for the hour that runs, nothing missing counted as zero
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), F = require('../map-places.js'), file = n => JSON.parse(fs.readFileSync(path.join(__dirname, '../data', n + '.json'), 'utf8'));
const c = (name, continent, gw, plants) => ({ name, continent, gw, plants, at: [0, 0] }), y = (code, solar, wind) => ({ code, rows: [{ period: '2024', solar, wind }] });
const rp = { countries: { NOR: c('Norway', 'Europe', { hydro: 30, wind: 5 }, 10), CHN: c('China', 'Asia', { coal: 1000, wind: 500 }, 90), JPN: c('Japan', 'Asia', { gas: 80 }, 20), KAZ: c('Kazakhstan', 'Asia', { coal: 20 }, 5) } };
const R = F.rows(rp, { yearly: { geographies: [y('CHN', { twh: 100, share: 10 }, { twh: 100, share: 10 }), y('JPN', { twh: 50, share: 50 }, { twh: 0, share: 0 }), y('', { twh: 9, share: 9 }, {}), y('KAZ', {}, {})] } });
assert.deepEqual(R.map(r => r.k), ['CN', 'JP', 'NO', 'KZ'], 'largest first, two letters'); assert.equal(R[3].year, null, 'no share is not zero');
assert.deepEqual(F.inPlace(R, { part: 'Asia' }).map(r => r.k), ['CN', 'JP', 'KZ']); assert.deepEqual(F.inPlace(R, { codes: ['CN'] }).map(r => r.k), ['CN']); assert.equal(F.inPlace(R, {}).length, 4);
const T = F.together(F.inPlace(R, { part: 'Asia' })); assert.deepEqual([T.total, T.plants, T.shareOf, T.n, T.fuels[0]], [1600, 115, 2, 3, ['coal', 1020]]); assert.equal(Math.round(T.share * 10) / 10, 22.7, 'weighed by power: 250 of 1,100 TWh, not the mean of 20 and 50');
assert.equal(F.together([]).share, null);
const now = Date.parse('2026-12-27T03:30:00Z'), en = { europe: [{ zone: 'DE-LU', startsUtc: ['2026-12-27T03:00:00Z'], cents: [5] }, { zone: 'FR', country: 'FR', startsUtc: ['2026-12-27T01:00:00Z'], cents: [9] }, { zone: 'BE', stale: true, startsUtc: ['2026-12-27T03:00:00Z'], cents: [1] }],
  zones: [{ zone: 'NO1', country: 'NO', today: { hourStartsUtc: ['2026-12-27T03:00:00Z'], eur: [.06] } }, { zone: 'NO4', country: 'NO', today: { hourStartsUtc: ['2026-12-27T03:00:00Z'], eur: [0] } }] };
assert.deepEqual(F.prices(en, now), { DE: 50, NO: 30 }, 'an hour that has passed and an old file give no price; zero is a price');
assert.equal(F.usDay(null), null); assert.deepEqual(F.usDay({ date: '2026-12-24', authorities: [{ demandMWh: 2400, generationMWh: 0 }] }), { date: '2026-12-24', n: 1, used: 100, made: null });
// real files: every country has a two-letter code of its own, every place has countries, no place is larger than the world
const real = F.rows(file('region-power-v1'), file('ember-renewables-v1')); assert.ok(real.length > 150); real.forEach(r => assert.match(r.k, /^[A-Z]{2}$/, r.code)); assert.equal(new Set(real.map(r => r.k)).size, real.length);
const parts = ['Europe', 'North America', 'South America', 'Asia', 'Africa', 'Oceania'].map(part => F.together(F.inPlace(real, { part }))); parts.forEach(q => assert.ok(q.total > 20 && q.share > 0 && q.share < 60)); assert.equal(Math.round(parts.reduce((a, q) => a + q.total, 0)), Math.round(F.together(real).total));
console.log('PASS rules of the Map page');
