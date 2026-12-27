/* The rules behind gas.html, without a browser: node tests/test_gas_page.cjs. Made-up figures, so nothing here gets old. */
const assert = require('node:assert/strict'), I = require('../gas.js');
let n = 0; const ok = (t, f) => { f(); n++; console.log('ok ' + t); };
const now = Date.parse('2026-12-27T12:00:00Z'), row = (code, name, fullPct, o) => ({ code, name, fullPct, changePct: -.2, twh: 50, date: '2026-12-25', ...o });
const doc = { gasStorage: { countries: [row('EU', 'Europe', 54.84, { twh: 620.4, changePct: .05 }), row('DE', 'Germany', 45), row('NL', 'Netherlands', 45.9, { twh: null, changePct: null }), row('PT', 'Portugal', 95.5, { twh: 3.4 }), row('SE', 'Sweden', 99, { date: '2026-12-10' }), row('XX', 'Nowhere', null)] } };
const S = I.stores(doc, now);

ok('the stores: fullest first, Europe apart, no figure is not a row', () => { assert.deepEqual(S.rows.map(r => r.code), ['SE', 'PT', 'NL', 'DE']); assert.equal(S.eu.pct, 54.84); assert.equal(S.day, '2026-12-25'); });
ok('an old figure is called old and is not the fullest', () => {
  assert.equal(I.store(S, 'SE').old, true); assert.equal(I.store(S, 'DE').old, false); assert.match(I.storeSays(S, 'SE', 'Sweden').join(' '), /were 99% full.*held 50 TWh.*Last known figure, gas day 10 December 2026/);
  assert.equal(I.storeSays(S, 'EU', 'Europe')[0], 'Europe’s gas stores are 54.8% full'); assert.match(I.storeSays(S, 'EU', 'Europe')[1], /620 TWh\. That is 0\.05 percentage points more than the day before\. Fullest is Portugal with 95\.5%, and least full is Germany with 45%\. Gas day 25 December 2026\./);
});
ok('missing amount or change is left out, never zero', () => { const t = I.storeSays(S, 'NL', 'Netherlands').join(' '); assert.match(t, /The gas stores in the Netherlands are 45\.9% full/); assert.doesNotMatch(t, /TWh|points|null|NaN/); });
ok('a country without a level is not called empty', () => assert.match(I.storeSays(S, 'GB', 'Great Britain').join('. '), /no store level for Great Britain\. That does not mean that the stores are empty/));
ok('no file: words, not figures', () => { const E = I.stores(null, now); assert.equal(E.eu, null); assert.deepEqual(E.rows, []); assert.match(I.storeSays(E, 'EU', 'Europe')[0], /no figure/); });

const weeks = { gas: { since: '2026-11-16', days: ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19'], places: [{ code: 'EU', name: 'Europe', pct: [70.2, null, 69, 68.5], twh: [800, null, 780, 770] }, { code: 'DE', name: 'Germany', pct: [null, 60, 59.5, null], twh: [null, null, null, null] }] } };
ok('day by day: a gap stays a gap, empty ends are cut', () => {
  assert.deepEqual(I.daily(weeks, 'EU', 'pct').v, [70.2, null, 69, 68.5]); assert.deepEqual(I.daily(weeks, 'DE', 'pct').days, ['2026-11-17', '2026-11-18']); assert.equal(I.daily(weeks, 'DE', 'twh'), null); assert.equal(I.daily(weeks, 'PL', 'pct'), null);
  assert.equal(I.daysSay(I.daily(weeks, 'EU', 'pct'), 'pct'), 'Europe’s stores went from 70.2% full on 16 November 2026 to 68.5% on 19 November 2026.'); assert.match(I.daysSay(I.daily(weeks, 'EU', 'twh'), 'twh'), /800 TWh .* 770 TWh/);
});

const F = ['gasDay', 'production', 'lng', 'storageWithdrawal', 'imports', 'otherEntry', 'storageInjection', 'finalConsumers', 'distribution', 'exports', 'otherExit', 'status'], day = (d, a) => [d, ...F.slice(1, 11).map(f => a[f] ?? null), 'provisional'];
const flows = o => ({ collectedAt: '2026-12-27T12:00:00Z', rowFields: F, countries: { DE: { name: 'Germany', rows: [day('2026-12-24', { lng: 100, imports: 300 }), day('2026-12-25', { lng: 200, imports: 600, production: 0, exports: 50 }), day('2026-12-26', { lng: 1, imports: 1 })], incomplete: {}, neighbours: { NL: [['2026-12-25', 500, 0]], AT: [['2026-12-25', 0, 50]], PL: [['2026-12-25', 0, 0]], FR: [['2026-12-24', 9, 9]] }, ...o }, UK: { name: 'United Kingdom', rows: [day('2026-12-25', { lng: 500 })], neighbours: {} }, FI: { name: 'Finland', rows: [day('2026-12-25', { lng: 0 })], neighbours: {} }, SI: { name: 'Slovenia', rows: [day('2026-12-25', { imports: 5 })], neighbours: {} } } });
ok('a gas day that is not over and settled is not used', () => assert.equal(I.flow(flows(), 'DE', now).day, '2026-12-25'));
ok('a day with a company missing is not used', () => assert.equal(I.flow(flows({ incomplete: { '2026-12-25': ['lng'] } }), 'DE', now).day, '2026-12-24'));
ok('nothing recent: no figure', () => { assert.equal(I.flow(flows(), 'DE', now + 6 * 86400e3), null); assert.match(I.flowSays(null, 'Germany', 'DE'), /no complete gas day for Germany/); assert.equal(I.flow(flows(), 'NO', now), null); });
ok('in, out and across the borders', () => {
  const f = I.flow(flows(), 'DE', now); assert.deepEqual(f.in, [['Pipelines from other countries', 600], ['LNG', 200], ['Own production', 0]]); assert.deepEqual(f.out, [['Pipelines to other countries', 50]]); assert.deepEqual(f.next.map(x => x.to), ['NL', 'AT']);
  assert.equal(I.flowSays(f, 'Germany', 'DE'), 'On gas day 25 December 2026, 800 GWh came into the network in Germany. The largest part, 75%, came from pipelines from other countries.'); assert.equal(I.near('DE-THE', k => k), 'Germany'); assert.equal(I.near('NL', () => 'Netherlands'), 'Netherlands');
});
ok('no reported source is said, not called zero gas', () => assert.match(I.flowSays({ day: '2026-12-25', in: [], out: [], next: [] }, 'Luxembourg', 'LU'), /do not say where the gas in Luxembourg came from/));
ok('LNG: largest first, Britain by its own code, none reported is not in the list', () => assert.deepEqual(I.lng(flows(), now).map(x => [x.code, x.v]), [['GB', 500], ['DE', 200]]));
ok('supply for Europe: shares of the whole', () => { const s = { d: '2026-12-25', outside: 500, lng: 300, storage: 150, production: 50 }; assert.equal(I.total(s), 1000); assert.equal(I.supplySays(s), '50% of the gas came from pipelines from countries outside, and 30% from LNG. In all it was 1,000 GWh on gas day 25 December 2026.'); assert.match(I.supplySays(null), /no day/); });
ok('small and large numbers', () => { assert.equal(I.gwh(.42), 'under 1 GWh'); assert.equal(I.gwh(0), '0 GWh'); assert.equal(I.gwh(15689), '15,689 GWh'); assert.equal(I.pct(-1.25), '−1.3%'); });
console.log(`${n} rules of the gas page hold`);
