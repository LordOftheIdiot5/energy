// The hour simulation (world-map-hours.js) against cases worked out by hand. How it does against real days: docs/HOUR-SIM-TEST.md.
const assert = require('node:assert/strict'), path = require('node:path');
require(path.join(__dirname, '..', 'world-map-hours.js'));
const H = globalThis.NordlHours, near = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m || ''} ${a}, expected ${b} within ${d}`);
const exact = { ...H.RULES, gap: 1e-4, soft: 1e-6, room: 1, total: 1 }, plant = (p, q, slope, min = 0, max = 1000) => ({ p, q, slope, min, max });

// one area short of 100 MW; its plant makes 80 at 50 euro and 2 MW more per euro: 20 MW more is 10 euro more
let r = H.solve([{ net: -100, flex: [plant(50, 80, 2)] }], [], null, exact);
near(r.price[0], 60, .01); near(r.flex[0][0], 100, .01);

// two equal areas, 40 MW more used in the first. Open border: each makes 20 more, so both 10 euro dearer, and 20 MW crosses
const two = (cap, more = 40) => H.solve([{ net: -100 - more, flex: [plant(50, 100, 2)] }, { net: -100, flex: [plant(50, 100, 2)] }], [{ a: 1, b: 0, there: cap, back: cap }], null, exact);
r = two(1000); near(r.price[0], 60, .01); near(r.price[1], 60, .01); near(r.flow[0], 20, .01);
// a border of 5 MW: the second area makes 5 more (2.5 euro), the first 35 more (17.5 euro)
r = two(5); near(r.price[0], 67.5, .01); near(r.price[1], 52.5, .01); near(r.flow[0], 5, .001);
// 40 MW less used turns it round
r = two(5, -40); near(r.flow[0], -5, .001); near(r.price[0], 32.5, .01);

// a country outside sells at 55: own plants go up 10 MW (5 euro), the other 30 MW is bought
r = H.solve([{ net: -140, flex: [plant(50, 100, 2)] }], [{ a: 0, b: null, there: 100, back: 100, price: 55 }], null, exact);
near(r.price[0], 55, .01); near(r.flex[0][0], 110, .02); near(r.flow[0], -30, .02);
// a plant already at its most cannot help: the next one sets the price (30 MW more at 1 MW per euro)
r = H.solve([{ net: -130, flex: [plant(50, 100, 5, 0, 100), plant(80, 0, 1, 0, 50)] }], [], null, exact);
near(r.price[0], 110, .01); near(r.flex[0][0], 100, .001);

// ---- a made-up month: price 40 by night and 60 by day; NO1 hydro 80 and 120 MW (so 2 MW per euro), NO2 heat plants the same, everyone else idle
const DAYS = 32, hours = DAYS * 24, row = f => Array.from({ length: hours }, (_, h) => f(h % 24)), light = k => k >= 12;
const world = borders => ({ schemaVersion: 1, startUtc: '2026-01-01T00:00:00Z', hours, outside: {}, borders,
  areas: Object.fromEntries(H.AREAS.map(a => { const on = a === 'NO1' || a === 'NO2', made = row(k => on ? light(k) ? 120 : 80 : 0), none = row(() => 0);
    return [a, { price: row(k => light(k) ? 60 : 40), use: made, hydro: a === 'NO1' ? made : none, heat: a === 'NO2' ? made : none, wind: none, solar: none, nuclear: none, other: none, low: row(() => -500), high: row(() => 500) }]; })) });
const open = { a: 'NO1', b: 'NO2', flowIs: 'measured', there: row(() => 300), back: row(() => 300), flow: row(() => 0) }, at = 30 * 24;
let d = world([]);
// what is learnt: 2 MW per euro around 50 euro and 100 MW, never outside what was seen
const learnt = H.learn(d, at)[0][0]; near(learnt.slope, 2, 1e-9); near(learnt.p, 50, 1e-9); near(learnt.q, 100, 1e-9); assert.deepEqual([learnt.min, learnt.max], [80, 120]);
// nothing after the day begins is read
const later = world([]); later.areas.NO1.hydro.fill(9999, at); assert.deepEqual(H.learn(later, at)[0][0], learnt);

// 20 MW of new use in NO1 alone at night: hydro gives it, 10 euro dearer; by day it is already at its most, so no more hydro
let w = H.whatIf(d, at, [{ area: 'NO1', type: 'use', mw: 20 }], { rules: exact, research: true });
near(w.change.NO1.hydro[0], 20, .01); near(w.change.NO1.price[0], 10, .01); near(w.change.NO1.hydro[12], 0, .01); near(w.change.NO1.water, 240, .5);
near(w.change.NO2.hydro[0], 0, 1e-6); assert.equal(w.real.NO1.price[0], 40);

// with an open border the new use is shared: 10 MW from NO1's water, 10 MW from NO2's heat plants
d = world([open]); w = H.whatIf(d, at, [{ area: 'NO1', type: 'use', mw: 20 }], { rules: exact, research: true });
near(w.change.NO1.hydro[0], 10, .01); near(w.change.NO2.heat[0], 10, .01); near(w.change.NO1.balance[0], -10, .01); near(w.change.NO2.balance[0], 10, .01);
assert.equal(w.flows[0].change[0], null, 'no measured shares for this border: said as unknown');
// with shares known: half of what NO1 sends goes this way, so 10 MW less sent is 5 MW less
w = H.whatIf({ ...d, split: { 'NO1-NO2': { share: { NO1: .5 } } } }, at, [{ area: 'NO1', type: 'use', mw: 20 }], { rules: exact, research: true }); near(w.flows[0].change[0], -5, .01);
// keep the water: by the end of the day NO1's reservoirs hold what they would have held, so the heat plants made it
w = H.whatIf(d, at, [{ area: 'NO1', type: 'use', mw: 10 }], { water: 'keep', rules: exact, research: true });
near(w.change.NO1.water, 0, 1.5); assert.ok(w.change.NO2.heat.reduce((a, b) => a + b, 0) > 100);
// taking nothing changes nothing; a plant is the mirror of a user
w = H.whatIf(d, at, [], { rules: exact, research: true }); near(Math.max(...w.change.NO1.hydro.map(Math.abs)), 0, 1e-9);
w = H.whatIf(d, at, [{ area: 'NO1', type: 'steady', mw: 20 }], { rules: exact, research: true }); near(w.change.NO1.hydro[12], -10, .01);

// what a site adds: 100 MW at half load takes 50; a 10 MW two-hour battery fills twice and gives 85% back
let x = H.extra(d, at, [{ area: 'NO1', type: 'use', mw: 100, load: 50 }]); assert.equal(x.mw[0][3], -50);
x = H.extra(d, at, [{ area: 'NO2', type: 'battery', mw: 10, hours: 2 }]).mw[1]; near(x.reduce((a, b) => a + b, 0), -20 + 17, 1e-9); assert.ok(x[0] === -10 && x[23] === 8.5);
// wind follows the area's own wind; where there is none, that is said and nothing is made up
assert.equal(H.extra(d, at, [{ area: 'NO1', type: 'wind', mw: 100 }]).notes.length, 1); assert.equal(H.extra(d, at, [{ area: 'XX', type: 'use', mw: 5 }]).notes.length, 1);
d.areas.NO1.wind = row(k => k === 5 ? 200 : 100); x = H.extra(d, at, [{ area: 'NO1', type: 'wind', mw: 60 }]).mw[0]; near(x[5], 60, 1e-9); near(x[6], 30, 1e-9);
// an hour a source lacks stays empty
d = world([open]); d.areas.FI.use[at + 3] = null; w = H.whatIf(d, at, [{ area: 'NO1', type: 'use', mw: 20 }], { rules: exact, research: true }); assert.equal(w.change.NO1.hydro[3], null); assert.ok(w.change.NO1.hydro[4] > 0);

// what failed the test against real days is left out unless asked for: no price, no flows, no plants; the balance only where it passed, with its usual miss
w = H.whatIf(d, at, [{ area: 'NO1', type: 'use', mw: 20 }]); assert.deepEqual(Object.keys(w.change.NO1), ['added', 'balance', 'miss']); assert.equal(w.change.NO1.miss, 118);
assert.equal(w.change.NO2.balance, null); assert.equal(w.flows[0].change, null); assert.equal(w.change.NO1.added[4], -20);
console.log('world hours: ok');
