// The sentences of the Solar & Wind page. No browser.
const a = require('node:assert/strict'), W = require('../solar-wind-answer.js');
a.deepEqual([3338.2, 15.33, 5.567, 0.376, 0.0951, 0.0126, 0.003969, 0.00001, 0, null].map(W.twh), ['3,338 TWh', '15.3 TWh', '5.57 TWh', '0.38 TWh', '0.10 TWh', '13 GWh', '4.0 GWh', 'less than 0.1 GWh', 'none', '']);
a.deepEqual([[15.33, 151.4], [0.376, 151.4], [0.01, 151.4], [0, 5], [1, null], [null, 5]].map(x => W.share(...x)), ['10 %', '0.2 %', 'less than 0.1 %', '0 %', '', '']);
a.deepEqual([[110, 100], [97, 100], [100.2, 100], [300, 100], [0, 5], [5, 0], [5, null]].map(x => W.change(...x)), ['10 % more than', '3 % less than', 'about as much as', '3.0 times as much as', 'almost nothing against', '', '']);
const d = (all, wind, solar) => ({ all: { now: all[0], before: all[1] }, wind: { now: wind[0], before: wind[1] }, solar: { now: solar[0], before: solar[1] } });
a.equal(W.fell(d([151.384, 161.819], [15.33, 13.97], [0.376, 0.346])), 'The share of wind rose from 9 % to 10 %. Part of the reason is that all power made fell by 6.4 %.');
a.equal(W.fell(d([170, 160], [20, 10], [1, 1])), '', 'all power made rose: nothing to explain');
a.equal(W.fell(d([150, 160], [5, 10], [0.1, 1])), '', 'no share rose');
a.equal(W.fell(d([null, 160], [5, 10], [0.1, 1])), '', 'not known');
a.equal(W.month('2026-11'), 'November 2026');
a.deepEqual(['Cook Islands (the)', 'Tanzania (the United Republic of)', 'Viet Nam', 'Congo (DRC)', 'Germany'].map(W.label), ['Cook Islands', 'Tanzania', 'Vietnam', 'DR Congo', 'Germany']);
// No figure from the sources may stand in the script itself
const s = require('node:fs').readFileSync(require.resolve('../solar-wind-answer.js'), 'utf8');
a.ok(!/\d+(\.\d+)? (TWh|GW)\b(?! is a)/.test(s.replace(/\/\/.*$/gm, '')), 'a figure is typed in');
console.log('ok');
