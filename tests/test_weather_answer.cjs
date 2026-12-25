// The rules behind the Weather and demand page. Run: node tests/test_weather_answer.cjs
const assert = require('assert'), W = require('../weather-answer.js'), H = 36e5, t0 = Date.parse('2026-12-24T20:00:00Z');
const hour = i => new Date(t0 - i * H).toISOString().slice(0, 13) + 'Z', recent = f => Array.from({ length: 48 }, (_, i) => [hour(48 - i), f(i)]), w = (lo, hi, o) => ({ tempMin: lo, tempMax: hi, hours: 48, forecastStart: new Date(t0).toISOString(), ...o });
{ // the next two days against the last two: a whole degree is needed, and enough hours
  const flat = recent(i => (i % 2 ? 0 : 4));
  assert.equal(W.shift(w(-3, 3), flat).kind, 'colder'); assert.equal(W.shift(w(2, 5), flat).kind, 'milder'); assert.equal(W.shift(w(0.5, 5), flat).kind, 'same'); assert.deepEqual([W.shift(w(0, 4), flat).lo, W.shift(w(0, 4), flat).hi], [0, 4]);
  assert.equal(W.shift(w(0, 4), flat.slice(0, 39)), null, 'too few hours'); assert.equal(W.shift(w(0, 4), flat.slice(0, 42)), null, 'a series that ended long before'); assert.equal(W.shift(w(0, 4), null), null); assert.equal(W.shift(w(null, 4), flat), null); assert.equal(W.shift(w(0, 4, { hours: 30 }), flat), null, 'a shorter forecast is not two days');
  assert.equal(W.shift(w(0, 4), [...flat, [hour(60), -30], [hour(0), 30]]).lo, 0, 'only the 48 hours before the forecast count');
}
{ // use by group: the same month a year before, the newest month that has a figure
  const use = { months: ['2025M10', '2025M11', '2026M10', '2026M11'], areas: { NO: { 4: [90, 100, 95, 112.4], 3: [50, 50, 60, null], 1: [null, null, 5, 6] } } };
  assert.equal(W.finding(W.year(use, 'NO', '4'), 'Homes and cottages'), 'Homes and cottages used 12 % more power in November than a year before'); const s = W.year(use, 'NO', '3'); assert.equal(s.month, '2026M10'); assert.match(W.finding(s, 'Services'), /20 % more power in October/);
  assert.equal(W.year(use, 'NO', '1'), null, 'no year before: nothing is said'); assert.equal(W.year(use, 'NO5', '4'), null); assert.equal(W.year(null, 'NO', '4'), null);
  assert.match(W.finding({ month: '2026M11', pct: -3.2 }, 'Homes'), /3 % less/); assert.match(W.finding({ month: '2026M11', pct: .3 }, 'Homes'), /about as much/);
}
{ const rows = Array.from({ length: 24 }, (_, i) => ({ h: hour(23 - i).slice(0, 13), load: i === 23 ? 130 : 100 })), u = W.load(rows, t0 + H); assert.equal(u.mw, 130); assert.equal(u.n, 24); assert.equal(Math.round(u.avg * 100) / 100, 101.25);
  assert.equal(W.load(rows, t0 + 30 * H), null, 'a day old says nothing about now'); assert.equal(W.load(rows.slice(-5), t0), null); }
console.log('PASS weather answer rules');
