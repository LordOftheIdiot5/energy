(()=>{'use strict';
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
// Every file of the page. One request at a time per file, however many parts want it; a file that does not arrive is asked for
// again a few times with growing waits (a little different for each visitor), not while the tab is hidden, and then no more until
// the visitor presses "Try again" or the connection comes back. Only a passing fault is retried: a refusal such as 404 is not.
const WAITS=[3000,10000,30000,90000],SLOW=12000,LIMIT=60000,TRIES=3,files=new Map(),notes=new WeakMap();
const full=path=>new URL(path,location.href).href;
function tell(f,state){if(f.state===state)return;f.state=state;if(f.told)window.dispatchEvent(new CustomEvent('nordl:load',{detail:{path:f.path,state}}));}
function settle(f){f.told=true;f.ok();}
async function ask(f){
 if(f.busy)return;f.busy=true;f.turn++;
 const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),LIMIT);let wait=WAITS[f.tries],passing=true;
 try{
  const r=await fetch(f.key,{cache:'no-cache',signal:stop.signal});
  if(!r.ok){passing=r.status>=500||[408,425,429].includes(r.status);wait=Math.max(wait||0,Math.min((Number(r.headers.get('Retry-After'))||0)*1000,300000));throw Object.assign(Error('HTTP '+r.status+' '+f.path),{status:r.status});}
  if(!f.kept)clearTimeout(timer);   // a large file may take its time once it is on its way
  f.doc=await r.json();f.state='ok';f.busy=false;settle(f);f.late.splice(0).forEach(fn=>fn(f.doc));
  f.wait.splice(0).forEach(w=>{note(w,'');w.ok(f.doc);});
 }catch(e){
  f.busy=false;if(f.state==='ok')return;
  f.at=Date.now();f.fails++;
  f.wait=f.wait.filter(w=>{if(passing&&--w.left>0&&(w.part||f.tries<WAITS.length))return true;note(w,'');w.no(e);return false;});
  if(!f.kept&&!f.wait.length){files.delete(f.key);return;}   // nobody waits for it any more
  if(!passing||f.tries>=WAITS.length){tell(f,'failed');settle(f);show(f);return;}
  f.tries++;tell(f,'retrying');settle(f);show(f);
  const turn=f.turn;
  setTimeout(()=>{const go=()=>{if(f.turn!==turn)return;if(document.hidden)document.addEventListener('visibilitychange',go,{once:true});else ask(f);};go();},wait*(.8+Math.random()*.4));
 }finally{clearTimeout(timer);}
}
function want(path){
 const key=full(path);let f=files.get(key);if(f)return f;
 f={key,path,state:'loading',doc:null,tries:0,fails:0,turn:0,at:0,late:[],wait:[],told:false,kept:false,busy:false};f.first=new Promise(ok=>{f.ok=ok;});files.set(key,f);
 setTimeout(()=>{if(f.state!=='loading')return;f.state='retrying';settle(f);show(f);},SLOW);
 return f;
}
// The file, or null when the first try failed or takes long; late(file) is then called if it still arrives.
function load(path,late){
 const f=want(path);if(!f.kept){f.kept=true;f.path=path;}
 if(f.state==='loading')ask(f);
 return f.first.then(()=>{if(f.state!=='ok'&&late)f.late.push(late);return f.doc;});
}
// The file, or an error after a few tries (about 13 seconds), or at once when the server refuses it. Options:
//  tries: 1  give up after the first failure: for a part that has a second source
//  part, what  the id of the place on the page that waits, and what is in the file: that place says so itself after the second
//             failure, keeps waiting and offers "Try again" at the end; only a refusal is an error then.
function json(path,{part,what,tries}={}){
 const f=want(path);if(f.state==='ok')return Promise.resolve(f.doc);
 return new Promise((ok,no)=>{
  const w={ok,no,left:part?Infinity:tries||TRIES,part,what};f.wait.push(w);if(part)note(w,'');
  if(f.state==='failed'){if(part){f.tries=0;f.fails=0;tell(f,'retrying');}ask(f);}   // given up before: one more try, the whole series only for a part that waits
  else if(!f.at||Date.now()-f.at>2000)ask(f);   // newly wanted: do not make it wait for the next turn
 });
}
function response(path,options){return json(path,options).then(data=>({ok:true,status:200,json:()=>Promise.resolve(data)}));}
function lost(path){const f=files.get(full(path));return !!f&&(f.state==='retrying'||f.state==='failed');}
// Also for a file whose next try is still to come: the visitor need not wait for it. One that is on its way is not asked for twice.
function again(){files.forEach(f=>{if(f.state!=='failed'&&f.state!=='retrying')return;f.tries=0;f.fails=0;tell(f,'retrying');show(f);ask(f);});}
window.addEventListener('online',again);
document.addEventListener('click',e=>{if(e.target.closest?.('[data-load-again]'))again();});
function words(what,over){return '<div class="ov2-loadnote" role="status" tabindex="-1"><span>Could not be loaded: '+what+'. '+(over?'The figures exist, but did not reach this page.':'The page is trying again by itself.')+'</span>'+(over?'<button type="button" class="ov2-chip" data-load-again>Try again</button>':'')+'</div>';}
// What a section says about its files that have not arrived. rows: [path, what is in it]. Empty when all are there.
function lostNote(rows){
 const gone=rows.filter(([p])=>lost(p));if(!gone.length)return '';
 return words(gone.map(r=>r[1]).join('; '),gone.some(([p])=>files.get(full(p)).state==='failed'));
}
// The same words in front of a part that waits, in place of its "Loading".
function show(f){for(const w of f.wait)if(w.part&&(f.state==='failed'||f.fails>1||(!f.fails&&f.state==='retrying')))note(w,words(w.what||'this part',f.state==='failed'));}
function note(w,html){
 const el=w.part&&document.getElementById(w.part);if(!el)return;
 const here=notes.get(el)||new Map(),old=here.get(w.what);notes.set(el,here);
 if(!html){if(old){old.remove();here.delete(w.what);}here.set('last '+w.what,w);return;}
 if(here.get('last '+w.what)!==w)return;   // the visitor has asked for something else here since
 let box=old;
 if(!box){box=document.createElement('div');box.className='nd-wait';here.set(w.what,box);(el.closest('table')||el).before(box);
  if(!el.children.length&&/^\s*(Loading|Checking|Awaiting|Open )/.test(el.textContent))el.textContent='';}
 if(box.dataset.says!==html){const had=box.contains(document.activeElement);box.innerHTML=box.dataset.says=html;if(had)box.firstElementChild.focus({preventScroll:true});}
}
window.NordlData={json,fetch:response,when,day,comparable,load,lost,lostNote};
})();