export const now=Date.parse("2026-12-08T13:15:00Z");
export function snapshot(){
  return {
    coverage:{summary:{listings:500,priced:152,missingPrice:348},records:Array.from({length:500},(_,i)=>({id:"TEST:"+i,group:i<139?"monitored":"reference",priceStatus:i<152?"dated":"missing"}))},
    signals:{generated:"2026-12-08T13:05:25+00:00",companies:Array.from({length:139},()=>({}))},
    sourceHealth:{priceFreshness:{status:"degraded",equities:{comparable:4,unconfirmed:132}}}
  };
}
export function mockFetch(trace,mode="normal"){
  const data=snapshot();
  return async(url,init)=>{
    new Request(url,init);
    trace.push({url,method:init.method,redirect:init.redirect,authorization:!!init.headers.Authorization});
    if(url.endsWith("listing-coverage-v1.json")){
      if(mode==="redirect")return new Response(null,{status:302,headers:{Location:"https://example.invalid/never"}});
      if(mode==="oversize")return new Response("x",{headers:{"content-length":"1048577"}});
      if(mode==="stream-oversize")return new Response("x".repeat(1048577));
      if(mode==="invalid-json")return new Response("{");
      return Response.json(data.coverage);
    }
    if(url.endsWith("signals.json"))return Response.json(data.signals);
    if(url.endsWith("source-health.json"))return Response.json(data.sourceHealth);
    throw Error("unexpected request");
  };
}
