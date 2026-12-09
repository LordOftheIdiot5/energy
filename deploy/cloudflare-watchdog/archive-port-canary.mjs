// One approved minute, no new cron, no retry. Worker owns durable arbitration and write authorization.
import {readinessDue} from "./archive-readiness.mjs";
export const PORT_DIGEST="7871e73a8743f796247a7d51558cec2f29c2362d428d5b30960db632dbe3d1d3";
export function queuePortCanary(event,env,ctx,now=Date.now(),log=r=>console.log("CF_M04_PORT_CANARY",JSON.stringify(r))){
 if(env.ARCHIVE_PORT_CANARY_ENABLED!=="1"||env.ARCHIVE_PORT_EXPECTED_DIGEST!==PORT_DIGEST)return false;
 const gate={ARCHIVE_READINESS_ENABLED:"1",ARCHIVE_READINESS_AT:env.ARCHIVE_PORT_CANARY_AT,ARCHIVE_BUDGET_REVIEWED_AT:env.ARCHIVE_PORT_BUDGET_REVIEWED_AT,ARCHIVE_EXPECTED_RECEIPT:env.ARCHIVE_PORT_EXPECTED_RECEIPT,OFFICIAL_ARCHIVE:env.OFFICIAL_ARCHIVE};
 if(!readinessDue(event,gate,now))return false;
 const base={scope:"private-port-canary-dispatch",scheduledAt:new Date(event.scheduledTime).toISOString(),contentSha256:PORT_DIGEST};
 const safeLog=r=>{try{log(r)}catch{}};
 ctx.waitUntil(Promise.resolve().then(async()=>{
  const ready=await env.OFFICIAL_ARCHIVE.storageStatus();
  if(ready?.scope!=="private-official-archive-readiness"||ready.status!=="readiness-verified"||ready.expandedSchemaVerified!==true||ready.receiptSha!==gate.ARCHIVE_EXPECTED_RECEIPT||ready.ordinaryArchiveReceiptRows!==26||ready.canaryEnabled!==true||ready.storageWrites!==0||ready.publicPublication!==false)return safeLog({...base,status:"preflight-not-verified",canaryInvoked:false,productionWrites:0});
  // New method name cannot invoke the old unguarded RPC.
  const r=await env.OFFICIAL_ARCHIVE.runPortCanaryOnce();
  if(r?.status==="canary-complete"&&r.scope==="single-port-version-storage-canary"&&r.contentSha256===PORT_DIGEST&&/^[a-f0-9]{64}$/.test(r.responseSha256||"")&&r.observations===225&&r.series===15&&r.bytes===9615&&r.expandedSchemaVerified===true&&r.ordinaryArchiveReceiptVerified===true&&r.ordinaryArchiveReceiptRows===26&&r.claimObjectsCreated===1&&r.claimPutAttempts===1&&r.first?.readbackVerified===true&&r.repeat?.readbackVerified===true&&r.repeat.putAttempts===0&&r.repeat.insertAttempts===0&&r.first.objectsCreated===1&&r.first.versionsCreated===1&&r.productionWrites===3&&r.pointerWrites===0&&r.publicPublication===false)return safeLog({...base,status:"verified",canaryInvoked:true,responseSha256:r.responseSha256,observations:r.observations,series:r.series,bytes:r.bytes,claimObjectsCreated:1,objectsCreated:1,versionsCreated:1,productionWrites:3,pointerWrites:0,publicPublication:false});
  const status=["disabled","already-indexed-review-required","claim-already-exists-review-required"].includes(r?.status)&&((r?.productionWrites??r?.storageWrites)===0)?r.status:"interrupted-or-unverified";
  safeLog({...base,status,canaryInvoked:true,productionWrites:status==="interrupted-or-unverified"?"unknown":0});
 }).catch(()=>safeLog({...base,status:"rpc-failed-review-required",productionWrites:"unknown"})));
 return true;
}
