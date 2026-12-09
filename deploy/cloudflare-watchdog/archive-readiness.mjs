// Exactly one configured scheduled minute, read-only RPC. No writes or retry.
const CRON="2,17,32,47 * * * *";
const SHA=/^[0-9a-f]{64}$/;
function time(v){
 if(typeof v!=="string"||!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v)return null;
 return Date.parse(v);
}
function readinessDecision(event,env,now){
 if(env?.ARCHIVE_READINESS_ENABLED!=="1")return "disabled";
 const at=time(env.ARCHIVE_READINESS_AT),review=time(env.ARCHIVE_BUDGET_REVIEWED_AT);
 if(at===null||!Number.isFinite(now)||new Date(at).getUTCMinutes()!==17||at%60000!==0)return "invalid-window";
 if(now<at||now-at>120000)return "outside-window";
 if(event?.cron!==CRON)return "cron-mismatch";
 const scheduled=event?.scheduledTime;
 if(!Number.isSafeInteger(scheduled)||scheduled<at||scheduled>=at+60000||scheduled>now)return "scheduled-minute-mismatch";
 if(review===null||review>at||now-review>3600000)return "budget-window";
 if(!SHA.test(env.ARCHIVE_EXPECTED_RECEIPT||""))return "receipt-config";
 if(!env.OFFICIAL_ARCHIVE)return "missing-service-binding";
 return "due";
}
export function readinessDue(event,env,now=Date.now()){
 return readinessDecision(event,env,now)==="due";
}
export function queueArchiveReadiness(event,env,ctx,now=Date.now(),log=r=>console.log("CF_M04_ARCHIVE_READINESS",JSON.stringify(r))){
 const decision=readinessDecision(event,env,now);
 const safeLog=r=>{try{log(r)}catch{}};
 if(decision!=="due"){
  // Log only inside the armed two-minute window; no recurring skip logs.
  const at=time(env?.ARCHIVE_READINESS_AT);
  if(env?.ARCHIVE_READINESS_ENABLED==="1"&&at!==null&&Number.isFinite(now)&&now>=at&&now-at<=120000){
   safeLog({scope:"private-archive-readiness-only",status:"skipped",reason:decision,scheduledOffsetMs:Number.isSafeInteger(event?.scheduledTime)?event.scheduledTime-at:null,storageWrites:0});
  }
  return false;
 }
 const base={scope:"private-archive-readiness-only",scheduledAt:new Date(event.scheduledTime).toISOString(),configuredMinute:env.ARCHIVE_READINESS_AT,scheduledOffsetMs:event.scheduledTime-time(env.ARCHIVE_READINESS_AT),storageWrites:0};
 ctx.waitUntil(Promise.resolve().then(()=>env.OFFICIAL_ARCHIVE.storageStatus()).then(r=>{
  const valid=r?.scope==="private-official-archive-readiness"&&r.status==="readiness-verified"&&r.expandedSchemaVerified===true&&r.receiptSha===env.ARCHIVE_EXPECTED_RECEIPT&&time(r.receiptCheckedAt)!==null&&Date.parse(r.receiptCheckedAt)<=now&&now-Date.parse(r.receiptCheckedAt)<=86400000&&r.ordinaryArchiveReceiptRows===26&&r.canaryEnabled===false&&r.storageWrites===0&&r.publicPublication===false;
  if(!valid)return safeLog({...base,status:"readiness-not-verified"});
  safeLog({...base,status:"verified",receiptSha:r.receiptSha,receiptCheckedAt:r.receiptCheckedAt,ordinaryArchiveReceiptRows:r.ordinaryArchiveReceiptRows,canaryEnabled:false});
 }).catch(()=>safeLog({...base,status:"rpc-failed"})));
 return true;
}
