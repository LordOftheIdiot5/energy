import {queueStockwatchShadow} from "./stockwatch-shadow.mjs";
import {queueArchiveReadiness} from "./archive-readiness.mjs";
import {queuePortCanary} from "./archive-port-canary.mjs";
import {queueFirstPortPointer} from "./archive-first-pointer.mjs";
import {queueFirstPortSourceCheck} from "./archive-source-check.mjs";
// Independent watchdog. No public control endpoint; no credentials in source.
const SNAPSHOT="https://energy.nordl.dev/data/energy.json";
const RUNS="https://api.github.com/repos/LordOftheIdiot5/energy/actions/workflows/fetch.yml";
const NORDIC_RUNS="https://api.github.com/repos/LordOftheIdiot5/energy/actions/workflows/nordic-observations.yml";
const MIN=60000, MAX=2_000_000;
const active=["queued","in_progress","pending","waiting","requested"];
// Invoke the runtime fetch on its owning global; never leak URLs (Telegram includes a token).
const runtimeFetch=(url,init)=>globalThis.fetch(url,init);
class Diagnostic extends Error{
  constructor(code){super(code);this.code=code;}
}
function codeOf(e){
  if(e instanceof Diagnostic)return e.code;
  if(e?.name==="AbortError"||e?.name==="TimeoutError")return "timeout";
  if(e?.name==="TypeError")return "runtime-type-error";
  if(e?.name==="SyntaxError")return "invalid-json";
  return "runtime-error";
}
async function request(url,init={},fetcher=runtimeFetch){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),7000);
  try{
    // workerd supports manual/follow, not the standard "error" redirect mode.
    // Never follow redirects carrying GitHub/Telegram credentials.
    const r=await fetcher(url,{...init,redirect:"manual",signal:controller.signal});
    if(r.status>=300&&r.status<400){await r.body?.cancel().catch(()=>{});throw new Diagnostic("redirect-http-"+r.status);}
    return r;
  }
  catch(e){throw new Diagnostic(controller.signal.aborted?"timeout":codeOf(e));}
  finally{clearTimeout(timer);}
}
async function json(response,limit=MAX){
  if(!response.ok)throw new Diagnostic("http-"+response.status);
  let n=0;const chunks=[],reader=response.body.getReader();
  try{while(true){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;if(n>limit)throw new Diagnostic("response-too-large");chunks.push(value);}}
  catch(e){await reader.cancel().catch(()=>{});throw e;}
  const b=new Uint8Array(n);let pos=0;for(const c of chunks){b.set(c,pos);pos+=c.length;}return JSON.parse(new TextDecoder().decode(b));
}
export async function probe(fetcher=runtimeFetch,now=Date.now()){
  let r;
  try {
    // Avoid origin-specific cache extension options: the probe must work
    // through a plain external subrequest before treating the site as unhealthy.
    r=await request(SNAPSHOT,{headers:{"Cache-Control":"no-cache"}},fetcher);
  } catch(e){
    if(codeOf(e)==="runtime-type-error")throw new Diagnostic("snapshot-fetch-type-error");
    throw e;
  }
  let d;
  try {d=await json(r);}catch(e){if(codeOf(e)==="runtime-type-error")throw new Diagnostic("snapshot-body-type-error");throw e;}
  const t=Date.parse(d.generated);
  if(!Number.isFinite(t)||t>now||!Array.isArray(d.zones)||!d.zones.length||!Array.isArray(d.europe))throw new Diagnostic("invalid-snapshot");
  return Math.floor((now-t)/MIN);
}
async function github(env,path,init={},fetcher=runtimeFetch,workflow=RUNS){
  if(!env.GITHUB_DISPATCH_TOKEN)throw new Diagnostic("missing-github-secret");
  const r=await request(workflow+path,{...init,headers:{"Authorization":"Bearer "+env.GITHUB_DISPATCH_TOKEN,"Accept":"application/vnd.github+json","Content-Type":"application/json","User-Agent":"Nordl-energy-watchdog"}},fetcher);
  if(!r.ok)throw new Diagnostic("github-http-"+r.status);
  return r;
}
export async function recover(env,fetcher=runtimeFetch,workflow=RUNS){
  // Fail closed if any active-state read fails. Workflow concurrency handles check/dispatch races.
  for(const status of active){
    const d=await json(await github(env,"/runs?branch=main&status="+status+"&per_page=1",{},fetcher,workflow));
    if(!Number.isInteger(d.total_count)||d.total_count<0)throw new Diagnostic("invalid-run-count");
    if(d.total_count>0)return "already-active";
  }
  const r=await github(env,"/dispatches",{method:"POST",body:JSON.stringify({ref:"main",inputs:{recovery:"true"}})},fetcher,workflow);
  if(![200,204].includes(r.status))throw new Diagnostic("unexpected-dispatch-reply");
  return "dispatch-accepted";
}
async function notify(env,message,fetcher=runtimeFetch){
  if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)throw new Diagnostic("missing-telegram-secrets");
  const r=await request("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:env.TELEGRAM_CHAT_ID,text:message,disable_web_page_preview:true})},fetcher);
  if(!(await json(r,100_000)).ok)throw new Diagnostic("telegram-rejected");
}
export async function tick(state,io,now=Date.now()){
  const diagnostics={};
  let age=null;try{age=await io.probe();}catch(e){diagnostics.snapshot=codeOf(e);}
  state.failures=age===null?(state.failures||0)+1:0;
  // A local runtime incompatibility is *not* evidence of stale Energy data.
  // Do not re-dispatch GitHub or send an Energy outage alert for a broken probe.
  const localProbeError=["snapshot-fetch-type-error","snapshot-body-type-error","runtime-type-error"].includes(diagnostics.snapshot);
  const unhealthy=!localProbeError&&(age===null?state.failures>=2:age>=110);
  const shouldRecover=!localProbeError&&(age===null?state.failures>=2:age>=90);
  const healthy=age!==null&&age<70;
  let action=localProbeError?"probe-unverified":"none";
  if(shouldRecover&&(!state.lastAttempt||now-state.lastAttempt>=30*MIN)){
    state.lastAttempt=now;await io.save(state);
    try{action=await io.recover();}catch(e){action="recovery-check-failed";diagnostics.github=codeOf(e);}
  }
  if(unhealthy&&(!state.alertOpen||now-(state.lastAlert||0)>=120*MIN)){
    try{await io.notify("Nordl Energy freshness alert: "+(age===null?"public snapshot unavailable after repeated checks":age+" min since snapshot generation")+". Recovery: "+action+". https://energy.nordl.dev/");state.alertOpen=true;state.lastAlert=now;}catch(e){action+="; notification-failed";diagnostics.telegram=codeOf(e);}
  }else if(healthy&&state.alertOpen){
    try{await io.notify("Nordl Energy recovered: public snapshot is "+age+" min old. https://energy.nordl.dev/");state.alertOpen=false;}catch(e){action+="; notification-failed";diagnostics.telegram=codeOf(e);}
  }
  await io.save(state);
  return {age,failures:state.failures,action,alertOpen:!!state.alertOpen,diagnostics};
}
// Nordic collection and source vintage are independent from energy.json.
export async function probeNordic(fetcher=runtimeFetch,now=Date.now()){
  const sources={};
  for(const [name,provider,ids,fields] of [["dk","energinet",["DK1","DK2"],["OnshoreWindPower","OffshoreWindPower","SolarPower"]],["fi","fingrid",["181"],["value"]]]){
    try{
      const d=await json(await request("https://energy.nordl.dev/data/"+provider+"-v1.json",{headers:{"Cache-Control":"no-cache"}},fetcher));
      const generated=Date.parse(d.generated);
      if(d.schema_version!==1||d.provider!==provider||d.license!=="https://creativecommons.org/licenses/by/4.0/"||!Array.isArray(d.rows)||d.rows.length>20000||!Number.isFinite(generated)||generated>now+120000)throw new Diagnostic("invalid-nordic-snapshot");
      const latest=ids.map(id=>{
        const times=d.rows.filter(r=>r.id===id&&fields.every(k=>typeof r[k]==="number"&&Number.isFinite(r[k]))&&(name!=="fi"||r.datasetId===181&&r.unit==="MW")).map(r=>Date.parse(r.endTime)).filter(t=>Number.isFinite(t)&&t<=now+120000);
        if(!times.length)throw new Diagnostic("missing-nordic-series");
        return Math.max(...times);
      });
      sources[name]={collectionAge:Math.max(0,Math.floor((now-generated)/MIN)),observationAge:Math.max(0,Math.floor((now-Math.min(...latest))/MIN))};
    }catch(e){sources[name]={error:codeOf(e)};}
  }
  return sources;
}
export async function recoverNordic(env,fetcher=runtimeFetch){return recover(env,fetcher,NORDIC_RUNS);}
export async function tickNordic(state,io,now=Date.now()){
  const sources=await io.probe();
  state.failures=state.failures||{};
  for(const name of ["dk","fi"])state.failures[name]=sources[name].error?(state.failures[name]||0)+1:0;
  const actionable=Object.entries(sources).filter(([name,d])=>d.error?state.failures[name]>=2&&!["runtime-type-error","snapshot-fetch-type-error","snapshot-body-type-error"].includes(d.error):d.collectionAge>=120&&d.observationAge>=180);
  const stale=Object.entries(sources).filter(([name,d])=>d.error?state.failures[name]>=2&&!["runtime-type-error","snapshot-fetch-type-error","snapshot-body-type-error"].includes(d.error):d.observationAge>=360);
  let action="none";const diagnostics={};
  // Respect upstream lag: recent collection with delayed observations does not trigger another acquisition.
  // Two-hour recovery cooldown even after a failed dispatch; active-run checks still mandatory.
  if(actionable.length&&(!state.lastAttempt||now-state.lastAttempt>=120*MIN)){
    state.lastAttempt=now;await io.save(state);
    try{action=await io.recover();}catch(e){action="recovery-check-failed";diagnostics.github=codeOf(e);}
  }
  if(stale.length&&(!state.alertOpen||now-(state.lastAlert||0)>=120*MIN)){
    const msg=stale.map(([name,d])=>name.toUpperCase()+": "+(d.error?"source unavailable":d.observationAge+" min since observation; collection "+d.collectionAge+" min ago")).join("; ");
    try{await io.notify("Nordl Nordic generation freshness alert: "+msg+". Recovery: "+action+". https://energy.nordl.dev/solar-wind.html");state.alertOpen=true;state.lastAlert=now;}catch(e){diagnostics.telegram=codeOf(e);}
  }else if(state.alertOpen&&Object.values(sources).every(d=>!d.error&&d.observationAge<180)){
    try{await io.notify("Nordl Nordic generation recovered. https://energy.nordl.dev/solar-wind.html");state.alertOpen=false;}catch(e){diagnostics.telegram=codeOf(e);}
  }
  await io.save(state);
  return {sources,action,alertOpen:!!state.alertOpen,diagnostics};
}

export class Watchdog{
  constructor(state,env){this.state=state;this.env=env;this.busy=false;}
  async fetch(req){
    if(req.method!=="POST")return new Response("Not found",{status:404});
    if(this.busy)return Response.json({action:"already-checking"});
    this.busy=true;
    try{
      const nordic=new URL(req.url).pathname==="/nordic-tick";
      const key=nordic?"nordic-state":"state";
      const saved=await this.state.storage.get(key)||{};
      const io={probe:nordic?()=>probeNordic():()=>probe(),recover:nordic?()=>recoverNordic(this.env):()=>recover(this.env),notify:m=>notify(this.env,m),save:s=>this.state.storage.put(key,s)};
      const result=await (nordic?tickNordic:tick)(saved,io);
      console.log("Nordl watchdog",JSON.stringify(result));
      return Response.json(result);
    }finally{this.busy=false;}
  }
}
// Optional private service dispatch, independent of the Energy watchdog.
export async function dispatchNasdaq(env,scheduledTime){
  if(!env.NASDAQ_COLLECTOR||!Number.isFinite(scheduledTime))return "disabled";
  const minute=new Date(scheduledTime).getUTCMinutes();
  if(minute!==2&&minute!==32)return "not-due";
  try{
    const r=await env.NASDAQ_COLLECTOR.fetch("https://nasdaq.internal/refresh",{method:"POST"});
    const result=await r.json();
    const status=typeof result?.status==="string"&&/^[a-z0-9_]{1,60}$/.test(result.status)?result.status:"invalid-response";
    console.log("Nordl Nasdaq dispatch",JSON.stringify({status:r.ok?status:"service-http-"+r.status}));
    return r.ok?status:"service-http-"+r.status;
  }catch{console.log("Nordl Nasdaq dispatch",JSON.stringify({status:"service-error"}));return "service-error";}
}
export async function dispatchNordicWatchdog(env,scheduledTime){
  if(!Number.isFinite(scheduledTime))return "not-due";
  const minute=new Date(scheduledTime).getUTCMinutes();
  if(minute!==17&&minute!==47)return "not-due";
  try{
    const stub=env.WATCHDOG.get(env.WATCHDOG.idFromName("nordic-generation"));
    const r=await stub.fetch("https://watchdog.internal/nordic-tick",{method:"POST"});
    if(!r.ok)return "service-http-"+r.status;
    const d=await r.json();return d.action||"invalid-response";
  }catch{return "service-error";}
}
export default{
  fetch(){return new Response("Not found",{status:404});},
  async scheduled(controller,env,ctx){
    queueStockwatchShadow(controller,env,ctx);
    // A source-check arm is exclusive; conflicting archive flags fail closed.
    if(env.ARCHIVE_SOURCE_CHECK_ENABLED==="1"){
      queueFirstPortSourceCheck(controller,env,ctx);
    }else{
      queueArchiveReadiness(controller,env,ctx);
      queuePortCanary(controller,env,ctx);
      queueFirstPortPointer(controller,env,ctx);
    }
    if(env.NASDAQ_COLLECTOR)ctx.waitUntil(dispatchNasdaq(env,controller.scheduledTime));
    if([17,47].includes(new Date(controller.scheduledTime).getUTCMinutes()))ctx.waitUntil(dispatchNordicWatchdog(env,controller.scheduledTime).then(status=>console.log('Nordic watchdog dispatch',JSON.stringify({status}))));
    const stub=env.WATCHDOG.get(env.WATCHDOG.idFromName("energy-production"));
    const r=await stub.fetch("https://watchdog.internal/tick",{method:"POST"});
    if(!r.ok)throw Error("Watchdog execution failed");
    const result=await r.json();
    if(result.action?.includes("failed"))throw Error("Watchdog action failed; check restricted logs");
  }
};
