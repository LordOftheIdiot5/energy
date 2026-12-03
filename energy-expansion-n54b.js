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


(()=>{"use strict";
const host=document.getElementById("exp-imports-live");if(!host)return;
const el=(tag,text)=>{const a=document.createElement(tag);a.textContent=text;return a};
const usd=v=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",notation:"compact",maximumFractionDigits:2}).format(v);
function card(label,value,note){const a=el("article","");a.append(el("small",label),el("strong",value),el("small",note));return a}
function ranked(rows,key,title,labels){const a=el("article","");a.className="panel";a.append(el("h3",title));const max=Math.max(1,...rows.map(r=>r.valueUSD));for(const r of rows.slice().sort((x,y)=>y.valueUSD-x.valueUSD).slice(0,8)){const row=el("div","");row.className="exp-barline";const bar=el("div","");bar.className="exp-track";const i=el("i","");i.className="planned";i.style.width=100*r.valueUSD/max+"%";bar.append(i);const name=labels?.[r[key]];const label=el("span",name?name+" ("+r[key]+")":r[key]+" · name unavailable");label.title=name?name+" · official code "+r[key]:"Unmatched official code "+r[key];row.append(label,bar,el("b",usd(r.valueUSD)));a.append(row)}return a}
function draw(d,labels){
 const rows=d.categories;if(d.schemaVersion!==1||!Array.isArray(rows)||rows.length!==8||rows.some(r=>!Number.isSafeInteger(r.reportedPortValueUSD)||r.reportedPortValueUSD<0||!Array.isArray(r.origins)||!Array.isArray(r.ports)))throw Error("snapshot");
 const date=d.period.slice(0,7),sum=rows.filter(r=>r.hs6!=="850440").reduce((n,r)=>n+r.reportedPortValueUSD,0),conv=rows.find(r=>r.hs6==="850440");
 const label=el("p","Observation month "+date+" · Retrieved "+d.retrievedAt.slice(0,10)+" · "+d.selectedRows.toLocaleString("en-US")+" selected source records.");
 const k=el("div","");k.className="exp-kpis";k.append(card("Transformer categories",usd(sum),"Seven selected HS6 categories"),card("Static converters",usd(conv.reportedPortValueUSD),"Broad HS 850440"));
 const controls=el("div","");controls.className="section-title";const h=el("h3","Equipment breakdown"),l=el("label","Select HS6 category ");const select=el("select","");select.id="exp-import-category";for(const r of rows){const o=el("option",r.hs6+" · "+r.label);o.value=r.hs6;select.append(o)}select.value="850423";l.append(select);controls.append(h,l);
 const totals=el("div","");totals.className="exp-company-grid";const details=el("div","");details.className="exp-charts";
 function change(){const r=rows.find(r=>r.hs6===select.value);totals.replaceChildren(card("Reported port value",usd(r.reportedPortValueUSD),"USD · "+date),card("Vessel value",usd(r.vesselValueUSD),"Subset of reported value"),card("Air value",usd(r.airValueUSD),"Subset of reported value"));details.replaceChildren(ranked(r.origins,"countryCode","Largest origins",labels?.countries),ranked(r.ports,"portCode","Largest customs ports of unlading",labels?.ports))}
 select.addEventListener("change",change);change();
 const note=el("p",(labels?"Official Census Schedule C/D directory names · retrieved "+labels.retrievedAt.slice(0,10)+". Original codes retained; unmatched names are not inferred. ":"Official directory unavailable; original codes retained without names. ")+"Customs ports include land and air facilities. Ranked by reported import value, not equipment units. Vessel and containerized vessel values are not additive.");
 host.replaceChildren(label,k,controls,totals,details,note);document.getElementById("exp-imports-fallback").hidden=true;
}
const labelRequest=fetch("data/census-trade-labels-v1.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("labels");return r.json()}).then(d=>{if(d.schemaVersion!==1||typeof d.retrievedAt!=="string"||!d.countries||!d.ports||![d.countries,d.ports].every(x=>Object.entries(x).every(([k,v])=>/^[0-9]{4}$/.test(k)&&typeof v==="string"&&v.length>0&&v.length<=160)))throw Error("labels schema");return d}).catch(()=>null);
Promise.all([fetch("data/equipment-port-imports-v1.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("unavailable");return r.json()}),labelRequest]).then(([d,labels])=>draw(d,labels)).catch(()=>{host.textContent="Validated monthly breakdown not available. The dated September source-review figures remain above.";});
})();


(()=>{"use strict";
const host=document.getElementById("exp-ted-live");if(!host)return;
const el=(tag,value)=>{const a=document.createElement(tag);a.textContent=value;return a};
const labelType=t=>t==="can-standard"?"Award notice":"Competition notice";
function draw(d){
 if(d.schemaVersion!==1||!Array.isArray(d.rows)||!d.codes||d.rows.length!==d.reviewedNotices||!d.rows.length||d.rows.length>500||d.rows.some(r=>!/^\d{1,8}-20\d{2}$/.test(r.publicationNumber)||!["can-standard","cn-standard"].includes(r.noticeType)||!Array.isArray(r.matchedCpv)||!r.matchedCpv.length||r.matchedCpv.some(c=>!Object.hasOwn(d.codes,c))||!Array.isArray(r.buyerCountries)))throw Error("snapshot");
 const rows=d.rows;
 const summary=el("p",d.windowStart+" through "+d.windowEnd+" · "+d.reviewedNotices+" exact matches of "+d.returnedNotices+" returned notices; "+d.excludedUnverifiedCpv+" broader matches excluded. "+(d.truncated?"Bounded sample: "+d.totalMatchingNotices+" API matches.":"All "+d.totalMatchingNotices+" API matches retrieved.")+" Retrieved "+d.retrievedAt.slice(0,10)+".");
 const grid=el("div","");grid.className="exp-kpis";
 for(const [label,n] of [["Competition notices",rows.filter(r=>r.noticeType==="cn-standard").length],["Award notices",rows.filter(r=>r.noticeType==="can-standard").length]]){const card=el("article","");card.append(el("small",label),el("strong",String(n)),el("small","Exact equipment classification matches"));grid.append(card)}
 const filters=el("div","");filters.className="exp-ted-filters";
 function filter(label,choices){const l=el("label",label),s=el("select","");for(const [v,t] of choices){const o=el("option",t);o.value=v;s.append(o)}l.append(s);filters.append(l);return s}
 const type=filter("Notice type",[["all","All notices"],["cn-standard","Competition"],["can-standard","Award"]]);type.id="exp-ted-type";
 const cpv=filter("Equipment",[["all","All equipment"],...Object.entries(d.codes).map(([v,t])=>[v,v+" · "+t])]);cpv.id="exp-ted-cpv";
 const country=filter("Buyer country code",[["all","All countries"],...[...new Set(rows.flatMap(r=>r.buyerCountries))].sort().map(v=>[v,v])]);country.id="exp-ted-country";
 const status=el("p","");status.id="exp-ted-count";status.setAttribute("role","status");
 const wrap=el("div","");wrap.className="table-wrap";wrap.setAttribute("tabindex","0");wrap.setAttribute("role","region");wrap.setAttribute("aria-label","Procurement notices");
 const table=el("table",""),thead=el("thead",""),tr=el("tr","");for(const h of ["Publication date","Type","Equipment","Buyer country codes","Official notice"])tr.append(el("th",h));thead.append(tr);const tbody=el("tbody","");tbody.id="exp-ted-rows";table.append(thead,tbody);wrap.append(table);
 const more=el("button","Show more notices");more.type="button";more.className="en-button";let limit=25;
 function render(){const shown=rows.filter(r=>(type.value==="all"||r.noticeType===type.value)&&(cpv.value==="all"||r.matchedCpv.includes(cpv.value))&&(country.value==="all"||r.buyerCountries.includes(country.value))).slice().sort((a,b)=>b.publicationDate.localeCompare(a.publicationDate)||b.publicationNumber.localeCompare(a.publicationNumber));tbody.replaceChildren();for(const r of shown.slice(0,limit)){const line=el("tr","");for(const v of [r.publicationDate,labelType(r.noticeType),r.matchedCpv.map(c=>d.codes[c]).join(" · "),r.buyerCountries.join(", ")||"Not supplied"])line.append(el("td",v));const td=el("td",""),a=el("a",r.publicationNumber+" ↗");a.href="https://ted.europa.eu/en/notice/-/detail/"+r.publicationNumber;td.append(a);line.append(td);tbody.append(line)}status.textContent="Showing "+Math.min(limit,shown.length)+" of "+shown.length+" matching notices.";more.hidden=shown.length<=limit;}
 for(const s of [type,cpv,country])s.addEventListener("change",()=>{limit=25;render()});more.addEventListener("click",()=>{limit+=25;render()});
 host.replaceChildren(summary,grid,filters,status,wrap,more);render();
}
fetch("data/grid-procurement-v1.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("unavailable");return r.json()}).then(draw).catch(()=>{host.textContent="Validated procurement index not available. Use the official TED search linked below; no notice counts are inferred.";});
})();

(()=>{"use strict";const links=[...document.querySelectorAll("[data-exp-view]")],panels=[...document.querySelectorAll("[data-exp-panel]")];if(!links.length||!panels.length)return;function sync(){let id="";try{id=decodeURIComponent(location.hash.slice(1))}catch{}const target=id?document.getElementById(id):null;const view=target?.closest("[data-exp-panel]")?.dataset.expPanel||"overview";for(const p of panels)p.hidden=p.dataset.expPanel!==view;for(const a of links){if(a.dataset.expView===view)a.setAttribute("aria-current","true");else a.removeAttribute("aria-current")}if(target&&target.closest("[data-exp-panel]"))requestAnimationFrame(()=>target.scrollIntoView({block:"start"}))}for(const a of links)a.addEventListener("click",e=>{e.preventDefault();if(location.hash===a.hash)sync();else location.hash=a.hash});window.addEventListener("hashchange",sync);sync()})();
