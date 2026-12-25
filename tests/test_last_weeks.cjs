// The sentences of "The last weeks". No browser.
const a = require('node:assert/strict'), L = require('../last-weeks.js');
const days = n => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 10, 17 + i)).toISOString().slice(0, 10));
a.equal(L.part(days(3), [null, null, null]), null);
const P = L.part(days(5), [null, 1, null, 3, null]); a.deepEqual([P.days[0], P.days.at(-1), P.gaps], ['2026-11-18', '2026-11-20', ['2026-11-19']]); a.equal(L.gapText(P), 'No figure for 19 November.');
const two = L.part(days(14), [...Array(7).fill(100), ...Array(7).fill(80)]);
a.deepEqual(L.weeks(two), { now: 80, before: 100 }); a.match(L.priceText(two), /The last seven days, to 30 November, averaged <b>80\.0<\/b>, 20\.0 lower than the seven before\./);
a.equal(L.weeks(L.part(days(14), [...Array(7).fill(100), 1, null, 1, 1, 1, 1, 1])).now, null, 'a missing day: no week');
a.ok(!L.priceText(L.part(days(8), [1, 2, 3, 4, 5, 6, 7, 8])).includes('seven'), 'too few days for two weeks');
a.equal(L.priceText(L.part(days(2), [75.3, 74.44])), 'The average price was <b>75.3</b> EUR/MWh on 17 November and <b>74.4</b> EUR/MWh on 18 November.');
a.deepEqual(L.origin(days(4), [0, 0, null, 1]), { main: 0, others: [[1, ['2026-11-20']]] }); a.equal(L.origin(days(2), undefined), null);
a.match(L.priceText(L.part(days(2), [-4.2, 3])), /<b>\u22124\.2<\/b>/);
const E = L.part(days(2), [70.2, 54.8]), T = L.part(days(2), [794.3, 620.3]);
a.equal(L.gasText({ name: 'Europe' }, E, T), 'Europe\u2019s storage went from <b>70.2 %</b> full on 17 November to <b>54.8 %</b> on 18 November. That is 174 TWh less gas in store.');
a.equal(L.gasText({ name: 'Europe' }, L.part(days(2), [50, 50]), null), 'Europe\u2019s storage stands where it stood on 17 November at <b>50.0 %</b> full.');
a.ok(!/\b(unusual|normal|record)\b/i.test(require('node:fs').readFileSync(require.resolve('../last-weeks.js'), 'utf8').split('*/')[1]), 'weeks say nothing about the season');
console.log('ok');
