(()=>{'use strict';
const H=3600000,STEP=180000,LICENSE='https://creativecommons.org/licenses/by/4.0/';
const specs={DK1:{provider:'energinet',fields:[['OnshoreWindPower','Onshore wind'],['OffshoreWindPower','Offshore wind'],['SolarPower','Solar']]},DK2:{provider:'energinet',fields:[['OnshoreWindPower','Onshore wind'],['OffshoreWindPower','Offshore wind'],['SolarPower','Solar']]},FI:{provider:'fingrid',fields:[['wind','Wind']]}};
const valid=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=2e6;
const instant=s=>typeof s==='string'&&/(?:Z|\+00:00)$/.test(s)?Date.parse(s):NaN;
function observations(d,area,now=Date.now()){
 const spec=specs[area];if(!spec||d?.schema_version!==1||d.provider!==spec.provider||d.license!==LICENSE||!Array.isArray(d.rows)||d.rows.length>20000)throw Error('Invalid source');
 if(area==='FI'&&d.attribution!=='Fingrid / data.fingrid.fi')throw Error('Invalid Finnish provenance');
 if(area!=='FI'&&(d.attribution!=='Energinet (www.energidataservice.dk); normalized by Nordl'||d.source!=='https://api.energidataservice.dk/dataset/GenerationProdTypeExchange'||spec.fields.some(([k])=>d.units?.[k]!=='MWh')))throw Error('Invalid Danish provenance');
 const collected=instant(d.generated);if(!Number.isFinite(collected)||collected>now+120000)throw Error('Invalid collection timestamp');
 const samples=new Map(),step=area==='FI'?STEP:H;
 for(const r of d.rows){
  if(r.id!==(area==='FI'?'181':area))continue;
  const start=instant(r.time),end=instant(r.endTime);if(!Number.isFinite(start)||end-start!==step||start%step!==0||end>now+120000||samples.has(start))throw Error('Invalid or duplicate interval');
  if(area==='FI'&&(r.datasetId!==181||r.unit!=='MW'||r.name!=='Wind power production'))throw Error('Invalid Finnish wind identity');
  const vals=area==='FI'?[r.value]:spec.fields.map(([k])=>r[k]);
  if(vals.some(v=>v!==null&&!valid(v)))throw Error('Invalid numeric source field');
  samples.set(start,{vals,version:area==='FI'?'Source observation':String(r.version||'Unspecified')});
 }
 if(!samples.size)throw Error('No matching source observations');
 const latest=Math.floor((Math.max(...samples.keys())+step)/H)*H;
 const rows=[];
 for(let end=latest-23*H;end<=latest;end+=H){
  const n=H/step,parts=Array.from({length:n},(_,i)=>samples.get(end-H+i*step));
  const vals=spec.fields.map((_,j)=>parts.every(r=>r&&valid(r.vals[j]))?parts.reduce((sum,r)=>sum+r.vals[j],0)/n:null);
  rows.push({end,vals,version:[...new Set(parts.filter(Boolean).map(r=>r.version))].join(' / ')||'Missing'});
 }
 return {area,fields:spec.fields,latest,collected,rows};
}
const usFields=[['solarWithoutStorageMW','Solar without integrated storage'],['solarWithStorageMW','Solar with integrated storage'],['windWithoutStorageMW','Wind without integrated storage'],['windWithStorageMW','Wind with integrated storage']];
const usCore=['CISO','ERCO','ISNE','MISO','NYIS','PJM','SWPP'];
for(const code of usCore)specs['US-'+code]={provider:'eia',fields:usFields};
function usObservations(d,area,now=Date.now()){
 const p=d?.renewableGeneration;
 if(d?.schemaVersion!==1||d.source!=='U.S. Energy Information Administration, Form EIA-930'||d.rightsUrl!=='https://www.eia.gov/about/copyrights_reuse.php'||p?.schemaVersion!==1||p.dataStatus!=='preliminary_reported_values'||p.units!=='MW'||p.date!==d.date||p.sourceSha256!==d.sourceSha256||!/^[a-f0-9]{64}$/.test(d.sourceSha256))throw Error('Invalid US provenance');
 const code=area.slice(3),a=p.authorities?.find(x=>x.code===code),base=d.authorities?.find(x=>x.code===code);
 const latest=Date.parse(d.date+'T00:00:00Z')+24*H,collected=instant(d.retrievedAt);
 if(!a||!base||a.hourly?.length!==24||base.hourly?.length!==24||!Number.isFinite(latest)||!Number.isFinite(collected)||latest>collected||collected>now+120000)throw Error('Invalid US interval');
 const rows=a.hourly.map((r,i)=>{
  const end=instant(r.hourEndingUtc),vals=usFields.map(([k])=>r[k]);
  if(end!==latest-(23-i)*H||end!==instant(base.hourly[i].hourEndingUtc)||vals.some(v=>v!==null&&!valid(v)))throw Error('Invalid US values');
  return {end,vals,version:'Preliminary reported EIA-930'};
 });
 return {area,fields:usFields,latest,collected,rows};
}
if(typeof module!=='undefined'&&module.exports){module.exports={observations,usObservations};return;}
const $=id=>document.getElementById(id),E=(tag,t)=>{const a=document.createElement(tag);if(t!==undefined)a.textContent=String(t);return a;};
const fmt=v=>v===null?'Unavailable':v.toLocaleString('en-GB',{maximumFractionDigits:2}),utc=v=>new Date(v).toISOString().slice(0,16).replace('T',' ')+' UTC';
const big=v=>Math.abs(v)>=1000?(v/1000).toLocaleString('en-GB',{minimumFractionDigits:1,maximumFractionDigits:1})+' GWh':Math.round(v).toLocaleString('en-GB')+' MWh';
const sources={};const failures={};
function svgEl(tag,attrs){const a=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))a.setAttribute(k,v);return a;}
function graph(rows,j,label){
 const a=E('article');a.append(E('h3',label+' · MWh per hour'));
 const nums=rows.map(r=>r.vals[j]).filter(valid);if(!nums.length){a.append(E('p','No reported hourly values.'));return a;}
 const min=Math.min(0,...nums),max=Math.max(0,...nums),span=max-min||1,y=v=>12+100*(max-v)/span;
 const svg=svgEl('svg',{viewBox:'0 0 300 140',role:'img','aria-label':label+' hourly reported output; missing intervals are blank'});
 const baseline=y(0);svg.append(svgEl('line',{x1:0,x2:300,y1:baseline,y2:baseline,stroke:'currentColor','stroke-opacity':'.35'}));
 rows.forEach((r,i)=>{const v=r.vals[j];if(v===null)return;const rect=svgEl('rect',{x:i*12.5+1,y:Math.min(y(v),baseline),width:10,height:Math.max(.5,Math.abs(y(v)-baseline)),fill:['#34a98c','#529add','#d9a141','#a08ad0'][j]});const title=svgEl('title',{});title.textContent=utc(r.end)+' · '+fmt(v)+' MWh';rect.append(title);svg.append(rect);});
 const t=svgEl('text',{x:0,y:132,fill:'currentColor','font-size':9});t.textContent='24 hours · UTC hour ending';svg.append(t);a.append(svg,E('p','Range '+fmt(Math.min(...nums))+' to '+fmt(Math.max(...nums))+' MWh'));return a;
}
function render(){
 const area=$('gen-area').value,provider=specs[area].provider;
 $('gen-kpis').replaceChildren();$('gen-chart').replaceChildren();$('gen-head').replaceChildren();$('gen-rows').replaceChildren();$('gen-source').replaceChildren();
 if(!sources[provider]&&!failures[provider]){$('gen-status').textContent='';return;}   // still on its way, or a note above says that it is late
 try{if(!sources[provider])throw Error(failures[provider]||'Not available');const d=provider==='eia'?usObservations(sources[provider],area):observations(sources[provider],area);
 const age=(Date.now()-d.latest)/H;const complete=d.rows.filter(r=>provider==='eia'?valid(r.vals[0])&&valid(r.vals[2]):r.vals.every(valid)).length;
 $('gen-status').textContent='Latest completed source hour: '+utc(d.latest)+' · collected '+utc(d.collected)+' · '+(age>3?'Last known / delayed ('+Math.floor(age)+' h old)':'Recent source observation')+' · '+complete+(provider==='eia'?'/24 hours with solar and wind without integrated storage.':'/24 hours with every selected field.');
 for(let j=0;j<d.fields.length;j++){const label=d.fields[j][1],values=d.rows.map(r=>r.vals[j]),n=values.filter(valid).length,total=n===24?values.reduce((a,b)=>a+b,0):null;const card=E('article');card.append(E('small',label+' · 24-hour energy'),E('strong',n===0?'Nothing reported':total===null?'Incomplete':big(total)),E('small',n+'/24 hours · '+(n===0?'there may be none here, or nobody reports it; the source does not say':'no gap filling'+(total<0?' · below zero: it took more power than it gave':''))));$('gen-kpis').append(card);$('gen-chart').append(graph(d.rows,j,label));}
 const tr=E('tr');['Hour ending (UTC)',...d.fields.map(x=>x[1]+' (MWh)'),'Source status'].forEach(x=>tr.append(E('th',x)));$('gen-head').append(tr);
 for(const r of d.rows){const t=E('tr');[utc(r.end),...r.vals.map(fmt),r.version].forEach(x=>t.append(E('td',x)));$('gen-rows').append(t);}
 const link=E('a',provider==='eia'?'EIA-930 source ↗':provider==='fingrid'?'Fingrid wind dataset 181 ↗':'Energinet generation dataset ↗');link.href=provider==='eia'?'https://www.eia.gov/electricity/930-content/about.html':provider==='fingrid'?'https://data.fingrid.fi/en/datasets/181':'https://www.energidataservice.dk/tso-electricity/GenerationProdTypeExchange';const rights=E('a',provider==='eia'?'Public domain / source policy':'CC BY 4.0');rights.href=provider==='eia'?'https://www.eia.gov/about/copyrights_reuse.php':LICENSE;$('gen-source').append(E('span',(provider==='eia'?sources[provider].source:sources[provider].attribution)+' · '),link,document.createTextNode(' · '),rights);
 }catch(e){$('gen-status').textContent='Generation unavailable for '+area+' — no validated observations. Other capacity inventories are unaffected.';}
}
// Each source is drawn when it is there: one that is late does not hold back the others.
const PATHS={energinet:['energinet-v1.json','the Danish production'],fingrid:['fingrid-v1.json','the Finnish wind production'],eia:['us-grid-v1.json','the American production']},group=E('optgroup');
const now=()=>specs[$('gen-area').value].provider;
function init(){group.label='United States · balancing authorities';$('gen-area').append(group);authorities();
 for(const [provider,[path,what]] of Object.entries(PATHS))window.NordlData.json('data/'+path,{part:'gen-status',what}).then(d=>{sources[provider]=d;if(provider==='eia')authorities();},e=>{failures[provider]=String(e);}).then(()=>{$('gen-area').disabled=false;if(now()===provider)render();});}
function authorities(){const chosen=$('gen-area').value;group.replaceChildren();const current=sources.eia?.renewableGeneration?.authorities;const codes=new Set(usCore);if(Array.isArray(current)&&current.length<=100)for(const a of current)if(/^[A-Z0-9]{2,8}$/.test(a.code)&&a.hourly?.some(r=>usFields.some(([k])=>valid(r[k]))))codes.add(a.code);for(const code of codes){specs['US-'+code]={provider:'eia',fields:usFields};const label=sources.eia?.authorities?.find(a=>a.code===code)?.name||code;const o=E('option',label+' · '+code);o.value='US-'+code;group.append(o);}if(specs[chosen])$('gen-area').value=chosen;}
$('gen-area').addEventListener('change',render);init();
})();