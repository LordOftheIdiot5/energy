(()=>{"use strict";const nav=document.getElementById("enNav"),menu=document.getElementById("enMenu");for(const a of nav.querySelectorAll('a[href^="#"]'))a.addEventListener("click",()=>{nav.classList.remove("open");menu?.setAttribute("aria-expanded","false")});})();

(()=>{"use strict";
const host=document.getElementById("exp-ppi-live");if(!host)return;
const ns="http://www.w3.org/2000/svg";
const el=(tag,text)=>{const a=document.createElement(tag);a.textContent=text;return a};
const svg=(tag,attrs,text)=>{const a=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))a.setAttribute(k,v);if(text!==undefined)a.textContent=text;return a};
const fmt=v=>v.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:3});
function render(s,stamp){
const a=el("article","");a.className="exp-history";a.append(el("h3",s.label),el("p",s.latest.slice(0,7)+" · "+fmt(s.observations.at(-1).value)+" · "+(s.yearOverYearPct>=0?"+":"")+s.yearOverYearPct.toFixed(2)+"% YoY · "+s.base));
const rows=s.observations;const vals=rows.map(r=>r.value),lo=Math.min(...vals),hi=Math.max(...vals);const start=Date.parse(rows[0].period),end=Date.parse(rows.at(-1).period);
const x=r=>58+520*(Date.parse(r.period)-start)/Math.max(1,end-start),y=r=>158-126*(r.value-lo)/Math.max(1,hi-lo);
const g=svg("svg",{viewBox:"0 0 640 200",role:"img","aria-label":s.label+" monthly price index, "+rows[0].period+" through "+s.latest});
for(let i=0;i<4;i++){const value=lo+(hi-lo)*i/3,yy=158-126*i/3;g.append(svg("line",{x1:58,x2:578,y1:yy,y2:yy,stroke:"var(--line)"}),svg("text",{x:51,y:yy+4,fill:"var(--muted)","text-anchor":"end","font-size":11},value.toFixed(0)))}
g.append(svg("polyline",{points:rows.map(r=>x(r)+","+y(r)).join(" "),fill:"none",stroke:"var(--accent)","stroke-width":2.5,"stroke-linejoin":"round"}));
for(const [r,anchor] of [[rows[0],"start"],[rows.at(-1),"end"]])g.append(svg("text",{x:x(r),y:183,"text-anchor":anchor,fill:"var(--muted)","font-size":12},r.period.slice(0,7)));
a.append(g);const details=el("details",""),sum=el("summary","Monthly observations ("+rows.length+")");details.append(sum);const table=el("table",""),head=el("thead",""),tr=el("tr","");for(const v of ["Month","Index","Revision status"])tr.append(el("th",v));head.append(tr);table.append(head);const tbody=el("tbody","");for(const r of rows.slice().reverse()){const row=el("tr","");for(const v of [r.period.slice(0,7),fmt(r.value),r.preliminary?"Preliminary":"Not flagged preliminary"])row.append(el("td",v));tbody.append(row)}table.append(tbody);const wrap=el("div","");wrap.className="table-wrap";wrap.append(table);details.append(wrap);a.append(details);return a;
}
fetch("data/transformer-ppi-v1.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("missing snapshot");return r.json()}).then(d=>{if(d.schemaVersion!==1||!Array.isArray(d.series)||d.series.length!==2||!d.series.every(s=>Array.isArray(s.observations)&&s.observations.length>=13&&s.observations.every(r=>Number.isFinite(r.value)&&r.value>0&&Number.isFinite(Date.parse(r.period)))))throw Error("invalid snapshot");const note=el("p","Published BLS series · Retrieved "+d.retrievedAt.slice(0,10)+" · Separate index scales; source observations may be revised.");const cards=d.series.map(s=>render(s,d.retrievedAt));host.replaceChildren(note,...cards);document.querySelector(".exp-price").hidden=true;const label=document.querySelector("#producer-prices .en-eyebrow");label.textContent="BLS / MONTHLY · PUBLISHED SERIES";}).catch(()=>{host.textContent="Historical series not yet published or temporarily unavailable. The verified October 2026 observations above remain available.";});
})();
