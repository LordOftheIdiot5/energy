// CF-M02: read-only candidate for three Stockwatch public snapshot checks.
// No scheduled wiring, storage, notifications, credentials or public endpoint.
const ROOT="https://stocks.nordl.dev/data/";
const SPECS=Object.freeze([
  ["coverage","listing-coverage-v1.json",1024*1024],
  ["signals","signals.json",1024*1024],
  ["sourceHealth","source-health.json",128*1024]
]);
const fail=code=>{throw new Error(code)};
const require=(ok,code)=>{if(!ok)fail(code)};
const natural=x=>Number.isSafeInteger(x)&&x>=0;
const safeCount=x=>natural(x)?x:null;
export function coverage(d){
  const s=d?.summary,rows=d?.records;
  require(s&&Array.isArray(rows)&&rows.length<=10000,"coverage-schema");
  require(["listings","priced","missingPrice"].every(k=>natural(s[k])),"coverage-count-type");
  require(rows.every(r=>r&&typeof r.id==="string"&&r.id.length>0&&r.id.length<=256&&typeof r.priceStatus==="string"),"coverage-row");
  require(rows.length===s.listings&&new Set(rows.map(r=>r.id)).size===rows.length&&
    s.priced+s.missingPrice===rows.length&&rows.filter(r=>r.priceStatus!=="missing").length===s.priced,"coverage-reconciliation");
  const monitored=rows.filter(r=>r.group==="monitored");
  require(rows.length>=500&&monitored.length>=139&&s.priced>=152&&!monitored.some(r=>r.priceStatus==="missing"),"coverage-regression");
  return {severity:"ok",listings:rows.length,priced:s.priced,missing:s.missingPrice,monitored:monitored.length};
}
export function signals(d,now){
  require(Number.isFinite(now),"invalid-clock");
  const generated=d?.generated;
  require(typeof generated==="string"&&/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(generated),"signals-timestamp");
  const age=(now-Date.parse(generated))/3600000;
  require(Number.isFinite(age)&&age>=-1&&Array.isArray(d.companies)&&d.companies.length>=139&&d.companies.length<=10000,"signals-contract");
  const t=new Date(now),day=t.getUTCDay(),hour=t.getUTCHours();
  let severity="ok";
  if(age>96)severity="critical";
  else if(day>=1&&day<=5&&hour>=8&&hour<=19&&age>3)severity="warning";
  else if((day===0||day===6)&&hour>=17&&hour<=20&&age>7)severity="warning";
  else if(age>30&&day>=2&&day<=5)severity="warning";
  return {severity,ageHours:Math.round(age*10)/10,companies:d.companies.length};
}
export function sourceHealth(d){
  const p=d?.priceFreshness;
  require(p&&typeof p.status==="string"&&p.status.length<=64,"source-health-schema");
  const ok=p.status==="coverage_ok";
  return {severity:ok?"ok":"warning",status:ok?"coverage_ok":"degraded_or_unconfirmed",
    comparable:safeCount(p.equities?.comparable),unconfirmed:safeCount(p.equities?.unconfirmed)};
}
export function evaluate(key,doc,now){
  if(key==="coverage")return coverage(doc);
  if(key==="signals")return signals(doc,now);
  if(key==="sourceHealth")return sourceHealth(doc);
  return fail("unknown-check");
}
const runtimeFetch=(url,init)=>globalThis.fetch(url,init);
async function readJson(url,limit,fetcher,timeoutMs){
  const controller=new AbortController();
  let timer,reader;
  const task=async()=>{
    const r=await fetcher(url,{method:"GET",headers:{"Cache-Control":"no-cache","Accept":"application/json"},redirect:"manual",signal:controller.signal});
    if(!r.ok||r.status!==200){if(r.body)void r.body.cancel().catch(()=>{});fail("http-status");}
    if(r.url&&r.url!==url){if(r.body)void r.body.cancel().catch(()=>{});fail("unexpected-url");}
    const declared=r.headers.get("content-length");
    if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit)){
      if(r.body)void r.body.cancel().catch(()=>{});fail("response-bound");
    }
    require(r.body,"missing-body");
    reader=r.body.getReader();
    const parts=[];let n=0;
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      n+=value.byteLength;require(n<=limit,"response-bound");parts.push(value);
    }
    const buf=new Uint8Array(n);let offset=0;
    for(const p of parts){buf.set(p,offset);offset+=p.length;}
    return {doc:JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buf).replace(/^\uFEFF/,"")),bytes:n};
  };
  try{return await Promise.race([task(),new Promise((_,reject)=>{
    timer=setTimeout(()=>{controller.abort();reject(new Error("timeout"));},timeoutMs);
  })]);}finally{
    clearTimeout(timer);
    controller.abort();
    if(reader)void reader.cancel().catch(()=>{});
  }
}
const codes=new Set(["coverage-schema","coverage-count-type","coverage-row","coverage-reconciliation","coverage-regression","signals-timestamp","signals-contract","invalid-clock","source-health-schema","http-status","unexpected-url","response-bound","missing-body","timeout","unknown-check"]);
export async function probeStockwatch(fetcher=runtimeFetch,now=Date.now(),timeoutMs=7000){
  require(Number.isFinite(now)&&Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=7000,"probe-settings");
  const results={};
  // Sequential, fixed three reads, no retry. Failure of one does not suppress the other checks.
  for(const [key,file,limit] of SPECS){
    try{
      const {doc,bytes}=await readJson(ROOT+file,limit,fetcher,timeoutMs);
      results[key]={...evaluate(key,doc,now),responseBytes:bytes};
    }catch(e){
      results[key]={severity:"critical",error:codes.has(e?.message)?e.message:e?.name==="SyntaxError"?"invalid-json":"probe-unverified"};
    }
  }
  const severities=Object.values(results).map(x=>x.severity);
  return {schemaVersion:1,scope:"three_public_stockwatch_snapshot_checks_only",
    checkedAt:new Date(now).toISOString(),severity:severities.includes("critical")?"critical":severities.includes("warning")?"warning":"ok",
    checks:results,scheduledIntegration:false,productionEnforcement:false};
}
