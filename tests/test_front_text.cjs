// The front page's sentences: each one is checked against the figures it was made from, also at the edges where it may no longer be said.
// Run: node tests/test_front_text.cjs
'use strict';
const assert = require('node:assert/strict'), T = require('../front-text.js'), I = require('../overview-insights.js');
let n = 0; const test = (name, fn) => { fn(); n++; console.log('ok -', name); };
const G = { wind: 115000, nuclear: 80000, hydro: 60000, gas: 50000, solar: 0, coal: 30000, biomass: 9000, other: 9000 };
const line = (wind, avg, ren = 57, avgRen = 51, more) => ({ n: 20, whole: false, ren, groups: { wind, solar: 0 }, hours: Array.from({ length: 24 }, () => ({ ren: avgRen, groups: { wind: avg, solar: 0 } })), ...more });
const zones = (...e) => e.map((eur, i) => ({ name: 'Zone ' + i, eur })).sort((a, b) => a.eur - b.eur);
const base = { n: 28, of: 32, late: false, ren: 57.4, groups: G, old: null, zones: zones(3, 60, 130), allZones: 3, line: line(115000, 76000) };

test('headline: the largest source leads only when it is clearly largest', () => {
  assert.equal(T.headline(base), 'Wind leads Europe’s power right now');
  assert.equal(T.headline({ ...base, groups: { ...G, nuclear: 113000 } }), 'Wind and nuclear power make the most power in Europe right now');
  assert.equal(T.headline({ ...base, groups: { ...G, nuclear: 120000 } }), 'Nuclear power and wind make the most power in Europe right now');
  assert.equal(T.headline({ ...base, groups: { ...G, gas: 190000 } }), 'Gas leads Europe’s power right now');
});
test('headline: neutral when nothing can be said', () => {
  const neutral = 'Europe’s power right now';
  assert.equal(T.headline({ ...base, groups: { ...G, other: 300000 } }), neutral, '"other" is not a source to name');
  assert.equal(T.headline({ ...base, groups: { ...G, other: 114000 } }), neutral, 'nor close to the first');
  assert.equal(T.headline({ ...base, n: 15 }), neutral, 'fewer than half of the countries is not Europe');
  assert.equal(T.headline({ ...base, n: 16 }), 'Wind leads Europe’s power right now');
  assert.equal(T.headline({ ...base, ren: null, groups: {} }), neutral);
  assert.equal(T.headline({ ...base, ren: null, groups: {}, zones: [] }), 'Europe’s power', 'nothing arrived: not even "now"');
});
test('headline and lead: old figures are never "now"', () => {
  const f = { ...base, old: { at: '26 Dec, 21:00 UTC', ago: '5 h ago' } };
  assert.equal(T.headline(f), 'Wind led Europe’s power in the latest figures');
  assert.equal(T.headline({ ...f, n: 3 }), 'Europe’s power in the latest figures');
  const l = T.lead(f); assert.match(l, /^Renewables made 57 % of the power in 28 countries\. Most of these figures are from 26 Dec, 21:00 UTC or earlier \(5 h ago\)\. Wind was at 115 GW/); assert.doesNotMatch(l, /right now|Wind is/);
});
test('headline: below zero in many zones goes first, and counts only prices under zero', () => {
  assert.equal(T.headline({ ...base, zones: zones(-1, -2, -3, -4, -0.4, 0, 90) }), 'Power costs less than nothing in 5 price zones this hour');
  assert.match(T.lead({ ...base, zones: zones(-1, -2, -3, -4, -0.4, 0, 90) }), /The lowest price is −€4 per MWh, in Zone 3\.$/);
  assert.equal(T.headline({ ...base, zones: zones(-1, -2, -3, -4, 0, 0, 90) }), 'Wind leads Europe’s power right now', '0 is not less than nothing');
});
test('lead: prices', () => {
  assert.match(T.lead(base), /This hour, power is cheapest in Zone 0 \(€3 per MWh\) and dearest in Zone 2 \(€130\)\.$/);
  assert.match(T.lead({ ...base, allZones: 44 }), /Among the 3 of 44 price zones with a price this hour, power is cheapest in Zone 0/);
  assert.match(T.lead({ ...base, zones: zones(-5, -1, 40) }), /In Zone 0 and Zone 1, power costs less than nothing this hour\.$/);
  assert.match(T.lead({ ...base, zones: zones(-5, 40) }), /In Zone 0, power costs/);
  assert.doesNotMatch(T.lead({ ...base, zones: [] }), /cheapest|costs/);
});
test('lead: wind is named only when it is far from its own average, for the same countries', () => {
  assert.match(T.lead(base), /Wind is at 115 GW in the 20 countries with figures for every hour, against 76 GW on average over 24 hours\./);
  assert.match(T.lead({ ...base, line: line(115000, 76000, 57, 51, { whole: true }) }), /Wind is at 115 GW, against 76 GW/);
  assert.match(T.lead({ ...base, line: line(40000, 76000) }), /Wind is at 40 GW .* against 76 GW/);
  for (const l of [line(80000, 76000), null, { ...line(115000, 76000), hours: line(1, 1).hours.slice(0, 5) }, line(900, 500)]) assert.doesNotMatch(T.lead({ ...base, line: l }), /Wind is/);
});
test('lead: how many countries, and what is missing', () => {
  assert.match(T.lead(base), /^Renewables make 57 % of the power in 28 reporting countries\./); assert.match(T.lead({ ...base, late: true }), /^Renewables make 57 % of the power in 28 countries\./);
  assert.match(T.lead({ ...base, ren: null, lost: true }), /could not be loaded, so there is no European total/); assert.doesNotMatch(T.lead({ ...base, ren: null, lost: true }), /Wind/);
});
test('why: the word stands only over a reason the figures give', () => {
  const S = Array.from({ length: 24 }, (_, i) => ({ h: `2026-12-26T${String(i).padStart(2, '0')}`, ren: 51, groups: { wind: 76000, solar: 0 } }));
  const yes = I.explain({ ren: 57, groups: { wind: 115000, solar: 0 } }, S), no = I.explain({ ren: 57, groups: { wind: 78000, solar: 0 } }, S), level = I.explain({ ren: 51, groups: { wind: 76000, solar: 0 } }, S);
  assert.equal(T.whyTitle(yes), 'Why it’s like this'); assert.equal(T.whyText(yes, base), yes);
  assert.match(T.whyText(yes, { ...base, old: { at: '21:00 UTC', ago: '5 h ago' } }), /\. Wind was strong/, 'old figures: past tense');
  for (const x of [no, level]) { assert.equal(T.whyTitle(x), 'Compared with the last hours'); assert.match(T.whyText(x, base), /Neither wind nor sun stands out enough to explain it\.$/); }
  assert.equal(T.whyTitle(''), 'Compared with the last hours'); assert.match(T.whyText('', base), /too few figures/);
  assert.doesNotMatch(T.whyText(no, { ...base, line: null }), /Neither/);
});
test('bars: the same countries now and on average, or none', () => {
  const b = T.bars(base); assert.deepEqual(b.map(x => [x.title, x.text(x.now), x.text(x.avg)]), [['Wind power', '115 GW', '76 GW'], ['Renewable share', '57 %', '51 %']]);
  assert.deepEqual(T.bars({ ...base, line: null }), []);
});
test('world: only countries with the same month are compared', () => {
  const r = (name, period, ws) => ({ name, period, ws, wind: ws, solar: null });
  const w = T.world([r('A', '2026-11', 72), r('B', '2026-11', 40), r('C', '2026-11', 30), r('D', '2026-10', 90), r('E', '2026-09', 95)], 'ws');
  assert.equal(w.title, 'A makes most of its power from wind and sun'); assert.match(w.lead, /in November 2026, for the 3 countries .* A has 72 %, then B with 40 % and C with 30 %\./);
  assert.match(T.world([r('A', '2026-11', 50.2), r('B', '2026-11', 40), r('C', '2026-11', 30)], 'ws').title, /^A gets the largest share/, 'half is not most');
  assert.match(T.world([r('A', '2026-11', 60.1), r('B', '2026-11', 60), r('C', '2026-11', 30)], 'wind').title, /^A and B get the largest share of their power from wind$/);
  assert.equal(T.world([r('A', '2026-12', 99), r('B', '2026-11', 40), r('C', '2026-11', 30), r('D', '2026-11', 20)], 'ws').period, '2026-11', 'one early country does not decide the month');
  assert.match(T.world([], 'ws').lead, /too few/); assert.match(T.world([r('A', '2026-11', 1), r('B', '2026-11', 2), r('C', '2026-11', 3)], 'solar').lead, /too few/, 'no figure is not zero');
});
test('flows: missing borders are said, never drawn as nothing', () => {
  assert.match(T.flows(0, 50, true), /^No flow figures for this hour/); assert.match(T.flows(0, 0, false), /no flow figures from the last 7 hours/);
  assert.match(T.flows(20, 50, true), /Only 20 of 50 borders have a figure for this hour/); assert.doesNotMatch(T.flows(48, 50, true), /Only/);
});
console.log(`PASS ${n} tests of the front page's sentences`);
