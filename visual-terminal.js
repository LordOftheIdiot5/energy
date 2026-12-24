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
function norwaySystem(d){
 const g=d?.grid,n=g?.byCountry?.NO;
 if(d?.publication?.sources?.grid!=='Statnett driftsdata / open operational data'||g?.source!=='Statnett driftsdata'||g.sourceUrl!=='https://driftsdata.statnett.no/'||!Number.isFinite(Date.parse(g.checkedAt))||!n)return null;
 const valid=v=>finite(v)&&v>=0,fields=[['hydro','Hydro'],['wind','Wind'],['thermal','Thermal'],['nuclear','Nuclear'],['other','Other (reported)']];
 const fuels=fields.filter(([k])=>valid(n[k])).map(([k,label])=>({label,value:n[k]}));
 const subtotal=fuels.length?fuels.reduce((sum,r)=>sum+r.value,0):null;
 const cards=[{label:'Consumption',value:valid(n.consumption)?n.consumption:null,unit:'MW',period:g.checkedAt},{label:'Reported production subtotal',value:subtotal,unit:'MW',period:g.checkedAt},...fuels.map(r=>({...r,unit:'MW',period:g.checkedAt}))];
 if(cards.every(r=>r.value===null))return null;
 return {source:'Statnett driftsdata · checked time, measurement interval not supplied · production subtotal of reported fuels only',cards,fuels};
}
function operationalSummary(key,d){
 if(key==='country:NOR')return norwaySystem(d);
 const metric=(label,value,unit,period)=>({label,value:finite(value)?value:null,unit,period});
 const valid=t=>typeof t==='string'&&Number.isFinite(Date.parse(t));
 if(key==='country:FIN'&&d?.schema_version===1&&d.provider==='fingrid'&&d.license==='https://creativecommons.org/licenses/by/4.0/'&&Array.isArray(d.rows)){
  const rows=d.rows.filter(r=>[192,193,181,191].includes(r.datasetId)&&r.unit==='MW'&&valid(r.time)&&valid(r.endTime)&&Date.parse(r.endTime)-Date.parse(r.time)===180000&&finite(r.value));
  const newest=rows.reduce((m,r)=>Math.max(m,Date.parse(r.endTime)),-Infinity);if(!Number.isFinite(newest))return null;
  // The four readings do not always arrive together: use the latest interval they all share, up to 15 minutes back, never a mix of times.
  let latest=newest;for(let t=newest;t>=newest-900000;t-=180000)if([192,193,181,191].every(id=>rows.filter(r=>r.datasetId===id&&Date.parse(r.endTime)===t).length===1)){latest=t;break;}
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
// Explicit market geography mapping. These are bidding zones, not country totals.
const roomZones={NOR:['NO1','NO2','NO3','NO4','NO5'],SWE:['SE1','SE2','SE3','SE4'],DNK:['DK1','DK2'],FIN:['FI'],DEU:['DE-LU'],FRA:['FR'],NLD:['NL'],BEL:['BE'],AUT:['AT'],CHE:['CH'],POL:['PL'],EST:['EE'],LVA:['LV'],LTU:['LT'],ESP:['ES'],ITA:['IT-North']};
function roomScopeZones(key){return key?.startsWith('country:')?roomZones[key.slice(8)]||[]:[];}
function roomMix(key,summary){
 if(key!=='country:FIN'||!summary)return null;
 const rows=['Production','Wind','Hydro'].map(name=>summary.cards.find(c=>c.label===name));
 if(rows.some(r=>!r||r.unit!=='MW'||!finite(r.value)||r.value<0)||new Set(rows.map(r=>r.period)).size!==1)return null;
 const [total,wind,hydro]=rows.map(r=>r.value);if(total<=0||wind+hydro>total)return null;
 return [{label:'Wind',value:wind,share:wind/total*100},{label:'Hydro',value:hydro,share:hydro/total*100},{label:'Other production (remainder)',value:total-wind-hydro,share:(total-wind-hydro)/total*100}];
}
function cardTime(t){const ms=typeof t==='string'?Date.parse(t):NaN;return Number.isFinite(ms)?new Date(ms).toISOString().slice(0,16).replace('T',' ')+' UTC':null;}
function reservoirReading(d){
 const h=d?.reservoirs,ok=d?.publication?.sources?.reservoirs==='NVE / NLOD'&&Number.isInteger(h?.year)&&Number.isInteger(h?.week)&&h.week>=1&&h.week<=53&&finite(h?.national?.fill)&&h.national.fill>=0&&h.national.fill<=1;
 return {label:'Reservoir fill',value:ok?(h.national.fill*100).toFixed(1)+'%':'Unavailable',note:ok?'NVE · weekly observation':'Weekly NVE observation',time:ok?h.year+' W'+h.week:null};
}
function headlineReadings(key,summary,d){
 if(!summary||!['country:NOR','country:FIN'].includes(key))return [];
 const cards=summary.cards.filter(k=>['Consumption','Production','Reported production subtotal'].includes(k.label)).map(k=>({label:k.label,value:!finite(k.value)?'Unavailable':k.unit==='MW'&&Math.abs(k.value)>=1000?(k.value/1000).toFixed(2)+' GW':k.value.toLocaleString('en-GB',{maximumFractionDigits:2})+' '+k.unit,note:key==='country:NOR'?'Statnett · interval unknown':'Reported interval end',time:cardTime(k.period)}));
 if(key==='country:NOR')cards.push(reservoirReading(d));
 return cards;
}
// Local-default candidates require complete country landing-page acceptance before release.
const landingRegions={NO:'country:NOR',FI:'country:FIN'};
// Owner rule 13 Dec 2026: open on the visitor's own country when it has published live system data
// (opFiles countries), otherwise World. The browser time zone needs no permission prompt and is not sent anywhere.
const landingZones={'Europe/Oslo':'country:NOR','Arctic/Longyearbyen':'country:NOR','Europe/Helsinki':'country:FIN','Europe/Mariehamn':'country:FIN','Europe/Copenhagen':'country:DNK','Europe/London':'country:GBR','Pacific/Honolulu':'country:USA'};
const usZone=/^America\/(New_York|Detroit|Chicago|Denver|Phoenix|Los_Angeles|Anchorage|Boise|Juneau|Sitka|Nome|Adak|Metlakatla|Yakutat|Menominee|Indiana\/[A-Za-z_]+|Kentucky\/[A-Za-z_]+|North_Dakota\/[A-Za-z_]+)$/;
function zoneLanding(tz,choices){const key=typeof tz==='string'?(landingZones[tz]||(usZone.test(tz)?'country:USA':null)):null;return key&&choices.some(x=>x.key===key)?key:null;}
function localLanding(locale,choices){
 let region;try{region=new Intl.Locale(locale).region;}catch{return null;}
 const key=landingRegions[region];return key&&choices.some(x=>x.key===key)?key:null;
}
function resolveLanding(explicit,stored,locale,choices,tz){
 const valid=k=>choices.some(x=>x.key===k);
 if(explicit!==null&&explicit!==undefined)return valid(explicit)?explicit:'region:World';
 if(valid(stored))return stored;
 return zoneLanding(tz,choices)||localLanding(locale,choices)||'region:World';
}
function weatherDrivers(key,d){
 if(d?.publication?.sources?.weather!=='MET Norway / CC BY 4.0')return [];
 const regional=['region:World','region:Europe'].includes(key),zones=roomScopeZones(key),validTime=t=>typeof t==='string'&&Number.isFinite(Date.parse(t)),num=(n,min,max)=>finite(n)&&n>=min&&n<=max?n:null;
 return Object.entries(d.weather||{}).filter(([zone])=>regional?/^(NO[1-5]|SE[1-4])$/.test(zone):zones.includes(zone)).flatMap(([zone,w])=>{
  if(!w||w.windVectorSource!=='MET Norway Locationforecast 2.0'||w.windVectorLicense!=='https://creativecommons.org/licenses/by/4.0/'||![w.windValidAt,w.forecastStart,w.forecastEnd,w.sourceUpdatedAt,w.retrievedAt].every(validTime)||Date.parse(w.forecastEnd)<=Date.parse(w.forecastStart))return [];
  const duration=(Date.parse(w.forecastEnd)-Date.parse(w.forecastStart))/3600000,hours=num(w.hours,1,duration),precipHours=num(w.precipCoverageHours,1,duration);
  return [{zone,place:typeof w.place==='string'?w.place:zone,temperature:num(w.tempNow,-90,65),wind:num(w.windNow,0,150),heating:hours===null?null:num(w.heatingDegreeHours,0,200*hours),hours,precip:precipHours===null?null:num(w.precipMm,0,10000),precipHours,coldPrecip:precipHours===null||!finite(w.precipMm)?null:num(w.coldPrecipMm,0,w.precipMm),start:w.forecastStart,end:w.forecastEnd,valid:w.windValidAt,updated:w.sourceUpdatedAt,retrieved:w.retrievedAt,stale:w.stale===true}];
 });
}
// World and Europe expose only the actually published European market sample.
const europeanRoomZones=new Set(Object.values(roomZones).flat());
const regionalSample=key=>key==='region:World'||key==='region:Europe';
// Same rights gates as scripts/price_rights.py: open Energy-Charts CC BY zones, restricted Energy-Charts zones the
// owner approved for attributed display (rightsBasis set), the explicit Energi Data Service allowlist, or ENTSO-E
// prices marked for attributed display.
const edsZones=new Set(['SE3','SE4','NO2','DK1','DK2','DE-LU']),attributedZones=new Set(['FI','ES']);
function openPriceRow(z){
 if(z.sourceUrl.startsWith('https://api.energy-charts.info/'))return typeof z.licenseInfo==='string'&&(z.licenseInfo.includes('CC BY 4.0')||attributedZones.has(z.zone)&&typeof z.rightsBasis==='string'&&z.rightsBasis.startsWith('Source: Energy-Charts.info'));
 if(z.sourceUrl==='https://stocks.nordl.dev/data/entsoe-prices-v1.json')return typeof z.rightsBasis==='string'&&z.rightsBasis.startsWith('Source: ENTSO-E Transparency Platform.');
 return edsZones.has(z.zone)&&z.sourceUrl.startsWith('https://api.energidataservice.dk/dataset/DayAheadPrices?')&&typeof z.licenseInfo==='string'&&z.licenseInfo.startsWith('Source: Energinet.');
}
function scopedMarketSeries(key,doc,series){
 const zones=roomScopeZones(key),allowed=z=>regionalSample(key)?europeanRoomZones.has(z):zones.includes(z);
 return (series||[]).filter(s=>allowed(s.zone)&&Array.isArray(s.values)&&s.values.length>0&&s.values.every(finite)&&Array.isArray(s.times)&&s.times.length===s.values.length&&[900,3600].includes(s.step)&&s.times.every((t,i)=>finite(t)&&(!i||t-s.times[i-1]===s.step*1000))&&(s.local===true?doc?.publication?.sources?.nordicPrices==='Provider-authorized public reference display; upstream commercial dataset rights pending'&&/^(NOK|SEK)\/kWh$/.test(s.unit):s.local===false&&s.unit==='EUR cents/kWh'&&doc?.europe?.some(z=>z.zone===s.zone&&z.date===s.date&&z.sourceUrl===s.sourceUrl&&typeof z.sourceUrl==='string'&&openPriceRow(z))));
}
function currentMarketReadings(series,now){
 if(!finite(now))return [];
 const active=new Map();for(const s of series||[]){if(s.stale||![900,3600].includes(s.step))continue;for(const [i,t] of s.times.entries()){if(t<=now&&now<t+s.step*1000&&finite(s.values[i])){const rows=active.get(s.zone)||[];rows.push({zone:s.zone,unit:s.unit,value:s.values[i],start:t,end:t+s.step*1000,source:s.source});active.set(s.zone,rows);}}}
 return [...active.values()].filter(rows=>rows.length===1).map(rows=>rows[0]).sort((a,b)=>a.zone.localeCompare(b.zone));
}
function plantCoverage(doc){
 const counts=new Map();
 if(doc?.provider!=='wri-global'||doc.release!=='1.3.0'||doc.release_year!==2021||
    doc.license!=='https://creativecommons.org/licenses/by/4.0/'||
    !Array.isArray(doc.rows)||doc.rows.length<30000)return counts;
 for(const row of doc.rows){
  if(!/^[A-Z]{3}$/.test(row?.country))continue;
  const key='country:'+row.country;
  counts.set(key,(counts.get(key)||0)+1);
 }
 counts.set('region:World',doc.rows.length);
 return counts;
}
function comparePeriods(key,market,now){
 const current=priceNow(key,market,now);
 const next=current&&priceNow(key,market,current.end);
 const previous=current&&priceNow(key,market,current.start-1);
 const matches=p=>p&&p.unit===current.unit&&p.end-p.start===current.end-current.start&&
  p.rows.length===current.rows.length&&p.rows.every(r=>current.rows.some(c=>c.zone===r.zone));
 return {current,next:matches(next)&&current.end===next.start?next:null,
  previous:matches(previous)&&previous.end===current.start?previous:null};
}
function priceScale(values){
 const min=Math.min(0,...values),range=Math.max(0,...values)-min||1;
 return values.map(v=>({left:100*(Math.min(0,v)-min)/range,width:100*Math.abs(v)/range}));
}
function priceNow(key,market,now){
 const zones=roomScopeZones(key);if(!zones.length)return null;
 const rows=currentMarketReadings(market,now).filter(r=>zones.includes(r.zone));if(!rows.length)return null;
 const unit=rows[0].unit,start=rows[0].start,end=rows[0].end;if(rows.some(r=>r.unit!==unit||r.start!==start||r.end!==end))return null;
 return {unit,start,end,sources:[...new Set(rows.map(r=>r.source).filter(Boolean))],rows:rows.map(r=>({zone:r.zone,value:r.value})).sort((a,b)=>a.value-b.value||a.zone.localeCompare(b.zone))};
}
function scopedFlowRows(key,rows){
 const zones=roomScopeZones(key);return (rows||[]).filter(r=>regionalSample(key)?europeanRoomZones.has(r.from)&&europeanRoomZones.has(r.to):zones.includes(r.from)||zones.includes(r.to));
}
// GB system readings (UK room): Elexon BMRS fuel outturn and NESO Carbon Intensity API. Pure, validated projections.
const gbFuelGroups=[['wind','Wind',k=>k==='WIND'],['gas','Gas',k=>k==='CCGT'||k==='OCGT'],['nuclear','Nuclear',k=>k==='NUCLEAR'],['biomass','Biomass',k=>k==='BIOMASS'],['hydro','Hydro',k=>k==='NPSHYD'],['storage','Pumped storage',k=>k==='PS'],['coal','Coal',k=>k==='COAL'],['oil','Oil',k=>k==='OIL'],['other','Other',k=>k==='OTHER'],['imports','Imports',k=>/^INT[A-Z0-9]{2,8}$/.test(k)]];
function gbFuelMix(d){
 if(d?.schemaVersion!==1||d.provider!=='Elexon Insights (BMRS)'||d.scope!=='GB_transmission_generation_outturn_by_fuel'||d.units!=='MW'||d.intervalMinutes!==30||typeof d.attribution!=='string'||!d.attribution.includes('Elexon Limited')||!Array.isArray(d.rows)||!d.rows.length)return null;
 const r=d.rows.at(-1),start=Date.parse(r?.startUtc);if(!Number.isFinite(start)||!r.fuels||typeof r.fuels!=='object'||r.startUtc!==d.latestSourceTime)return null;
 const groups=[];for(const [key,label,match] of gbFuelGroups){const vals=Object.entries(r.fuels).filter(([k])=>match(k)).map(([,v])=>v);if(!vals.length)continue;if(!vals.every(finite))return null;groups.push({key,label,mw:vals.reduce((a,v)=>a+Math.max(0,v),0)});}
 const total=groups.reduce((a,g)=>a+g.mw,0);if(!(total>0))return null;
 return {start,end:start+1800000,settlementPeriod:r.settlementPeriod,total,groups:groups.map(g=>({...g,share:g.mw/total*100})),attribution:d.attribution,sourceUrl:d.sourceUrl};
}
function gbCarbon(d,now){
 const iso=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/.test(s)?Date.parse(s):NaN,val=v=>v===null||(Number.isInteger(v)&&v>=0&&v<=2000);
 if(d?.schemaVersion!==1||d.provider!=='NESO Carbon Intensity API'||d.scope!=='GB_national_carbon_intensity'||d.units!=='gCO2/kWh'||d.licenseUrl!=='https://creativecommons.org/licenses/by/4.0/'||!Array.isArray(d.rows))return null;
 const rows=[];for(const r of d.rows){const a=iso(r?.fromUtc),b=iso(r?.toUtc);if(!Number.isFinite(a)||b-a!==1800000||!val(r.forecast)||!val(r.actual)||!['very low','low','moderate','high','very high'].includes(r.index))return null;rows.push({start:a,end:b,forecast:r.forecast,actual:r.actual,index:r.index});}
 if(!finite(now))return null;const current=rows.find(r=>r.start<=now&&now<r.end);if(!current)return null;
 const ahead=rows.filter(r=>r.start>current.start&&r.forecast!==null);const pick=f=>ahead.length?ahead.reduce((a,r)=>f(r.forecast,a.forecast)?r:a):null;
 const actual=[...rows].reverse().find(r=>r.end<=now&&r.actual!==null)||null;
 return {current,ahead,low:pick((x,y)=>x<y),high:pick((x,y)=>x>y),lastActual:actual,horizonEnd:ahead.length?ahead.at(-1).end:current.end,attribution:d.attribution};
}
// Visual standard v2 (13 Dec 2026): the overview map matches the readings column, within limits.
// Desktop map height = the readings column's height, but never under `min` and never taller than the
// viewport below the sticky header, so the sticky map stays fully visible while long readings scroll.
function overviewMapHeight(readings,viewport,top,min=640,gap=16){if(!finite(readings)||!finite(viewport))return null;const room=viewport-(finite(top)?top:0)-gap;return Math.round(Math.max(min,Math.min(readings,room)));}
// Splits a formatted reading such as "21.59 GW" or "61.6%" into number and unit for the KPI cards.
// Anything that is not a plain number + unit (e.g. "Unavailable") stays whole.
function splitReading(value){const v=String(value??'');const m=/^([-+−]?\d[\d.,]*)\s*(%|[^\d\s.,].{0,15})$/.exec(v);return m?{num:m[1],unit:m[2]}:{num:v,unit:''};}
if(typeof module!=='undefined'&&module.exports){module.exports={plantCoverage,comparePeriods,priceScale,overviewMapHeight,splitReading,gbFuelMix,gbCarbon,priceNow,zoneLanding,scopedMarketSeries,currentMarketReadings,scopedFlowRows,localLanding,resolveLanding,weatherDrivers,headlineReadings,norwaySystem,roomScopeZones,roomMix,priceSeries,europeanPriceSeries,availablePrices,reservoirRows,worldRenewableSummary,geographyOptions,scopedHistory,operationalSummary,operationalHistory,operationalRevision,observationTime};return;}
const $=id=>document.getElementById(id),ns='http://www.w3.org/2000/svg';
if(!$('visualTitle'))return;
const el=(tag,t)=>{const n=document.createElement(tag);if(t!==undefined)n.textContent=String(t);return n;};
const s=(tag,a={},t)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));if(t!==undefined)n.textContent=t;return n;};
let scopeData=null,scopeChoices=[],scopeToken=0,activeScope=null,opRequest=0,opPending=null;const retainedOps=new Map();
const opFiles={'country:NOR':'energy.json','country:FIN':'fingrid-v1.json','country:DNK':'energinet-v1.json','country:GBR':'gb-renewable-mix-v1.json','country:USA':'us-grid-v1.json'};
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
  op.replaceChildren(...r.cards.map(k=>{const a=el('article');a.dataset.metric=k.label;a.classList.toggle('primary-operational',['country:FIN','country:NOR'].includes(key)&&['Production','Consumption','Reported production subtotal'].includes(k.label));const reading=el('strong',k.value===null?'Unavailable':k.unit==='MW'&&Math.abs(k.value)>=1000?(k.value/1000).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2})+' GW':fmt(k.value)+' '+k.unit);a.append(el('small',k.label),reading,el('span',k.period.includes('T')?new Date(k.period).toISOString().replace('T',' ').slice(0,16)+' UTC · '+(key==='country:NOR'?'source check; interval unknown':key==='country:GBR'?'source timestamp':'interval end'):k.period+' UTC day'));return a;}));
  charts.replaceChildren();renderOperationalCharts(charts,key,d,name);roomOperational(key,d,r);
 };
 const status=(message,record)=>{if(key==='country:FIN'){window.NordlOverviewOperational={key,summary:record?.summary||null,retained:message.startsWith('Retained'),failed:message.startsWith('Refresh failed')};window.dispatchEvent(new Event('energy:overview-operational'));}stamp.textContent=message+(record?' · last verified retrieval '+new Date(record.checked).toISOString()+(key==='country:NOR'?' · source checked ':' · source observation ')+new Date(observationTime(record.summary)).toISOString():'');};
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
// Existing overview panels, rearranged in place. No duplicate feeds or map.
let roomPanel='renewables',roomTimer=null,roomFlow=null,roomFlowVersion=-Infinity,roomFlowPending=null,roomFlowFailed=false,roomMarketZone=null;
const roomPanels=['system','renewables','market','exchange','weather'];
function roomCard(label,value,note){const a=el('article');a.className='room-reading';a.append(el('small',label),el('strong',value),el('span',note));return a;}
function roomHeading(host,title,note){host.replaceChildren(el('h3',title),el('p',note));}
function roomTrend(host,series,unit){
 const valid=series.flatMap(x=>x.rows.filter(r=>finite(r.value)&&finite(r.t)));if(valid.length<2)return;
 const start=Math.min(...valid.map(r=>r.t)),end=Math.max(...valid.map(r=>r.t));if(end<=start)return;
 const lo=Math.min(0,...valid.map(r=>r.value)),hi=Math.max(1,...valid.map(r=>r.value));
 const svg=s('svg',{viewBox:'0 0 320 100',role:'img','aria-label':'Reported '+unit+' history, gaps not interpolated'}),x=t=>10+(t-start)/(end-start)*300,y=v=>83-(v-lo)/(hi-lo)*70;
 for(const yy of [13,48,83])svg.append(s('line',{x1:10,x2:310,y1:yy,y2:yy,stroke:'var(--line)'}));
 const colors=['var(--accent)','#d9a141','#7c9ee8','#b58cdd'];
 series.forEach((line,i)=>{let prev=null,d='';for(const p of line.rows){if(!finite(p.value)||!finite(p.t)){prev=null;continue;}d+=(prev&&p.t-prev.t<=line.maxGap?'L':'M')+x(p.t).toFixed(1)+' '+y(p.value).toFixed(1);prev=p;}svg.append(s('path',{d,fill:'none',stroke:colors[i%colors.length],'stroke-width':1.8,'vector-effect':'non-scaling-stroke'}));});
 host.append(svg,el('small',new Date(start).toISOString().slice(11,16)+' → '+new Date(end).toISOString().slice(11,16)+' UTC · '+unit+' · '+series.map(a=>a.label).join(' / ')+' · reported intervals'));
}
function headlineCard(r){const a=el('article');a.className='room-reading room-kpi';const v=el('strong'),parts=splitReading(r.value),num=el('span',parts.num);num.className='room-kpi-num';v.append(num);if(parts.unit){const u=el('span',parts.unit);u.className='room-kpi-unit';v.append(u);}else v.classList.add('room-kpi-text');const meta=el('span');meta.className='room-kpi-meta';if(r.time){meta.append(el('time',r.time),' · ');}meta.append(r.note);a.append(el('small',r.label),v,meta);return a;}
// Share the atlas promise. Count records once, independently of viewport and filters.
let plantCounts=new Map();
window.NordlData.when(['overview'],()=>window.NordlData.json('data/global-plants-wri-v130.json').then(async doc=>{
 plantCounts=plantCoverage({...doc,rows:(await window.NordlClosedPlants.open(doc)).rows});
 updatePlantLinks();
}).catch(()=>{}));
function updatePlantLinks(){
 const n=plantCounts.get(activeScope);
 for(const link of document.querySelectorAll('[data-plant-coverage]')){
  link.toggleAttribute('data-count',!!n);
  link.querySelector('strong').textContent=n?n.toLocaleString('en-GB'):'Open atlas';
  link.querySelector('.room-kpi-meta').textContent=n?'Plant records · WRI 2021':'Global atlas · WRI 2021';
 }
}
function plantLink(){
 const a=el('a');a.href='#energyMap';a.className='room-kpi';a.dataset.plantCoverage='';
 const note=el('span');note.className='room-kpi-meta';
 a.append(el('small','Infrastructure ↗'),el('strong'),note);
 return a;
}
function dashboardLink(href,label,value,note){
 const a=el('a');a.href=href;
 a.append(el('small',label+' ↗'),el('strong',value),el('span',note));
 return a;
}
function updateGuideReadings(key,market){
 const guide=$('roomGuide');
 if(!guide||guide.hidden||!regionalSample(key)||!guide.children.length)return;
 const prices=guide.querySelector('[href="#prices"]'),hydro=guide.querySelector('[href="#hydro"]');
 const count=currentMarketReadings(market,Date.now()).length;
 prices.querySelector('strong').textContent=count?count+' zones':'European zones';
 prices.querySelector('span').textContent=count?'Europe · current interval':'Day-ahead prices';
 const level=reservoirReading(snap);
 hydro.querySelector('strong').textContent=level.time?'Norway · '+level.value:'Norway';
 hydro.querySelector('span').textContent=(level.time||'Weekly')+' · NVE';
}
function renderGuide(key){
 const guide=$('roomGuide');
 guide.replaceChildren();
 guide.hidden=!$('roomHeadline').hidden;
 if(guide.hidden)return;
 const year=worldRenewableSummary(scopeData,key);
 const wind=year?.wind?.twh;
 const generation=finite(wind)?wind.toLocaleString('en-GB',{maximumFractionDigits:1})+' TWh':'View series';
 const prices=dashboardLink('#prices','Electricity prices','European zones','Day-ahead prices');
 const power=dashboardLink('solar-wind.html','Wind production',generation,finite(wind)?'Ember · '+year.period+' annual':'Solar & wind');
 const hydro=dashboardLink('#hydro','Reservoirs','Norway','Weekly · NVE');
 guide.append(prices,power,hydro,plantLink());
 updatePlantLinks();
}
function renderHeadline(key,summary,d){
 const host=$('roomHeadline'),cards=$('roomHeadlineCards'),source=$('roomHeadlineSource');
 const rows=headlineReadings(key,summary,d),norway=key==='country:NOR';
 cards.replaceChildren();host.hidden=!rows.length;source.textContent='';
 if(rows.length){
  for(const r of rows){
   const hydro=r.label==='Reservoir fill',production=r.label==='Reported production subtotal';
   const card=headlineCard(r);
   const title=card.querySelector('small'),meta=card.querySelector('.room-kpi-meta');
   if(hydro){
    const link=el('a','Reservoir fill ↗');link.href='#hydro';title.replaceChildren(link);
    const twh=d?.reservoirs?.national?.twh;
    if(r.time&&finite(twh)&&twh>=0)meta.replaceChildren(el('time',r.time),' · NVE · '+twh.toFixed(1)+' TWh stored');
   }else{
    if(production){
     const link=el('a','Production subtotal ↗');link.href='#grid';title.replaceChildren(link);
    }
    if(r.time)meta.replaceChildren(norway?'Checked ':'Interval end ',el('time',r.time));
   }
   cards.append(card);
  }
  cards.append(plantLink());updatePlantLinks();
  source.textContent=norway?'Statnett · Measurement interval unknown. Production includes reported fuels only.':summary.source;
 }
 renderGuide(key);
}
function roomOperational(key,d,summary){
 renderHeadline(key,summary,d);const reservoirHost=$('roomReservoirZones');reservoirHost.replaceChildren();
 const mix=$('roomOperationalMix'),trend=$('roomOperationalTrend');mix.replaceChildren();trend.replaceChildren();
 const total=summary.fuels?.reduce((sum,r)=>sum+r.value,0);const values=key==='country:NOR'&&total>0?summary.fuels.map(r=>({...r,share:r.value/total*100})):roomMix(key,summary);if(values){const bar=el('div');bar.className='room-mix';bar.setAttribute('role','img');bar.setAttribute('aria-label',values.map(v=>v.label+' '+v.share.toFixed(1)+'%').join(', '));for(const [i,v] of values.entries()){const seg=el('span',v.share>=12?v.label.split(' ')[0]+' '+v.share.toFixed(0)+'%':'');seg.style.width=v.share+'%';seg.dataset.fuel=String(i);seg.title=v.label+' '+v.value.toLocaleString()+' MW';bar.append(seg);}mix.append(el('small',key==='country:NOR'?'Composition of reported production subtotal · missing fuels not estimated':'Reported production composition · other = production minus wind and hydro'),bar);}
 if(key==='country:NOR'){const reservoir=d?.reservoirs;const eligible=d?.publication?.sources?.reservoirs==='NVE / NLOD'&&Number.isInteger(reservoir?.year)&&Number.isInteger(reservoir?.week)&&reservoir.week>=1&&reservoir.week<=53;reservoirHost.append(el('h3','Reservoirs by bidding zone'),el('small',eligible?'NVE · '+reservoir.year+' W'+reservoir.week+' · weekly fill':'Weekly reservoir observations unavailable'));const rr=eligible?reservoirRows(d):[];for(const zone of ['NO1','NO2','NO3','NO4','NO5']){const record=rr.find(r=>r.zone===zone),row=el('div');row.className='room-reservoir-row';const track=el('div');track.className='room-reservoir-track';if(record){const bar=el('i');bar.style.width=record.fill+'%';track.append(bar);}row.append(el('b',zone),track,el('span',record?record.fill.toFixed(1)+'%':'Unavailable'));reservoirHost.append(row);}if(d?.publication?.sources?.reservoirs==='NVE / NLOD'&&Number.isInteger(reservoir?.year)&&Number.isInteger(reservoir?.week)&&finite(reservoir?.national?.fill)&&reservoir.national.fill>=0&&reservoir.national.fill<=1){trend.append(roomCard('National reservoir fill',(reservoir.national.fill*100).toFixed(1)+'%','NVE · '+reservoir.year+' W'+reservoir.week+' · weekly observation'));}return;}const history=operationalHistory(key,d),unit=history.find(x=>x.unit==='MW')?.unit||history[0]?.unit;
 if(unit){const last=Math.max(...history.flatMap(x=>x.rows.map(r=>r.t)));const chosen=history.filter(x=>x.unit===unit).map(x=>({...x,rows:x.rows.filter(r=>r.t>=last-6*3600000)}));trend.append(el('small','Latest six hours of retained observations'));roomTrend(trend,chosen,unit);}
}
function showRoomPanel(next,manual=false){
 if(!roomPanels.includes(next))return;
 if(next==='system'&&!Object.hasOwn(opFiles,activeScope))next='renewables';
 roomPanel=next;const panel=$('globalOverviewStats').closest('.global-overview');
 panel.dataset.roomPanel=next;
 for(const b of document.querySelectorAll('[data-room-panel]')){b.setAttribute('aria-pressed',String(b.dataset.roomPanel===next));b.disabled=b.dataset.roomPanel==='system'&&!Object.hasOwn(opFiles,activeScope);}
 for(const n of [panel.querySelector('.global-overview-head'),$('globalOverviewStats'),$('globalOverviewStatus'),$('overviewMix'),$('overviewHistory'),panel.querySelector('.global-overview-credit')])n.hidden=next!=='renewables';
 panel.querySelector('.overview-operational').hidden=next!=='system';
 for(const [id,name] of [['roomMarket','market'],['roomExchange','exchange'],['roomWeather','weather']])$(id).hidden=next!==name;
 if(manual){$('roomRotate').checked=false;stopRoomRotation();}
 renderRoomExtras();if(next==='exchange')loadRoomFlow();
}
function stopRoomRotation(){if(roomTimer!==null){clearInterval(roomTimer);roomTimer=null;}}
function startRoomRotation(){stopRoomRotation();if(!$('roomRotate').checked)return;roomTimer=setInterval(()=>{if(document.hidden||document.body.dataset.workspace!=='overview'||$('controlRoomSwitcher').contains(document.activeElement)||$('globalOverviewStats').closest('.global-overview').contains(document.activeElement))return;const list=roomPanels.filter(p=>p!=='system'||Object.hasOwn(opFiles,activeScope));showRoomPanel(list[(list.indexOf(roomPanel)+1)%list.length]);},15000);}
function renderDriverCoverage(scope,market){
 const host=$('roomDrivers'),regional=regionalSample(scope),weather=weatherDrivers(scope,snap),current=currentMarketReadings(market,Date.now()),zoneCount=new Set(market.map(s=>s.zone)).size,flows=scopedFlowRows(scope,roomFlow);host.replaceChildren(el('h3','Energy drivers · source coverage'));
 const list=el('div');list.className='room-driver-coverage';
 const cards=[['Electricity prices',current.length+' / '+zoneCount+' zones',zoneCount?(regional?'European sample · ':'')+'current delivery intervals; currencies separate':'No validated market series','market'],['Weather',weather.length?weather.length+' forecast points':'Unavailable',weather.length?(regional?'Nordic sample · ':'')+'temperature, wind and precipitation indicators':'No validated local forecast points','weather'],['Exchange',!roomFlow?(roomFlowFailed?'Unavailable':'Not loaded'):flows.length+' directions',!roomFlow?'Open exchange for source coverage':(regional?'European sample · ':'')+'reported and retained directions, not a net total','exchange']];
 for(const [label,value,note,target] of cards){const b=el('button');b.type='button';b.className='room-driver-link';b.append(el('small',label),el('strong',value),el('span',note));b.addEventListener('click',()=>showRoomPanel(target,true));list.append(b);}host.append(list,el('p','Source coverage, not a forecast of price or energy-system impact.'));
}
let showNextPrice=false;
function renderPriceNow(scope,name,market){
 const host=$('roomPriceNow');
 const focused=host.contains(document.activeElement)?document.activeElement.dataset.period:null;
 const {current,next,previous}=comparePeriods(scope,market,Date.now());
 if(!next)showNextPrice=false;
 const p=showNextPrice?next:current;
 host.replaceChildren();host.hidden=!roomScopeZones(scope).length;
 if(host.hidden)return;
 const head=el('div');head.className='price-now-head';
 const title=el('h3');
 const link=el('a','European zones ↗');link.href='#prices';
 head.append(title);host.append(head);
 if(!p){
  title.textContent='Electricity prices';head.append(link);
  host.append(el('p','No comparable prices for the current interval in '+name+'.'));
  return;
 }
 if(next){
  const controls=el('div');controls.className='price-periods';
  for(const [label,value] of [['Now',false],['Next interval',true]]){
   const b=el('button',label);b.type='button';b.dataset.period=label;
   b.setAttribute('aria-pressed',String(value===showNextPrice));
   b.addEventListener('click',()=>{showNextPrice=value;renderPriceNow(scope,name,market);});
   controls.append(b);
  }
  head.append(controls);
 }
 title.replaceChildren(link);link.textContent='Electricity prices ↗';
 const fmt=v=>v.toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:3});
 const clock=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'short'});
 const date=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short'});
 const endDate=date.format(p.end)!==date.format(p.start)?date.format(p.end)+' ':'';
 const time=el('p',date.format(p.start)+' · '+clock.format(p.start)+' – '+endDate+clock.format(p.end)+' · '+p.unit);
 time.className='price-delivery';host.append(time);
 const list=el('ol');list.className='price-now-bars';
 const scale=priceScale(p.rows.map(r=>r.value));
 for(const [i,r] of p.rows.entries()){
  const item=el('li'),zone=el('b',r.zone);
  const label=snap?.zones?.find(z=>z.zone===r.zone)?.label;
  if(typeof label==='string')zone.append(el('em',label.split(' & ')[0]));
  const track=el('div'),bar=el('i');track.className='price-track';
  bar.style.width=scale[i].width+'%';bar.style.left=scale[i].left+'%';
  if(r.value<0)bar.className='negative';
  track.append(bar);
  const reading=el('span',fmt(r.value));
  const before=(showNextPrice?current:previous)?.rows.find(v=>v.zone===r.zone);
  if(before){
   const comparison=el('small','Prev '+fmt(before.value));
   comparison.style.display='block';
   reading.append(comparison);
  }
  item.append(zone,track,reading);list.append(item);
 }
 const prior=showNextPrice?current:previous;
 const note=prior?'Prev = '+date.format(prior.start)+' · '+clock.format(prior.start)+' – '+clock.format(prior.end)+'. ':'Previous interval unavailable. ';
 host.append(list,el('small',note+'Day-ahead · excludes grid fees and taxes. '+p.sources.join(', ')));
 if(focused)(Array.from(head.querySelectorAll('button')).find(b=>b.dataset.period===focused)||link).focus({preventScroll:true});
}
const gbColors={wind:'#4fb3ff',gas:'#f39c4a',nuclear:'#b48cff',biomass:'#8bc34a',hydro:'#26c6da',storage:'#5c7dd6',coal:'#8a8a8a',oil:'#a1887f',other:'#bdbdbd',imports:'#e0c14f'};
let gbDocs={fuel:null,carbon:null,at:0,pending:null};
function loadGbSystem(){
 if(gbDocs.pending)return gbDocs.pending;
 const get=async name=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),12000);try{const r=await fetch('data/'+name,{cache:'no-cache',signal:c.signal});if(!r.ok)throw Error('HTTP '+r.status);return await r.json();}catch{return null;}finally{clearTimeout(t);}};
 gbDocs.pending=Promise.all([get('gb-fuel-mix-v1.json'),get('gb-carbon-intensity-v1.json')]).then(([fuel,carbon])=>{
  // Never replace a reading with an older source vintage.
  if(fuel&&(!gbDocs.fuel||Date.parse(fuel.latestSourceTime)>=Date.parse(gbDocs.fuel.latestSourceTime)))gbDocs.fuel=fuel;
  if(carbon&&(!gbDocs.carbon||Date.parse(carbon.collectedAt)>=Date.parse(gbDocs.carbon.collectedAt)))gbDocs.carbon=carbon;
  gbDocs.at=Date.now();}).finally(()=>{gbDocs.pending=null;if(activeScope==='country:GBR')renderGbSystem('country:GBR');});
 return gbDocs.pending;
}
function renderGbSystem(scope){
 const host=$('roomGbSystem');if(!host)return;
 if(scope!=='country:GBR'){host.hidden=true;host.replaceChildren();return;}
 host.hidden=false;if(!gbDocs.pending&&(!gbDocs.at||Date.now()-gbDocs.at>300000))loadGbSystem();
 const hhmm=t=>new Date(t).toISOString().slice(11,16),day=t=>new Date(t).toISOString().slice(0,10),fmt=n=>Math.round(n).toLocaleString('en-GB');
 const mix=gbFuelMix(gbDocs.fuel),carbon=gbCarbon(gbDocs.carbon,Date.now());host.replaceChildren();
 const fuel=el('div');fuel.className='gb-fuel';const fh=el('div');fh.className='price-now-head';fh.append(el('h3','Great Britain · generation by fuel'));fuel.append(fh);
 if(mix){fh.append(el('span',day(mix.start)+' '+hhmm(mix.start)+'–'+hhmm(mix.end)+' UTC · settlement period '+mix.settlementPeriod+' · half-hour average, reported outturn'));
  const bar=el('div');bar.className='gb-mix-bar';bar.setAttribute('role','img');bar.setAttribute('aria-label','Generation by fuel: '+mix.groups.filter(g=>g.mw>0).map(g=>g.label+' '+g.share.toFixed(1)+'%').join(', '));
  for(const g of mix.groups){if(!(g.mw>0))continue;const s=el('i');s.style.width=g.share+'%';s.style.background=gbColors[g.key];s.title=g.label+' '+fmt(g.mw)+' MW';bar.append(s);}
  const legend=el('ul');legend.className='gb-mix-legend';for(const g of [...mix.groups].sort((a,b)=>b.mw-a.mw)){const li=el('li'),dot=el('i');dot.style.background=gbColors[g.key];li.append(dot,el('b',g.label),el('span',fmt(g.mw)+' MW · '+g.share.toFixed(1)+'%'));legend.append(li);}
  fuel.append(el('p',fmt(mix.total)+' MW transmission-metered total'),bar,legend,el('small','Elexon BMRS generation outturn by fuel. Excludes embedded solar and most embedded wind, so not total demand; imports are interconnector flows into GB. '+mix.attribution+'.'));}
 else fuel.append(el('p',gbDocs.at?'Generation by fuel unavailable: no validated Elexon snapshot.':'Loading Elexon generation by fuel…'));
 const co=el('div');co.className='gb-carbon';const ch=el('div');ch.className='price-now-head';ch.append(el('h3','Carbon intensity · Great Britain'));co.append(ch);
 if(carbon){const c=carbon.current;ch.append(el('span',hhmm(c.start)+'–'+hhmm(c.end)+' UTC · national, half-hour'));
  const now=el('div');now.className='room-readings';
  now.append(roomCard('Now · forecast',c.forecast===null?'Unavailable':c.forecast+' gCO2/kWh',c.index+' · NESO forecast for the current half-hour'));
  const act=roomCard('Now · actual',c.actual===null?'Not yet published':c.actual+' gCO2/kWh','NESO estimated outturn; published after the period');act.classList.toggle('gb-pending',c.actual===null);now.append(act);
  if(carbon.lastActual&&carbon.lastActual!==c)now.append(roomCard('Last published actual',carbon.lastActual.actual+' gCO2/kWh',hhmm(carbon.lastActual.start)+'–'+hhmm(carbon.lastActual.end)+' UTC'));
  co.append(now);
  if(carbon.ahead.length){const max=Math.max(...carbon.ahead.map(r=>r.forecast),1),spark=el('div');spark.className='gb-carbon-spark';spark.setAttribute('role','img');spark.setAttribute('aria-label','Forecast carbon intensity to '+hhmm(carbon.horizonEnd)+' UTC, from '+carbon.low.forecast+' to '+carbon.high.forecast+' gCO2/kWh');for(const r of carbon.ahead){const b=el('i');b.style.height=Math.max(4,r.forecast/max*100)+'%';b.dataset.index=r.index;b.title=hhmm(r.start)+' UTC · forecast '+r.forecast+' gCO2/kWh · '+r.index;spark.append(b);}
   co.append(el('p','Forecast to '+day(carbon.horizonEnd)+' '+hhmm(carbon.horizonEnd)+' UTC: lowest '+carbon.low.forecast+' at '+hhmm(carbon.low.start)+', highest '+carbon.high.forecast+' at '+hhmm(carbon.high.start)+' UTC (gCO2/kWh, forecast).'),spark);}
  co.append(el('small','Forecast values are NESO forecasts, not measurements. '+carbon.attribution+'.'));}
 else co.append(el('p',gbDocs.at?'Carbon intensity unavailable: no validated NESO snapshot covering the current half-hour.':'Loading NESO carbon intensity…'));
 host.append(fuel,co);
}
function renderRoomExtras(){
 const scope=activeScope||'region:World',name=scopeChoices.find(x=>x.key===scope)?.name||'World',zones=roomScopeZones(scope);
 $('roomScopeLabel').textContent=name+' · '+(Object.hasOwn(opFiles,scope)?'published system readings':'source-scoped research');const market=scopedMarketSeries(scope,snap,snap?M.marketSeries(snap):[]);updateGuideReadings(scope,market);renderDriverCoverage(scope,market);renderPriceNow(scope,name,market);renderGbSystem(scope);
 if(roomPanel==='market'){
  const host=$('roomMarket');roomHeading(host,name+' · electricity markets',regionalSample(scope)?'Available European bidding-zone sample, not a world or regional average. Currencies are not compared.':'Day-ahead delivery intervals, not a national spot-price aggregate.');
  const available=market;
  const latestDay=available.map(r=>r.date).sort().at(-1),rows=available.filter(r=>r.date===window.NordlData.day());const candidates=rows.length?rows:available.filter(r=>r.date===latestDay);
  if(!candidates.length){host.append(el('p','No validated market series for this selected geography.'));return;}
  const intervals=currentMarketReadings(available,Date.now());if(intervals.length){const disclosure=el('details');disclosure.append(el('summary',intervals.length+' current delivery readings'));const rows=el('div');rows.className='room-weather-list';for(const r of intervals)rows.append(roomCard(r.zone,r.value.toFixed(3)+' '+r.unit,new Date(r.start).toISOString().slice(11,16)+'–'+new Date(r.end).toISOString().slice(11,16)+' UTC · '+r.source));disclosure.append(rows);host.append(disclosure);}
  const zoneSelect=el('select');zoneSelect.setAttribute('aria-label','Market bidding zone');for(const r of candidates){const o=el('option',r.zone);o.value=r.zone;zoneSelect.append(o);}
  const row=candidates.find(r=>r.zone===roomMarketZone)||candidates[0];zoneSelect.value=row.zone;zoneSelect.addEventListener('change',()=>{roomMarketZone=zoneSelect.value;renderRoomExtras();});const label=el('label','Bidding zone ');label.append(zoneSelect);host.append(label);
  const readings=el('div');readings.className='room-readings';const mean=row.values.reduce((a,b)=>a+b,0)/row.values.length;for(const [l,n] of [['Daily mean',mean],['Low',Math.min(...row.values)],['High',Math.max(...row.values)]])readings.append(roomCard(l,n.toLocaleString(undefined,{maximumFractionDigits:3})+' '+row.unit,row.zone+' · '+row.date));host.append(readings);
  roomTrend(host,[{label:row.zone,rows:row.values.map((value,i)=>({value,t:row.times[i]})),maxGap:row.step*1000}],row.unit);host.append(el('p',row.source+' · '+(row.stale?'retained / stale · ':'')+'delivery '+row.date+' · retrieved '+(row.retrievedAt||'not supplied')));
 }else if(roomPanel==='weather'){
  const host=$('roomWeather'),regional=['region:World','region:Europe'].includes(scope);roomHeading(host,name+' · weather and energy drivers',regional?'Selected Nordic forecast points only — not a regional or global average.':'Point forecasts, not measured weather or a national average.');
  const points=weatherDrivers(scope,snap);
  if(!points.length){host.append(el('p','No validated local forecast series for this geography. Temperature, wind and precipitation can affect demand and generation; impact not estimated.'));return;}
  const list=el('div');list.className='room-weather-list';
  for(const r of points){const show=(v,u)=>v===null?'Unavailable':v.toLocaleString('en-GB',{maximumFractionDigits:1})+u,old=r.stale||Math.abs(Date.now()-Date.parse(r.valid))>10800000;const card=roomCard(r.zone+' · '+r.place,show(r.temperature,' °C'),r.valid.slice(0,16).replace('T',' ')+' UTC · model forecast'+(old?' · older / retained':''));const metrics=el('dl');metrics.className='room-driver-metrics';for(const [label,value] of [['Wind · generation potential',show(r.wind,' m/s')],['Heating demand proxy',show(r.heating,' °C·h')+(r.hours===null?'':' / '+r.hours+'h')],['Precipitation · inflow driver',show(r.precip,' mm')+(r.precipHours===null?'':' / '+r.precipHours+'h covered')],['Cold precipitation proxy',show(r.coldPrecip,' mm')]])metrics.append(el('dt',label),el('dd',value));card.append(metrics,el('span','Forecast window '+r.start.slice(0,16).replace('T',' ')+' → '+r.end.slice(0,16).replace('T',' ')+' UTC · model updated '+r.updated));list.append(card);}host.append(list,el('p','MET Norway Locationforecast 2.0 · CC BY 4.0. Heating-degree-hours, cold precipitation and wind are indicators, not estimated electricity demand, generation, snow water equivalent, inflow or price impact.'));

 }else if(roomPanel==='exchange'){
  const host=$('roomExchange');roomHeading(host,name+' · electricity exchange',regionalSample(scope)?'Available European directional series, not global exchange or net flow.':'Explicit directional observations; not a national net exchange total.');
  if(!roomFlow){host.append(el('p',roomFlowFailed?'Published flow snapshot unavailable.':'Loading published flow snapshot…'));return;}
  const rows=scopedFlowRows(scope,roomFlow);
  if(!rows.length){host.append(el('p','No validated directional series for this geography.'));return;}
  const list=el('div');list.className='room-weather-list';for(const r of rows){const p=r.points.filter(p=>p.end<=Date.now()).at(-1);list.append(roomCard(r.from+' → '+r.to,p?p.mw.toLocaleString()+' MW':'Unavailable',p?new Date(p.t).toISOString().slice(0,16).replace('T',' ')+' UTC · '+r.status+(Date.now()-p.end>7200000?' · older':''):r.status));}host.append(list,el('p','ENTSO-E Transparency Platform · CC BY 4.0'+(roomFlowFailed?' · refresh failed; retained snapshot':'')));
 }
}
async function loadRoomFlow(){
 if(roomFlowPending)return roomFlowPending;
 roomFlowPending=(async()=>{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);try{const response=await fetch('data/entsoe-open.json',{cache:'no-cache',signal:controller.signal});if(!response.ok)throw Error('HTTP');const doc=await response.json(),rows=window.NordlMeasuredFlowData.historicalCoverage(doc);const version=Date.parse(doc.generated);if(!rows.length||!Number.isFinite(version)||version<roomFlowVersion)throw Error('invalid or older snapshot');roomFlow=rows;roomFlowVersion=version;roomFlowFailed=false;}catch{roomFlowFailed=true;}finally{clearTimeout(timer);roomFlowPending=null;if(roomPanel==='exchange')renderRoomExtras();}})();return roomFlowPending;
}
for(const b of document.querySelectorAll('[data-room-panel]'))b.addEventListener('click',()=>showRoomPanel(b.dataset.roomPanel,true));
$('roomRotate').addEventListener('change',startRoomRotation);
window.addEventListener('hashchange',()=>{if(document.body.dataset.workspace!=='overview'){$('roomRotate').checked=false;stopRoomRotation();}});
window.addEventListener('energy:refresh-tick',()=>{if(!document.hidden&&document.body.dataset.workspace==='overview'&&roomPanel==='exchange')loadRoomFlow();});

function renderScope(key){showNextPrice=false;activeScope=key;window.NordlOverviewOperational=null;document.body.dataset.roomScope=key;renderHeadline(key,null,null);$('roomReservoirZones').replaceChildren();
 const panel=$('globalOverviewStats').closest('.global-overview'),operational=$('overviewOperationalStats').closest('.overview-operational');const hasOperational=Object.hasOwn(opFiles,key);panel.classList.toggle('has-operational',hasOperational);if(hasOperational)panel.prepend(operational);else panel.insertBefore(operational,panel.querySelector('.global-overview-credit'));$('overviewOperationalTitle').textContent=hasOperational?(scopeChoices.find(x=>x.key===key)?.name||key)+' · reported system conditions':'Reported system conditions';$('overviewRefreshNow').hidden=!hasOperational;
 const token=++scopeToken,choice=scopeChoices.find(x=>x.key===key),name=choice?.name||'World',summary=worldRenewableSummary(scopeData,key),stats=$('globalOverviewStats'),status=$('globalOverviewStatus');
 const fmt=n=>n===null?'Unavailable':n.toLocaleString('en-GB',{maximumFractionDigits:2});
 $('globalOverviewTitle').textContent=name+' · renewable generation';
 stats.replaceChildren(...['solar','wind'].map(f=>{const a=el('article'),r=summary?.[f];a.dataset.fuel=f;a.append(el('small',(f==='solar'?'Solar':'Wind')+' generation'),el('strong',r&&r.twh!==null?fmt(r.twh)+' TWh':'Unavailable'),el('span',r&&r.share!==null?fmt(r.share)+'% of electricity generation':'Share unavailable'));a.append(shareGauge(f,r?.share));return a;}));
 status.textContent=summary?name+' · '+summary.period+' annual observations · Ember release '+summary.sourceModified.slice(0,10)+' · collected '+summary.collectedAt.slice(0,10)+' · not live generation.':name+' · no exact source-reported annual aggregate available. No substitute geography.';
 const mix=$('overviewMix');mix.replaceChildren();
 if(summary&&summary.solar.share!==null&&summary.wind.share!==null&&summary.solar.share+summary.wind.share<=100){const bar=el('div');bar.className='overview-mix-bar';bar.setAttribute('role','img');bar.setAttribute('aria-label','Solar '+summary.solar.share+'%, wind '+summary.wind.share+'%, other generation '+(100-summary.solar.share-summary.wind.share).toFixed(2)+'%');for(const [fuel,n] of [['solar',summary.solar.share],['wind',summary.wind.share],['other',100-summary.solar.share-summary.wind.share]]){const seg=el('i');seg.dataset.fuel=fuel;seg.style.width=n+'%';bar.append(seg);}mix.append(el('small','Annual electricity share · solar / wind / other'),bar);}
 const plot=$('overviewHistory');plot.replaceChildren();const rows=scopedHistory(scopeData,key);if(rows.length){const vals=rows.flatMap(r=>[r.solar,r.wind]).filter(finite),max=Math.max(1,...vals),svg=s('svg',{viewBox:'0 0 300 100',role:'img','aria-label':'Annual solar and wind generation TWh; missing periods blank'});for(const y of [10,45,80])svg.append(s('line',{x1:0,x2:300,y1:y,y2:y,stroke:'var(--line)'}));rows.forEach((r,i)=>{for(const [j,f] of ['solar','wind'].entries()){const n=r[f];if(n===null)continue;const width=300/rows.length,rect=s('rect',{x:i*width+j*width/2,y:80-n/max*70,width:Math.max(.5,width/2-1),height:n/max*70,fill:f==='solar'?'#d9a141':'var(--accent)'});rect.append(s('title',{},r.period+' '+f+' '+n+' TWh'));svg.append(rect);}});const label=el('label','Inspect annual observation '),select=el('select'),readout=el('output');select.setAttribute('aria-label','Inspect annual observation');select.id='overviewHistoryYear';readout.id='overviewHistoryReadout';readout.setAttribute('aria-live','polite');for(const r of rows){const o=el('option',r.period);o.value=r.period;select.append(o);}select.value=rows.at(-1).period;const inspect=()=>{const r=rows.find(r=>r.period===select.value);if(!r)return;readout.textContent=r.period+' · Solar: '+(r.solar===null?'Unavailable':fmt(r.solar)+' TWh')+' · Wind: '+(r.wind===null?'Unavailable':fmt(r.wind)+' TWh');};select.addEventListener('change',inspect);label.append(select);inspect();plot.append(el('small','Annual history · TWh · '+rows[0].period+'–'+rows.at(-1).period),svg,label,readout);chartDisclosure(plot,'Explore generation chart',host=>window.NordlCharts.render(host,{title:name+' annual generation',unit:'TWh',min:0,series:['solar','wind'].map((f,i)=>({label:f==='solar'?'Solar':'Wind',field:f,color:i?'var(--accent)':'#d9a141',maxGap:366*86400000,rows:rows.map(r=>({...r,t:Date.parse(r.period+'-01-01T00:00:00Z')}))}))}));}
 const op=$('overviewOperationalStats'),os=$('overviewOperationalStatus');op.replaceChildren();$('overviewOperationalCharts').replaceChildren();$('roomOperationalMix').replaceChildren();$('roomOperationalTrend').replaceChildren();os.textContent=opFiles[key]?'Loading '+name+' published observations…':'Operational source not available in this overview for '+name+'.';
 updateOperational(key,name,token);
 roomMarketZone=null;showRoomPanel(hasOperational?'system':'renewables');window.NordlOverviewScope={key,name};window.dispatchEvent(new CustomEvent('energy:overview-scope',{detail:{key,name}}));
}
function applyScope(key,save=false){if(!scopeChoices.some(x=>x.key===key))key='region:World';$('overviewScope').value=key;for(const b of document.querySelectorAll('[data-overview-scope]'))b.setAttribute('aria-pressed',String(b.dataset.overviewScope===key));for(const a of document.querySelectorAll('[data-overview-nav]')){if(a.dataset.overviewNav===key&&document.body.dataset.workspace==='overview')a.setAttribute('aria-current','true');else a.removeAttribute('aria-current');}if(save){try{localStorage.setItem('nordl.energy.scope.v1',key);}catch{}const u=new URL(location.href);u.searchParams.set('scope',key);if(u.href!==location.href)history.pushState({energyScope:key},'',u);}else if(!new URL(location.href).searchParams.has('scope'))history.replaceState({...history.state,energyScope:key},'');renderScope(key);}
if($('globalOverviewStats'))window.NordlData.when(['overview'],()=>window.NordlData.json('data/ember-renewables-v1.json').then(d=>{scopeData=d;scopeChoices=geographyOptions(d);const sel=$('overviewScope');sel.replaceChildren();for(const type of ['Region','Country or economy']){const group=el('optgroup');group.label=type==='Region'?'World & continents':'Countries & economies';for(const x of scopeChoices.filter(y=>y.type===type)){const o=el('option',x.name);o.value=x.key;group.append(o);}sel.append(group);}sel.disabled=false;const locale=navigator.language;let tz=null;try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone;}catch{}const local=zoneLanding(tz,scopeChoices)||localLanding(locale,scopeChoices),localButton=$('roomLocal');localButton.hidden=!local||local==='country:NOR';if(local){localButton.dataset.overviewScope=local;localButton.textContent='Local · '+scopeChoices.find(x=>x.key===local).name;}const restore=(event)=>{let stored=null;try{stored=localStorage.getItem('nordl.energy.scope.v1');}catch{}const explicit=new URL(location.href).searchParams.get('scope');applyScope(resolveLanding(explicit,event?.type==='popstate'?(event.state?.energyScope||stored):stored,locale,scopeChoices,tz));};sel.addEventListener('change',()=>applyScope(sel.value,true));for(const b of document.querySelectorAll('[data-overview-scope]'))b.addEventListener('click',()=>applyScope(b.dataset.overviewScope,true));window.addEventListener('popstate',restore);window.addEventListener('hashchange',()=>{if(document.body.dataset.workspace==='overview')restore();else for(const a of document.querySelectorAll('[data-overview-nav]'))a.removeAttribute('aria-current');});for(const a of document.querySelectorAll('[data-overview-nav]'))a.addEventListener('click',e=>{if(e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();applyScope(a.dataset.overviewNav,true);if(location.hash!=='#overview')location.hash='overview';$('enCloseMenu')?.click();});restore();}).catch(()=>{scopeChoices=[{key:'region:World',name:'World',type:'Region'}];renderScope('region:World');}));
window.addEventListener('energy:refresh-tick',refreshOverview);$('overviewRefreshNow').addEventListener('click',refreshOverview);
let snap=null;const M=window.NordlMonitor;let all=[];const dateSelect=$('monitorDay');function dates(){const old=dateSelect.value,items=all.filter(r=>r.zone===$('visualZone').value).sort((a,b)=>a.date.localeCompare(b.date));dateSelect.replaceChildren(...items.map(r=>{const o=el('option',r.date+(r.stale?' · last known':''));o.value=r.date;return o;}));if(items.some(r=>r.date===old))dateSelect.value=old;dateSelect.disabled=!items.length;}
function price(){const target=$('visualPrice'),stats=$('visualPriceStats'),readout=$('visualReadout'),table=$('visualPriceTable');target.replaceChildren();stats.replaceChildren();table.replaceChildren();readout.textContent='';const series=all.find(r=>r.zone===$('visualZone').value&&r.date===dateSelect.value);M.updatePrice(series||null);const z=series?{zone:series.zone}:null,d=series?{...series,labels:series.times.map(t=>new Date(t).toISOString().slice(11,16)+' UTC')}:null;if(!d){target.textContent='No complete published delivery series for this zone.';return;}const v=d.values,lo=Math.min(...v,0),hi=Math.max(...v,0),span=hi-lo||1,mean=v.reduce((a,b)=>a+b,0)/v.length;
for(const [name,val] of [['Daily mean',mean],['Minimum',Math.min(...v)],['Maximum',Math.max(...v)]]){const n=el('div');n.className='visual-stat';n.append(el('span',name),el('b',val.toFixed(3)),el('span',d.unit));stats.append(n);}
window.NordlCharts.render(target,{title:'Published delivery price, '+z.zone+' '+d.date,unit:d.unit,timeOfDay:true,stepMs:d.step*1000,min:lo,max:hi,series:[{rows:v.map((value,i)=>({t:d.times[i],value})),field:'value',label:z.zone,color:'var(--accent)',maxGap:d.step*1000}],onInspect:text=>{readout.textContent=text;}});
const t=el('table'),header=el('tr');header.append(el('th','Delivery interval'),el('th',d.unit));t.append(header);v.forEach((n,i)=>{const tr=el('tr');tr.append(el('td',d.labels[i]),el('td',n.toFixed(3)));t.append(tr);});table.append(t);
}
function hydro(){const target=$('visualHydro'),rows=reservoirRows(snap);target.replaceChildren();if(!rows.length){target.textContent='No reservoir observations.';return;}const svg=s('svg',{viewBox:'0 0 380 '+(rows.length*39+42),role:'img','aria-label':rows.map(r=>r.zone+' '+r.fill.toFixed(1)+' percent, median '+(r.normal===null?'unavailable':r.normal.toFixed(1)+' percent')).join('; ')});const x=n=>50+n*2.65;for(const n of [0,25,50,75,100]){svg.append(s('line',{x1:x(n),x2:x(n),y1:12,y2:rows.length*39+4,class:'plot-grid'}),s('text',{x:x(n),y:rows.length*39+22,'text-anchor':'middle'},n+'%'));}rows.forEach((r,i)=>{const y=12+i*39;svg.append(s('text',{x:3,y:y+17},r.zone),s('rect',{x:50,y:y+4,width:265,height:18,rx:5,fill:'var(--panel-lit)'}),s('rect',{x:50,y:y+4,width:r.fill*2.65,height:18,rx:5,fill:'var(--accent)','fill-opacity':.72}));if(r.normal!==null)svg.append(s('line',{x1:x(r.normal),x2:x(r.normal),y1:y,y2:y+26,stroke:'var(--ink)','stroke-width':2}));svg.append(s('text',{x:376,y:y+17,'text-anchor':'end'},r.fill.toFixed(1)+'%'));});target.append(svg);}
function render(d){snap=d;const select=$('visualZone'),previous=select.value;all=M.marketSeries(d);const zones=[...new Set(all.map(r=>r.zone))];select.replaceChildren(...zones.map(z=>{const o=el('option',z);o.value=z;return o;}));if(zones.includes(previous))select.value=previous;else if(zones.includes('NO3'))select.value='NO3';select.disabled=!zones.length;dates();const time=Date.parse(d.generated);$('visualStamp').textContent=Number.isFinite(time)?'Snapshot '+new Date(time).toLocaleString():'Snapshot time unavailable';price();hydro();renderRoomExtras();}
$('visualZone').addEventListener('change',()=>{dates();price();});dateSelect.addEventListener('change',price);
window.addEventListener('energy:snapshot',e=>render(e.detail));window.addEventListener('energy:unavailable',()=>{snap=null;all=[];dates();$('visualStamp').textContent='Data unavailable';price();hydro();renderRoomExtras();});if(typeof DATA!=='undefined'&&DATA)render(DATA);
// Visual standard v2: on desktop the overview map follows the readings column (rule: overviewMapHeight).
// Only sets two CSS variables; the CSS keeps a fixed fallback height when this does not run.
(()=>{const layout=document.querySelector('#energyMap .en-map-layout'),side=layout?.querySelector('.atlas-inspectors');if(!layout||!side||typeof ResizeObserver==='undefined')return;
 const wide=matchMedia('(min-width:1151px)');let frame=0;
 const sync=()=>{frame=0;if(document.body.dataset.workspace!=='overview'||!wide.matches){layout.style.removeProperty('--overview-map-h');layout.style.removeProperty('--overview-sticky-top');return;}
  const bar=document.querySelector('.en-top'),top=Math.round((bar&&getComputedStyle(bar).position==='sticky'?bar.getBoundingClientRect().height:0)+12);
  const h=overviewMapHeight(side.getBoundingClientRect().height,innerHeight,top);layout.style.setProperty('--overview-sticky-top',top+'px');if(h)layout.style.setProperty('--overview-map-h',h+'px');};
 const queue=()=>{if(!frame)frame=requestAnimationFrame(sync);};
 new ResizeObserver(queue).observe(side);addEventListener('resize',queue);wide.addEventListener('change',queue);
 new MutationObserver(queue).observe(document.body,{attributes:true,attributeFilter:['data-workspace']});queue();})();
})();