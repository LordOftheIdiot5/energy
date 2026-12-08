import test from "node:test";
import assert from "node:assert/strict";
import {coverage,signals,sourceHealth,probeStockwatch} from "./stockwatch-health.mjs";
import {snapshot,now,mockFetch} from "./stockwatch-health-fixture.mjs";
test("snapshot coverage and exact monitored baseline",()=>{
 const d=snapshot().coverage;assert.deepEqual(coverage(d),{severity:"ok",listings:500,priced:152,missing:348,monitored:139});
 d.records[0].id=d.records[1].id;assert.throws(()=>coverage(d),/coverage-reconciliation/);
});
test("no lost monitored prices or inconsistent count",()=>{
 const d=snapshot().coverage;d.records[0].priceStatus="missing";d.summary.priced--;d.summary.missingPrice++;
 assert.throws(()=>coverage(d),/coverage-regression/);
 d.summary.priced++;assert.throws(()=>coverage(d),/coverage-reconciliation/);
});
test("freshness parity, invalid timestamp and exact stale thresholds",()=>{
 const d=snapshot().signals;assert.equal(signals(d,now).ageHours,0.2);
 for(const [date,status] of [["2026-12-08T10:15:00Z","ok"],["2026-12-08T10:14:59Z","warning"],["2026-12-04T13:14:59Z","critical"]]){
  assert.equal(signals({...d,generated:date},now).severity,status);
 }
 assert.throws(()=>signals({...d,generated:"2026-12-09T00:00:00Z"},now),/signals-contract/);
 assert.throws(()=>signals({...d,generated:"invalid"},now),/signals-timestamp/);
 assert.equal(signals({...d,generated:"2026-12-05T09:00:00Z"},Date.parse("2026-12-05T18:00:00Z")).severity,"warning");
});
test("degraded source metadata no raw private content",()=>{
 assert.deepEqual(sourceHealth(snapshot().sourceHealth),{severity:"warning",status:"degraded_or_unconfirmed",comparable:4,unconfirmed:132});
 assert.equal(sourceHealth({priceFreshness:{status:"coverage_ok"}}).severity,"ok");
 assert.throws(()=>sourceHealth({}),/source-health-schema/);
});
test("three exact fixed GETs, no auth, no retries",async()=>{
 const trace=[];const d=await probeStockwatch(mockFetch(trace),now);
 assert.equal(d.severity,"warning");assert.equal(trace.length,3);
 assert.ok(trace.every(x=>x.method==="GET"&&x.redirect==="manual"&&!x.authorization&&x.url.startsWith("https://stocks.nordl.dev/data/")));
 assert.ok(Object.values(d.checks).every(x=>x.responseBytes>0));assert.equal(d.scheduledIntegration,false);
});
for(const [mode,error] of [["redirect","http-status"],["oversize","response-bound"],["stream-oversize","response-bound"],["invalid-json","invalid-json"]]){
 test(mode+" failure isolated without retry",async()=>{
  const trace=[];const d=await probeStockwatch(mockFetch(trace,mode),now);
  assert.equal(d.checks.coverage.error,error);assert.equal(d.checks.signals.severity,"ok");assert.equal(trace.length,3);
 });
}
test("timeout includes stalled body and independent remaining checks",async()=>{
 const trace=[];const fetcher=mockFetch(trace);
 const d=await probeStockwatch((url,init)=>url.endsWith("listing-coverage-v1.json")?
  Promise.resolve(new Response(new ReadableStream({pull(){return new Promise(()=>{});}}))):fetcher(url,init),now,30);
 assert.equal(d.checks.coverage.error,"timeout");assert.equal(d.checks.signals.severity,"ok");assert.equal(trace.length,2);
});
