// Exactly one configured scheduled timestamp, read-only RPC. No writes or retry.
const CRON="2,17,32,47 * * * *";
const SHA=/^[0-9a-f]{64}$/;
function time(v){
 if(typeof v!=="string"||!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v)return null;
 return Date.parse(v);
}
export function readinessDue(event,env,now=Date.now()){
 if(env?.ARCHIVE_READINESS_ENABLED!=="1"||event?.cron!==CRON||!Number.isFinite(now)||!SHA.test(env.ARCHIVE_EXPECTED_RECEIPT||"")||!env.OFFICIAL_ARCHIVE)return false;
 const at=time(env.ARCHIVE_READINESS_AT),review=time(env.ARCHIVE_BUDGET_REVIEWED_AT);
 return at!==null&&review!==null&&event.scheduledTime===at&&new Date(at).getUTCMinutes()===17&&at%60000===0&&review<=at&&now-review<=3600000&&now>=at&&now-at<=120000;
}
export function queueArchiveReadiness(event,env,ctx,now=Date.now(),log=r=>console.log("CF_M04_ARCHIVE_READINESS",JSON.stringify(r))){
 if(!readinessDue(event,env,now))return false;
 const base={scope:"private-archive-readiness-only",scheduledAt:new Date(event.scheduledTime).toISOString(),storageWrites:0};
 const safeLog=r=>{try{log(r)}catch{}};
 ctx.waitUntil(Promise.resolve().then(()=>env.OFFICIAL_ARCHIVE.storageStatus()).then(r=>{
  const valid=r?.scope==="private-official-archive-readiness"&&r.status==="readiness-verified"&&r.expandedSchemaVerified===true&&r.receiptSha===env.ARCHIVE_EXPECTED_RECEIPT&&time(r.receiptCheckedAt)!==null&&Date.parse(r.receiptCheckedAt)<=now&&now-Date.parse(r.receiptCheckedAt)<=86400000&&r.ordinaryArchiveReceiptRows===26&&r.canaryEnabled===false&&r.storageWrites===0&&r.publicPublication===false;
  if(!valid)return safeLog({...base,status:"readiness-not-verified"});
  safeLog({...base,status:"verified",receiptSha:r.receiptSha,receiptCheckedAt:r.receiptCheckedAt,ordinaryArchiveReceiptRows:r.ordinaryArchiveReceiptRows,canaryEnabled:false});
 }).catch(()=>safeLog({...base,status:"rpc-failed"})));
 return true;
}
