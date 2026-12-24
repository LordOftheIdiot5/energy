// Unit tests for overview-insights.js: explanation templates, notable-hour markers, freshness, frequency, utilisation.
// Run: node tests/test_overview_insights.cjs
'use strict';
const assert = require('assert');
const I = require('../overview-insights.js');

const H = Array.from({ length: 24 }, (_, i) => `2026-12-21T${String(i).padStart(2, '0')}`);
const solarAt = i => (i >= 8 && i <= 15 ? 30000 * Math.sin((i - 7) / 9 * Math.PI) : 0);
const series = H.map((h, i) => ({ h, ren: 40 + (i >= 8 && i <= 15 ? 15 : 0) + (i === 3 ? 6 : 0), groups: { wind: 50000 + (i === 3 ? 20000 : 0), solar: solarAt(i), gas: 60000 } }));
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };

test('explain: below average after dark, with light wind and solar gone', () => {
  const t = I.explain({ ren: 30, groups: { wind: 30000, solar: 0 } }, series);
  assert.match(t, /^Renewables supply 30 % of the power generated right now, below the 24-hour average of 4\d %\./);
  assert.match(t, /wind is light at 30 GW, against 5\d GW on average over the period/i);
  assert.match(t, /solar is down to 0 GW after its 30 GW peak at 11:00 UTC/i);   // the bigger change comes first
  assert.ok(t.split('. ').length <= 2, 'one or two sentences');
});
test('explain: above average says strong wind, never "light"', () => {
  const t = I.explain({ ren: 70, groups: { wind: 90000, solar: 1000 } }, series);
  assert.match(t, /above the 24-hour average/);
  assert.match(t, /Wind is strong at 90 GW/);
  assert.doesNotMatch(t, /light|down to/);
});
test('explain: no reason is invented when the data shows none', () => {
  const t = I.explain({ ren: 45, groups: { wind: 52000, solar: 15000 } }, series);
  assert.match(t, /close to the 24-hour average/);
  assert.strictEqual(t.split('.').filter(Boolean).length, 1);
});
const FIELDS = ['loadMw', 'netImportMw', 'hydroMw', 'windOnshoreMw', 'gasMw', 'solarMw', 'nuclearMw'];
const hourly = (n, f) => Array.from({ length: n }, (_, i) => [H[i] + ':00:00Z'].concat(f(i)));
test('hourMix: an empty main group is a gap, a small or never reported one is not', () => {
  const c = { groupsReported: ['hydro', 'windOnshore', 'gas', 'solar'], latest: { mixMw: { hydro: 9000, windOnshore: 900, gas: 200, solar: 0 } },
    hourly: hourly(4, i => [17000, 0, i === 1 ? null : 9000, i === 2 ? null : 900, i === 3 ? null : 200, null, null]) };
  const r = I.hourMix(c, FIELDS);
  assert.deepStrictEqual(r.map(x => x.gap), [[], ['hydro'], ['windOnshore'], []]);   // gas is 2 %; solar 0; nuclear never reported
  assert.deepStrictEqual([r[1].h, r[1].load, r[1].mix], [H[1], 17000, { windOnshore: 900, gas: 200 }]);
  // the newest reading lacks the group too: the hours that have it tell its size
  const old = { ...c, latest: { mixMw: { windOnshore: 900, gas: 200 } } };
  assert.deepStrictEqual(I.hourMix(old, FIELDS)[1].gap, ['hydro']);
  // most hours lack it: the newest reading tells its size
  const most = { ...c, hourly: hourly(4, () => [17000, 0, null, 900, 200, 0, null]) };
  assert.ok(I.hourMix(most, FIELDS).every(x => x.gap.join() === 'hydro'));
  assert.deepStrictEqual(I.hourMix({}, FIELDS), []);
});
test('hourRows: one source per hour; the newest figure\'s source wins, the other fills holes and missing hours', () => {
  const row = (i, wind, gas, load) => [H[i] + ':00:00Z', load || 1000, 0, null, wind, gas, null, null], now = { windOnshore: 500, gas: 500 };
  const ec = [0, 1, 2, 3, 4].map(i => row(i, 500, 500)), en = [2, 3, 4, 5, 6].map(i => row(i, 510, 500));
  const file = (k, a, b) => ({ hourlyFields: FIELDS, countries: { [k]: { latest: { mixMw: now }, hourly: a } }, backup: { countries: { [k]: { source: 'ENTSO-E', latest: { mixMw: now }, hourly: b } } } });
  const src = (k, a, b) => I.hourRows(file(k, a, b))[k].map(r => r.src[0] + (r.gap.length ? '!' : '')).join('');   // E: both names start with it
  const names = (k, a, b) => I.hourRows(file(k, a, b))[k].map(r => r.src === 'ENTSO-E' ? 'T' : 'C').join('');
  assert.strictEqual(names('DE', ec, en), 'CCTTTTT');
  assert.strictEqual(I.hourRows(file('DE', ec, en)).DE[2].mix.windOnshore, 510);                                    // never an average
  assert.strictEqual(names('DE', ec, en.map((r, i) => i === 1 ? row(3, null, 500) : r)), 'CCTCTTT');                // a hole is filled
  assert.strictEqual(src('DE', ec.slice(0, 1), [row(1, null, 500), row(2, 500, 500), row(3, 500, 500)]), 'EE!EE');   // nothing to fill it with
  assert.strictEqual(names('SI', ec, en), 'TTTTT');                                                                 // did not agree: one source
  assert.strictEqual(names('DE', ec.map((r, i) => row(i, 900, 500)), en), 'TTTTT');                                 // no longer agrees in this file
  assert.strictEqual(names('DE', ec.map((r, i) => row(i, 500, 500, 1100)), en), 'TTTTT');                           // nor in demand
  assert.deepStrictEqual(I.hourRows({ hourlyFields: FIELDS, countries: { DE: file('DE', ec, en).countries.DE } }).DE.map(r => r.src), Array(5).fill('Energy-Charts'));
  assert.deepStrictEqual(I.hourRows(null), {});
});
test('lineHours: hours in a row with the most generation, the newest of near equals', () => {
  const by = (a, b) => Object.fromEntries(H.slice(a, b).map(h => [h, { gen: 1 }]));
  const C = { A: { genMw: 50, byHour: by(0, 20) }, B: { genMw: 48, byHour: by(1, 21) }, S: { genMw: 2, byHour: by(0, 6) }, X: { byHour: by(0, 24) } };
  assert.deepStrictEqual(I.lineHours(C), H.slice(1, 20));                // one small country less, not 6 hours
  assert.deepStrictEqual(I.lineHours(C, 10), H.slice(10, 20));
  C.A.byHour[H[10]].gen = null; assert.deepStrictEqual(I.lineHours({ A: C.A }), H.slice(0, 10)); // no hour is jumped over
  assert.deepStrictEqual(I.lineHours({}), []);
});
test('sameCountries: whole in every hour, share of the generation, and the largest that is missing first', () => {
  const by = f => Object.fromEntries(H.slice(0, 4).map((h, i) => [h, { gen: f(i) }]));
  const C = { DE: { name: 'Germany', genMw: 60, byHour: by(() => 60) }, NO: { name: 'Norway', genMw: 25, byHour: by(i => i === 2 ? null : 25) },
    BG: { name: 'Bulgaria', genMw: 5, byHour: {} }, FR: { name: 'France', genMw: 10, byHour: by(() => 10) }, XX: { name: 'No figure now', byHour: by(() => 1) } };
  const s = I.sameCountries(C, H.slice(0, 4));
  assert.deepStrictEqual([s.codes, s.n, s.of, s.share, s.enough, s.whole, s.missing], [['DE', 'FR'], 2, 4, .7, true, false, ['Norway', 'Bulgaria']]);
  C.DE.byHour[H[1]].gen = null; assert.strictEqual(I.sameCountries(C, H.slice(0, 4)).enough, false);
  assert.strictEqual(I.sameCountries(C, []).enough, false);
});
test('explain: a line without every country is compared with its own countries, or not at all', () => {
  const same = { n: 24, enough: true, ren: 43, groups: { wind: 52000, solar: 15000 } }, now = { ren: 70, groups: { wind: 90000, solar: 15000 } };
  assert.match(I.explain(now, series, '', same), /^Renewables supply 70 % of the power generated right now; in the 24 countries with figures for every hour it is 43 %, close to their 24-hour average of 4\d %\.$/);
  assert.strictEqual(I.explain(now, series, '', { ...same, enough: false }), 'Renewables supply 70 % of the power generated right now.');
});
test('markers: name the countries when the line is not all of Europe', () => {
  const m = I.markers({ hours: H, series, scope: ' in 24 countries' });
  assert.match(m.find(x => x.kind === 'windPeak').detail, /^Wind output in 24 countries peaked at/);
  assert.match(m.find(x => x.kind === 'renMax').detail, /^The greenest hour in 24 countries: /);
});
test('explain: nothing without a current value', () => {
  assert.strictEqual(I.explain({ ren: null, groups: {} }, series), '');
  assert.strictEqual(I.explain(null, series), '');
});

const flows = {
  DE: { neighbours: [{ id: 'france', code: 'FR' }, { id: 'poland', code: 'PL' }],
    hourly: H.map((h, i) => [h + ':00:00Z', i < 10 ? 1500 : -2500, i === 20 ? 4200 : 100]) },
  FR: { neighbours: [{ id: 'germany', code: 'DE' }], hourly: H.map((h, i) => [h + ':00:00Z', i < 10 ? -1500 : 2500]) }
};
const zh = { 'DE-LU': Object.fromEntries(H.map((h, i) => [h, i === 13 ? -12.4 : 80 + i])), 'NL': Object.fromEntries(H.map((h, i) => [h, i === 13 ? -3 : i === 18 ? 210 : 85])) };
const names = { DE: 'Germany', FR: 'France', PL: 'Poland' };

test('markers: every kind found at the right hour', () => {
  const m = I.markers({ hours: H, series, flows, zh, names, zoneName: z => z });
  const by = Object.fromEntries(m.map(x => [x.kind, x]));
  assert.strictEqual(by.solarPeak.h, '2026-12-21T11');          // 11 and 12 tie: the first hour wins
  assert.strictEqual(by.windPeak.h, '2026-12-21T03');
  assert.strictEqual(by.renMax.chip, 'Most renewable 08:00');   // 08 to 15 tie: the first hour wins
  assert.strictEqual(by.renMin.i, 0);
  assert.strictEqual(by.reversal.h, '2026-12-21T10');
  assert.match(by.reversal.detail, /between Germany and France reversed at 10:00 UTC: Germany now sends 2\.5 GW to France/);
  assert.match(by.flowMax.detail, /4\.2 GW from Poland to Germany at 20:00 UTC/);
  assert.match(by.negative.detail, /below zero in 2 zones; lowest −€12\/MWh in DE-LU at 13:00 UTC/);
  assert.match(by.priceHigh.detail, /€210\/MWh in NL at 18:00/);
  assert.ok(!by.priceLow, 'a negative price replaces the plain "cheapest" marker');
  for (let i = 1; i < m.length; i++) assert.ok(m[i].i >= m[i - 1].i, 'markers in time order');
});
test('markers: a reversal needs real flows both sides (no noise flips)', () => {
  const tiny = { DE: { neighbours: [{ id: 'x', code: 'AT' }], hourly: H.map((h, i) => [h + ':00:00Z', i % 2 ? 150 : -150]) } };
  const m = I.markers({ hours: H, series: [], flows: tiny, zh: {} });
  assert.ok(!m.some(x => x.kind === 'reversal'));
  assert.ok(!m.some(x => x.kind === 'flowMax'), 'a 0.15 GW maximum is not notable');
});
test('markers: hours outside the playback window are ignored', () => {
  const m = I.markers({ hours: H.slice(14), series: series.slice(14), flows, zh, names });
  assert.ok(m.every(x => x.i >= 0 && x.i < 10));
  assert.ok(!m.some(x => x.kind === 'negative'), 'the 13:00 negative price is outside the window');
});
test('markers: an hour on the day before the newest hour says "yesterday"', () => {
  const H2 = H.slice(20).concat(['2026-12-22T00', '2026-12-22T01']);
  const s2 = H2.map((h, i) => ({ h, ren: 30 + i, groups: { wind: 10000 + (i === 1 ? 5000 : 0), solar: 0 } }));
  const m = I.markers({ hours: H2, series: s2, flows: {}, zh: {} });
  assert.match(m.find(x => x.kind === 'windPeak').detail, /at 21:00 UTC yesterday$/);
  assert.match(m.find(x => x.kind === 'renMax').detail, /at 01:00 UTC$/);
});
test('pickChips: the most notable six, in time order', () => {
  const m = I.markers({ hours: H, series, flows, zh, names });
  const c = I.pickChips(m, 6);
  assert.strictEqual(c.length, 6);
  assert.ok(c.some(x => x.kind === 'negative') && c.some(x => x.kind === 'flowMax'));
  for (let i = 1; i < c.length; i++) assert.ok(c[i].i >= c[i - 1].i);
});

const NOW = Date.parse('2026-12-22T15:00:00Z');
test('freshness: no age text when the newest data is within 2 hours', () => {
  const f = I.freshness({ DE: '2026-12-22T14:45:00Z', FR: '2026-12-22T14:30:00Z', PL: '2026-12-22T12:50:00Z', RO: '2026-12-22T10:00:00Z', BG: '2026-12-22T07:45:00Z' }, 31, NOW);
  assert.strictEqual(f.text, 'Data 14:45 UTC · 4 of 31 countries from the last 7 hours');   // RO, 5 h, counts; BG, 7 h 15 min, does not
  assert.strictEqual(f.upToDate, 4);
});
test('picture: the time of the data that makes up most of the generation', () => {
  const rows = [{ t: '2026-12-22T14:45:00Z', mw: 3000 }, { t: '2026-12-22T14:30:00Z', mw: 5000 }, { t: '2026-12-22T01:45:00Z', mw: 60000 }, { t: '2026-12-21T22:00:00Z', mw: 9000 }];
  const p = I.picture(rows, NOW);
  assert.deepStrictEqual([p.old, p.at, p.ago], [true, '01:45 UTC', '13 h ago']);          // two fresh small countries do not make it live
  assert.strictEqual(I.picture([{ t: '2026-12-22T14:30:00Z', mw: 61000 }, ...rows.slice(2)], NOW).old, true);
  assert.strictEqual(I.picture([{ t: '2026-12-22T14:30:00Z', mw: 70000 }, ...rows.slice(2)], NOW).old, false);
  assert.strictEqual(I.picture([{ t: '2026-12-21T22:00:00Z', mw: 5 }], NOW).at, '21 Dec, 22:00 UTC');
  assert.strictEqual(I.picture([], NOW), null); assert.strictEqual(I.picture([{ t: 'x', mw: 5 }, { t: '2026-12-22T14:30:00Z', mw: 0 }], NOW), null);
});
test('explain: old figures are not called "right now"', () => {
  assert.match(I.explain({ ren: 30, groups: {} }, series, 'around 01:45 UTC'), /^Renewables supplied 30 % of the power generated around 01:45 UTC, below/);
});
test('freshness: age shown when everything is older than 2 hours', () => {
  const f = I.freshness({ DE: '2026-12-22T11:00:00Z' }, 31, NOW);
  assert.strictEqual(f.text, 'Data 11:00 UTC (4 h ago) · 1 of 31 countries from the last 7 hours');
  assert.strictEqual(I.freshness({}, 31, NOW), null);
});

const freq = (hz, t) => ({ latest: { timeUtc: t || '2026-12-22T14:58:00Z', hz },
  minutes: Array.from({ length: 60 }, (_, i) => [new Date(Date.parse('2026-12-22T13:59:00Z') + i * 60e3).toISOString().replace('.000', ''), 50 + (i % 5 - 2) / 1000, 49.99, 50.01, 60]) });
test('frequency: normal, below, above and stale', () => {
  const a = I.frequency(freq(50.004), NOW);
  assert.strictEqual(a.mhz, 4); assert.strictEqual(a.level, 'normal'); assert.match(a.meaning, /closely matched/);
  assert.ok(a.spark.length >= 30 && a.spark.length <= 31, 'last 30 minutes only');
  assert.strictEqual(a.ageNote, '');
  const b = I.frequency(freq(49.962), NOW);
  assert.strictEqual(b.mhz, -38); assert.strictEqual(b.level, 'watch'); assert.match(b.meaning, /below 50 Hz: demand is running ahead of supply/);
  assert.strictEqual(I.frequency(freq(50.12), NOW).level, 'alert');
  assert.strictEqual(I.frequency(freq(50, '2026-12-21T10:00:00Z'), NOW), null, 'over a day old: no gauge');
  assert.strictEqual(I.frequency(freq(50, '2026-12-22T11:00:00Z'), NOW).ageNote, '4 h ago');
});

test('utilisation and plants: estimate = installed x utilisation of that fuel in that country', () => {
  const installed = { FR: { gw: { nuclear: 61.4, gas: 12.0, solar: null } }, DE: { gw: { gas: 35.3, coal: 29.7, nuclear: 0 } } };
  const mix = { FR: { nuclear: 46050, gas: 3000, solar: 0 }, DE: { gas: 14120, coal: 20790, nuclear: 0 } };
  const { u, byFuel } = I.utilisation(installed, mix);
  assert.strictEqual(Math.round(u.FR.nuclear * 100), 75);
  assert.ok(!('nuclear' in u.DE), 'no installed capacity: no utilisation, never zero');
  assert.ok(!('solar' in u.FR), 'unknown installed capacity is skipped');
  const gas = byFuel.find(f => f.fuel === 'gas');
  assert.strictEqual(gas.n, 2); assert.strictEqual(Math.round(gas.pct), Math.round(17120 / 47300 * 100));
  const doc = { fields: ['id', 'name', 'country', 'group', 'mw', 'lon', 'lat', 'wiki'],
    rows: [['a', 'Gravelines', 'FR', 'nuclear', 5706, 2.1, 51, null], ['b', 'Belchatow', 'PL', 'coal', 5030, 19, 51, null], ['c', 'Neurath', 'DE', 'coal', 4400, 6.6, 51, null]] };
  const p = I.plantsNow(doc, u, 8);
  assert.deepStrictEqual(p.map(x => x.name), ['Gravelines', 'Neurath'], 'Poland has no utilisation here: skipped');
  assert.strictEqual(Math.round(p[0].est), Math.round(5706 * 0.75));
  const many = { fields: doc.fields, rows: [1, 2, 3, 4].map(i => ['n' + i, 'FR nuclear ' + i, 'FR', 'nuclear', 5000 - i, 0, 0, null]).concat([doc.rows[2]]) };
  assert.deepStrictEqual(I.plantsNow(many, u, 8).map(x => x.name), ['FR nuclear 1', 'FR nuclear 2', 'Neurath'], 'at most 2 per country and fuel');
});

console.log(`${n} tests passed`);
