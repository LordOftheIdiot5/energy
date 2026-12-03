(()=>{"use strict";
const $=id=>document.getElementById(id);
const fmt=v=>typeof v==="number"&&Number.isFinite(v)?(v/1000).toLocaleString("en-US",{maximumFractionDigits:2}):"Unavailable";
function node(tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n}
function card(label,value,sub){const a=node("article");a.append(node("small",label),node("strong",value),node("small",sub));return a}
function tableRow(r){const tr=node("tr");[r.name,r.region,fmt(r.peakDemandMW),fmt(r.demandMWh),fmt(r.generationMWh)].forEach((v,i)=>tr.append(node(i?"td":"th",v)));return tr}
function validate(d){
 if(!d||d.schemaVersion!==1||d.source!=="U.S. Energy Information Administration, Form EIA-930"||d.dataStatus!=="preliminary_reported_values"||!Array.isArray(d.authorities)||d.authorityCount!==d.authorities.length||d.coreCount!==7||d.authorities.length>100||!/^\d{4}-\d\d-\d\d$/.test(d.date)||!/^[a-f0-9]{64}$/.test(d.sourceSha256))throw Error("Invalid EIA snapshot");
 const seen=new Set(),core=new Set();
 const start=Date.parse(d.date+"T00:00:00Z");
 const retrieved=Date.parse(d.retrievedAt),last=Date.parse(d.sourceLastHourEndingUtc);
 if(!Number.isFinite(start)||!Number.isFinite(retrieved)||!Number.isFinite(last)||start+86400000>Date.now()||retrieved>Date.now()+120000||last<start+86400000)throw Error("Invalid source date");
 for(const r of d.authorities){
  if(seen.has(r.code)||!/^[A-Z0-9]{2,8}$/.test(r.code)||r.date!==d.date||r.hours!==24||!Array.isArray(r.hourly)||r.hourly.length!==24||!Array.isArray(r.daily)||r.daily.length>14)throw Error("Invalid authority");
  seen.add(r.code);if(r.coreMarket)core.add(r.code);
  r.hourly.forEach((v,i)=>{if(Date.parse(v.hourEndingUtc)!==start+(i+1)*3600000||!Number.isFinite(v.demandMW)||v.demandMW<=0||!Number.isFinite(v.generationMW))throw Error("Invalid hour")});
 }
 if(["CISO","ERCO","ISNE","MISO","NYIS","PJM","SWPP"].some(c=>!core.has(c)))throw Error("Incomplete core day");
 return d
}
function lineChart(parent,title,series,labels,unit){
 const ns="http://www.w3.org/2000/svg",s=document.createElementNS(ns,"svg");s.setAttribute("class","chart");s.setAttribute("viewBox","0 0 740 270");s.setAttribute("role","img");s.setAttribute("aria-label",title);
 const vals=series.flatMap(x=>x.values).filter(Number.isFinite);if(!vals.length){parent.append(node("p","No eligible data"));return}
 const low=Math.min(0,...vals),high=Math.max(1,...vals),xx=i=>58+i*660/Math.max(1,labels.length-1),yy=v=>225-(v-low)/(high-low)*185;
 function el(tag,attrs,text){const n=document.createElementNS(ns,tag);Object.entries(attrs).forEach(([k,v])=>n.setAttribute(k,String(v)));if(text!==undefined)n.textContent=text;s.append(n);return n}
 for(let i=0;i<5;i++){const v=low+(high-low)*i/4;el("line",{x1:58,y1:yy(v),x2:718,y2:yy(v),stroke:"#71859a","stroke-opacity":.28});el("text",{x:48,y:yy(v)+4,"text-anchor":"end",fill:"currentColor","font-size":11},(v/1000).toFixed(1))}
 for(const a of series){let path="",active=false;a.values.forEach((v,i)=>{if(!Number.isFinite(v)){active=false;return}path+=(active?"L":"M")+xx(i)+" "+yy(v)+" ";active=true});el("path",{d:path,stroke:a.color,fill:"none","stroke-width":2.5,"stroke-dasharray":a.dash||""})}
 for(const i of [0,Math.floor((labels.length-1)/2),labels.length-1])el("text",{x:xx(i),y:246,"text-anchor":i===0?"start":i===labels.length-1?"end":"middle",fill:"currentColor","font-size":11},labels[i]);
 el("text",{x:8,y:20,fill:"currentColor","font-size":12},unit);
 parent.append(node("h3",title),s,node("p",series.map(x=>x.name).join(" · ")));
}
function render(d){
 $("summary").replaceChildren(card("Complete UTC day",d.date,"Source observation date"),card("Balancing authorities",String(d.authorityCount),"Complete demand and generation"),card("Core markets",String(d.coreCount),"Same 24-hour day"));
 const choices=d.authorities.slice().sort((a,b)=>Number(b.coreMarket)-Number(a.coreMarket)||a.name.localeCompare(b.name));$("authority").replaceChildren(...choices.map(r=>{const o=node("option",r.name+" ("+r.code+")");o.value=r.code;return o}));$("authority").disabled=false;$("authority").value="PJM";
 $("grid-rows").replaceChildren(...d.authorities.slice().sort((a,b)=>b.peakDemandMW-a.peakDemandMW).map(tableRow));
 const update=()=>{const r=d.authorities.find(x=>x.code===$("authority").value);if(!r)return;
 $("metrics").replaceChildren(card("Peak demand",fmt(r.peakDemandMW)+" GW",r.peakHourEndingUtc),card("Daily demand",fmt(r.demandMWh)+" GWh","24 UTC hours"),card("Net generation",fmt(r.generationMWh)+" GWh","Reported"),card("Demand minus forecast",r.forecastErrorMWh===null?"Unavailable":fmt(r.forecastErrorMWh)+" GWh","Not a capacity deficit"));
 $("profile").replaceChildren();lineChart($("profile"),"Hourly demand and generation",[{name:"Demand",color:"#51a6e7",values:r.hourly.map(x=>x.demandMW)},{name:"Net generation",color:"#24b79b",values:r.hourly.map(x=>x.generationMW)},{name:"Forecast",color:"#dc9a48",dash:"5 4",values:r.hourly.map(x=>x.forecastMW)}],r.hourly.map(x=>x.hourEndingUtc.slice(11,16)),"GW · hour ending UTC");
 $("history").replaceChildren();lineChart($("history"),"Recent complete-day electricity use",[{name:"Demand",color:"#51a6e7",values:r.daily.map(x=>x.demandMWh)},{name:"Net generation",color:"#24b79b",values:r.daily.map(x=>x.generationMWh)}],r.daily.map(x=>x.date.slice(5)),"GWh · UTC day");
 const details=node("details");details.append(node("summary","Hourly source table"));const wrap=node("div");wrap.className="table-wrap";const t=node("table"),head=node("tr");["Hour ending UTC","Demand MW","Forecast MW","Generation MW","Interchange MW (reported sign)"].forEach(x=>head.append(node("th",x)));t.append(head);for(const x of r.hourly){const tr=node("tr");[x.hourEndingUtc,x.demandMW,x.forecastMW,x.generationMW,x.interchangeMW].forEach(v=>tr.append(node("td",v===null?"Unavailable":String(v))));t.append(tr)}wrap.append(t);details.append(wrap);$("profile").append(details);
 };
 $("authority").addEventListener("change",update);update();
 const age=(Date.now()-Date.parse(d.date+"T00:00:00Z"))/86400000;
 const retrievalHours=Math.max(0,Math.floor((Date.now()-Date.parse(d.retrievedAt))/3600000));
 $("status").textContent=(age>3?"Older source snapshot — ":"")+"Latest complete common UTC day: "+d.date+" · Latest hour in source file: "+d.sourceLastHourEndingUtc+" · Retrieved "+d.retrievedAt+" ("+retrievalHours+" hours ago)"+(retrievalHours>=36?" · Collection overdue; last validated data retained":"")+" · preliminary EIA reported data. Source-file recency does not establish complete recent coverage for each authority.";
}
async function load(){try{const r=await fetch("/data/us-grid-v1.json",{cache:"no-cache",signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("source unavailable");render(validate(await r.json()))}catch{$("status").textContent="No validated US operating-grid snapshot is available. See the official EIA source below; no values have been fabricated."}}
load();
})();