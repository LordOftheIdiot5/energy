// One existing scheduled tick, no provider request, no new cron or public route.
export const FIRST_DIGEST="7871e73a8743f796247a7d51558cec2f29c2362d428d5b30960db632dbe3d1d3";
const CRON="2,17,32,47 * * * *";
const stamp=s=>typeof s==="string"&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s?Date.parse(s):null;
export function queueFirstPortPointer(event,env,ctx,now=Date.now(),log=r=>console.log("CF_M05_FIRST_PRIVATE_POINTER",JSON.stringify(r))){
 if(env.ARCHIVE_FIRST_POINTER_ENABLED!=="1"||env.ARCHIVE_PORT_CANARY_ENABLED==="1"||env.ARCHIVE_READINESS_ENABLED==="1"||env.ARCHIVE_FIRST_POINTER_DIGEST!==FIRST_DIGEST||!env.OFFICIAL_ARCHIVE)return false;
 const at=stamp(env.ARCHIVE_FIRST_POINTER_AT),review=stamp(env.ARCHIVE_FIRST_POINTER_REVIEWED_AT),expiry=stamp(env.ARCHIVE_FIRST_POINTER_EXPIRES_AT);
 if(at===null||review===null||expiry===null||!Number.isFinite(now)||at%60000!==0||![2,17,32,47].includes(new Date(at).getUTCMinutes())||review>at||expiry-at<120000||expiry-review>3600000||now<at||now-at>120000||now>=expiry)return false;
 if(event?.cron!==CRON||!Number.isSafeInteger(event.scheduledTime)||event.scheduledTime<at||event.scheduledTime>=at+60000||event.scheduledTime>now)return false;
 const base={scope:"private-first-pointer-dispatch",scheduledAt:new Date(event.scheduledTime).toISOString(),contentSha256:FIRST_DIGEST,publicPublication:false};
 const emit=r=>{try{log({...base,...r});}catch{}};
 ctx.waitUntil(Promise.resolve().then(()=>env.OFFICIAL_ARCHIVE.promoteFirstPortPointer()).then(r=>{
  if(r?.scope==="first-private-port-pointer"&&r.status==="private-pointer-verified"&&r.contentSha===FIRST_DIGEST&&r.generation===1&&r.pointerWrites===1&&r.providerRequests===0&&r.d1Writes===0&&r.publicPublication===false)return emit({status:"verified",generation:1,pointerWrites:1,providerRequests:0,d1Writes:0});
  if(r?.scope==="first-private-port-pointer"&&["disabled","preflight-blocked-review-required","conflict-review-required"].includes(r.status)&&r.pointerWrites===0&&r.providerRequests===0&&r.d1Writes===0&&r.publicPublication===false)return emit({status:r.status,pointerWrites:0,providerRequests:0,d1Writes:0});
  emit({status:"interrupted-or-unverified",pointerWrites:"unknown"});
 }).catch(()=>emit({status:"rpc-failed-review-required",pointerWrites:"unknown"})));
 return true;
}
