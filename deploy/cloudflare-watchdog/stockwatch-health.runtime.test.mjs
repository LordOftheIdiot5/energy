import test from "node:test";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {readFileSync} from "node:fs";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
test("real workerd: bounded Stockwatch shadow probe without external traffic",async()=>{
 const modules=["stockwatch-health-runtime-fixture.mjs","stockwatch-health.mjs","stockwatch-health-fixture.mjs"].map(name=>{
  const path=fileURLToPath(new URL("./"+name,import.meta.url));return {type:"ESModule",path,contents:readFileSync(path,"utf8")};
 });
 const mf=new Miniflare(convertV4MiniflareOptions({modules,compatibilityDate:"2026-11-20"}));
 try{
  for(const [mode,error] of [["normal",null],["redirect","http-status"],["oversize","response-bound"],["stream-oversize","response-bound"],["invalid-json","invalid-json"]]){
   const {result,trace}=await (await mf.dispatchFetch("http://localhost/"+mode)).json();
   assert.equal(trace.length,3);assert.ok(trace.every(x=>x.redirect==="manual"&&!x.authorization));
   assert.equal(result.checks.coverage.error??null,error);
   assert.equal(result.checks.signals.severity,"ok");assert.equal(result.checks.sourceHealth.severity,"warning");
   assert.equal(result.productionEnforcement,false);
  }
 }finally{await mf.dispose();}
});
