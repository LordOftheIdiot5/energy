// CE15: EIA collector reads the EIA Open Data API v2. Identity and unit checks, string values,
// missing values skipped, date range passed through, key never in errors, fails closed without a key.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../workers/nordl-market-data/worker.js", import.meta.url), "utf8");
const slice = (a, b) => { const i = source.indexOf(a), j = source.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return source.slice(i, j); };
const mapSrc = slice("const EIA_SERIES = {", "\n};") + "\n};";
const fnSrc = slice("export function eiaApiRows", "\nasync function collectEIA(") +
  slice("\nasync function collectEIA(", "\n}\n") + "\n}\n";
const code = (mapSrc + "\n" + fnSrc).replace("export function", "function");

function load(respond) {
  const calls = [];
  const ctx = vm.createContext({
    URLSearchParams, JSON, Number, String, Error, Array,
    isoDate: d => d.toISOString().slice(0, 10), Date,
    getText: async url => { calls.push(url); return respond(url); },
    normalizeRows: (rows, from, positive, to) => rows.filter(r => r.date >= from && r.date <= to && (!positive || r.value > 0)).map(r => [r.date, r.value])
  });
  vm.runInContext(code + "\nthis.collect=collectEIA;", ctx);
  return {collect: (id, from, to, env) => ctx.collect({series_id: id}, from, to, env).then(r => JSON.parse(JSON.stringify(r))), calls};
}
const row = (period, value, series = "EER_EPJK_PF4_RGC_DPG", units = "$/GAL") => ({period, series, units, value});
const body = data => JSON.stringify({response: {total: data.length, data}});
const KEY = "TESTKEY123";

{
  const {collect, calls} = load(() => body([row("2025-01-02", "2.10"), row("2025-01-03", null), row("2025-01-06", "2.25")]));
  assert.deepEqual(await collect("FUEL-JET-USGC", "2025-01-01", "2025-12-31", {EIA_API_KEY: KEY}), [["2025-01-02", 2.1], ["2025-01-06", 2.25]]);
  const u = new URL(calls[0]);
  assert.equal(u.origin + u.pathname, "https://api.eia.gov/v2/petroleum/pri/spt/data/");
  assert.equal(u.searchParams.get("facets[series][]"), "EER_EPJK_PF4_RGC_DPG");
  assert.equal(u.searchParams.get("start"), "2025-01-01");
  assert.equal(u.searchParams.get("end"), "2025-12-31");
  assert.equal(u.searchParams.get("frequency"), "daily");
}
{
  const {collect, calls} = load(() => body([row("2025-01-02", "3.1", "RNGWHHD", "$/MMBTU")]));
  assert.deepEqual(await collect("GAS-HENRY-HUB", "2025-01-01", "2025-01-31", {EIA_API_KEY: KEY}), [["2025-01-02", 3.1]]);
  assert.match(calls[0], /\/v2\/natural-gas\/pri\/fut\/data\//);
}
// Fail closed: wrong series, wrong unit, bad value, bad body, unknown series, no key.
for (const [resp, msg] of [
  [body([row("2025-01-02", "2.1", "EER_EPD2F_PF4_Y35NY_DPG")]), /identity mismatch/],
  [body([row("2025-01-02", "2.1", "EER_EPJK_PF4_RGC_DPG", "$/BBL")]), /unit mismatch/],
  [body([row("2025-01-02", "n/a")]), /Invalid EIA value/],
  [JSON.stringify({error: "x"}), /Invalid EIA API response/]
]) await assert.rejects(load(() => resp).collect("FUEL-JET-USGC", "2025-01-01", "2025-01-31", {EIA_API_KEY: KEY}), msg);
await assert.rejects(load(() => body([])).collect("FUEL-XYZ", "2025-01-01", "2025-01-31", {EIA_API_KEY: KEY}), /Unknown EIA series/);
await assert.rejects(load(() => body([])).collect("FUEL-JET-USGC", "2025-01-01", "2025-01-31", {}), /EIA_API_KEY not configured/);
// The key never appears in an error, even if the transport error echoes the URL.
await assert.rejects(load(url => { throw Error("fetch failed for " + url); }).collect("FUEL-JET-USGC", "2025-01-01", "2025-01-31", {EIA_API_KEY: KEY}),
  e => !String(e.message).includes(KEY) && String(e.message).includes("[key]"));

console.log("PASS: EIA API v2 adapter, identity, units, values, range, key redaction and fail-closed checks");
