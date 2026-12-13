(()=>{'use strict';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
function priceSeries(zone){const d=zone?.today;return d&&Array.isArray(d.local)&&d.local.length===24&&d.local.every(finite)&&Array.isArray(d.hours)&&d.hours.length===24&&d.hours.every((h,i)=>h===i)&&typeof zone.currency==='string'&&typeof d.date==='string'?{values:d.local,labels:d.hours.map(h=>String(h).padStart(2,'0')+':00'),currency:zone.currency,date:d.date}:null;}
function europeanPriceSeries(z){const a=z?.cents,t=z?.startsUtc,step=z?.intervalSeconds;if(z?.marketType!=='day_ahead'||z.complete!==true||z.unit!=='eurocent/kWh'||![900,3600].includes(step)||!Array.isArray(a)||!Array.isArray(t)||a.length!==t.length||![23,24,25].includes(a.length*step/3600)||!a.every(finite)||!t.every((s,i)=>Number.isFinite(Date.parse(s))&&(!i||Date.parse(s)-Date.parse(t[i-1])===step*1000)))return null;return {values:a,labels:t.map(s=>new Date(s).toISOString().slice(11,16)+' UTC'),currency:'EUR cents',date:z.date,step};}
function availablePrices(d){const out=[];for(const z of d?.zones||[]){const series=priceSeries(z);if(series)out.push({zone:z.zone,series});}for(const z of d?.europe||[]){const series=europeanPriceSeries(z);if(series&&!out.some(r=>r.zone===z.zone))out.push({zone:z.zone,series});}return out;}
function reservoirRows(snapshot){return Object.entries(snapshot?.reservoirs?.zones||{}).filter(([,r])=>finite(r.fill)&&r.fill>=0&&r.fill<=1).sort(([a],[b])=>a.localeCompare(b)).map(([zone,r])=>({zone,fill:r.fill*100,normal:finite(r.normal)&&r.normal>=0&&r.normal<=1?r.normal*100:null}));}
function scopeKey(g){return g?.type==='Region'&&typeof g.name==='string'?'region:'+g.name:g?.type==='Country or economy'&&typeof g.code==='string'&&/^[A-Z]{3}$/.test(g.code)?'country:'+g.code:null;}
const continentNames=['World','Europe','North America','South America','Asia','Africa','Oceania'];
function geographyOptions(d){const gs=d?.yearly?.geographies;if(!Array.isArray(gs))return [];const counts=new Map();for(const g of gs){const k=scopeKey(g);if(k)counts.set(k,(counts.get(k)||0)+1);}return [...continentNames.map(name=>({key:'region:'+name,name,type:'Region'})),...gs.filter(g=>scopeKey(g)?.startsWith('country:')&&counts.get(scopeKey(g))===1&&typeof g.name==='string').sort((a,b)=>a.name.localeCompare(b.name)).map(g=>({key:scopeKey(g),name:g.name,type:g.type}))];}
function scopedHistory(d,key){if(!worldRenewableSummary(d,key))return [];const g=d.yearly.geographies.find(g=>scopeKey(g)===key);const rows=new Map(g.rows.map(r=>[r.period,r])),first=Number(g.rows[0].period),last=Number(g.rows.at(-1).period);if(last-first>100)return [];return Array.from({length:last-first+1},(_,i)=>{const period=String(first+i),r=rows.get(period);return {period,solar:finite(r?.solar?.twh)&&r.solar.twh>=0?r.solar.twh:null,wind:finite(r?.wind?.twh)&&r.wind.twh>=0?r.wind.twh:null};});}
function operationalSummary(key,d){
 const metric=(label,value,unit,period)=>({label,value:finite(value)?value:null,unit,period});
 const valid=t=>typeof t==='string'&&Number.isFinite(Date.parse(t));
 if(key==='country:FIN'&&d?.schema_version===1&&d.provider==='fingrid'&&d.license==='https://creativecommons.org/licenses/by/4.0/'&&Array.isArray(d.rows)){
  const rows=d.rows.filter(r=>[192,193,181,191].includes(r.datasetId)&&r.unit==='MW'&&valid(r.time)&&valid(r.endTime)&&Date.parse(r.endTime)-Date.parse(r.time)===180000&&finite(r.value));
  const latest=rows.reduce((m,r)=>Math.max(m,Date.parse(r.endTime)),-Infinity);if(!Number.isFinite(latest))return null;
  return {source:'Fingrid · CC BY 4.0 · 3-minute observations',cards:[[192,'Production'],[193,'Consumption'],[181,'Wind'],[191,'Hydro']].map(([id,label])=>{const a=rows.filter(r=>r.datasetId===id&&Date.parse(r.endTime)===latest);return metric(label,a.length===1?a[0].value:null,'MW',new Date(latest).toISOString());})};
 }
 if(key==='country:DNK'&&d?.schema_version===1&&d.provider==='energinet'&&d.license==='https://creativecommons.org/licenses/by/4.0/'&&d.units?.GrossCon==='MWh'&&d.units?.CO2PerkWh==='g/kWh'&&Array.isArray(d.rows)){
  const rows=d.rows.filter(r=>['DK1','DK2'].includes(r.id)&&valid(r.time)&&valid(r.endTime)&&Date.parse(r.endTime)-Date.parse(r.time)===3600000);
  const latest=rows.reduce((m,r)=>Math.max(m,Date.parse(r.endTime)),-Infinity);if(!Number.isFinite(latest))return null;
  return {source:'Energinet · CC BY 4.0 · hourly zone observations · provisional; carbon method changed 2026-09-01',cards:['DK1','DK2'].flatMap(id=>{const a=rows.filter(r=>r.id===id&&Date.parse(r.endTime)===latest),r=a.length===1?a[0]:null,period=new Date(latest).toISOString();return [metric(id+' consumption',r?.GrossCon,'MWh',period),metric(id+' consumption carbon',r?.CO2PerkWh,'g/kWh',period)];})};
 }
 if(key==='country:GBR'&&d?.schemaVersion===1&&d.provider==='NESO'&&d.scope==='GB_source_reported_corrected_mix'&&d.licenseUrl==='https://www.neso.energy/data-portal/neso-open-licence'&&d.units==='MW'&&Array.isArray(d.rows)){
  const rows=d.rows.filter(r=>valid(r.timeUtc)).sort((a,b)=>Date.parse(a.timeUtc)-Date.parse(b.timeUtc)),r=rows.at(-1);if(!r||rows.filter(x=>x.timeUtc===r.timeUtc).length!==1)return null;
  return {source:'NESO · Open Licence · Great Britain half-hour renewable fields only, not total mix',cards:[metric('WIND',r.WIND,'MW',r.timeUtc),metric('WIND_EMB',r.WIND_EMB,'MW',r.timeUtc),metric('SOLAR',r.SOLAR,'MW',r.timeUtc)]};
 }
 if(key==='country:USA'&&d?.schemaVersion===1&&d.source==='U.S. Energy Information Administration, Form EIA-930'&&/^\d{4}-\d{2}-\d{2}$/.test(d.date)&&Array.isArray(d.authorities)){
  const rows=d.authorities.filter(r=>r.coreMarket===true&&r.date===d.date&&r.hours===24&&finite(r.peakDemandMW)&&r.peakDemandMW>0);if(rows.length!==7||new Set(rows.map(r=>r.code)).size!==7)return null;
  return {source:'EIA-930 · complete UTC day · individual authority peaks, not simultaneous or national total',cards:rows.sort((a,b)=>b.peakDemandMW-a.peakDemandMW).map(r=>metric(r.code+' peak demand',r.peakDemandMW,'MW',d.date))};
 }
 return null;
}
// Reuse the exact existing source contract for each observation interval.
function operationalHistory(key,d){
 const gap={'country:FIN':180000,'country:DNK':3600000,'country:GBR':1800000}[key];
 if(!gap||!Array.isArray(d?.rows)||!operationalSummary(key,d))return [];
 const groups=new Map();
 for(const row of d.rows){const t=Date.parse(key==='country:GBR'?row.timeUtc:row.endTime);if(!Number.isFinite(t))continue;if(!groups.has(t))groups.set(t,[]);groups.get(t).push(row);}
 const series=new Map();
 for(const [t,rows] of [...groups].sort((a,b)=>a[0]-b[0])){
  const obs=operationalSummary(key,{...d,rows});if(!obs)continue;
  for(const c of obs.cards){if(Date.parse(c.period)!==t)continue;const id=c.unit+'|'+c.label;if(!series.has(id))series.set(id,{label:c.label,unit:c.unit,maxGap:gap,rows:[]});series.get(id).rows.push({t,value:c.value});}
 }
 return [...series.values()];
}
function observationTime(summary){const ts=summary?.cards?.map(c=>Date.parse(c.period));return ts?.length&&ts.every(Number.isFinite)?Math.max(...ts):null;}
function operationalRevision(key,previous,next){
 const summary=operationalSummary(key,next);if(!summary)return null;
 const old=previous?operationalSummary(key,previous):null;
 if(old&&observationTime(summary)<observationTime(old))return null;
 return {summary,changed:!previous||JSON.stringify(previous)!==JSON.stringify(next)};
}
function worldRenewableSummary(d,scope='region:World'){
 const x=d?.yearly;
 if(d?.schemaVersion!==1||d.scope!=='source_reported_annual_monthly_not_live'||d.license!=='https://creativecommons.org/licenses/by/4.0/'||d.attribution!=='Ember, Yearly and Monthly Electricity Data, adapted by Nordl'||!Number.isFinite(Date.parse(d.collectedAt))||x?.source!=='https://ember-energy.org/data/yearly-electricity-data/'||!Number.isFinite(Date.parse(x.sourceModified))||Date.parse(x.sourceModified)>Date.parse(d.collectedAt)+120000||!Array.isArray(x.geographies))return null;
 const world=x.geographies.filter(g=>scopeKey(g)===scope);
 if(world.length!==1||!Array.isArray(world[0].rows)||!world[0].rows.length)return null;
 const rows=world[0].rows;
 if(rows.some((r,i)=>!/^\d{4}$/.test(r.period)||i&&r.period<=rows[i-1].period))return null;
 const row=rows.at(-1),value=(f,k)=>{const n=row[f]?.[k];return finite(n)&&n>=0&&(k!=='share'||n<=100)?n:null;};
 return {period:row.period,sourceModified:x.sourceModified,collectedAt:d.collectedAt,solar:{twh:value('solar','twh'),share:value('solar','share')},wind:{twh:value('wind','twh'),share:value('wind','share')}};
}
if(typeof module!=='undefined'&&module.exports){module.exports={priceSeries,europeanPriceSeries,availablePrices,reservoirRows,worldRenewableSummary,geographyOptions,scopedHistory,operationalSummary,operationalHistory,operationalRevision,observationTime};return;}
const $=id=>document.getElementById(id),ns='http://www.w3.org/2000/svg';
if(!$('visualTitle'))return;
const el=(tag,t)=>{const n=document.createElement(tag);if(t!==undefined)n.textContent=String(t);return n;};
const s=(tag,a={},t)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));if(t!==undefined)n.textContent=t;return n;};
let scopeData=null,scopeChoices=[],scopeToken=0,activeScope=null,opRequest=0,opPending=null;const retainedOps=new Map();
const opFiles={'country:FIN':'fingrid-v1.json','country:DNK':'energinet-v1.json','country:GBR':'gb-renewable-mix-v1.json','country:USA':'us-grid-v1.json'};
function shareGauge(f,value){
 const n=el('div');n.className='overview-gauge';const valid=finite(value)&&value>=0&&value<=100;
 const svg=s('svg',{viewBox:'0 0 100 60','aria-hidden':'true'}),arc='M 9 50 A 41 41 0 0 1 91 50';
 svg.append(s('path',{d:arc,fill:'none',stroke:'var(--line)','stroke-width':8,pathLength:100}));
 if(valid)svg.append(s('path',{d:arc,fill:'none',stroke:f==='solar'?'#d9a141':'var(--accent)','stroke-width':8,pathLength:100,'stroke-dasharray':value+' 100'}));
 svg.append(s('text',{x:50,y:45,'text-anchor':'middle',fill:'currentColor','font-size':16},valid?value.toFixed(1)+'%':'—'));
 n.append(svg,el('small','0–100% · annual share'));return n;
}
function chartDisclosure(target,title,draw){
 const details=el('details'),head=el('summary',title),host=el('div');details.className='overview-chart-details';host.className='overview-chart-host';details.append(head,host);target.append(details);
 let drawn=false;details.addEventListener('toggle',()=>{if(details.open&&!drawn){drawn=true;draw(host);}});return details;
}
function renderOperationalCharts(target,key,d,name){
 const histories=operationalHistory(key,d),colors=['var(--accent)','#d9a141','#7c9ee8','#b58cdd'];
 for(const unit of [...new Set(histories.map(x=>x.unit))]){
  const series=histories.filter(x=>x.unit===unit).map((x,i)=>({...x,field:'value',color:colors[i%colors.length]}));
  if(!series.some(x=>x.rows.some(r=>finite(r.value))))continue;
  chartDisclosure(target,'Inspect retained '+unit+' observations',host=>window.NordlCharts.render(host,{title:name+' · retained '+unit+' observations',unit,timeOfDay:true,series}));
 }
}
function updateOperational(key,name,token,force=false){
 const op=$('overviewOperationalStats'),os=$('overviewOperationalStatus'),charts=$('overviewOperationalCharts'),stamp=$('overviewRefreshStatus');
 if(!opFiles[key]){stamp.textContent='No operational feed for this geography; annual source vintage shown above.';return Promise.resolve();}
 if(opPending?.token===token)return opPending.promise;
 const n=++opRequest,previous=retainedOps.get(key);
 const fmt=n=>n===null?'Unavailable':n.toLocaleString('en-GB',{maximumFractionDigits:2});
 const valid=()=>token===scopeToken&&n===opRequest&&activeScope===key;
 const display=(d,r)=>{
  os.textContent=r.source;
  op.replaceChildren(...r.cards.map(k=>{const a=el('article');a.dataset.metric=k.label;a.classList.toggle('primary-operational',key==='country:FIN'&&['Production','Consumption'].includes(k.label));const reading=el('strong',k.value===null?'Unavailable':fmt(k.value)+' '+k.unit);a.append(el('small',k.label),reading,el('span',k.period.includes('T')?new Date(k.period).toISOString().replace('T',' ').slice(0,16)+' UTC · '+(key==='country:GBR'?'source timestamp':'interval end'):k.period+' UTC day'));return a;}));
  charts.replaceChildren();renderOperationalCharts(charts,key,d,name);
 };
 const status=(message,record)=>{stamp.textContent=message+(record?' · last verified retrieval '+new Date(record.checked).toISOString()+' · source observation '+new Date(observationTime(record.summary)).toISOString():'');};
 if(previous&&!op.children.length){display(previous.doc,previous.summary);status('Retained readings; checking published source',previous);}
 else if(!previous)status('Checking published source…');
 const p=(async()=>{
  try{
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);let d;
   try{const res=await fetch('data/'+opFiles[key],{cache:'no-cache',signal:controller.signal});if(!res.ok)throw Error('HTTP '+res.status);d=await res.json();}finally{clearTimeout(timer);}
   if(!valid())return;
   const revision=operationalRevision(key,previous?.doc,d);if(!revision)throw Error('Invalid or older observation');
   const record={doc:d,summary:revision.summary,checked:Date.now()};retainedOps.set(key,record);
   if(revision.changed||!op.children.length)display(d,revision.summary);
   status(revision.changed?'Published readings updated':'Published readings revalidated; no source change',record);
  }catch{if(!valid())return;if(previous){os.textContent=previous.summary.source+' · retained after refresh failure';status('Refresh failed; showing last verified readings',previous);}else{os.textContent='Source unavailable; no estimated values.';status('Refresh failed; no validated readings');}}
 })().finally(()=>{if(opPending?.n===n)opPending=null;});
 opPending={token,n,promise:p};return p;
}
function refreshOverview(){if(document.hidden||document.body.dataset.workspace!=='overview'||!activeScope)return;const key=activeScope,name=scopeChoices.find(x=>x.key===key)?.name||'World';return updateOperational(key,name,scopeToken,true);}
function renderScope(key){activeScope=key;
 const panel=$('globalOverviewStats').closest('.global-overview'),operational=$('overviewOperationalStats').closest('.overview-operational');const hasOperational=Object.hasOwn(opFiles,key);panel.classList.toggle('has-operational',hasOperational);if(hasOperational)panel.prepend(operational);else panel.insertBefore(operational,panel.querySelector('.global-overview-credit'));$('overviewOperationalTitle').textContent=hasOperational?(scopeChoices.find(x=>x.key===key)?.name||key)+' · reported system conditions':'Reported system conditions';$('overviewRefreshNow').hidden=!hasOperational;
 const token=++scopeToken,choice=scopeChoices.find(x=>x.key===key),name=choice?.name||'World',summary=worldRenewableSummary(scopeData,key),stats=$('globalOverviewStats'),status=$('globalOverviewStatus');
 const fmt=n=>n===null?'Unavailable':n.toLocaleString('en-GB',{maximumFractionDigits:2});
 $('globalOverviewTitle').textContent=name+' · renewable generation';
 stats.replaceChildren(...['solar','wind'].map(f=>{const a=el('article'),r=summary?.[f];a.dataset.fuel=f;a.append(el('small',(f==='solar'?'Solar':'Wind')+' generation'),el('strong',r&&r.twh!==null?fmt(r.twh)+' TWh':'Unavailable'),el('span',r&&r.share!==null?fmt(r.share)+'% of electricity generation':'Share unavailable'));a.append(shareGauge(f,r?.share));return a;}));
 status.textContent=summary?name+' · '+summary.period+' annual observations · Ember release '+summary.sourceModified.slice(0,10)+' · collected '+summary.collectedAt.slice(0,10)+' · not live generation.':name+' · no exact source-reported annual aggregate available. No substitute geography.';
 const mix=$('overviewMix');mix.replaceChildren();
 if(summary&&summary.solar.share!==null&&summary.wind.share!==null&&summary.solar.share+summary.wind.share<=100){const bar=el('div');bar.className='overview-mix-bar';bar.setAttribute('role','img');bar.setAttribute('aria-label','Solar '+summary.solar.share+'%, wind '+summary.wind.share+'%, other generation '+(100-summary.solar.share-summary.wind.share).toFixed(2)+'%');for(const [fuel,n] of [['solar',summary.solar.share],['wind',summary.wind.share],['other',100-summary.solar.share-summary.wind.share]]){const seg=el('i');seg.dataset.fuel=fuel;seg.style.width=n+'%';bar.append(seg);}mix.append(el('small','Annual electricity share · solar / wind / other'),bar);}
 const plot=$('overviewHistory');plot.replaceChildren();const rows=scopedHistory(scopeData,key);if(rows.length){const vals=rows.flatMap(r=>[r.solar,r.wind]).filter(finite),max=Math.max(1,...vals),svg=s('svg',{viewBox:'0 0 300 100',role:'img','aria-label':'Annual solar and wind generation TWh; missing periods blank'});for(const y of [10,45,80])svg.append(s('line',{x1:0,x2:300,y1:y,y2:y,stroke:'var(--line)'}));rows.forEach((r,i)=>{for(const [j,f] of ['solar','wind'].entries()){const n=r[f];if(n===null)continue;const width=300/rows.length,rect=s('rect',{x:i*width+j*width/2,y:80-n/max*70,width:Math.max(.5,width/2-1),height:n/max*70,fill:f==='solar'?'#d9a141':'var(--accent)'});rect.append(s('title',{},r.period+' '+f+' '+n+' TWh'));svg.append(rect);}});const label=el('label','Inspect annual observation '),select=el('select'),readout=el('output');select.setAttribute('aria-label','Inspect annual observation');select.id='overviewHistoryYear';readout.id='overviewHistoryReadout';readout.setAttribute('aria-live','polite');for(const r of rows){const o=el('option',r.period);o.value=r.period;select.append(o);}select.value=rows.at(-1).period;const inspect=()=>{const r=rows.find(r=>r.period===select.value);if(!r)return;readout.textContent=r.period+' · Solar: '+(r.solar===null?'Unavailable':fmt(r.solar)+' TWh')+' · Wind: '+(r.wind===null?'Unavailable':fmt(r.wind)+' TWh');};select.addEventListener('change',inspect);label.append(select);inspect();plot.append(el('small','Annual history · TWh · '+rows[0].period+'–'+rows.at(-1).period),svg,label,readout);chartDisclosure(plot,'Explore generation chart',host=>window.NordlCharts.render(host,{title:name+' annual generation',unit:'TWh',min:0,series:['solar','wind'].map((f,i)=>({label:f==='solar'?'Solar':'Wind',field:f,color:i?'var(--accent)':'#d9a141',maxGap:366*86400000,rows:rows.map(r=>({...r,t:Date.parse(r.period+'-01-01T00:00:00Z')}))}))}));}
 const op=$('overviewOperationalStats'),os=$('overviewOperationalStatus');op.replaceChildren();$('overviewOperationalCharts').replaceChildren();os.textContent=opFiles[key]?'Loading '+name+' published observations…':'Operational source not available in this overview for '+name+'.';
 updateOperational(key,name,token);
 window.NordlOverviewScope={key,name};window.dispatchEvent(new CustomEvent('energy:overview-scope',{detail:{key,name}}));
}
function applyScope(key,save=false){if(!scopeChoices.some(x=>x.key===key))key='region:World';$('overviewScope').value=key;for(const b of document.querySelectorAll('[data-overview-scope]'))b.setAttribute('aria-pressed',String(b.dataset.overviewScope===key));for(const a of document.querySelectorAll('[data-overview-nav]')){if(a.dataset.overviewNav===key&&document.body.dataset.workspace==='overview')a.setAttribute('aria-current','true');else a.removeAttribute('aria-current');}if(save){const u=new URL(location.href);if(key==='region:World')u.searchParams.delete('scope');else u.searchParams.set('scope',key);if(u.href!==location.href)history.pushState(null,'',u);}renderScope(key);}
if($('globalOverviewStats'))window.NordlData.when(['overview'],()=>window.NordlData.json('data/ember-renewables-v1.json').then(d=>{scopeData=d;scopeChoices=geographyOptions(d);const sel=$('overviewScope');sel.replaceChildren();for(const type of ['Region','Country or economy']){const group=el('optgroup');group.label=type==='Region'?'World & continents':'Countries & economies';for(const x of scopeChoices.filter(y=>y.type===type)){const o=el('option',x.name);o.value=x.key;group.append(o);}sel.append(group);}sel.disabled=false;const restore=()=>applyScope(new URL(location.href).searchParams.get('scope')||'region:World');sel.addEventListener('change',()=>applyScope(sel.value,true));for(const b of document.querySelectorAll('[data-overview-scope]'))b.addEventListener('click',()=>applyScope(b.dataset.overviewScope,true));window.addEventListener('popstate',restore);window.addEventListener('hashchange',()=>{if(document.body.dataset.workspace==='overview')restore();else for(const a of document.querySelectorAll('[data-overview-nav]'))a.removeAttribute('aria-current');});for(const a of document.querySelectorAll('[data-overview-nav]'))a.addEventListener('click',e=>{if(e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();applyScope(a.dataset.overviewNav,true);if(location.hash!=='#overview')location.hash='overview';$('enCloseMenu')?.click();});restore();}).catch(()=>{scopeChoices=[{key:'region:World',name:'World',type:'Region'}];renderScope('region:World');}));
window.addEventListener('energy:refresh-tick',refreshOverview);$('overviewRefreshNow').addEventListener('click',refreshOverview);
let snap=null;const M=window.NordlMonitor;let all=[];const dateSelect=$('monitorDay');function dates(){const old=dateSelect.value,items=all.filter(r=>r.zone===$('visualZone').value).sort((a,b)=>a.date.localeCompare(b.date));dateSelect.replaceChildren(...items.map(r=>{const o=el('option',r.date+(r.stale?' · last known':''));o.value=r.date;return o;}));if(items.some(r=>r.date===old))dateSelect.value=old;dateSelect.disabled=!items.length;}
function price(){const target=$('visualPrice'),stats=$('visualPriceStats'),readout=$('visualReadout'),table=$('visualPriceTable');target.replaceChildren();stats.replaceChildren();table.replaceChildren();readout.textContent='';const series=all.find(r=>r.zone===$('visualZone').value&&r.date===dateSelect.value);M.updatePrice(series||null);const z=series?{zone:series.zone}:null,d=series?{...series,labels:series.times.map(t=>new Date(t).toISOString().slice(11,16)+' UTC')}:null;if(!d){target.textContent='No complete published delivery series for this zone.';return;}const v=d.values,lo=Math.min(...v,0),hi=Math.max(...v,0),span=hi-lo||1,mean=v.reduce((a,b)=>a+b,0)/v.length;
for(const [name,val] of [['Daily mean',mean],['Minimum',Math.min(...v)],['Maximum',Math.max(...v)]]){const n=el('div');n.className='visual-stat';n.append(el('span',name),el('b',val.toFixed(3)),el('span',d.unit));stats.append(n);}
window.NordlCharts.render(target,{title:'Published delivery price, '+z.zone+' '+d.date,unit:d.unit,timeOfDay:true,stepMs:d.step*1000,min:lo,max:hi,series:[{rows:v.map((value,i)=>({t:d.times[i],value})),field:'value',label:z.zone,color:'var(--accent)',maxGap:d.step*1000}],onInspect:text=>{readout.textContent=text;}});
const t=el('table'),header=el('tr');header.append(el('th','Delivery interval'),el('th',d.unit));t.append(header);v.forEach((n,i)=>{const tr=el('tr');tr.append(el('td',d.labels[i]),el('td',n.toFixed(3)));t.append(tr);});table.append(t);
}
function hydro(){const target=$('visualHydro'),rows=reservoirRows(snap);target.replaceChildren();if(!rows.length){target.textContent='No reservoir observations.';return;}const svg=s('svg',{viewBox:'0 0 380 '+(rows.length*39+42),role:'img','aria-label':rows.map(r=>r.zone+' '+r.fill.toFixed(1)+' percent, median '+(r.normal===null?'unavailable':r.normal.toFixed(1)+' percent')).join('; ')});const x=n=>50+n*2.65;for(const n of [0,25,50,75,100]){svg.append(s('line',{x1:x(n),x2:x(n),y1:12,y2:rows.length*39+4,class:'plot-grid'}),s('text',{x:x(n),y:rows.length*39+22,'text-anchor':'middle'},n+'%'));}rows.forEach((r,i)=>{const y=12+i*39;svg.append(s('text',{x:3,y:y+17},r.zone),s('rect',{x:50,y:y+4,width:265,height:18,rx:5,fill:'var(--panel-lit)'}),s('rect',{x:50,y:y+4,width:r.fill*2.65,height:18,rx:5,fill:'var(--accent)','fill-opacity':.72}));if(r.normal!==null)svg.append(s('line',{x1:x(r.normal),x2:x(r.normal),y1:y,y2:y+26,stroke:'var(--ink)','stroke-width':2}));svg.append(s('text',{x:376,y:y+17,'text-anchor':'end'},r.fill.toFixed(1)+'%'));});target.append(svg);}
function render(d){snap=d;const select=$('visualZone'),previous=select.value;all=M.marketSeries(d);const zones=[...new Set(all.map(r=>r.zone))];select.replaceChildren(...zones.map(z=>{const o=el('option',z);o.value=z;return o;}));if(zones.includes(previous))select.value=previous;else if(zones.includes('NO3'))select.value='NO3';select.disabled=!zones.length;dates();const time=Date.parse(d.generated);$('visualStamp').textContent=Number.isFinite(time)?'Snapshot '+new Date(time).toLocaleString():'Snapshot time unavailable';price();hydro();}
$('visualZone').addEventListener('change',()=>{dates();price();});dateSelect.addEventListener('change',price);
window.addEventListener('energy:snapshot',e=>render(e.detail));window.addEventListener('energy:unavailable',()=>{snap=null;all=[];dates();$('visualStamp').textContent='Data unavailable';price();hydro();});if(typeof DATA!=='undefined'&&DATA)render(DATA);
})();