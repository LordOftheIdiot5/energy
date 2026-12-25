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
function when(ids,callback){let started=false;const run=()=>{if(started)return;if(ids.some(id=>{const p=document.getElementById(id);return p&&!p.hidden&&!p.closest('details:not([open])')&&p.getClientRects().length;})){started=true;callback();}};for(const type of ['hashchange','energy:overview-fallback'])window.addEventListener(type,()=>requestAnimationFrame(run));document.addEventListener('toggle',()=>requestAnimationFrame(run),true);requestAnimationFrame(run);}
function day(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Oslo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function comparable(z){return !z.stale&&z.zone!=='GB'&&z.marketType!=='market_index'&&(z.today?z.today.date===day()&&z.today.complete===true&&z.today.eur?.length>0&&z.today.eur.every(Number.isFinite):z.date===day()&&z.complete===true&&z.cents?.length>0&&z.cents.every(Number.isFinite));}
// The live overview's files. One request per file for all its sections; a file that does not arrive is asked for again a few
// times with growing waits (a little different for each visitor), then no more until the visitor presses "Try again" or the
// connection comes back. Only a passing fault is retried by itself: a refusal such as 404 is not.
const WAITS=[3000,10000,30000,90000],SLOW=12000,LIMIT=60000,files=new Map();
function tell(path,f,state){if(f.state===state)return;f.state=state;if(f.told)window.dispatchEvent(new CustomEvent('nordl:load',{detail:{path,state}}));}
function settle(f){f.told=true;f.ok();}
async function ask(path,f){
 const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),LIMIT);let wait=WAITS[f.tries],passing=true;
 try{
  const r=await fetch(path,{cache:'no-cache',signal:stop.signal});
  if(!r.ok){passing=r.status>=500||[408,425,429].includes(r.status);wait=Math.max(wait||0,Math.min((Number(r.headers.get('Retry-After'))||0)*1000,300000));throw Error('HTTP '+r.status);}
  f.doc=await r.json();f.state='ok';settle(f);f.late.splice(0).forEach(fn=>fn(f.doc));
 }catch{
  if(f.state==='ok')return;
  if(!passing||f.tries>=WAITS.length){tell(path,f,'failed');settle(f);return;}
  f.tries++;tell(path,f,'retrying');settle(f);
  setTimeout(()=>{const go=()=>{if(document.hidden)document.addEventListener('visibilitychange',go,{once:true});else ask(path,f);};go();},wait*(.8+Math.random()*.4));
 }finally{clearTimeout(timer);}
}
// The file, or null when the first try failed or takes long; late(file) is then called if it still arrives.
function load(path,late){
 let f=files.get(path);
 if(!f){f={state:'loading',doc:null,tries:0,late:[],told:false};f.first=new Promise(ok=>{f.ok=ok;});files.set(path,f);ask(path,f);
  setTimeout(()=>{if(f.state==='loading'){f.state='retrying';settle(f);}},SLOW);}
 return f.first.then(()=>{if(f.state!=='ok'&&late)f.late.push(late);return f.doc;});
}
function lost(path){const f=files.get(path);return !!f&&(f.state==='retrying'||f.state==='failed');}
function again(){files.forEach((f,path)=>{if(f.state!=='failed')return;f.tries=0;tell(path,f,'retrying');ask(path,f);});}
window.addEventListener('online',again);
document.addEventListener('click',e=>{if(e.target.closest?.('[data-load-again]'))again();});
// What a section says about its files that have not arrived. rows: [path, what is in it]. Empty when all are there.
function lostNote(rows){
 const gone=rows.filter(([p])=>lost(p)),over=gone.some(([p])=>files.get(p).state==='failed');if(!gone.length)return '';
 return '<div class="ov2-loadnote" role="status" tabindex="-1"><span>Could not be loaded: '+gone.map(r=>r[1]).join('; ')+'. '+(over?'The figures exist, but did not reach this page.':'The page is trying again by itself.')+'</span>'+(over?'<button type="button" class="ov2-chip" data-load-again>Try again</button>':'')+'</div>';
}
window.NordlData={json,fetch:response,when,day,comparable,load,lost,lostNote};
})();