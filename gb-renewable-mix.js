(()=>{'use strict';
const fields=[['WIND','Wind'],['WIND_EMB','Embedded wind'],['SOLAR','Solar']],step=1800000;
const valid=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=2e6;
const time=s=>typeof s==='string'&&/(?:Z|\+00:00)$/.test(s)?Date.parse(s):NaN;
function observations(d,now=Date.now()){
 if(d?.schemaVersion!==1||d.provider!=='NESO'||d.resourceId!=='f93d1835-75bc-43e5-84ad-12472b180a98'||d.sourceUrl!=='https://www.neso.energy/data-portal/historic-generation-mix'||d.licenseUrl!=='https://www.neso.energy/data-portal/neso-open-licence'||d.attribution!=='Supported by National Energy SO Open Data'||d.scope!=='GB_source_reported_corrected_mix'||d.units!=='MW'||!(/^[a-f0-9]{64}$/.test(d.sourceSha256))||JSON.stringify(d.fields)!==JSON.stringify(fields.map(f=>f[0])))throw Error('Provenance');
 const latest=time(d.latestSourceTime),collected=time(d.collectedAt);
 if(!Number.isFinite(latest)||latest%step||!Number.isFinite(collected)||collected>now+120000||latest>collected+120000||d.rows?.length!==48)throw Error('Vintage');
 const rows=d.rows.map((r,i)=>{const t=time(r.timeUtc),vals=fields.map(([k])=>r[k]);if(t!==latest-(47-i)*step||vals.some(v=>v!==null&&!valid(v)))throw Error('Source interval');return {t,vals};});
 if(!rows.some(r=>r.vals.some(valid)))throw Error('Empty source');
 return {latest,collected,rows};
}
if(typeof module!=='undefined'&&module.exports){module.exports={observations};return;}
const $=id=>document.getElementById(id),E=(tag,t)=>{const n=document.createElement(tag);if(t!==undefined)n.textContent=String(t);return n;},S=(tag,attrs)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const fmt=v=>v===null?'Unavailable':v.toLocaleString('en-GB',{maximumFractionDigits:2}),utc=t=>new Date(t).toISOString().slice(0,16).replace('T',' ')+' UTC';
function render(d){
 const age=Math.floor((Date.now()-d.latest)/60000);
 $('gb-gen-status').textContent='Latest source timestamp: '+utc(d.latest)+' · collected '+utc(d.collected)+' · '+(age>180?'Last known / delayed ('+age+' min)':'Recent source report')+' · corrected / estimated series.';
 for(let i=0;i<fields.length;i++){
  const label=fields[i][1],values=d.rows.map(r=>r.vals[i]),samples=values.filter(valid),card=E('article'),chart=E('article');
  card.append(E('small',label+' · latest sample'),E('strong',values.at(-1)===null?'Unavailable':fmt(values.at(-1))+' MW'),E('small',samples.length+'/48 reported samples'));$('gb-gen-kpis').append(card);
  chart.append(E('h3',label+' · MW'));
  if(samples.length){const max=Math.max(1,...samples),svg=S('svg',{viewBox:'0 0 300 130',role:'img','aria-label':label+' source-reported MW; gaps blank'});
   values.forEach((v,j)=>{if(v===null)return;const h=Math.max(.4,100*v/max),bar=S('rect',{x:j*6.25+.5,y:110-h,width:5,height:h,fill:['#34a98c','#529add','#d9a141'][i]});const title=S('title',{});title.textContent=utc(d.rows[j].t)+' · '+fmt(v)+' MW';bar.append(title);svg.append(bar);});
   const t=S('text',{x:0,y:125,fill:'currentColor','font-size':9});t.textContent='48 source timestamps · UTC';svg.append(t);chart.append(svg,E('p','Range '+fmt(Math.min(...samples))+' to '+fmt(Math.max(...samples))+' MW'));
  }else chart.append(E('p','No reported samples.'));
  $('gb-gen-chart').append(chart);
 }
 for(const r of d.rows){const tr=E('tr');[utc(r.t),...r.vals.map(fmt)].forEach(v=>tr.append(E('td',v)));$('gb-gen-rows').append(tr);}
}
(async()=>{try{const r=await window.NordlData.fetch('data/gb-renewable-mix-v1.json',{part:'gb-gen-status',what:'the British production'});if(!r.ok)throw Error('Unavailable');render(observations(await r.json()));}catch{$('gb-gen-kpis').replaceChildren();$('gb-gen-chart').replaceChildren();$('gb-gen-rows').replaceChildren();$('gb-gen-status').textContent='British generation unavailable — no validated source snapshot. Other generation and capacity sources are unaffected.';}})();
})();
