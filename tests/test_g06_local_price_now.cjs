// G06a: local landing by browser time zone (owner rule 13 Dec 2026) and the "electricity price now" strip.
const assert = require('node:assert/strict');
const {resolveLanding, zoneLanding, priceNow} = require('../visual-terminal.js');

const all = ['region:World', 'country:NOR', 'country:FIN', 'country:DNK', 'country:GBR', 'country:USA', 'country:CHN'].map(key => ({key}));
for (const [tz, want] of [['Europe/Oslo', 'country:NOR'], ['Europe/Helsinki', 'country:FIN'], ['Europe/Copenhagen', 'country:DNK'],
                          ['Europe/London', 'country:GBR'], ['America/Chicago', 'country:USA'], ['America/Indiana/Indianapolis', 'country:USA'],
                          ['Pacific/Honolulu', 'country:USA'], ['Asia/Shanghai', 'region:World'], ['Europe/Berlin', 'region:World'],
                          ['America/Toronto', 'region:World'], ['America/Sao_Paulo', 'region:World'], [null, 'region:World'], ['garbage', 'region:World']]) {
  assert.equal(resolveLanding(null, null, 'en-US', all, tz), want, tz);
}
// The time zone wins over the language; explicit and stored choices still win over both.
assert.equal(resolveLanding(null, null, 'nb-NO', all, 'Europe/London'), 'country:GBR');
assert.equal(resolveLanding(null, null, 'nb-NO', all, 'Asia/Tokyo'), 'country:NOR');
assert.equal(resolveLanding(null, 'region:World', 'en-GB', all, 'Europe/Oslo'), 'region:World');
assert.equal(resolveLanding('country:FIN', null, 'en-GB', all, 'Europe/Oslo'), 'country:FIN');
// Only countries offered on the page.
assert.equal(zoneLanding('Europe/Copenhagen', all.filter(x => x.key !== 'country:DNK')), null);
console.log('PASS local landing by time zone');

const h = 3600e3, t0 = Date.UTC(2026, 11, 13, 18), now = t0 + 600e3;
const series = (zone, values, unit = 'NOK/kWh') => ({zone, unit, step: 3600, times: values.map((_, i) => t0 + i * h), values, source: 'Hva koster strømmen'});
const market = [series('NO1', [2.19, 2.0]), series('NO4', [0.58, 0.5]), series('NO3', [2.07, 1.9]), series('SE3', [1.1, 1], 'SEK/kWh')];
const p = priceNow('country:NOR', market, now);
assert.deepEqual(p.rows.map(r => r.zone), ['NO4', 'NO3', 'NO1']);
assert.equal(p.unit, 'NOK/kWh');
assert.equal(p.start, t0);
assert.deepEqual(p.sources, ['Hva koster strømmen']);
assert.equal(priceNow('region:World', market, now), null);
assert.equal(priceNow('country:CHN', market, now), null);
assert.equal(priceNow('country:NOR', market, t0 - h), null);  // nothing for this interval
assert.equal(priceNow('country:NOR', [series('NO1', [2]), series('NO2', [2], 'EUR cents/kWh')], now), null);  // never mix units
assert.equal(priceNow('country:FIN', [series('FI', [5.2], 'EUR cents/kWh')], now).rows[0].value, 5.2);
assert.deepEqual(priceNow('country:NOR', [series('NO1', [-0.02]), series('NO2', [0])], now).rows.map(r => r.value), [-0.02, 0]);  // negatives kept
console.log('PASS electricity price now');
