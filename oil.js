(()=>{'use strict';
const $=id=>document.getElementById(id);
const E=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined&&text!==null)el.textContent=text;if(cls)el.className=cls;return el;};
const NS='http://www.w3.org/2000/svg',S=(tag,attrs)=>{const el=document.createElementNS(NS,tag);for(const k in attrs)el.setAttribute(k,attrs[k]);return el;};
const names=(()=>{try{return new Intl.DisplayNames(['en'],{type:'region'});}catch{return null;}})();
const areaName=a=>{try{return names?.of(a)||a;}catch{return a;}};
const fmt=(v,d=0)=>v===null||v===undefined?'Not reported':v.toLocaleString('en-GB',{maximumFractionDigits:d});
const QUALITY={'1':'Comparable','2':'Use with caution','3':'Not assessed'};
const MONTH=p=>{const [y,m]=p.split('-').map(Number);return new Date(Date.UTC(y,m-1,1)).toLocaleDateString('en-GB',{month:'short',year:'numeric',timeZone:'UTC'});};
const DAY=p=>new Date(p+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const SHORT={crude_production_kbd:'Crude production',refinery_intake_kbd:'Refinery intake',crude_imports_kbd:'Crude imports',crude_exports_kbd:'Crude exports',crude_stocks_kbbl:'Crude stocks',refinery_output_kbd:'Refinery output',product_demand_kbd:'Product demand',product_stocks_kbbl:'Product stocks'};
const unit=m=>m.endsWith('_kbbl')?'thousand barrels':'thousand barrels/day';

function chart(points,label,unitText,dateFmt){
  // points: [[period,value|null],...] - gaps stay gaps
  const box=E('figure',null,'oil-chart');box.append(E('figcaption',`${label} · ${unitText}`));
  const vals=points.filter(p=>p[1]!==null);
  if(vals.length<2){box.append(E('p','Not enough reported values to draw a chart.','oil-note'));return box;}
  const W=640,H=180,P=36;const xs=points.length-1||1;
  let lo=Math.min(...vals.map(p=>p[1])),hi=Math.max(...vals.map(p=>p[1]));if(lo===hi){lo-=1;hi+=1;}
  const pad=(hi-lo)*.08;lo-=pad;hi+=pad;
  const x=i=>P+(W-P-8)*i/xs,y=v=>8+(H-8-22)*(1-(v-lo)/(hi-lo));
  const svg=S('svg',{viewBox:`0 0 ${W} ${H}`,role:'img','aria-label':`${label}, ${dateFmt(vals[0][0])} to ${dateFmt(vals[vals.length-1][0])}`});
  for(const t of [lo+pad,(lo+hi)/2,hi-pad]){svg.append(S('line',{x1:P,x2:W-8,y1:y(t),y2:y(t),class:'oil-grid'}));const tx=S('text',{x:P-4,y:y(t)+4,'text-anchor':'end',class:'oil-axis'});tx.textContent=Math.abs(t)>=1000?Math.round(t/1000)+'k':Math.round(t);svg.append(tx);}
  let d='',pen=false;points.forEach((p,i)=>{if(p[1]===null){pen=false;return;}d+=(pen?'L':'M')+x(i).toFixed(1)+' '+y(p[1]).toFixed(1);pen=true;});
  svg.append(S('path',{d,class:'oil-line'}));
  const last=points.length-1;const lv=[...points].reverse().find(p=>p[1]!==null);const li=points.lastIndexOf(lv);
  svg.append(S('circle',{cx:x(li),cy:y(lv[1]),r:4,class:'oil-dot'}));
  for(const [i,anchor] of [[0,'start'],[last,'end']]){const tx=S('text',{x:x(i),y:H-4,'text-anchor':anchor,class:'oil-axis'});tx.textContent=dateFmt(points[i][0]);svg.append(tx);}
  box.append(svg);
  const det=E('details');det.append(E('summary','Show values'));const tb=E('table','', 'oil-table');const body=E('tbody');
  for(const p of points){const tr=E('tr');tr.append(E('td',dateFmt(p[0])),E('td',fmt(p[1],1)));body.append(tr);}tb.append(body);det.append(tb);box.append(det);
  return box;
}
function kpi(label,value,sub){const a=E('article');a.append(E('small',label),E('strong',value));if(sub)a.append(E('span',sub,'oil-sub'));return a;}

function renderUS(us){
  const k=$('us-kpis'),c=$('us-charts');k.replaceChildren();c.replaceChildren();
  const series=us?.series||{};const ids=Object.keys(series);
  if(!ids.length){$('us-status').textContent='Weekly US series are not published yet.';return;}
  const order=['WCSSTUS1','WCESTUS1','WPULEUS3','WCRRIUS2','WCRIMUS2','WCREXUS2','WGTSTUS1','WDISTUS1'].filter(id=>series[id]);
  let newest='';
  for(const id of order){const s=series[id],pts=s.points;const last=pts[pts.length-1],prev=pts.length>4?pts[pts.length-5]:null;
    newest=last[0]>newest?last[0]:newest;
    const ch=prev?last[1]-prev[1]:null;const sub=`Week to ${DAY(last[0])}`+(ch===null?'':` · ${ch>=0?'+':'−'}${fmt(Math.abs(ch),1)} vs 4 weeks earlier`)+(s.retained?' · kept from an earlier run':'');
    k.append(kpi(s.label,`${fmt(last[1],s.unit==='percent'?1:0)} ${s.unit==='percent'?'%':s.unit}`,sub));
    if(['WCSSTUS1','WCESTUS1','WPULEUS3','WCRIMUS2'].includes(id))c.append(chart(pts.slice(-52),s.label,s.unit,DAY));}
  $('us-status').textContent=`Latest reported week ends ${DAY(newest)}. Updated weekly, usually on Wednesday.`;
}

let J=null;
function renderCountry(){
  const area=$('oil-country').value,c=J.countries.find(x=>x.area===area);if(!c)return;
  const k=$('oil-kpis');k.replaceChildren();
  for(const m of Object.keys(SHORT)){const l=c.latest[m];k.append(kpi(SHORT[m],l?`${fmt(l.value)} ${m.endsWith('_kbbl')?'kb':'kb/d'}`:'Not reported',l?`${MONTH(l.period)} · ${QUALITY[l.quality]||'Quality not stated'}`:null));}
  k.append(kpi('Days of cover',c.days_of_cover?`${fmt(c.days_of_cover.days,1)} days`:'Not available',c.days_of_cover?`${MONTH(c.days_of_cover.period)} · Nordl calculation`:'Needs stocks and demand for the same month'));
  const sel=$('oil-metric'),keep=sel.value;sel.replaceChildren();
  for(const m of Object.keys(SHORT))if(c.series[m]){const o=E('option',SHORT[m]);o.value=m;sel.append(o);}
  if([...sel.options].some(o=>o.value===keep))sel.value=keep;sel.disabled=!sel.options.length;
  drawCountryChart(c);
  const qs=new Set(Object.values(c.latest).map(l=>l.quality));
  $('oil-quality').textContent=qs.has('3')||qs.has('2')?'Some figures are marked by JODI as not assessed or to be used with caution. Compare them across countries with care.':'';
}
function drawCountryChart(c){
  const m=$('oil-metric').value,box=$('oil-chart');box.replaceChildren();if(!m||!c.series[m])return;
  const byP=new Map(c.series[m].map(p=>[p[0],p[1]]));
  box.append(chart(J.months.map(p=>[p,byP.has(p)?byP.get(p):null]),SHORT[m],unit(m),MONTH));
}
function renderRank(){
  const m=$('rank-metric').value,rows=[];let old=0;
  // Leave out reports more than six months older than the newest month, so stale figures are not ranked against fresh ones.
  const newest=J.months[J.months.length-1],cutoff=(()=>{const [y,mo]=newest.split('-').map(Number);const d=new Date(Date.UTC(y,mo-1-6,1));return d.toISOString().slice(0,7);})();
  const add=(area,v,p,q)=>{if(p<cutoff){old++;return;}rows.push([area,v,p,q]);};
  for(const c of J.countries){if(m==='days'){if(c.days_of_cover)add(c.area,c.days_of_cover.days,c.days_of_cover.period,null);}
    else{const l=c.latest[m];if(l&&l.value!==null)add(c.area,l.value,l.period,l.quality);}}
  $('rank-old').textContent=old?`${old} ${old===1?'country is':'countries are'} left out because the latest report is from before ${MONTH(cutoff)}.`:'';
  rows.sort((a,b)=>b[1]-a[1]);
  $('rank-head').textContent=m==='days'?'Days of cover':`${SHORT[m]} (${m.endsWith('_kbbl')?'thousand barrels':'thousand barrels/day'})`;
  const body=$('rank-rows');body.replaceChildren();
  rows.slice(0,30).forEach((r,i)=>{const tr=E('tr');tr.append(E('td',String(i+1)),E('td',areaName(r[0])),E('td',fmt(r[1],m==='days'?1:0)),E('td',MONTH(r[2])),E('td',r[3]?QUALITY[r[3]]||r[3]:'Nordl calculation'));body.append(tr);});
  if(!rows.length){const tr=E('tr');const td=E('td','No reported values.');td.colSpan=5;tr.append(td);body.append(tr);}
}

async function load(){
  let d;
  try{const r=await fetch('data/oil-flow-v1.json',{cache:'no-cache'});if(!r.ok)throw Error(r.status);d=await r.json();}
  catch{$('oil-status').textContent='Country statistics could not be loaded.';$('us-status').textContent='Weekly series could not be loaded.';return;}
  if(d.status==='awaiting_first_publication'||d.schemaVersion!==1){$('oil-status').textContent='Awaiting the first publication.';$('us-status').textContent='Awaiting the first publication.';return;}
  renderUS(d.us_weekly);
  J=d.jodi;
  if(!J?.countries?.length){$('oil-status').textContent='Country statistics are not published yet.';return;}
  const sel=$('oil-country');
  const sorted=[...J.countries].sort((a,b)=>areaName(a.area).localeCompare(areaName(b.area)));
  for(const c of sorted){const o=E('option',areaName(c.area));o.value=c.area;sel.append(o);}
  const want=new URLSearchParams(location.search).get('country');
  sel.value=J.countries.some(c=>c.area===want)?want:(J.countries.some(c=>c.area==='US')?'US':sorted[0].area);
  sel.disabled=false;$('rank-metric').disabled=false;
  $('oil-status').textContent=`${J.countries.length} countries and economies · months ${MONTH(J.months[0])} to ${MONTH(J.months[J.months.length-1])}.`;
  $('oil-stamp').textContent=`Published ${new Date(d.generated).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})}`;
  sel.addEventListener('change',()=>{const u=new URL(location.href);u.searchParams.set('country',sel.value);history.replaceState(null,'',u);renderCountry();});
  $('oil-metric').addEventListener('change',()=>drawCountryChart(J.countries.find(x=>x.area===sel.value)));
  $('rank-metric').addEventListener('change',renderRank);
  renderCountry();renderRank();
}
load();
})();
