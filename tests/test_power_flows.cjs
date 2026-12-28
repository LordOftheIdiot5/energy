// The rules of the flow page: borders by hour, each border once, no total with a border missing, never zero for a missing hour
const assert = require('node:assert/strict'), F = require('../power-flows.js');
const f = (neighbours, latest, hourly, missing) => ({ source: 'ENTSO-E', intervalMinutes: 60, neighbours: neighbours.map(c => ({ id: c, code: c })), missing: missing || [], latest, hourly });
const T = '2026-12-27T00:00:00Z', Y = '2026-12-26T00:00:00Z', now = Date.parse('2026-12-27T02:00:00Z');
const eg = { flows: {}, backup: { flows: {
  CH: f(['DE', 'IT'], { timeUtc: T, netImportMw: 1000, byNeighbourMw: { DE: 3000, IT: -2000 } }, [[Y, 2500, 500], ['2026-12-26T23:00:00Z', null, -1500], [T, 3000, -2000]]),
  DE: f(['CH'], { timeUtc: '2026-12-26T23:00:00Z', netImportMw: -3100, byNeighbourMw: { CH: -3100 } }, [[T, -3100]]),
  BG: f(['GR', 'TR'], { timeUtc: T, netImportMw: null, byNeighbourMw: { GR: 200 } }, [[T, 200, null]], ['TR']) } } };
const B = F.borderHours(eg, 'CH'); assert.deepEqual(B.rows.map(r => r.net), [3000, null, 1000], 'an hour with a missing border has no total'); assert.equal(B.rows[1].by.DE, null); assert.equal(F.borderHours(eg, 'XX'), null);
assert.equal(F.borderHours(eg, 'BG').rows[0].net, null); const H = F.byHour(eg); assert.deepEqual(Object.keys(H['2026-12-27T00']).sort(), ['BG-GR', 'CH-DE', 'CH-IT'], 'each border once'); assert.equal(H['2026-12-27T00']['CH-DE'].mw, 3000); assert.equal(H['2026-12-26T23']['CH-DE'], undefined);
const L = F.borders(eg, now); assert.deepEqual(L.map(x => [x.from, x.to, x.mw, x.was]), [['DE', 'CH', 3000, 2500], ['CH', 'IT', 2000, -500], ['GR', 'BG', 200, null]], 'the newest of two countries counts; the day before in the same direction: minus is the other way'); assert.equal(F.borders(eg, now + 9 * 3600e3).length, 0, 'old figures are not now');
assert.deepEqual(F.nets(eg, now).map(x => x.k), ['CH', 'DE'], 'no total for Bulgaria: the border with Turkey is missing'); assert.deepEqual(F.even([{ t: 0, v: 5 }, { t: 20, v: 0 }], 0, 40, 10), [5, null, 0, null]);
const real = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '../data/europe-grid-v1.json'), 'utf8')); Object.values(F.byHour(real)).forEach(h => Object.values(h).forEach(x => assert.ok(x.mw >= 0 && x.mw < 20000 && x.from !== x.to)));
// prices: the hour that runs now, lowest and highest zone, null when there is none
const R = require('../prices-answer.js'), hr = ['2026-12-27T02:00:00Z'], z = (zone, eur) => ({ zone, today: { hourStartsUtc: hr, eur: [eur] } }), d = { zones: [z('NO1', .06), z('NO4', -.002)] };
const q = F.price(R, d, 'NO', now + 6e5); assert.deepEqual([q.lo, q.hi, q.n, q.of], [-2, 60, 2, 5]); assert.equal(F.price(R, d, 'NO', now + 36e5), null); assert.equal(F.price(R, d, 'SE', now), null); assert.equal(F.price(null, d, 'NO', now), null);
// Britain's CO2: only finished half-hours the operator has reported, never its forecast, and "now" only while it is fresh
const c = (h, actual, forecast = 99) => ({ fromUtc: `2026-12-27T${h}:00Z`, toUtc: `2026-12-27T${h}:30Z`, actual, forecast }), cd = rows => ({ units: 'gCO2/kWh', rows }), at = h => Date.parse(`2026-12-27T${h}:45:00Z`);
const cg = F.carbon(cd([c('00', 41), c('01', 0), c('02', null), c('03', 50)]), at('02')); assert.deepEqual([cg.now.g, cg.lo, cg.hi, cg.rows.length], [0, 0, 41, 2], 'zero is a figure, a missing one is not'); assert.equal(F.carbon(cd([c('00', 41)]), at('09')).now, null); assert.equal(F.carbon(cd([c('00', 41)]), at('09')).last.g, 41);
assert.equal(F.carbon(cd([c('02', null)]), at('02')), null); assert.equal(F.carbon(null, at('02')), null); assert.equal(F.carbon({ units: 'x', rows: [c('00', 41)] }, at('02')), null);
console.log('PASS rules of the flow page');
