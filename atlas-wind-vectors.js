/* Source-backed model wind points; no interpolation or particle field. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else{root.NordlWindVectors=api;api.mount();}})(typeof window==='object'?window:globalThis,function(){
'use strict';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const zones=new Set(['NO1','NO2','NO3','NO4','NO5','SE1','SE2','SE3','SE4']);
function normalize(doc){
 if(doc?.publication?.sources?.weather!=='MET Norway / CC BY 4.0'||!doc.weather||typeof doc.weather!=='object')return [];
 return Object.entries(doc.weather).flatMap(([zone,r])=>{
  if(!zones.has(zone)||!r||r.windVectorSource!=='MET Norway Locationforecast 2.0'||r.windVectorLicense!=='https://creativecommons.org/licenses/by/4.0/'||!Array.isArray(r.windPoint)||r.windPoint.length!==2||!r.windPoint.every(finite)||Math.abs(r.windPoint[0])>180||Math.abs(r.windPoint[1])>90||!finite(r.windNow)||r.windNow<0||r.windNow>150||!finite(r.windFromDegrees)||r.windFromDegrees<0||r.windFromDegrees>=360||![r.windValidAt,r.sourceUpdatedAt,r.retrievedAt].every(t=>typeof t==='string'&&Number.isFinite(Date.parse(t))))return [];
  return [{zone,place:typeof r.place==='string'?r.place:zone,point:r.windPoint,speed:r.windNow,from:r.windFromDegrees,to:(r.windFromDegrees+180)%360,valid:r.windValidAt,updated:r.sourceUpdatedAt,retrieved:r.retrievedAt,stale:r.stale===true}];
 });
}
let map=null,active=false,markers=[],rows=[],generated=-Infinity,pending=false,failed=false,started=false;
const $=id=>document.getElementById(id);
function paint(){
 for(const m of markers)m.remove();markers=[];
 const toggle=$('atlasWindVectors'),host=$('atlasMap'),status=$('atlasWindStatus');if(!toggle||!host||!status)return;
 host.dataset.windPoints='0';if(!toggle.checked){status.textContent='Wind point layer off';window.dispatchEvent(new Event('atlas:overlay-labels'));return;}
 if(!active||!map){status.textContent='Local model points available in Norway Overview only.';return;}
 const shown=document.body.dataset.workspace==='overview'&&window.NordlOverviewScope?.key==='country:NOR'?rows.filter(r=>/^NO[1-5]$/.test(r.zone)):rows;for(const r of shown){
  const b=document.createElement('button'),arrow=document.createElement('span'),value=document.createElement('span');b.type='button';b.className='atlas-wind-point';b.dataset.windZone=r.zone;
  const old=failed||r.stale||Math.abs(Date.now()-Date.parse(r.valid))>3*3600000;
  b.dataset.retained=String(old);b.setAttribute('aria-label',r.place+' model forecast '+r.speed+' m/s, from '+r.from+' degrees, valid '+r.valid);
  arrow.className='atlas-wind-arrow';arrow.textContent=r.speed===0?'●':'↑';arrow.style.transform='rotate('+r.to+'deg)';arrow.style.setProperty('--wind-period',Math.max(.7,3-r.speed/15)+'s');
  value.textContent=r.speed.toLocaleString(undefined,{maximumFractionDigits:1})+' m/s';value.dataset.windSpeed='1';b.append(arrow,value);
  b.addEventListener('click',e=>{e.stopPropagation();const panel=document.createElement('div');for(const t of [r.place+' · MET model point forecast',r.speed+' m/s · wind from '+r.from+'°','Valid '+r.valid,'Model updated '+r.updated,'Retrieved '+r.retrieved,old?'Older/retained forecast · not current observation':'Forecast, not measured wind','Arrow shows direction toward which wind blows.']){const p=document.createElement('p');p.textContent=t;panel.append(p);}const link=document.createElement('a');link.href='https://api.met.no/weatherapi/locationforecast/2.0/documentation';link.textContent='MET Norway · CC BY 4.0';panel.append(link);new window.maplibregl.Popup().setLngLat(r.point).setDOMContent(panel).addTo(map);});
  markers.push(new window.maplibregl.Marker({element:b,anchor:'center',rotationAlignment:'viewport'}).setLngLat(r.point).addTo(map));
 }
 host.dataset.windPoints=String(shown.length);window.dispatchEvent(new Event('atlas:overlay-labels'));status.textContent=shown.length+' validated model points · not a continuous wind field'+(failed?' · refresh failed; last validated points retained':'')+(!rows.length?' · direction unavailable in published snapshot':'')+' · MET Norway / CC BY 4.0';
}
async function load(){if(pending||!active||!$('atlasWindVectors').checked)return;pending=true;const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000);try{const res=await fetch('data/energy.json',{cache:'no-cache',signal:ctrl.signal});if(!res.ok)throw Error('HTTP');const doc=await res.json(),t=Date.parse(doc.generated);if(!Number.isFinite(t)||t<generated||doc?.publication?.sources?.weather!=='MET Norway / CC BY 4.0')throw Error('snapshot');rows=normalize(doc);generated=t;failed=false;started=true;}catch{failed=true;}finally{clearTimeout(timer);pending=false;paint();}}
function attach(m,on){map=m;active=on;paint();if(on&&$('atlasWindVectors')?.checked&&!started)load();}
function mount(){const toggle=$('atlasWindVectors');if(!toggle)return;toggle.addEventListener('change',()=>{paint();if(toggle.checked)load();});window.addEventListener('energy:overview-scope',paint);window.addEventListener('energy:refresh-tick',()=>{if(!document.hidden&&$('atlasMap')?.getClientRects().length)load();});}
return {normalize,attach,mount};
});
