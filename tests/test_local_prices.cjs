// Ukraine's and Moldova's prices on the page: local money, credit always beside the figure.
const assert = require('node:assert/strict');
const L = require('../local-prices.js'), HOUR = 3600e3, start = Date.parse('2026-12-26T22:00:00Z'), iso = t => new Date(t).toISOString();
const day = (from, base) => ({ date: 'x', startUtc: iso(from), prices: Array.from({ length: 24 }, (_, i) => base + i), retrievedAt: iso(from) });
const place = (name, currency, tz, days) => ({ name, currency, unit: currency + '/MWh', timezone: tz, source: name + ' operator', sourceUrl: 'https://example.com/' + currency, licence: 'We found no licence, "none".', days });
const d = { localPrices: { UA: place('Ukraine', 'UAH', 'Europe/Kyiv', [day(start, 6000), day(start + 24 * HOUR, 7000)]), MD: place('Moldova', 'MDL', 'Europe/Chisinau', [day(start, 3000)]) } };
let x = L.now(d, 'UA', start + 10.5 * HOUR);
assert.deepEqual([x.price, x.t, x.lo, x.hi, x.mean, x.tomorrow.length, x.unit], [6010, start + 10 * HOUR, 6000, 6023, 6011.5, 24, 'UAH/MWh']); assert.ok(!('eur' in x));
assert.equal(L.now(d, 'UA', start + 24.5 * HOUR).price, 7000, 'after midnight the stored tomorrow is today');
assert.deepEqual(L.now(d, 'MD', start + HOUR).tomorrow, []);
[start - 1, start + 24 * HOUR].forEach(t => assert.equal(L.now(d, 'MD', t), null, 'no price outside the hours we have')); assert.equal(L.now({}, 'UA', start), null);
const html = L.html(d, start + 10.5 * HOUR);
assert.match(html, /Ukraine: 6,010 UAH\/MWh<\/b> now, 10:00–11:00 local time\. Today from 6,000 to 6,023, 6,012 on average\. Tomorrow 7,012 on average\./); assert.match(html, /Moldova: 3,010 MDL\/MWh/);
assert.equal((html.match(/Source: <a href="https:\/\/example\.com\//g) || []).length, 2); assert.equal((html.match(/We found no licence/g) || []).length, 2); assert.doesNotMatch(html, /€|EUR/);
assert.match(L.html({}, start), /Ukraine:<\/b> we have no price for this hour.*Moldova:<\/b> we have no price/);
const rows = L.csv(d).trim().split('\r\n'); assert.equal(rows.length, 1 + 72); assert.equal(rows[1], '"Ukraine",2026-12-26T22:00:00.000Z,6000,"UAH/MWh","Ukraine operator","https://example.com/UAH","We found no licence, ""none"".","2026-12-26T22:00:00.000Z"');
assert.ok(rows.slice(1).every(r => /operator/.test(r) && /no licence/.test(r))); assert.equal(L.csv({}), '');
console.log('local prices ok');
