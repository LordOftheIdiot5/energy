(()=>{'use strict';const promises=new Map();
function json(path){const key=new URL(path,location.href).href;if(!promises.has(key))promises.set(key,fetch(key,{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status+' '+path);return r.json();}).catch(e=>{promises.delete(key);throw e;}));return promises.get(key);}
function response(path){return json(path).then(data=>({ok:true,json:()=>Promise.resolve(data)}));}
// The old overview (header, readings and atlas) is only a fallback for when overview-v2.js cannot load.
// Until that is known the body carries ov2-wait, which keeps it hidden and stops it from fetching anything.
let settled=false;
function fallback(){if(settled||document.body.classList.contains('ov2-ready'))return;settled=true;document.body.classList.remove('ov2-wait');window.dispatchEvent(new Event('energy:overview-fallback'));}
if(document.getElementById('ov2')){
 document.body.classList.add('ov2-wait');
 window.addEventListener('error',e=>{if(e.target?.tagName==='SCRIPT'&&/\/overview-v2\.js/.test(e.target.src))fallback();},true);
 window.addEventListener('energy:overview-v2-failed',fallback);
 setTimeout(fallback,20000);
}
function when(ids,callback){let started=false;const run=()=>{if(started)return;if(ids.some(id=>{const p=document.getElementById(id);return p&&!p.hidden&&p.getClientRects().length;})){started=true;callback();}};for(const type of ['hashchange','energy:overview-fallback'])window.addEventListener(type,()=>requestAnimationFrame(run));requestAnimationFrame(run);}
function day(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Oslo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function comparable(z){return !z.stale&&z.zone!=='GB'&&z.marketType!=='market_index'&&(z.today?z.today.date===day()&&z.today.complete===true&&z.today.eur?.length>0&&z.today.eur.every(Number.isFinite):z.date===day()&&z.complete===true&&z.cents?.length>0&&z.cents.every(Number.isFinite));}
window.NordlData={json,fetch:response,when,day,comparable};
})();