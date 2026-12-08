import {probeStockwatch} from "./stockwatch-health.mjs";
import {mockFetch,now} from "./stockwatch-health-fixture.mjs";
export default {async fetch(req){
 const trace=[];const mode=new URL(req.url).pathname.slice(1)||"normal";
 const result=await probeStockwatch(mockFetch(trace,mode),now);
 return Response.json({result,trace});
}};
