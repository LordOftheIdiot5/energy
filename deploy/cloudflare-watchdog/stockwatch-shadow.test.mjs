import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.mjs";
import {queueStockwatchShadow,shadowDue} from "./stockwatch-shadow.mjs";
import {probeStockwatch} from "./stockwatch-health.mjs";
import {mockFetch} from "./stockwatch-health-fixture.mjs";
const at=Date.parse("2026-12-08T13:17:00.000Z"),cron="2,17,32,47 * * * *",event={cron,scheduledTime:at};
const env={STOCKWATCH_SHADOW_ENABLED:"true",STOCKWATCH_SHADOW_AT:new Date(at).toISOString(),
 STOCKWATCH_SHADOW_BUDGET_REVIEWED_AT:new Date(at-60000).toISOString()};
test("default, malformed, missing or stale review fails closed",()=>{
 for(const bad of [{},{...env,STOCKWATCH_SHADOW_ENABLED:true},{...env,STOCKWATCH_SHADOW_AT:"2026-12-08T13:17:00Z"},
  {...env,STOCKWATCH_SHADOW_BUDGET_REVIEWED_AT:undefined},{...env,STOCKWATCH_SHADOW_BUDGET_REVIEWED_AT:"2026-12-07T13:16:59.999Z"},
  {...env,STOCKWATCH_SHADOW_BUDGET_REVIEWED_AT:new Date(at+1).toISOString()}])assert.equal(shadowDue(event,bad,at),false);
 assert.equal(shadowDue(event,env,NaN),false);
});
test("one exact scheduled :17 timestamp with expiry",()=>{
 assert.equal(shadowDue(event,env,at),true);assert.equal(shadowDue(event,env,at+120000),true);
 for(const now of [at-1,at+120001,at+3600000])assert.equal(shadowDue(event,env,now),false);
 for(const c of [{...event,cron:"17 * * * *"},{...event,scheduledTime:at+3600000}])assert.equal(shadowDue(c,env,at),false);
 for(const m of [2,32,47]){
  const t=Date.UTC(2026,11,8,13,m);
  assert.equal(shadowDue({cron,scheduledTime:t},{...env,STOCKWATCH_SHADOW_AT:new Date(t).toISOString(),STOCKWATCH_SHADOW_BUDGET_REVIEWED_AT:new Date(t-60000).toISOString()},t),false);
 }
});
test("disabled path queues nothing",()=>{
 assert.equal(queueStockwatchShadow(event,{}, {waitUntil(){throw Error("unexpected task");}},at,()=>{throw Error("unexpected probe");},()=>{throw Error("unexpected log");}),false);
});
test("eligible shadow uses exactly three fixed reads and one aggregate log",async()=>{
 const tasks=[],logs=[],trace=[];
 assert.equal(queueStockwatchShadow(event,env,{waitUntil:p=>tasks.push(p)},at,(_,now)=>probeStockwatch(mockFetch(trace),now),r=>logs.push(r)),true);
 await Promise.all(tasks);assert.equal(tasks.length,1);assert.equal(trace.length,3);assert.equal(logs.length,1);
 assert.equal(logs[0].mode,"shadow");assert.equal(logs[0].severity,"warning");assert.equal(logs[0].productionEnforcement,false);
 assert.equal(logs[0].budgetReview,"operator_attested_not_live_verified");assert.ok(trace.every(x=>x.method==="GET"&&x.redirect==="manual"&&!x.authorization));
});
test("failure isolated, no exception details",async()=>{
 const tasks=[],logs=[];
 queueStockwatchShadow(event,env,{waitUntil:p=>tasks.push(p)},at,()=>{throw Error("PRIVATE");},r=>logs.push(r));
 await Promise.all(tasks);assert.equal(logs[0].error,"probe-unverified");assert.ok(!JSON.stringify(logs).includes("PRIVATE"));
});
test("disabled scheduled handler retains Energy and Nordic tasks",async()=>{
 const calls=[],tasks=[];
 await worker.scheduled(event,{WATCHDOG:{idFromName:n=>n,get:n=>({fetch:async(url)=>{calls.push([n,new URL(url).pathname]);return Response.json({action:"none"});}})}},{waitUntil:p=>tasks.push(p)});
 await Promise.all(tasks);assert.deepEqual(calls,[["nordic-generation","/nordic-tick"],["energy-production","/tick"]]);assert.equal(tasks.length,1);
 assert.equal((await worker.fetch()).status,404);
});
