(()=>{'use strict';
const get=id=>document.getElementById(id);
const cats=[["prices","01 · POWER MARKETS","Electricity markets","European spot prices, regional differences and cheaper charging hours."],["grid","02 · POWER SYSTEM","Grid intelligence","Generation mix, interconnectors and cross-border electricity flows."],["hydro","03 · STORAGE","Hydro and storage","Reservoir levels, seasonal comparisons and European gas storage."],["fuels","04 · COMMODITIES","Commodity intelligence","Fuels, carbon, currency and energy-related company economics."],["weather","05 · ENERGY WEATHER","Weather intelligence","Temperatures, wind and heating demand across energy zones."],["calculators","06 · ENERGY TOOLS","Energy calculators","Estimate household, equipment and electric vehicle electricity costs."]];
const groups={energyMap:['energyMap'],prices:['energyMap','prices','day'],day:['prices','day'],grid:['energyMap','grid'],hydro:['hydroLab','hydro','gas','history','energyMap'],gas:['gas'],fuels:['fuels','pump','market'],pump:['fuels','pump','market'],market:['fuels','pump','market'],weather:['energyMap','weather','demand'],calculators:['calculators'],news:['news'],sources:['sources','datasets'],history:['history'],chartLab:['chartLab'],countries:['countries'],demand:['demand'],analyst:['analyst'],datasets:['datasets'],hydroLab:['hydroLab','hydro','history','energyMap'],plants:['plants'],assetProfile:['assetProfile']};
let gasAvailable=false;
const homeAtlas=get('energyMap'),homeLayout=homeAtlas.querySelector('.en-map-layout');
const atlasAnchor=document.createComment('atlas detail position'),layoutAnchor=document.createComment('atlas layout detail position');
homeAtlas.before(atlasAnchor);homeLayout.before(layoutAnchor);
const statusNodes=['atlasStatus','globalStatus'].map(id=>{const el=get(id),anchor=document.createComment(id+' detail position');el.before(anchor);return {el,anchor};});
const summary=get('globalOverviewStats').closest('.global-overview'),summaryAnchor=document.createComment('overview summary position');summary.before(summaryAnchor);
const layerNodes=['globalWri','atlasMeasuredFlows','globalMarketOverlay','atlasWindVectors'].map(id=>{const el=get(id).closest('label'),anchor=document.createComment(id+' detail position');el.before(anchor);return {el,anchor};});
let atlasHome=false;
function placeAtlas(home){
 if(home===atlasHome)return;atlasHome=home;
 if(home){get('overview').after(homeAtlas);homeAtlas.querySelector('.en-map-controls').before(homeLayout);for(const {el} of statusNodes)get('g01MapStatus').append(el);for(const {el} of layerNodes)get('overviewLayers').append(el);homeLayout.querySelector('.atlas-inspectors').prepend(summary);}
 else{summaryAnchor.after(summary);for(const {el,anchor} of layerNodes)anchor.after(el);for(const {el,anchor} of statusNodes)anchor.after(el);layoutAnchor.after(homeLayout);atlasAnchor.after(homeAtlas);}
}
function route(){const h=location.hash.slice(1),key=h.startsWith('asset/')?'assetProfile':Object.hasOwn(groups,h)?h:'overview',home=key==='overview';document.body.dataset.workspace=key;placeAtlas(home);for(const id of ['overview','enKpis','enPortal','researchQuick'])get(id).hidden=!home;document.querySelector('.en-disclaimer').hidden=!home;get('enDetailHead').hidden=home;for(const p of document.querySelectorAll('main > section.panel'))p.hidden=home?p.id!=='energyMap':!groups[key]?.includes(p.id);if(!home){const cat=cats.find(c=>groups[c[0]]?.includes(key));get('enDetailTitle').textContent=({energyMap:'Global Infrastructure Atlas',gas:'European gas storage',hydroLab:'Norwegian hydro intelligence',plants:'Power-plant explorer',assetProfile:'Plant research profile',history:'Historical reservoir intelligence',chartLab:'Advanced chart laboratory',countries:'Country dashboards',demand:'Weather demand scenarios',analyst:'Energy research assistant',datasets:'Datasets and developer access'})[key]||(cat?cat[2]:key==='energyMap'?'European energy map':key==='news'?'Energy projects':'Data and sources');get('enDetailIntro').textContent=key==='energyMap'?'Explore published infrastructure, switch layers and inspect source-linked assets.':key==='news'?'Track infrastructure projects, development stage and contribution to the energy system.':key==='gas'?'Reported storage, country comparison and daily changes.':cat?cat[3]:'Explore published energy research and its sources.';}document.querySelector('.en-crumb').textContent=home?'Energy / Overview':'Energy / '+get('enDetailTitle').textContent;}
window.addEventListener('hashchange',()=>{route();window.scrollTo(0,0);});
function node(tag,cls,value){const el=document.createElement(tag);if(cls)el.className=cls;if(value!==undefined)el.textContent=value;return el;}
function finite(v){return typeof v==='number'&&Number.isFinite(v);}
function avg(v){return Array.isArray(v)&&v.length&&v.every(finite)?v.reduce((a,b)=>a+b,0)/v.length:null;}
function priceRows(d){const m=new Map();for(const z of d.zones||[]){const n=avg(z.today?.eur);if(n!==null&&window.NordlData.comparable(z))m.set(z.zone,[z.zone,n*100]);}for(const z of d.europe||[]){const n=avg(z.cents);if(n!==null&&window.NordlData.comparable(z)&&!m.has(z.zone))m.set(z.zone,[z.zone,n]);}return [...m.values()].sort((a,b)=>a[1]-b[1]);}
function chart(id,title,rows,unit,range){const p=get('preview-'+id);p.replaceChildren(node('strong','',title));const selected=rows.filter(r=>finite(r[1])).slice(0,6);if(!selected.length){p.append(node('span','','Not available in published snapshot'));return;}const lo=range?range[0]:Math.min(0,...selected.map(r=>r[1])),hi=range?range[1]:Math.max(0,...selected.map(r=>r[1])),span=hi-lo||1,position=v=>Math.max(0,Math.min(100,(v-lo)/span*100));for(const [name,val,normal] of selected){const row=node('div','en-preview-row'),track=node('div','en-preview-track'),bar=node('i',val<0?'neg':'');const start=position(0),end=position(val);bar.style.left=Math.min(start,end)+'%';bar.style.width=Math.abs(end-start)+'%';track.append(bar);if(finite(normal)){const mark=node('em');mark.style.left=position(normal)+'%';track.append(mark);}row.append(node('span','',String(name)),track,node('b','',val.toFixed(1)+unit));p.append(row);}}
// Published policy intentionally excludes legacy Statnett generation mix and
// vendor commodity quotes. Use independently approved, dated source datasets.
let previewRun=0;
function previewNote(id,message,warning=false){
 const p=get('preview-'+id);const n=node('span','en-preview-source',(warning?'Warning: ':'')+message);
 if(warning){n.setAttribute('data-preview-warning','true');n.style.color='var(--ink)';}
 p.append(n);p.dataset.previewStatus=warning?'degraded':'available';
}
function fallbackPreview(id,title,reason){
 chart(id,title,[],'');const p=get('preview-'+id);p.replaceChildren(node('strong','',title));
 previewNote(id,reason,true);if(reason.startsWith('Loading'))p.dataset.previewStatus='loading';
}
function ageDays(date){const t=Date.parse(date);return Number.isFinite(t)?Math.max(0,Math.floor((Date.now()-t)/86400000)):Infinity;}
async function approvedPreviews(){
 const seq=++previewRun;
 const results=await Promise.allSettled([window.NordlData.json('data/us-grid-v1.json'),window.NordlData.json('data/economic-reference-v1.json')]);
 if(seq!==previewRun)return;
 const grid=results[0].status==='fulfilled'?results[0].value:null;
 const core=(grid?.authorities||[]).filter(r=>r.coreMarket===true&&r.date===grid.date&&r.hours===24&&finite(r.peakDemandMW)&&r.peakDemandMW>0);
 if(grid?.schemaVersion===1&&grid.source==='U.S. Energy Information Administration, Form EIA-930'&&core.length===7&&Number.isFinite(Date.parse(grid.date))){
  chart('grid','US grid · reported peak demand (GW)',core.sort((a,b)=>b.peakDemandMW-a.peakDemandMW).map(r=>[r.code,r.peakDemandMW/1000]),'');
  previewNote('grid','EIA-930 · complete UTC day '+grid.date+' · individual peaks, not simultaneous · Nordic mix not published'+(ageDays(grid.date)>3?' · older observation':''),ageDays(grid.date)>3);
 }else fallbackPreview('grid','Grid observations','US grid snapshot unavailable; Nordic generation mix is not cleared for publication. Open grid research for sources.');
 const economic=results[1].status==='fulfilled'?results[1].value:null;
 const rows=(economic?.series||[]).filter(r=>['eia:RBRTE','eia:RWTC'].includes(r.key)&&r.provider==='eia'&&r.unit==='USD/barrel'&&finite(r.value)&&r.value>0&&Number.isFinite(Date.parse(r.period)));
 if(rows.length){
  chart('fuels','Crude oil spot prices · USD/barrel',rows.map(r=>[r.key==='eia:RBRTE'?'Brent':'WTI',r.value]),'');
  previewNote('fuels','EIA · '+rows.map(r=>(r.key==='eia:RBRTE'?'Brent ':'WTI ')+r.period).join(' · ')+' · dated spot observations, not live quotes'+(rows.some(r=>ageDays(r.period)>7)?' · older observations':''),rows.length!==2||rows.some(r=>ageDays(r.period)>7));
 }else fallbackPreview('fuels','Commodity observations','Approved EIA spot-price series unavailable. Open commodity research for source status.');
}
function render(d){gasAvailable=!!d.gasStorage?.countries?.length;const p=priceRows(d);chart('prices','Selected low/high zones · EUR cents/kWh',p.length>6?[...p.slice(0,3),...p.slice(-3)]:p,'');fallbackPreview('grid','Grid observations','Loading approved EIA grid observations…');chart('hydro','Reservoir fill · line = seasonal normal',Object.entries(d.reservoirs?.zones||{}).filter(r=>finite(r[1].fill)).map(([k,v])=>[k,v.fill*100,finite(v.normal)?v.normal*100:null]),'%',[0,100]);fallbackPreview('fuels','Commodity observations','Loading approved EIA commodity observations…');chart('weather','Reported temperature · °C',Object.entries(d.weather||{}).map(([k,v])=>[k,v.tempNow]),'°');route();approvedPreviews();}
function calc(usage,rate,fixed){return usage*rate+fixed;}
function evEnergy(km,per100,eff){return km/100*per100/(eff/100);}
function calculate(){const read=id=>get(id).valueAsNumber;const money=v=>new Intl.NumberFormat(undefined,{style:'currency',currency:get('currencyIn').value}).format(v);if(get('enCostForm').checkValidity()){const m=calc(read('usageIn'),read('rateIn'),read('fixedIn'));get('costOut').textContent=money(m)+' / month • '+money(m*12)+' / year';}else get('costOut').textContent='Enter valid values.';if(get('enEvForm').checkValidity()&&get('rateIn').checkValidity()){const e=evEnergy(read('distanceIn'),read('efficiencyIn'),read('lossIn'));get('evOut').textContent=money(e*read('rateIn'))+' / month • '+e.toFixed(1)+' kWh from grid';}else get('evOut').textContent='Enter valid values.';}
for(const id of ['enCostForm','enEvForm']){get(id).addEventListener('submit',e=>e.preventDefault());get(id).addEventListener('input',calculate);get(id).addEventListener('change',calculate);}
const tool=node('div','en-tool-preview');for(const [t,s] of [['kWh','Household & equipment'],['EV','Charging costs']]){const d=node('div');d.append(node('b','',t),node('span','',s));tool.append(d);}get('preview-calculators').replaceChildren(node('strong','','Estimate costs using your own tariff'),tool);
window.addEventListener('energy:snapshot',e=>render(e.detail));window.addEventListener('energy:unavailable',()=>{for(const c of cats)if(c[0]!=='calculators')get('preview-'+c[0]).textContent='Data unavailable';route();approvedPreviews();});calculate();if(typeof DATA!=='undefined'&&DATA)render(DATA);else route();
})();