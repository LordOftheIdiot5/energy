import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const worker = await readFile(new URL("../workers/nordl-market-data/worker.js", import.meta.url), "utf8");
const start = worker.indexOf("function parseDrivstoffpriser(");
const end = worker.indexOf("\nasync function collectDrivstoffpriser", start);
assert.ok(start >= 0 && end > start, "Drivstoffpriser parser must exist");
const parserSource = worker.slice(start, end);
const context = { DRIVSTOFFPRISER_MAX_AGE_MS: 48 * 60 * 60 * 1000, DRIVSTOFFPRISER_LICENSE: "ODbL-1.0" };
const parse = vm.runInNewContext(parserSource + "\nparseDrivstoffpriser", context);

const now = Date.parse("2026-12-18T12:00:00Z");
const stations = Array.from({length:100},(_,i)=>({
  id:"station-"+i,name:"Station "+i,brand:"Test",address:"Main street",
  city:"Oslo",latitude:59.9+i/10000,longitude:10.7+i/10000
}));
const stationsExport = {exportedAt:"2026-12-18T11:00:00Z",count:100,stations};
const pricesExport = {
  exportedAt:"2026-12-18T11:00:00Z",
  count:2,
  prices:[
    {stationId:"station-1",fuelType:"petrol95",price:19.99,reportCount:3,updatedAt:"2026-12-18T10:30:00Z"},
    {stationId:"station-2",fuelType:"diesel",price:22.49,reportCount:2,updatedAt:"2026-12-14T10:30:00Z"}
  ]
};
const result = parse(stationsExport,pricesExport,now);
assert.equal(result.station_count,100);
assert.equal(result.price_count,1);
assert.equal(result.stale_price_count,1);
assert.equal(result.prices[0].fuel_type,"petrol95");
assert.equal(result.prices[0].price_nok_litre,19.99);
assert.equal(result.license,"ODbL-1.0");

assert.throws(()=>parse({...stationsExport,stations:[...stations,stations[0]]},pricesExport,now),/Duplicate station id/);
assert.throws(()=>parse(stationsExport,{...pricesExport,prices:[{...pricesExport.prices[0],stationId:"unknown"}]},now),/Invalid price record/);
assert.throws(()=>parse(stationsExport,{...pricesExport,prices:[{...pricesExport.prices[0],price:55}]},now),/Invalid price record/);
assert.throws(()=>parse(stationsExport,{...pricesExport,prices:[{...pricesExport.prices[0],updatedAt:"2026-12-18T12:10:00Z"}]},now),/future price timestamp/);
assert.throws(()=>parse({...stationsExport,exportedAt:"2026-12-01T00:00:00Z"},pricesExport,now),/Stale or invalid station export timestamp/);
assert.throws(()=>parse(stationsExport,{...pricesExport,exportedAt:"2026-12-01T00:00:00Z"},now),/Stale or invalid price export timestamp/);
assert.throws(()=>parse({...stationsExport,count:99},pricesExport,now),/export count mismatch/);

const sql = await readFile(new URL("../workers/nordl-market-data/register-drivstoffpriser.sql", import.meta.url),"utf8");
for(const required of ["fuel_stations","fuel_station_prices","fuel_station_price_history","ODbL-1.0-share-alike","publication_allowed=1"])assert.ok(sql.includes(required),required);
console.log("PASS: Drivstoffpriser station identity, ODbL metadata, 48-hour freshness, stale rejection and D1 schema");
