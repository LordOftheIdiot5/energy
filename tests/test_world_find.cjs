// "Find real power" on known places: the right price area, substations in the same country, no answer outside the Nordic countries. No browser.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
require('../world-map-find.js');
const F = globalThis.NordlFind, root = path.join(__dirname, '..');
(async () => {
  assert.ok(await F.use(JSON.parse(fs.readFileSync(path.join(root, 'data/world-map/nordic-power-v1.json'), 'utf8'))));
  const at = { Oslo: [10.7058, 59.944, 'NO1'], Bergen: [5.33, 60.39, 'NO5'], Kristiansand: [8.0, 58.16, 'NO2'], Trondheim: [10.4, 63.42, 'NO3'], Tromso: [18.95, 69.65, 'NO4'], Lulea: [22.1, 65.6, 'SE1'], Sundsvall: [17.3, 62.39, 'SE2'],
    Stockholm: [18.0, 59.37, 'SE3'], Visby: [18.3, 57.63, 'SE3'], Malmo: [13.0, 55.58, 'SE4'], Helsinki: [24.94, 60.19, 'FI'], Rovaniemi: [25.72, 66.5, 'FI'], Mariehamn: [19.94, 60.1, 'SE3'], Aarhus: [10.2, 56.15, 'DK1'], Copenhagen: [12.5, 55.65, 'DK2'] };
  for (const [name, [x, y, zone]] of Object.entries(at)) assert.equal(F.area(x, y)?.zone, zone, name);
  for (const [name, x, y] of [['Tallinn', 24.75, 59.43], ['St Petersburg', 30.3, 59.95], ['Murmansk', 31.5, 68.9], ['Hamburg', 10, 53.6], ['Flensburg', 9.43, 54.75], ['Gdansk', 18.6, 54.35], ['Paris', 2.35, 48.85], ['far out in the North Sea', 3.2, 56.2]]) { assert.equal(F.area(x, y), null, name); assert.equal(F.near(x, y, 100), null, name); }
  assert.deepEqual([F.area(3.9, 58.6).zone, F.area(3.9, 58.6).sea], ['NO2', true]); assert.equal(F.area(24.13, 65.83).border, 'FI');

  // the larger the need, the higher the voltage; never something too small among the strong ones; nearest first
  const oslo = F.near(10.7058, 59.944, 100); assert.match(oslo.strong[0].name, /Ris/); assert.ok(oslo.strong[0].km < 1);
  const narvik = F.near(17.43, 68.43, 230); assert.match(narvik.strong[0].name, /Kvanndal/); assert.ok(narvik.strong[0].kvs[0] >= 380); assert.ok(narvik.weak.km < narvik.strong[0].km && narvik.weak.circuits === 2);
  const haparanda = F.near(24.13, 65.83, 5); for (const s of haparanda.strong) assert.notEqual(F.area(s.lon, s.lat).country, 'Finland', s.name + ' is across the border');
  for (const [name, [x, y]] of Object.entries(at)) for (const mw of [5, 60, 150, 400, 2500]) {
    const r = F.near(x, y, mw); assert.ok(r.strong.every(s => s.kvs[0] >= r.need.kv), name); assert.ok(F.carry(r.need.kv) * r.need.circuits >= mw, name); assert.ok(r.strong.every((s, i, a) => !i || a[i - 1].km <= s.km), name); if (r.line) assert.ok(r.line.kv >= r.need.kv, name);
  }
  assert.deepEqual([10, 60, 61, 150, 400, 1000, 2500].map(m => [F.need(m).kv, F.need(m).circuits]), [[45, 1], [45, 1], [100, 1], [100, 1], [200, 1], [380, 1], [380, 3]]);
  // Oslo to Bergen is about 305 km
  assert.ok(Math.abs(F.km([10.75, 59.91], [5.32, 60.39]) - 305) < 5);

  // prices: this hour only, in EUR per MWh, from both kinds of rows; stale or missing hours give none
  const t = Date.parse('2026-12-23T10:20:00Z'), hours = ['2026-12-23T09:00:00Z', '2026-12-23T10:00:00Z', '2026-12-23T11:00:00Z'];
  const e = { zones: [{ zone: 'NO1', stale: false, displaySource: 'A', today: { hourStartsUtc: hours, eur: [.1, .2, .3] } }, { zone: 'NO2', stale: true, today: { hourStartsUtc: hours, eur: [1, 1, 1] } }],
    europe: [{ zone: 'FI', stale: false, priceSource: 'B', intervalSeconds: 900, startsUtc: ['2026-12-23T10:00:00Z', '2026-12-23T10:15:00Z'], cents: [1, -2] }],
    grid: { source: 'S', checkedAt: '2026-12-23T07:20:00Z', byCountry: { NO: { hydro: 90, wind: 10, consumption: 80 } } }, reservoirs: { week: 50, zones: { NO1: { fill: .618, normal: .7225 } } } };
  const p = F.price(e, 'NO1', t); assert.equal(p.now, 200); assert.ok(Math.abs(p.mean - 200) < 1e-9); assert.equal(p.source, 'A'); assert.equal(F.price(e, 'FI', t).now, -20);
  assert.equal(F.price(e, 'NO2', t), null); assert.equal(F.price(e, 'NO1', t + 5 * 3600e3), null); assert.equal(F.price(null, 'NO1', t), null);
  const s = F.supply(e, 'Norway', t); assert.deepEqual([s.makes, s.uses, s.top[0][0], s.hours], [100, 80, 'hydro', 3]); assert.equal(F.supply(e, 'Finland', t), null);
  // Denmark comes from Energinet with its own time, not from the overview's
  // Sweden: Statnett's own figure is wrong and never shown; made plus net import instead, called an estimate, or not known
  const se = { grid: { ...e.grid, byCountry: { SE: { hydro: 12000, nuclear: 6000, consumption: 20500 } }, since: { SE: '2026-12-23T10:10:00Z' }, flows: [{ from: 'SE4', to: 'DK2', mw: 4500 }, { from: 'NO4', to: 'SE1', mw: 500 }, { from: 'SE1', to: 'SE2', mw: 3000 }] } };
  const w = F.supply(se, 'Sweden', t); assert.deepEqual([w.makes, w.uses, w.usesKind, w.usesGive], [18000, 14000, 'estimated', 900]); assert.equal(s.usesKind, 'measured');
  for (const g of [{ flows: [] }, { flows: undefined }, { flowsUnconfirmed: [{ areas: ['SE4', 'PL'], mw: 300 }] }, { flows: [{ from: 'SE4', to: 'DK2', mw: null }] }]) { const x = F.supply({ grid: { ...se.grid, ...g } }, 'Sweden', t); assert.deepEqual([x.makes, x.uses, x.usesKind], [18000, null, 'unknown']); }
  assert.equal(F.supply({ grid: { ...se.grid, flowsUnconfirmed: [{ areas: ['NO2', 'DK1'], mw: 300 }] } }, 'Sweden', t).uses, 14000, 'a border of another country does not matter');
  const dk = { grid: { ...e.grid, byCountry: { DK: { wind: 80, thermal: 20, consumption: 90 } }, since: { DK: '2026-12-23T10:10:00Z' }, denmark: { source: 'Energinet' } } }, d = F.supply(dk, 'Denmark', t);
  assert.deepEqual([d.source, d.top[0][0], Math.round(d.hours * 60)], ['Energinet', 'wind', 10]);
  assert.equal(F.supply({ grid: { ...dk.grid, denmark: undefined } }, 'Denmark', t), null);
  assert.ok(Math.abs(F.water(e, 'NO1').fill - 61.8) < 1e-9); assert.equal(F.water(e, 'SE1'), null);
  console.log('PASS find');
})().catch(e => { console.error(e); process.exit(1); });
