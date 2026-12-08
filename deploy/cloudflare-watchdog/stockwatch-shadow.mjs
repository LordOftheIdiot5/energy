// Optional expiring shadow; absent configuration means no extra work.
import {probeStockwatch} from "./stockwatch-health.mjs";
const CRON="2,17,32,47 * * * *";
function utc(value){
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))return null;
 const n=Date.parse(value);return Number.isFinite(n)&&new Date(n).toISOString()===value?n:null;
}
export function shadowDue(event,env,now=Date.now()){
 if(env?.STOCKWATCH_SHADOW_ENABLED!=="true"||event?.cron!==CRON||!Number.isFinite(now))return false;
 const at=utc(env.STOCKWATCH_SHADOW_AT),review=utc(env.STOCKWATCH_SHADOW_BUDGET_REVIEWED_AT);
 if(at===null||review===null||!Number.isSafeInteger(event.scheduledTime)||event.scheduledTime!==at)return false;
 const d=new Date(at);
 return d.getUTCMinutes()===17&&d.getUTCSeconds()===0&&d.getUTCMilliseconds()===0&&
 review<=at&&now-review<=86400000&&now>=at&&now-at<=120000;
}
const defaultLog=r=>console.log("CF_M02_STOCKWATCH_SHADOW",JSON.stringify(r));
export function queueStockwatchShadow(event,env,ctx,now=Date.now(),run=probeStockwatch,log=defaultLog){
 if(!shadowDue(event,env,now))return false;
 const logSafely=r=>{try{log(r)}catch{}};
 const base={schemaVersion:1,scope:"three_public_stockwatch_snapshot_checks_only",
 scheduledAt:new Date(event.scheduledTime).toISOString(),mode:"shadow",productionEnforcement:false,
 budgetReview:"operator_attested_not_live_verified"};
 // One eligible timestamp, not exactly-once if Cloudflare redelivers.
 // No persistent state, alert, recovery, storage or retry.
 ctx.waitUntil(Promise.resolve().then(()=>run(undefined,now)).then(result=>{
  logSafely({...base,checkedAt:result.checkedAt,severity:result.severity,checks:result.checks});
 }).catch(()=>logSafely({...base,severity:"critical",error:"probe-unverified"})));
 return true;
}
