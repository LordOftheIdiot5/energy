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

// ---- IMF PortWatch: chokepoints and bypass terminals ----
const OIL_CHOKES=['Strait of Hormuz','Bab el-Mandeb Strait','Suez Canal','Cape of Good Hope','Malacca Strait','Bosporus Strait'];
const shiftYear=d=>{const x=new Date(d+'T00:00:00Z');x.setUTCFullYear(x.getUTCFullYear()-1);return x.toISOString().slice(0,10);};
const shiftDays=(d,n)=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};
function windowAvg(days,idx,end,len){const start=shiftDays(end,-(len-1));const v=days.filter(r=>r[0]>=start&&r[0]<=end&&r[idx]!==null).map(r=>r[idx]);return v.length>=Math.ceil(len*.7)?v.reduce((a,b)=>a+b,0)/v.length:null;}
function rolling(days,idx,len=7){return days.map((r,i)=>{const w=days.slice(Math.max(0,i-len+1),i+1).map(x=>x[idx]).filter(v=>v!==null);return [r[0],w.length>=Math.ceil(len*.7)?w.reduce((a,b)=>a+b,0)/w.length:null];});}
function monthly(days,idx){const m=new Map();for(const r of days){if(r[idx]===null)continue;const k=r[0].slice(0,7);const a=m.get(k)||[0,0];a[0]+=r[idx];a[1]++;m.set(k,a);}return new Map([...m].map(([k,[s,n]])=>[k,{avg:s/n,n}]));}
let PW=null;
function renderPW(pw,doc){
  const HZ=window.ShipCount?.hormuz(doc),note=window.ShipCount?.say(HZ);$('pw-note').hidden=!note;$('pw-note').textContent=note||'';
  if(!pw?.chokepoints?.length){$('pw-status').textContent='Shipping data is not published yet.';return;}
  PW=pw;const latest=pw.latest;
  $('pw-status').textContent=`Latest day reported: ${DAY(latest)}. Cards show the 7-day average of tankers counted per day, compared with the same 7 days a year earlier.`;
  const k=$('pw-kpis');k.replaceChildren();
  for(const name of OIL_CHOKES){const c=pw.chokepoints.find(x=>x.name===name);if(!c)continue;
    const now=windowAvg(c.days,1,latest,7),then=windowAvg(c.days,1,shiftYear(latest),7);
    let sub='Year-earlier comparison not available';if(now!==null&&then!==null&&then>0){const pct=(now-then)/then*100;sub=`${pct>=0?'+':'−'}${fmt(Math.abs(pct))}% vs ${fmt(then,1)} a year earlier`;}
    k.append(kpi(name,now===null?'Not reported':`${fmt(now,1)} tankers counted/day`,note&&name==='Strait of Hormuz'?sub+' · not the same as no traffic, see the note':sub));}
  const sel=$('pw-choke');sel.replaceChildren();for(const c of pw.chokepoints){const o=E('option',c.name);o.value=c.name;sel.append(o);}
  sel.disabled=false;$('pw-measure').disabled=false;
  sel.addEventListener('change',drawPW);$('pw-measure').addEventListener('change',drawPW);drawPW();
  // monthly comparison: Hormuz transits vs bypass outlets' exports
  const hormuz=pw.chokepoints.find(c=>c.name==='Strait of Hormuz');
  const cols=[['Hormuz, tankers counted/day',hormuz?monthly(hormuz.days,1):new Map(),1]];
  for(const id of ['port570','port362','port2129']){const p=pw.ports.find(x=>x.id===id);if(p)cols.push([`${p.name.replace(/ \(.*\)$/,'')} exports, t/day`,monthly(p.days,2),0]);}
  const gulf=pw.ports.filter(p=>p.group==='Inside the Gulf');
  if(gulf.length){const sum=new Map();for(const p of gulf)for(const [m,v] of monthly(p.days,2)){sum.set(m,(sum.get(m)||0)+v.avg);}cols.push([`${gulf.length} Gulf terminals, exports, t/day`,new Map([...sum].map(([m,v])=>[m,{avg:v}])),0]);}
  if(HZ)cols.splice(1,0,['Kuwait, reported crude exports, thousand barrels/day (JODI)',new Map(Object.entries(HZ.exports).map(([m,v])=>[m,{avg:v}])),0]);
  const head=$('pw-month-head');head.replaceChildren();const hr=E('tr');hr.append(E('th','Month'));for(const c of cols)hr.append(E('th',c[0]));head.append(hr);
  const months=[...new Set(cols.flatMap(c=>[...c[1].keys()]))].filter(m=>!hormuz||m>=hormuz.days[0][0].slice(0,7)).sort().slice(-13);
  const body=$('pw-month-rows');body.replaceChildren();
  for(const m of months){const tr=E('tr');tr.append(E('td',MONTH(m)+(m===latest.slice(0,7)?' (to date)':'')));for(const c of cols){const v=c[1].get(m);tr.append(E('td',v?fmt(v.avg,c[2]):'Not reported'));}body.append(tr);}
  // terminals, last 30 days vs a year earlier
  const pb=$('pw-port-rows');pb.replaceChildren();
  const order={'Inside the Gulf':0,'Bypass outlet':1,'Red Sea to Mediterranean':2};
  for(const p of [...pw.ports].sort((a,b)=>order[a.group]-order[b.group]||a.name.localeCompare(b.name))){
    const end=p.days.length?p.days[p.days.length-1][0]:latest;
    const calls=p.days.filter(r=>r[0]>shiftDays(end,-30)&&r[1]!==null).reduce((a,r)=>a+r[1],0);
    const ex=windowAvg(p.days,2,end,30),exThen=windowAvg(p.days,2,shiftYear(end),30);
    const tr=E('tr');const td=E('td');td.append(E('strong',p.name),E('br'),E('span',p.note,'oil-sub'));
    tr.append(td,E('td',p.group),E('td',fmt(calls)),E('td',ex===null?'Not reported':fmt(ex)),E('td',exThen===null?'Not available':fmt(exThen)));pb.append(tr);}
}
function drawPW(){
  const c=PW.chokepoints.find(x=>x.name===$('pw-choke').value),idx=Number($('pw-measure').value),box=$('pw-chart');box.replaceChildren();if(!c)return;
  const label=idx===1?`${c.name}: tankers per day, 7-day average`:`${c.name}: tanker capacity per day, 7-day average`;
  box.append(chart(rolling(c.days,idx),label,idx===1?'tankers':'deadweight tonnes',DAY));
}

// ---- Price drivers: Brent next to the physical drivers, one shared 12-month timeline ----
function timeChart(points,label,unitText,start,end){
  const box=E('figure',null,'oil-chart');box.append(E('figcaption',`${label} · ${unitText}`));
  const pts=points.filter(p=>p[0]>=start&&p[0]<=end);const vals=pts.filter(p=>p[1]!==null);
  if(vals.length<2){box.append(E('p','Not enough reported values in this period.','oil-note'));return box;}
  const W=640,H=160,P=40,t=d=>Date.parse(d+'T00:00:00Z'),t0=t(start),t1=t(end);
  let lo=Math.min(...vals.map(p=>p[1])),hi=Math.max(...vals.map(p=>p[1]));if(lo===hi){lo-=1;hi+=1;}const pad=(hi-lo)*.08;lo-=pad;hi+=pad;
  const x=d=>P+(W-P-8)*(t(d)-t0)/(t1-t0||1),y=v=>8+(H-8-22)*(1-(v-lo)/(hi-lo));
  const svg=S('svg',{viewBox:`0 0 ${W} ${H}`,role:'img','aria-label':`${label}, ${DAY(start)} to ${DAY(end)}`});
  for(const v of [lo+pad,hi-pad]){svg.append(S('line',{x1:P,x2:W-8,y1:y(v),y2:y(v),class:'oil-grid'}));const tx=S('text',{x:P-4,y:y(v)+4,'text-anchor':'end',class:'oil-axis'});tx.textContent=Math.abs(v)>=1000?Math.round(v/1000)+'k':(Math.abs(v)<100?v.toFixed(0):Math.round(v));svg.append(tx);}
  let d='',pen=false;for(const p of pts){if(p[1]===null){pen=false;continue;}d+=(pen?'L':'M')+x(p[0]).toFixed(1)+' '+y(p[1]).toFixed(1);pen=true;}
  svg.append(S('path',{d,class:'oil-line'}));const lv=vals[vals.length-1];svg.append(S('circle',{cx:x(lv[0]),cy:y(lv[1]),r:4,class:'oil-dot'}));
  for(const [dd,a] of [[start,'start'],[end,'end']]){const tx=S('text',{x:x(dd),y:H-4,'text-anchor':a,class:'oil-axis'});tx.textContent=DAY(dd);svg.append(tx);}
  box.append(svg);return box;
}
function valueAt(points,date){let v=null;for(const p of points){if(p[0]>date)break;if(p[1]!==null)v=p;}return v;}
function renderDrivers(d){
  const pr=d.prices?.series||{},us=d.us_weekly?.series||{},pw=d.portwatch;
  const hz=pw?.chokepoints?.find(c=>c.name==='Strait of Hormuz');
  const yanbu=pw?.ports?.find(p=>p.id==='port570'),fuj=pw?.ports?.find(p=>p.id==='port362');
  const cape=pw?.chokepoints?.find(c=>c.name==='Cape of Good Hope');
  // Each driver: [label, points (daily or weekly, already smoothed), unit, decimals, what a rise usually means]
  const drivers=[];
  if(pr.RBRTE)drivers.push(['Brent crude price',rolling(pr.RBRTE.points,1,5),'US$ per barrel, 5-day average',2,'—']);
  if(hz)drivers.push(['Tankers counted in Hormuz',rolling(hz.days,1),'tankers per day, 7-day average',1,window.ShipCount?.hormuz(d)?.disagree?'Unsure now: the count and reported exports disagree, see Chokepoints':'More oil reaching the market; usually eases prices']);
  if(yanbu||fuj){const map=new Map();for(const p of [yanbu,fuj].filter(Boolean))for(const [day,v] of rolling(p.days,2))if(v!==null)map.set(day,(map.get(day)||0)+v);
    drivers.push(['Exports from bypass outlets (Yanbu + Fujairah)',[...map].sort((a,b)=>a[0]<b[0]?-1:1),'tonnes per day, 7-day average',0,'Oil rerouted around Hormuz; usually eases prices']);}
  if(cape)drivers.push(['Tankers rounding the Cape of Good Hope',rolling(cape.days,1),'tankers per day, 7-day average',1,'Longer voyages tie up tankers and raise delivered costs']);
  if(us.WCSSTUS1)drivers.push(['US Strategic Petroleum Reserve',us.WCSSTUS1.points,'thousand barrels',0,'Refilling adds demand; releases (a fall) add supply']);
  if(us.WCESTUS1)drivers.push(['US commercial crude stocks',us.WCESTUS1.points,'thousand barrels',0,'Looser market; usually eases prices']);
  if(us.WPULEUS3)drivers.push(['US refinery utilisation',us.WPULEUS3.points,'percent',1,'Refiners buying more crude; usually supports prices']);
  if(!drivers.length){$('drv-status').textContent='Driver data is not published yet.';return;}
  const end=drivers.map(x=>x[1].filter(p=>p[1]!==null).pop()?.[0]).filter(Boolean).sort().pop();
  const start=shiftYear(end);
  $('drv-status').textContent=`12 months to ${DAY(end)}. Each source has its own lag; the latest point of each line is marked.`+(pr.RBRTE?'':' Brent prices appear after the next collection run.');
  const k=$('drv-kpis');k.replaceChildren();
  if(pr.RBRTE){const b=pr.RBRTE.points,last=b[b.length-1],yr=valueAt(b,shiftYear(last[0]));k.append(kpi('Brent crude',`$${fmt(last[1],2)}`,`${DAY(last[0])}`+(yr?` · ${last[1]>=yr[1]?'+':'−'}${fmt(Math.abs((last[1]-yr[1])/yr[1]*100))}% on a year earlier`:'')));}
  if(pr.RWTC){const w=pr.RWTC.points,last=w[w.length-1];const b=pr.RBRTE?valueAt(pr.RBRTE.points,last[0]):null;k.append(kpi('WTI crude',`$${fmt(last[1],2)}`,DAY(last[0])+(b&&b[0]===last[0]?` · Brent premium $${fmt(b[1]-last[1],2)}`:'')));}
  const rows=$('drv-rows');rows.replaceChildren();const charts=$('drv-charts');charts.replaceChildren();
  for(const [label,pts,u,dec,meaning] of drivers){
    const last=pts.filter(p=>p[1]!==null).pop();const then=last?valueAt(pts,shiftDays(last[0],-91)):null;
    let ch='Not available';if(last&&then&&then[1]!==0){const pct=(last[1]-then[1])/Math.abs(then[1])*100;ch=Math.abs(pct)<0.05?'No change':`${pct>=0?'+':'−'}${fmt(Math.abs(pct),Math.abs(pct)<10?1:0)}%`;}
    const tr=E('tr');const td=E('td');td.append(E('strong',label),E('br'),E('span',u,'oil-sub'));
    tr.append(td,E('td',last?`${fmt(last[1],dec)} (${DAY(last[0])})`:'Not reported'),E('td',ch),E('td',meaning));rows.append(tr);
    charts.append(timeChart(pts,label,u,start,end));
  }
}

async function load(){
  let d;
  try{const r=await fetch('data/oil-flow-v1.json',{cache:'no-cache'});if(!r.ok)throw Error(r.status);d=await r.json();}
  catch{$('oil-status').textContent='Country statistics could not be loaded.';$('us-status').textContent='Weekly series could not be loaded.';return;}
  if(d.status==='awaiting_first_publication'||d.schemaVersion!==1){$('oil-status').textContent='Awaiting the first publication.';$('us-status').textContent='Awaiting the first publication.';return;}
  renderUS(d.us_weekly);
  renderPW(d.portwatch,d);
  try{renderDrivers(d);}catch(e){$('drv-status').textContent='Price drivers could not be drawn.';}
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
