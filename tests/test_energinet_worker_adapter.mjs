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
    isoDate, URL, JSON, Date, Map, Set, Math, Number, Error, encodeURIComponent,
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

console.log("PASS: Energinet day-ahead daily means, DST, gaps, negatives, switch and fail-closed checks");
