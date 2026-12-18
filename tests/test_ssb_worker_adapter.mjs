import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(
  new URL("../workers/nordl-market-data/worker.js", import.meta.url),
  "utf8"
);
const start = source.indexOf("async function collectSSB(");
const end = source.indexOf("\nconst ADAPTERS=", start);
assert.ok(start >= 0 && end > start, "SSB adapter must exist in the Worker source");
const adapterSource = source.slice(start, end);

const periods = [
  "2025M10","2025M11","2025M12","2026M01","2026M02","2026M03","2026M04",
  "2026M05","2026M06","2026M07","2026M08","2026M09","2026M10"
];
const fixture = {
  dimension: {
    PetroleumProd: { category: { index: { "031": 0, "035": 1 } } },
    Tid: { category: { index: Object.fromEntries(periods.map((p, i) => [p, i])) } }
  },
  value: [
    ...periods.map((_, i) => 20 + i / 10),
    ...periods.map((_, i) => 21 + i / 10)
  ]
};
let requests = 0;
const context = {
  AbortSignal,
  fetch: async (url, options) => {
    requests++;
    assert.equal(url, "https://data.ssb.no/api/v0/no/table/09654");
    assert.equal(options.method, "POST");
    const body = JSON.parse(options.body);
    assert.deepEqual(body.query[0].selection.values, ["031", "035"]);
    assert.equal(body.response.format, "json-stat2");
    return { ok: true, json: async () => fixture };
  },
  normalizeRows: rows => rows.map(row => [row.date, row.value])
};
const collectSSB = vm.runInNewContext(adapterSource + "\ncollectSSB", context);

const petrol = await collectSSB({ series_id: "SSB-FUEL-PETROL95" }, "2026-12-04", "2026-12-18");
assert.equal(petrol.length, 13);
assert.deepEqual(petrol[0], ["2025-10-01", 20]);
assert.deepEqual(petrol.at(-1), ["2026-10-01", 21.2]);

const diesel = await collectSSB({ series_id: "SSB-FUEL-DIESEL" }, "2026-12-04", "2026-12-18");
assert.equal(diesel.length, 13);
assert.deepEqual(diesel[0], ["2025-10-01", 21]);
assert.deepEqual(diesel.at(-1), ["2026-10-01", 22.2]);
assert.equal(requests, 2);

await assert.rejects(
  () => collectSSB({ series_id: "SSB-FUEL-UNKNOWN" }, "2026-12-04", "2026-12-18"),
  /Unknown SSB fuel series/
);
console.log("PASS: SSB petrol/diesel JSON-stat2 parsing, period mapping and validation");
