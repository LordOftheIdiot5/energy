import test from "node:test";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {readFileSync} from "node:fs";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
const fixture=fileURLToPath(new URL("./runtime-fixture.mjs",import.meta.url));
const worker=fileURLToPath(new URL("./worker.mjs",import.meta.url));
test("actual workerd Request construction for snapshot and guarded GitHub dispatch",async()=>{
 const mf=new Miniflare(convertV4MiniflareOptions({modules:[fixture,worker,...["stockwatch-shadow.mjs","stockwatch-health.mjs","stockwatch-health-fixture.mjs","archive-readiness.mjs","archive-port-canary.mjs","archive-first-pointer.mjs","archive-source-check.mjs"].map(name=>fileURLToPath(new URL("./"+name,import.meta.url)))].map(path=>({type:"ESModule",path,contents:readFileSync(path,"utf8")})),compatibilityDate:"2026-11-20"}));
 try{
  const a=await (await mf.dispatchFetch("http://localhost/probe")).json();
  assert.equal(a.age,1);assert.equal(a.trace[0].redirect,"manual");
  assert.equal(a.trace[0].hasCache,false);assert.equal(a.trace[0].hasCf,false);
  const b=await (await mf.dispatchFetch("http://localhost/recover")).json();
  assert.equal(b.action,"dispatch-accepted");assert.equal(b.trace.length,6);
  assert.equal(b.trace[5].method,"POST");
  const shadow=await (await mf.dispatchFetch("http://localhost/shadow")).json();
  assert.equal(shadow.queued,true);assert.equal(shadow.expired,false);assert.equal(shadow.trace.length,3);assert.equal(shadow.receipts.length,1);assert.equal(shadow.receipts[0].mode,"shadow");assert.equal(shadow.receipts[0].severity,"warning");
  const source=await (await mf.dispatchFetch("http://localhost/source-check")).json();
  assert.equal(source.queued,true);assert.equal(source.conflict,false);assert.equal(source.calls,1);
  assert.equal(source.receipts[0].status,"unchanged-verified");assert.equal(source.receipts[0].productionWrites,2);
  const c=await (await mf.dispatchFetch("http://localhost/redirect")).json();
  assert.equal(c.error,"redirect-http-302");assert.equal(c.trace.length,1);
 } finally {await mf.dispose();}
});
