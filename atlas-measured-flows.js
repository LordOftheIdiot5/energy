/* Independent reported directional observations. No gap filling, no inferred cable route. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else{root.NordlMeasuredFlowData=api;api.mount();}})(typeof window==='object'?window:globalThis,function(){
'use strict';
const coords={NO1:[10.75,59.91],NO2:[8,58.15],NO3:[10.4,63.43],NO4:[18.96,69.65],NO5:[5.32,60.39],SE1:[22.15,65.58],SE2:[17.31,62.39],SE3:[18.07,59.33],SE4:[13,55.6],DK1:[9.9,56.16],DK2:[12.57,55.68],FI:[25,62],'DE-LU':[10.2,51.15],FR:[2.5,46.6],NL:[5.3,52.2]};
const license='https://creativecommons.org/licenses/by/4.0/',source='https://transparency.entsoe.eu/',staleMs=2*3600000;
function normalize(doc){
 if(doc?.schemaVersion!==1||doc.licenseUrl!==license||doc.sourceUrl!==source||!Array.isArray(doc.series)||!Number.isFinite(Date.parse(doc.generated)))throw Error('Unapproved flow snapshot');
 const series=[],ids=new Set();for(const s of doc.series){if(s.kind!=='physical_flow'||s.article!=='12.1.g'||s.unit!=='MW'||s.status!=='ok'||!Object.hasOwn(coords,s.from)||!Object.hasOwn(coords,s.to)||s.from===s.to||!Array.isArray(s.points))continue;
 const id=s.from+':'+s.to;if(ids.has(id))throw Error('Duplicate directional series');ids.add(id);
 const points=[],seen=new Set();for(const p of s.points){const t=Date.parse(p.startUtc),m=p.resolutionMinutes;if(!Number.isFinite(t)||!Number.isInteger(m)||m<1||m>60||!Number.isFinite(p.mw)||p.mw<0||t<Date.parse(s.startUtc)||t+m*60000>Date.parse(s.endUtc))continue;if(seen.has(t))throw Error('Duplicate observation interval');seen.add(t);points.push({t,end:t+m*60000,mw:p.mw,minutes:m});}points.sort((a,b)=>a.t-b.t);series.push({id,from:s.from,to:s.to,points});}
 return {generated:doc.generated,series,times:[...new Set(series.flatMap(s=>s.points.map(p=>p.t)))].sort((a,b)=>a-b)};
}
function select(snapshot,time,now=Date.now()){return snapshot.series.map(s=>{const p=time===null?s.points.filter(p=>p.end<=now).at(-1):s.points.find(p=>p.t===time&&p.end<=now);return {...s,point:p||null,stale:!!p&&now-p.end>staleMs};});}
// Historical inspection is deliberately separate from the operational map.
function historicalCoverage(doc){
 normalize(doc);
 const rows=[],ids=new Set();
 for(const raw of doc.series){
  if(raw.kind!=='physical_flow'||raw.article!=='12.1.g'||raw.unit!=='MW'||!Object.hasOwn(coords,raw.from)||!Object.hasOwn(coords,raw.to)||raw.from===raw.to)continue;
  const id=raw.from+':'+raw.to;if(ids.has(id))throw Error('Duplicate historical direction');ids.add(id);
  const start=Date.parse(raw.startUtc),end=Date.parse(raw.endUtc);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>86400000)throw Error('Invalid historical window');
  const eligible=raw.status==='ok'||(raw.status==='retained'&&raw.archiveRecovery?.status==='retained'&&/^\d{4}-\d{2}-\d{2}$/.test(raw.archiveRecovery.snapshotDay));
  const points=eligible?normalize({...doc,series:[{...raw,status:'ok'}]}).series[0]?.points||[]:[];
  const unique=new Set();for(const p of points){if(unique.has(p.t))throw Error('Duplicate interval');unique.add(p.t);}
  const valid=points.every((p,i)=>!i||p.t>=points[i-1].end);
  if(!valid)throw Error('Overlapping historical intervals');
  rows.push({id,from:raw.from,to:raw.to,status:raw.status==='ok'?'reported':eligible?'retained':'unavailable',start,end,points,archiveDay:eligible&&raw.status==='retained'?raw.archiveRecovery.snapshotDay:null});
 }
 return rows;
}
function flowPresentation(row,latest,failed=false){const p=row.point;if(!p||!Number.isFinite(p.mw)||p.mw<=0)return null;return {label:p.mw.toLocaleString(undefined,{maximumFractionDigits:1})+' MW',animate:latest&&!row.stale&&!failed};}
function mount(){
 const $=id=>document.getElementById(id),host=$('atlasMap'),toggle=$('atlasMeasuredFlows');if(!host||!toggle)return;
 const ns='http://www.w3.org/2000/svg',svg=(tag,attrs={})=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e;},el=(tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=String(t);return e;},fmt=t=>new Date(t).toISOString().slice(0,16).replace('T',' ')+' UTC';
 let map=null,active=false,snapshot=null,historyRows=[],loading=false,overlay=null,drawFrame=0,failed=false,selected=null;
 function chosen(){return snapshot?select(snapshot,$('atlasFlowTime').value==='latest'?null:Number($('atlasFlowTime').value)):[];}
 function inspect(row){selected=row.id;const b=$('atlasFlowInspector');b.hidden=false;b.replaceChildren(el('h3',row.from+' → '+row.to),el('p',row.point?row.point.mw.toLocaleString(undefined,{maximumFractionDigits:1})+' MW · reported direction':'No explicit observation for selected interval'),el('p',row.point?fmt(row.point.t)+' · '+row.point.minutes+' min interval'+(row.stale?' · older observation':''):'Missing is unknown, not zero.'),el('p','Schematic bidding-zone exchange; not a mapped cable. No net flow computed.'));const a=el('a','ENTSO-E source and CC BY 4.0 data');a.href='data/entsoe-open.json';b.append(a);}
 function renderHistory(){
  const host=$('atlasFlowHistory'),status=$('atlasFlowCoverage'),picker=$('atlasFlowHistoryDirection');if(!host||!status||!picker)return;
  const old=picker.value;picker.replaceChildren(...historyRows.map(r=>Object.assign(el('option',r.from+' → '+r.to+' · '+r.status),{value:r.id})));
  if(historyRows.some(r=>r.id===old))picker.value=old;
  const counts=historyRows.reduce((a,r)=>{a[r.status]++;return a;},{reported:0,retained:0,unavailable:0});
  status.textContent=historyRows.length+' configured directions in shared snapshot · '+counts.reported+' reported · '+counts.retained+' retained · '+counts.unavailable+' unavailable'+(failed?' · refresh failed; last validated snapshot':'');
  drawHistory();
 }
 function drawHistory(){
  const host=$('atlasFlowHistory'),row=historyRows.find(r=>r.id===$('atlasFlowHistoryDirection').value);host.replaceChildren();if(!row){host.textContent='No validated direction available.';return;}
  host.append(el('p',row.from+' → '+row.to+' · '+row.status+' · '+row.points.length+' explicit reported points · '+fmt(row.start)+' – '+fmt(row.end)+(row.archiveDay?' · recovered snapshot '+row.archiveDay:'')));
  if(!row.points.length){host.append(el('p','No validated historical points; missing is not zero.'));return;}
  const max=Math.max(1,...row.points.map(p=>p.mw)),plot=svg('svg',{viewBox:'0 0 320 100',role:'img','aria-label':'Historical explicit MW observations; blank intervals not reported'});
  plot.append(svg('line',{x1:0,x2:320,y1:80,y2:80,stroke:'currentColor','stroke-opacity':.4}));
  for(const p of row.points){const x=(p.t-row.start)/(row.end-row.start)*320,w=Math.max(1,(p.end-p.t)/(row.end-row.start)*320-0.6),h=p.mw/max*65;const bar=svg('rect',{x,y:80-Math.max(h,1),width:w,height:Math.max(h,1),fill:row.status==='retained'?'#d9a141':'var(--accent)'});const title=svg('title');title.textContent=fmt(p.t)+' · '+p.mw+' MW · '+p.minutes+' min';bar.append(title);plot.append(bar);}
  host.append(el('small','MW · observed points only; no interpolation or net flow · scale 0–'+max.toLocaleString()+' MW'),plot);
  const details=el('details'),head=el('summary','Exact observation table'),table=el('table'),header=el('tr');for(const label of ['UTC interval start','MW','Minutes'])header.append(el('th',label));table.append(header);for(const p of row.points){const tr=el('tr');tr.append(el('td',fmt(p.t)),el('td',p.mw),el('td',p.minutes));table.append(tr);}details.append(head,table);host.append(details);
 }
 function renderList(){const rows=chosen(),status=$('atlasFlowStatus'),list=$('atlasFlowRecords');list.replaceChildren();if(!toggle.checked){status.textContent='Measured flow layer off';$('atlasFlowInspector').hidden=true;return;}if(!snapshot){status.textContent=loading?'Loading reported observations…':'Source unavailable; no values displayed.';return;}const present=rows.filter(r=>r.point);status.textContent=present.length+'/'+rows.length+' reported directions · snapshot '+fmt(Date.parse(snapshot.generated))+(failed?' · refresh failed, last known retained':'')+(!active?' · local arrows available in Norway Overview only':'');for(const row of rows){const b=el('button',row.from+' → '+row.to+' · '+(row.point?row.point.mw.toLocaleString(undefined,{maximumFractionDigits:0})+' MW'+(row.stale?' · older':''):'not reported'));b.type='button';b.addEventListener('click',()=>inspect(row));list.append(b);}if(selected){const row=rows.find(r=>r.id===selected);if(row)inspect(row);}}
 function draw(){drawFrame=0;if(!active||!toggle.checked||!map||host.hidden){if(overlay)overlay.setAttribute('hidden','');host.dataset.measuredFlowArrows='0';window.dispatchEvent(new Event('atlas:overlay-labels'));return;}if(!overlay){overlay=svg('svg',{'class':'atlas-measured-overlay','aria-label':'Schematic directional electricity observations'});host.append(overlay);}overlay.removeAttribute('hidden');const w=host.clientWidth,h=host.clientHeight;overlay.setAttribute('viewBox','0 0 '+w+' '+h);const items=[];let n=0;
 for(const row of chosen()){const p=row.point,presentation=flowPresentation(row,$('atlasFlowTime').value==='latest',failed);if(!presentation)continue;const a=map.project(coords[row.from]),b=map.project(coords[row.to]);if(![a.x,a.y,b.x,b.y].every(Number.isFinite))continue;const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);if(len<4)continue;const bend=Math.min(30,Math.max(4,len*.18)),mx=(a.x+b.x)/2-dy/len*bend,my=(a.y+b.y)/2+dx/len*bend;if(Math.max(a.x,b.x,mx)<0||Math.min(a.x,b.x,mx)>w||Math.max(a.y,b.y,my)<0||Math.min(a.y,b.y,my)>h)continue;
 const width=Math.min(8,1.4+Math.sqrt(p.mw)/12),color=row.stale||failed?'#e1b76f':'#45e5df',path=svg('path',{d:'M'+a.x+' '+a.y+' Q'+mx+' '+my+' '+b.x+' '+b.y,fill:'none',stroke:color,'stroke-width':width,'stroke-linecap':'round','stroke-dasharray':row.stale||failed?'5 5':'none','class':'atlas-flow-line'});const t=.65,x=(1-t)**2*a.x+2*(1-t)*t*mx+t*t*b.x,y=(1-t)**2*a.y+2*(1-t)*t*my+t*t*b.y,vx=2*(1-t)*(mx-a.x)+2*t*(b.x-mx),vy=2*(1-t)*(my-a.y)+2*t*(b.y-my),angle=Math.atan2(vy,vx)*180/Math.PI;const arrow=svg('path',{d:'M-5 -4 L5 0 L-5 4 Z',fill:color,transform:'translate('+x+' '+y+') rotate('+angle+')'});const group=svg('g',{'data-measured-direction':row.id,'aria-label':row.from+' to '+row.to+' '+p.mw+' MW'});group.append(path,arrow);const label=svg('text',{x,y:y-9,'text-anchor':'middle','font-size':10,fill:color,stroke:'#102131','stroke-width':2,'paint-order':'stroke', 'pointer-events':'none'});label.textContent=presentation.label;group.append(label);if(presentation.animate){const motion=svg('path',{d:'M'+a.x+' '+a.y+' Q'+mx+' '+my+' '+b.x+' '+b.y,fill:'none',stroke:'#e5ffff','stroke-width':1.5,'stroke-dasharray':'3 16','pointer-events':'none',class:'atlas-flow-motion'});group.insertBefore(motion,arrow);}path.addEventListener('click',e=>{e.stopPropagation();inspect(row);});items.push(group);n++;}
 overlay.replaceChildren(...items);host.dataset.measuredFlowArrows=String(n);window.dispatchEvent(new Event('atlas:overlay-labels'));}
 function schedule(){if(!drawFrame)drawFrame=requestAnimationFrame(draw);}
 function update(){renderList();schedule();window.dispatchEvent(new Event('atlas:measured-flow-state'));}
 async function load(){if(loading||!toggle.checked){update();return;}loading=true;update();try{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);let res;try{res=await fetch('data/entsoe-open.json',{cache:'no-cache',signal:controller.signal});}catch(e){clearTimeout(timer);throw e;}clearTimeout(timer);if(!res.ok)throw Error('fetch');const doc=await res.json(),next=normalize(doc),history=historicalCoverage(doc);if(!history.length)throw Error('No physical directions');if(snapshot&&Date.parse(next.generated)<Date.parse(snapshot.generated))throw Error('Older snapshot');snapshot=next;historyRows=history;failed=false;const time=$('atlasFlowTime'),old=time.value;time.replaceChildren(Object.assign(el('option','Latest reported per direction'),{value:'latest'}));for(const t of [...snapshot.times].reverse())time.append(Object.assign(el('option',fmt(t)),{value:String(t)}));if([...time.options].some(o=>o.value===old))time.value=old;}catch(e){failed=true;}finally{loading=false;renderHistory();update();}}
 function attach(m,on){if(map!==m){map?.off('move',schedule);map?.off('resize',schedule);map=m;map?.on('move',schedule);map?.on('resize',schedule);}active=on;update();}
 toggle.addEventListener('change',()=>{if(toggle.checked){if(!snapshot)load();}update();});$('atlasFlowTime').addEventListener('change',update);$('atlasFlowRefresh').addEventListener('click',load);$('atlasFlowHistoryDirection').addEventListener('change',drawHistory);window.addEventListener('energy:refresh-tick',()=>{if(!document.hidden&&toggle.checked&&((!host.hidden&&host.getClientRects().length)||window.NordlWorldFallback?.active()))load();});window.NordlMeasuredFlows={attach,load,readingState:()=>({rows:chosen(),failed,loading,available:!!snapshot,latest:$('atlasFlowTime').value==='latest'})};}
 return {normalize,select,historicalCoverage,coords,flowPresentation,mount};
});
