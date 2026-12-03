/* Reviewed geographic place references, not factory positions. GeoNames CC BY 4.0.
 * Join only exact project ID, country and issuer-reported location. */
(()=>{"use strict";
const PLACES={
 "gallman-he":["Gallman, Mississippi","US",[-90.38926,31.93210],"locality","https://www.geonames.org/4427439/gallman.html"],
 "south-boston-he":["South Boston, Virginia","US",[-78.9013987,36.6987493],"locality","https://www.geonames.org/search.html?country=US&q=Boston"],
 "fort-worth-hps":["Fort Worth, Texas","US",[-97.32085,32.72541],"city","https://www.geonames.org/4691930/fort-worth.html"],
 "karlskrona-nkt":["Karlskrona","SE",[15.58661,56.16156],"city","https://www.geonames.org/2701713/karlskrona.html"],
 "cologne-nkt":["Cologne","DE",[6.95,50.93333],"city","https://www.geonames.org/2886242/koeln.html"],
 "utah-ls":["Iron County, Utah","US",[-113.28927,37.85917],"county","https://www.geonames.org/5541004/iron-county.html"],
 "butler-clf":["Butler, Pennsylvania","US",[-79.8953328,40.8611755],"city","https://www.geonames.org/advanced-search.html?country=US&q=Pennsylvanie"],
 "mississippi-enr":["Mississippi","US",[-89.75036,32.75041],"state","https://www.geonames.org/4436296/mississippi.html"]
};
const states={announced:"Announced",groundbreaking_reported:"Groundbreaking reported",lease_signed:"Lease signed",expansion_in_progress:"Expansion in progress"};
function join(d){
 if(d?.schemaVersion!==1||!Array.isArray(d.rows)||d.rows.length>500)throw Error("Invalid manufacturing register");
 const seen=new Set(),mapped=[];
 for(const r of d.rows){
  if(typeof r.id!=="string"||seen.has(r.id)||!Object.hasOwn(states,r.status)||typeof r.company!=="string"||typeof r.equipment!=="string"||typeof r.note!=="string"||typeof r.reported!=="string"||typeof r.source!=="string"||!r.source.startsWith("https://")||!Array.isArray(r.metrics))throw Error("Invalid manufacturing record");
  seen.add(r.id);const p=Object.hasOwn(PLACES,r.id)?PLACES[r.id]:null;
  if(p&&r.location===p[0]&&r.country===p[1])mapped.push({...r,coordinates:p[2].slice(),precision:p[3],placeSource:p[4]});
 }
 return {mapped,total:d.rows.length};
}
function filter(rows,country="",equipment="",status=""){return rows.filter(r=>(!country||r.country===country)&&(!equipment||r.equipment===equipment)&&(!status||r.status===status));}
function bounds(rows){if(!rows.length)return null;const p=rows.map(r=>r.coordinates);return [[Math.min(...p.map(c=>c[0])),Math.min(...p.map(c=>c[1]))],[Math.max(...p.map(c=>c[0])),Math.max(...p.map(c=>c[1]))]];}
if(typeof module!=="undefined"&&module.exports){module.exports={join,filter,bounds};return;}
const $=id=>document.getElementById(id),host=$("atlasMap"),toggle=$("globalManufacturing");if(!host||!toggle)return;
const E=(tag,text)=>{const a=document.createElement(tag);if(text!==undefined)a.textContent=String(text);return a;};
const link=(text,url)=>Object.assign(E("a",text),{href:url,target:"_blank",rel:"noopener noreferrer"});
let map=null,active=false,doc=null,pending=null,failed=false,rows=[],markers=[],fitPending=false;
const units={USDm:"million USD",CADm:"million CAD",CADm_per_year:"million CAD/year",multiple:"×",multiple_lower_bound:"× (lower bound)",percent_upper_bound:"% (upper bound)"};
function clear(){for(const m of markers)m.remove();markers=[];host.dataset.manufacturingMarkers="0";}
function inspect(r,focus=false){
 if(!r)return;const box=$("manufacturingInspector");box.hidden=false;
 box.replaceChildren(E("h3",r.company+" · "+r.location),E("p",r.equipment+" · "+states[r.status]+" · reported "+r.reported),E("p","Target: "+(r.target||"Not established")+" · "+r.precision+" reference, not factory coordinates"),E("p",r.note));
 for(const m of r.metrics){if(Array.isArray(m)&&m.length===3&&Number.isFinite(m[1])&&units[m[2]])box.append(E("p",m[0]+": "+m[1]+" "+units[m[2]]));}
 box.append(link("Issuer project disclosure",r.source),E("p"),link("Geographic reference · GeoNames CC BY 4.0",r.placeSource),E("p"),link("Stockwatch company research","https://stocks.nordl.dev/company.html?ticker="+encodeURIComponent(r.listingId)),E("p"),Object.assign(E("a","Manufacturing evidence tracker →"),{href:"grid-supply.html#exp-manufacturing-live"}));
 if(focus&&active&&map)map.jumpTo({center:r.coordinates,zoom:r.precision==="state"?5:r.precision==="county"?7:8});
}
function draw(){
 clear();if(!active||!map||!toggle.checked||!doc||!window.maplibregl)return;
 try{for(const r of rows){const b=E("button","◆");b.type="button";b.className="atlas-manufacturing-marker";b.title=r.company+" · "+r.location+" · "+r.precision+" reference, not factory";b.setAttribute("aria-label",b.title);Object.assign(b.style,{color:"#fff",background:"#a34f24",border:"2px solid white",borderRadius:"50%",width:"25px",height:"25px",fontSize:"13px",padding:"0",cursor:"pointer"});b.onclick=e=>{e.stopPropagation();$("manufacturingResults").value=r.id;inspect(r);};markers.push(new window.maplibregl.Marker({element:b}).setLngLat(r.coordinates).addTo(map));}host.dataset.manufacturingMarkers=String(markers.length);}
 catch{clear();$("manufacturingStatus").textContent="Map unavailable; use project list.";}
}
function update(){
 rows=toggle.checked&&doc?filter(doc.mapped,$("manufacturingCountry").value,$("manufacturingEquipment").value,$("manufacturingStage").value):[];
 const s=$("manufacturingResults");s.replaceChildren(Object.assign(E("option","Choose a project"),{value:""}),...rows.map(r=>Object.assign(E("option",r.company+" · "+r.location),{value:r.id})));
 $("manufacturingInspector").hidden=true;host.dataset.manufacturingRecords=String(rows.length);
 $("manufacturingStatus").textContent=!toggle.checked?"Manufacturing layer off":failed?"Manufacturing register unavailable; toggle to retry":!doc?"Loading reviewed projects…":rows.length+" matching reference locations · "+doc.mapped.length+"/"+doc.total+" projects geographically matched · "+(active?"not factory coordinates":"open detailed map to see markers");
 draw();if(active&&rows.length&&fitPending){fitPending=false;fit();}
}
function opts(id,values){const s=$(id);s.replaceChildren(Object.assign(E("option","All"),{value:""}),...values.map(v=>Object.assign(E("option",states[v]||v),{value:v})));}
async function load(){if(!toggle.checked||doc){update();return;}failed=false;update();try{if(!pending)pending=window.NordlData.json("data/grid-manufacturing-projects-v1.json").then(join);doc=await pending;for(const [id,key] of [["manufacturingCountry","country"],["manufacturingEquipment","equipment"],["manufacturingStage","status"]])opts(id,[...new Set(doc.mapped.map(r=>r[key]))].sort());}catch{failed=true;}finally{pending=null;update();}}
function fit(){if(!toggle.checked){toggle.checked=true;fitPending=true;load();}if(!active||!map){fitPending=true;$("atlasDetailed").click();return;}const b=bounds(rows);if(!b){fitPending=true;return;}fitPending=false;const [[w,s],[e,n]]=b;map.fitBounds([[w===e?w-.1:w,s===n?s-.1:s],[w===e?e+.1:e,n===s?n+.1:n]],{padding:45,maxZoom:rows.some(r=>r.precision==='state')?5:7,duration:0});}
function attach(m,on){if(m!==map)clear();map=m;active=!!on;if(toggle.checked&&!doc&&!pending&&!failed)load();else update();}
toggle.addEventListener("change",()=>{if(!toggle.checked)fitPending=false;load();});for(const id of ["manufacturingCountry","manufacturingEquipment","manufacturingStage"])$(id).addEventListener("change",update);
$("manufacturingResults").addEventListener("change",()=>inspect(rows.find(r=>r.id===$("manufacturingResults").value),true));
$("manufacturingFit").addEventListener("click",fit);
window.NordlManufacturingAtlas={attach,getBounds:()=>bounds(rows),getMap:()=>map};
})();
