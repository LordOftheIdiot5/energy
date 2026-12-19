// CE14: Energinet day-ahead adapter. Daily means per Danish delivery day, gaps skipped, negatives kept,
// hourly Elspotprices before 2025-10-01 and 15-minute DayAheadPrices after.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../workers/nordl-market-data/worker.js", import.meta.url), "utf8");
const start = source.indexOf("// ENERGINET DAY-AHEAD PRICES");
const end = source.indexOf("// ==================================================\n// EIA ENERGY PRICES", start);
assert.ok(start >= 0 && end > start, "Energinet adapter must exist in the Worker source");
const adapterSource = source.slice(start, end).replaceAll("export const ", "const ");

const isoDate = d => d.toISOString().slice(0, 10);
function context(responses, calls) {
  return vm.createContext({
    isoDate, URL, JSON, Date, Map, Set, Math, Number, Error, Object, encodeURIComponent,
    getText: async url => { calls.push(url); const r = responses.shift(); assert.ok(r, "unexpected request " + url); return JSON.stringify(r); },
    normalizeRows: (rows, from, positive, to) => rows.filter(r => r.date >= from && r.date <= to).sort((a, b) => a.date < b.date ? -1 : 1).map(r => [r.date, r.value]),
    validDate: d => /^\d{4}-\d{2}-\d{2}$/.test(d)
  });
}
const hours = (day, n, price, key = "HourDK", col = "SpotPriceEUR", step = 60) =>
  Array.from({length: n}, (_, i) => {
    const t = day + "T" + String(Math.floor(i * step / 60)).padStart(2, "0") + ":" + String((i * step) % 60).padStart(2, "0") + ":00";
    return {[key]: t, [key.replace("DK", "UTC")]: t, PriceArea: "DK1", [col]: typeof price === "function" ? price(i) : price};
  });
// Summer time ends: the Danish clock shows 02:00-02:59 twice; UTC times stay unique.
function fallBack(day, perHour, key, col, price) {
  const out = [];
  const utc0 = Date.parse(day + "T00:00:00Z") - 2 * 3600000;
  for (let i = 0; i < 25 * perHour; i++) {
    const u = utc0 + i * 3600000 / perHour, localH = i / perHour < 3 ? Math.floor(i / perHour) : Math.floor(i / perHour) - 1;
    const m = (i % perHour) * 60 / perHour;
    out.push({[key]: day + "T" + String(localH).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":00",
      [key.replace("DK", "UTC")]: new Date(u).toISOString().slice(0, 19), PriceArea: "DK1", [col]: price});
  }
  return out;
}

async function run(responses, series, from, to) {
  const calls = [];
  const ctx = context(responses, calls);
  vm.runInContext(adapterSource + "\nthis.collect=collectEnerginet;this.means=energinetDailyMeans;", ctx);
  return {rows: JSON.parse(JSON.stringify(await ctx.collect({series_id: series}, from, to))), calls, ctx};
}

// Hourly history: a full day, a negative day, a day with a gap (skipped) and a 23-hour DST day.
{
  const records = [...hours("2025-03-28", 24, i => i), ...hours("2025-03-29", 24, -5), ...hours("2025-03-27", 20, 50), ...hours("2025-03-30", 23, 40)];
  const {rows, calls} = await run([{records}], "POWER-DA-DK1", "2025-03-27", "2025-03-30");
  assert.deepEqual(rows, [["2025-03-28", 11.5], ["2025-03-29", -5], ["2025-03-30", 40]]);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /Elspotprices\?start=2025-03-26&end=2025-04-01/);
  assert.match(decodeURIComponent(calls[0]), /"PriceArea":\["DK1"\]/);
}

// Range across the switch: two requests, 15-minute data averaged per day.
{
  const before = {records: hours("2025-09-30", 24, 80)};
  const after = {records: hours("2025-10-01", 96, i => i < 48 ? 100 : 60, "TimeDK", "DayAheadPriceEUR", 15)};
  const {rows, calls} = await run([before, after], "POWER-DA-DK1", "2025-09-30", "2025-10-01");
  assert.deepEqual(rows, [["2025-09-30", 80], ["2025-10-01", 80]]);
  assert.match(calls[0], /Elspotprices\?start=2025-09-29&end=2025-10-02/);
  assert.match(calls[1], /DayAheadPrices\?start=2025-09-30&end=2025-10-03/);
}

// DST fall-back days: 25 hourly / 100 quarter-hour intervals with repeated local times are one valid day.
{
  const {rows, calls} = await run([{records: fallBack("2024-10-27", 1, "HourDK", "SpotPriceEUR", 70)}], "POWER-DA-DK1", "2024-10-27", "2024-10-27");
  assert.deepEqual(rows, [["2024-10-27", 70]]);
  assert.match(decodeURIComponent(calls[0]), /columns=HourUTC,HourDK,/);
  const q = await run([{records: fallBack("2025-10-26", 4, "TimeDK", "DayAheadPriceEUR", 55)}], "POWER-DA-DK1", "2025-10-26", "2025-10-26");
  assert.deepEqual(q.rows, [["2025-10-26", 55]]);
  assert.match(decodeURIComponent(q.calls[0]), /columns=TimeUTC,TimeDK,/);
}

// Fail closed: wrong area, duplicate interval, bad price, unknown series.
for (const [records, msg] of [
  [[{HourDK: "2025-03-28T00:00:00", HourUTC: "2025-03-27T23:00:00", PriceArea: "DK2", SpotPriceEUR: 1}], /Price area mismatch/],
  [[...hours("2025-03-28", 2, 1), ...hours("2025-03-28", 1, 1)], /Duplicate/],
  [[{HourDK: "2025-03-28T00:00:00", PriceArea: "DK1", SpotPriceEUR: 1}], /Invalid Energinet time/],
  [[{HourDK: "2025-03-28T00:00:00", HourUTC: "2025-03-27T23:00:00", PriceArea: "DK1", SpotPriceEUR: "1"}], /Invalid Energinet price/]
]) await assert.rejects(run([{records}], "POWER-DA-DK1", "2025-03-28", "2025-03-28"), msg);
await assert.rejects(run([], "POWER-DA-SE3", "2025-03-28", "2025-03-28"), /Invalid Energinet series/);

// CE19: capture prices. Day-ahead price weighted by settled hourly production per Danish delivery day.
const gen = (day, n, wind, solar = () => null, area = "DK1") => Array.from({length: n}, (_, i) => {
  const t = day + "T" + String(i).padStart(2, "0") + ":00:00";
  return {HourUTC: t, HourDK: t, PriceArea: area, OffshoreWindGe100MW_MWh: wind(i), OnshoreWindGe50kW_MWh: wind(i) === null ? null : 0,
    OffshoreWindLt100MW_MWh: null, OnshoreWindLt50kW_MWh: null, SolarPowerLt10kW_MWh: solar(i), SolarPowerGe10Lt40kW_MWh: null, SolarPowerGe40kW_MWh: null};
});
{
  // Price = hour index. Day 1: wind only in hours 0-11 -> 5.5. Day 2: one hour without settlement -> skipped.
  // Day 3: one hour without price -> skipped. Day 4: a negative volume -> skipped. Day 5: no output at all -> skipped.
  const prices = {records: [...hours("2024-05-01", 24, i => i), ...hours("2024-05-02", 24, 30), ...hours("2024-05-03", 23, 30),
    ...hours("2024-05-04", 24, 30), ...hours("2024-05-05", 24, 30)]};
  const g = {records: [...gen("2024-05-01", 24, i => (i < 12 ? 10 : 0)), ...gen("2024-05-02", 23, () => 5), ...gen("2024-05-03", 24, () => 5),
    ...gen("2024-05-04", 24, i => (i === 3 ? -1 : 5)), ...gen("2024-05-05", 24, () => 0)]};
  const {rows, calls} = await run([prices, g], "POWER-CAPTURE-WIND-DK1", "2024-05-01", "2024-05-05");
  assert.deepEqual(rows, [["2024-05-01", 5.5]]);
  assert.match(calls[1], /ProductionConsumptionSettlement\?start=2024-04-30&end=2024-05-07/);
  assert.match(decodeURIComponent(calls[1]), /columns=HourUTC,HourDK,PriceArea,OffshoreWind.*SolarPowerGe40kW_MWh&/);
  // Solar weights use the solar columns only (self-consumption is never requested).
  const s = await run([{records: hours("2024-05-01", 24, i => i)}, {records: gen("2024-05-01", 24, () => 1, i => (i === 23 ? 2 : 0))}],
    "POWER-CAPTURE-SOLAR-DK1", "2024-05-01", "2024-05-01");
  assert.deepEqual(s.rows, [["2024-05-01", 23]]);
  assert.doesNotMatch(decodeURIComponent(s.calls[1]), /SelfCon/);
}
{
  // 15-minute prices: averaged per complete UTC hour; an hour with three quarters makes the day incomplete.
  const q = hours("2025-11-02", 96, i => (i % 4 === 0 ? 100 : 0), "TimeDK", "DayAheadPriceEUR", 15);
  const {rows} = await run([{records: q}, {records: gen("2025-11-02", 24, () => 7)}], "POWER-CAPTURE-WIND-DK1", "2025-11-02", "2025-11-02");
  assert.deepEqual(rows, [["2025-11-02", 25]]);
  const short = await run([{records: q.filter((_, i) => i !== 5)}, {records: gen("2025-11-02", 24, () => 7)}], "POWER-CAPTURE-WIND-DK1", "2025-11-02", "2025-11-02");
  assert.deepEqual(short.rows, []);
}
{
  // Fall-back day: 25 settled hours, keyed by UTC, form one complete day.
  const p = fallBack("2024-10-27", 1, "HourDK", "SpotPriceEUR", 60);
  const g = p.map(r => ({HourUTC: r.HourUTC, HourDK: r.HourDK, PriceArea: "DK1", OffshoreWindGe100MW_MWh: 3}));
  const {rows} = await run([{records: p}, {records: g}], "POWER-CAPTURE-WIND-DK1", "2024-10-27", "2024-10-27");
  assert.deepEqual(rows, [["2024-10-27", 60]]);
  await assert.rejects(run([{records: p}, {records: [...g, g[0]]}], "POWER-CAPTURE-WIND-DK1", "2024-10-27", "2024-10-27"), /Duplicate/);
  await assert.rejects(run([{records: p}, {records: [{...g[0], OffshoreWindGe100MW_MWh: "3"}]}], "POWER-CAPTURE-WIND-DK1", "2024-10-27", "2024-10-27"), /Invalid Energinet volume/);
}

console.log("PASS: Energinet day-ahead daily means, DST, gaps, negatives, switch and fail-closed checks");
