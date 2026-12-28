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
  const l = T.lead(f); assert.match(l, /^Renewables made 57 % of the power in 28 countries\. Most of these figures are from 26 Dec, 21:00 UTC or earlier, 5 h ago\./); assert.doesNotMatch(l, /right now|Wind is/);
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
test('wind against its average: only with enough hours, and only when wind counts', () => {
  assert.deepEqual(T.wind(base), { now: 115000, avg: 76000, q: 115000 / 76000 });
  for (const l of [null, { ...line(115000, 76000), hours: line(1, 1).hours.slice(0, 5) }, line(900, 500)]) assert.equal(T.wind({ ...base, line: l }), null);
});
test('lead: zones with the same price are not picked out one by one', () => {
  assert.match(T.lead({ ...base, zones: zones(3, 151.2, 151, 150.8, 151.4), allZones: 5 }), /cheapest in Zone 0 \(€3 per MWh\) and dearest in 4 price zones \(€151\)\.$/);
  assert.match(T.lead({ ...base, zones: zones(3, 151.2, 151), allZones: 3 }), /dearest in Zone 2 and Zone 1 \(€151\)/); assert.doesNotMatch(T.lead({ ...base, zones: zones(50, 50.2) }), /cheapest/);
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
  assert.equal(w.title, 'A makes most of its power from wind and sun'); assert.match(w.lead, /^5 countries have figures, 3 of them for November 2026\..* A has 72 %, then B with 40 % and C with 30 %\./);
  assert.match(T.world([r('A', '2026-11', 50.2), r('B', '2026-11', 40), r('C', '2026-11', 30)], 'ws').title, /^A gets the largest share/, 'half is not most');
  assert.match(T.world([r('A', '2026-11', 60.1), r('B', '2026-11', 60), r('C', '2026-11', 30)], 'wind').title, /^A and B get the largest share of their power from wind$/);
  assert.equal(T.world([r('A', '2026-12', 99), r('B', '2026-11', 40), r('C', '2026-11', 30), r('D', '2026-11', 20)], 'ws').period, '2026-11', 'one early country does not decide the month');
  assert.match(T.world([], 'ws').lead, /too few/); assert.match(T.world([r('A', '2026-11', 1), r('B', '2026-11', 2), r('C', '2026-11', 3)], 'solar').lead, /too few/, 'no figure is not zero');
});
test('flows: missing borders are said, never drawn as nothing', () => {
  assert.match(T.flows(0, 50, true), /^No flow figures for this hour/); assert.match(T.flows(0, 0, false), /no flow figures from the last 7 hours/);
  assert.match(T.flows(20, 50, true), /Only 20 of 50 borders have a figure for this hour/); assert.doesNotMatch(T.flows(48, 50, true), /Only/);
});
const R = (...a) => a.map(([name, v, least]) => ({ name, v, least: !!least }));
test('renewables: a first place only when it is certain', () => {
  const w = T.renewables(R(['Austria', 95], ['Norway', 97, true], ['Spain', 60])); assert.equal(w.title, 'Norway has the highest renewable share'); assert.match(w.lead, /Norway at least 97 %, Austria 95 % and Spain 60 %\.$/);
  const maybe = T.renewables(R(['Austria', 95], ['Norway', 90, true], ['Spain', 60])); assert.equal(maybe.title, 'How much of the power is renewable?'); assert.match(maybe.lead, /Among the highest: Austria with 95 %, Norway with at least 90 %/);
  assert.equal(T.renewables(R(['Austria', 95.2], ['Norway', 95.4], ['Spain', 60])).title, 'How much of the power is renewable?', 'the same as written'); assert.match(T.renewables(R(['Austria', null], ['Spain', 60])).lead, /too few/);
});
test('demand, CO₂ and prices', () => {
  assert.deepEqual(T.demand(R(['Germany', 60000], ['France', 50000], ['Netherlands', 12000]), 32), { title: 'Germany uses the most power', lead: 'Power used in each country, in the latest figures. We have figures for 3 of 32 countries.' });
  assert.match(T.demand(R(['Netherlands', 60000], ['France', 50000], ['Spain', 12000]), 3).title, /^The Netherlands uses/); assert.equal(T.demand(R(['Germany', 60010], ['France', 60000], ['Spain', 1]), 3).title, 'How much power is used?');
  assert.match(T.co2(R(['Poland', 600], ['Norway', 20], ['Spain', 100])).lead, /our estimate .* Lowest in Norway \(20 g\), highest in Poland \(600 g\)\.$/);
  assert.equal(T.prices(zones(-5, 40), 2).title, 'Power is cheapest in Zone 0'); assert.equal(T.prices(zones(1, 1, 40), 3).title, 'What does power cost?'); assert.match(T.prices([], 44).lead, /no prices for this hour/); assert.match(T.prices(zones(50), 44).lead, /^The price is €50 per MWh in Zone 0/);
  assert.match(T.prices(zones(-0.11, 0.43, 40), 3, true).lead, /cheapest in Zone 0 and Zone 1 \(about €0 per MWh\) .* Great Britain is not compared here: its figure is an index of short-term trades\.$/);
  assert.match(T.prices(zones(0, 40), 2).lead, /cheapest in Zone 0 \(€0 per MWh\)/); assert.doesNotMatch(T.prices(zones(3, 40), 2).lead, /Great Britain|about/);
});
test('flows between countries, and none', () => {
  const F = [{ from: 'France', to: 'Spain', mw: 3000 }, { from: 'Germany', to: 'Netherlands', mw: 3800 }]; assert.equal(T.moving(F, 2).title, 'The largest flow goes from Germany to the Netherlands'); assert.match(T.moving(F, 50).lead, /Only 2 of 50 borders/);
  assert.match(T.moving([], 50).lead, /no flow figures from the last 7 hours/); assert.equal(T.moving([{ ...F[0], mw: 3001 }, F[0]], 2).title, 'Power between countries');
});
test('fixed layers: the age and the limits of the lists are said', () => {
  assert.match(T.plants(2021).lead, /list is from 2021: newer plants are missing/); assert.match(T.gas(2021).lead, /reported as in operation/); assert.match(T.centres().lead, /not complete/);
  assert.equal(T.outages({ known: false, line: 'Large outages: we don’t know right now.' }).title, 'Outages: we don’t know right now'); assert.match(T.outages({ known: true, line: '3 large power plants on the map with a unit out.' }).lead, /nothing is added up/); assert.match(T.outages(null).lead, /Loading/);
});
console.log(`PASS ${n} tests of the front page's sentences`);
