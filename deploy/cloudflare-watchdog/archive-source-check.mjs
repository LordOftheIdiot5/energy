// One existing scheduled tick, no new cron or public route.
export const FIRST_DIGEST="7871e73a8743f796247a7d51558cec2f29c2362d428d5b30960db632dbe3d1d3";
const CRON="2,17,32,47 * * * *";
const stamp=s=>typeof s==="string"&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s?Date.parse(s):null;
export function queueFirstPortSourceCheck(event,env,ctx,now=Date.now(),log=r=>console.log("CF_M05_FIRST_SOURCE_CHECK",JSON.stringify(r))){
 if(env.ARCHIVE_SOURCE_CHECK_ENABLED!=="1"||env.ARCHIVE_PORT_CANARY_ENABLED!=="0"||env.ARCHIVE_READINESS_ENABLED!=="0"||env.ARCHIVE_FIRST_POINTER_ENABLED!=="0"||env.ARCHIVE_SOURCE_CHECK_DIGEST!==FIRST_DIGEST||!env.OFFICIAL_ARCHIVE)return false;
 const at=stamp(env.ARCHIVE_SOURCE_CHECK_AT),review=stamp(env.ARCHIVE_SOURCE_CHECK_REVIEWED_AT),expiry=stamp(env.ARCHIVE_SOURCE_CHECK_EXPIRES_AT);
 if(at===null||review===null||expiry===null||!Number.isFinite(now)||at%60000!==0||![2,17,32,47].includes(new Date(at).getUTCMinutes())||review>at||review<Date.parse("2026-12-09T03:02:09.288Z")||expiry-at<120000||expiry-review>3600000||now<at||now-at>120000||now>=expiry)return false;
 if(event?.cron!==CRON||!Number.isSafeInteger(event.scheduledTime)||event.scheduledTime<at||event.scheduledTime>=at+60000||event.scheduledTime>now)return false;
 const base={scope:"private-first-source-check-dispatch",scheduledAt:new Date(at).toISOString(),contentSha256:FIRST_DIGEST,publicPublication:false};
 const emit=r=>{try{log({...base,...r});}catch{}};

 const unknown=status=>emit({status,productionWrites:"unknown",providerRequests:"unknown",claimWrites:"unknown",receiptWrites:"unknown"});
 ctx.waitUntil(Promise.resolve().then(()=>env.OFFICIAL_ARCHIVE.runFirstPortSourceCheck()).then(r=>{
  if(r?.scope!=="first-private-port-source-check"||r.publicPublication!==false||r.r2Writes!==0||r.versionWrites!==0||r.pointerWrites!==0)return unknown("interrupted-or-unverified");
  if(r.status==="unchanged-verified"&&r.claimWrites===1&&r.receiptWrites===1&&r.providerRequests===1&&r.productionWrites===2&&r.observations===225&&r.series===15&&/^[a-f0-9]{64}$/.test(r.responseSha||"")&&stamp(r.checkedAt)!==null&&stamp(r.checkedAt)>=at&&stamp(r.checkedAt)<=at+120000&&stamp(r.checkedAt)<expiry)return emit({status:r.status,claimWrites:1,receiptWrites:1,providerRequests:1,productionWrites:2,observations:225,series:15,responseSha:r.responseSha,checkedAt:r.checkedAt});
  if(["disabled","preflight-blocked","already-claimed","already-verified-or-newer"].includes(r.status)&&r.claimWrites===0&&r.receiptWrites===0&&r.providerRequests===0&&r.productionWrites===0)return emit({status:r.status,claimWrites:0,receiptWrites:0,providerRequests:0,productionWrites:0});
  if(["revision-review","addition-review","retain-last-good","capacity-review-required","current-unverified"].includes(r.status)&&r.claimWrites===1&&r.receiptWrites===0&&[0,1].includes(r.providerRequests)&&r.productionWrites===1)return emit({status:r.status,claimWrites:1,receiptWrites:0,providerRequests:r.providerRequests,productionWrites:1,newVersionRequired:r.newVersionRequired===true});
  return unknown("interrupted-or-unverified");
 }).catch(()=>unknown("rpc-failed-review-required")));
 return true;
}
