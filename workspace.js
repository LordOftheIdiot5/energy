/* Workspace presentation; all published values still come from energy.json. */
(() => {
  'use strict';
  if(window.NordlPages?.again('workspace.js'))return;
  const get=id=>document.getElementById(id);
  const theme=get('enTheme');
  function setTheme(t){document.body.dataset.theme=t;if(theme){theme.textContent=t==='light'?'☀':'☾';theme.setAttribute('aria-pressed',String(t==='light'));}try{localStorage.setItem('energy-theme',t);}catch{}}
  try{const t=localStorage.getItem('nl-theme')||localStorage.getItem('energy-theme');setTheme(t==='light'?'light':'dark');}catch{setTheme('dark');}
  theme?.addEventListener('click',()=>{const t=document.body.dataset.theme==='light'?'dark':'light';setTheme(t);document.documentElement.dataset.theme=t;try{localStorage.setItem('nl-theme',t);}catch{}});
  const nav=get('enNav'), menu=get('enMenu');
  function closeMenu(){nav?.classList.remove('open');menu?.setAttribute('aria-expanded','false');}
  get('enCloseMenu')?.addEventListener('click',()=>{closeMenu();menu?.focus();});
  menu?.addEventListener('click',()=>{const open=nav.classList.toggle('open');menu.setAttribute('aria-expanded',String(open));if(open)nav.querySelector('a')?.focus();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&nav?.classList.contains('open')){closeMenu();menu?.focus();}});
  document.addEventListener('pointerdown',e=>{if(nav?.classList.contains('open')&&!nav.contains(e.target)&&!menu?.contains(e.target))closeMenu();});
  const links=[...document.querySelectorAll('.en-link[href^="#"]')];
  function active(id){links.forEach(a=>{const on=a.getAttribute('href')==='#'+(id==='day'?'prices':id);a.classList.toggle('active',on);if(on)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current');});}
  links.forEach(a=>a.addEventListener('click',()=>{active(a.hash.slice(1));closeMenu();}));
  window.addEventListener('hashchange',()=>active(location.hash.slice(1)||'overview'));
  active(location.hash.slice(1)||'overview');
  get('enSearch')?.addEventListener('submit',e=>{e.preventDefault();const q=get('enQuery').value.trim().toLowerCase();if(!q)return;if(['solar','wind','solar power','wind power','solar & wind','renewables'].includes(q)){location.href='solar-wind.html';return;}const aliases={electricity:'prices',power:'prices',spot:'prices',price:'prices',map:'energyMap',atlas:'energyMap',infrastructure:'energyMap',substation:'grid',transmission:'grid',snow:'weather',rain:'weather',reservoir:'hydro',storage:'hydro',hydrology:'hydroLab',powerplant:'plants','power plant':'plants',company:'plants',ownership:'plants',api:'datasets',csv:'datasets',download:'datasets',history:'history',compare:'chartLab',chart:'chartLab',charts:'chartLab',solar:'calculators',ev:'calculators',oil:'fuels',freight:'fuels'};const hit=links.find(a=>!a.hidden&&a.textContent.toLowerCase().includes(q))||links.find(a=>a.hash==='#'+aliases[q]);get('enSearchStatus').textContent=hit?'Opening '+hit.textContent:'No energy section matched '+q;if(hit){location.hash=hit.hash;active(hit.hash.slice(1));closeMenu();}else get('enQuery').focus();});
  function filterZones(){const q=(get('enZoneSearch')?.value||'').trim().toLowerCase();const rows=[...document.querySelectorAll('#zones .zone')];let n=0;rows.forEach(r=>{r.hidden=!!q&&!r.textContent.toLowerCase().includes(q);if(!r.hidden)n++;});if(get('enZoneCount'))get('enZoneCount').textContent=n+' of '+rows.length+' zones';}
  get('enZoneSearch')?.addEventListener('input',filterZones);
  function element(tag,value){const e=document.createElement(tag);e.textContent=String(value);return e;}
  // Kit v2 card contract: freshness chip + Data button (source, terms, register permissions, archive, lineage).
  function kpi(label,value,note,spec){const e=document.createElement('article');e.className='en-kpi';e.append(element('small',label),element('b',value),element('span',note));
    if(spec&&window.NordlCards){const f=document.createElement('div');f.className='en-kpi-foot';f.append(spec.observedAt?NordlCards.freshChip(spec):element('span',''),NordlCards.dataButton(spec,{sourcesUrl:'kit/sources.json'}));e.append(f);}return e;}
  const PIPE='Nordl Energy collector every 30 minutes, energy.json snapshot';
  function priceSpec(label,value,code,date,src){const id=code.startsWith('NO')?'EN-DA-NO-HKS':code.startsWith('SE')?'EN-DA-SE-EPJ':'EN-DA-ENERGYCHARTS';
    const name=id==='EN-DA-NO-HKS'?'hvakosterstrommen.no':id==='EN-DA-SE-EPJ'?'elprisetjustnu.se':'Energy-Charts.info (Bundesnetzagentur | SMARD.de, CC BY 4.0)';
    return {label,value,unit:'EUR cents/kWh',digits:1,observedAt:src&&src.retrievedAt,collectedAt:src&&src.retrievedAt,fresh:{freshHours:2,oldHours:26},
      data:{sourceId:id,source:name,sourceUrl:src&&src.sourceUrl,object:{type:'bidding zone',name:code},note:'Average of the day-ahead prices for delivery on '+date+'; before grid fees and taxes.',
        lineage:['Day-ahead auction results',name+' API',PIPE,'Daily average computed in this page','This card']}};}
  const embeddedHydro=[...document.querySelectorAll('#enKpis [data-q03-retained]')].map(n=>n.cloneNode(true));
  function render(d){if(!get('enKpis'))return;const rows=[];
    for(const z of d.zones||[]){const v=z.today?.eur;if(window.NordlData.comparable(z)&&Array.isArray(v)&&v.length&&v.every(Number.isFinite))rows.push({code:z.zone,date:z.today.date,value:v.reduce((a,b)=>a+b,0)/v.length*100,src:z.today});}
    for(const z of d.europe||[]){const v=z.cents;if(window.NordlData.comparable(z)&&Array.isArray(v)&&v.length&&v.every(Number.isFinite)&&!rows.some(r=>r.code===z.zone))rows.push({code:z.zone,date:z.date,value:v.reduce((a,b)=>a+b,0)/v.length,src:z});}
    rows.sort((a,b)=>a.value-b.value);
    const low=rows[0], high=rows.at(-1), fmt=v=>v.toFixed(1)+' ¢';
    const reservoir=Object.entries(d.reservoirs?.zones||{}).filter(([,v])=>Number.isFinite(v.vsNormal)).sort((a,b)=>a[1].vsNormal-b[1].vsNormal)[0];
    const no3=(d.zones||[]).find(z=>z.zone==='NO3');
    const no3Day=no3?.today;
    const no3Complete=no3Day?.complete===true&&/^\d{4}-\d{2}-\d{2}$/.test(no3Day.date||'')&&Array.isArray(no3Day.eur)&&no3Day.eur.length>0&&no3Day.eur.every(Number.isFinite);
    const no3Avg=no3Complete?no3Day.eur.reduce((a,b)=>a+b,0)/no3Day.eur.length*100:null;
    const no3Note=no3Complete?no3Day.date+' delivery · '+(window.NordlData.comparable(no3)?'current':'last known / unverified')+' · EUR cents/kWh · '+(no3.displaySource||'Nordic provider'):'No complete NO3 delivery series · see Power prices';
    const nveWeek=d.reservoirs?.year&&d.reservoirs?.week?'NVE '+d.reservoirs.year+' W'+d.reservoirs.week:'NVE report date unavailable';
    const weekEnd=(y,w)=>{const j=new Date(Date.UTC(y,0,4)),k=(j.getUTCDay()+6)%7;j.setUTCDate(j.getUTCDate()-k+(w-1)*7+6);j.setUTCHours(12);return j.toISOString();};
    const resSpec=reservoir&&d.reservoirs?.year&&d.reservoirs?.week?{label:reservoir[0]+' hydro vs seasonal median',value:reservoir[1].vsNormal*100,unit:'pp',digits:1,observedAt:weekEnd(d.reservoirs.year,d.reservoirs.week),collectedAt:d.generated,fresh:{freshHours:24*8,oldHours:24*15},
      data:{sourceId:'EN-NVE-RESERVOIR',source:'NVE reservoir statistics (magasinstatistikk)',sourceUrl:'https://www.nve.no/energi/analyser-og-statistikk/magasinstatistikk/',termsUrl:'https://data.norge.no/nlod/',object:{type:'bidding zone',name:reservoir[0]},
        note:'Fill minus the median for the same week over past years, in percentage points; the area furthest below normal.',lineage:['Producers report reservoir levels weekly to NVE','NVE weekly statistic with historical median',PIPE,'This card']}}:null;
    get('enKpis').replaceChildren(
      kpi('NO3 day-ahead average',no3Avg===null?'—':fmt(no3Avg),no3Note,no3Avg===null?null:priceSpec('NO3 day-ahead average',no3Avg,'NO3',no3Day.date,no3Day)),
      kpi('Lowest average',low?fmt(low.value):'—',low?low.code+' · '+low.date+' · EUR cents/kWh':'No current comparable series',low?priceSpec('Lowest average ('+low.code+')',low.value,low.code,low.date,low.src):null),
      kpi('Highest average',high?fmt(high.value):'—',high?high.code+' · '+high.date+' · EUR cents/kWh':'No current comparable series',high?priceSpec('Highest average ('+high.code+')',high.value,high.code,high.date,high.src):null),
      kpi('Hydro vs seasonal median',reservoir?(reservoir[1].vsNormal*100).toFixed(1)+' pp':'—',reservoir?reservoir[0]+' · '+nveWeek+(d.reservoirs?.stale?' · retained':''):'No reported comparison · '+nveWeek,resSpec)
    );
    const stamp=Date.parse(d.generated), hours=(Date.now()-stamp)/36e5;
    const status=!Number.isFinite(stamp)||hours<-.1?'Unknown snapshot time':hours>3?'Stale snapshot':'Published snapshot';
    get('enTape').textContent=status+' · '+(Number.isFinite(stamp)?new Date(stamp).toISOString().slice(0,16).replace('T',' ')+' UTC':'timestamp unavailable')+(rows.length?' · '+rows.length+' usable price zones':'');
    const counts=[['Power price zones',rows.length],['Hydro areas',Object.keys(d.reservoirs?.zones||{}).length],['Weather areas',Object.keys(d.weather||{}).length],['Grid flow links',(d.grid?.flows||[]).length],['Commodity series',(d.commodities||[]).length],['Gas storage countries',(d.gasStorage?.countries||[]).length],['Company margin models',(d.market?.margins||[]).length],['Project news',(d.news||[]).length]];
    const cards=counts.map(([name,n])=>{const e=document.createElement('article');e.append(element('b',name),element('span',n?n+' entries in snapshot':'Not available in snapshot'));return e;});
    get('enHealth').replaceChildren(...cards,element('p','Collection time is not the observation time. Storage is weekly; forecasts have validity dates; market indicators may be delayed.'));filterZones();
  }
  window.addEventListener('energy:snapshot',e=>render(e.detail));
  window.addEventListener('energy:unavailable',()=>{if(get('enKpis'))get('enKpis').replaceChildren(kpi('Data unavailable','—','No current values loaded; dated hydro reference below'),...embeddedHydro.map(n=>{const c=n.cloneNode(true);const note=c.querySelector('span');if(note)note.textContent+=' · refresh unavailable';return c}));if(get('enHealth'))get('enHealth').textContent='No snapshot available.';if(get('enTape'))get('enTape').textContent='Data unavailable';});
  // Existing inline fetch may complete before this deferred script in a cached load.
  if(typeof DATA!=='undefined'&&DATA)render(DATA);else if(get('stamp')?.classList.contains('stale')&&get('stamp').textContent==='could not load data')window.dispatchEvent(new Event('energy:unavailable'));
})();