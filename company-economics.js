(()=>{"use strict";
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
let reference=null;
let referencePromise=null;
const MODELS={
 refining:{label:"Oil refining · 3:2:1 crack proxy",keys:["eia:RBRTE","eia:GASOLINE","eia:HEATING-OIL"],note:"Two gasoline barrels plus one distillate barrel, less one crude barrel. Benchmark proxy only; excludes refinery yield, energy, freight, quality differentials and operating costs."},
 upstream:{label:"Upstream oil · gross benchmark sensitivity",keys:["eia:RBRTE"],note:"Brent benchmark multiplied by user-entered daily production. This is gross benchmark-linked sales sensitivity, not realised revenue, cash flow or earnings."},
 aluminium:{label:"Aluminium smelting contribution",keys:[],note:"Aluminium benchmark less electricity at the selected MWh/tonne intensity. Requires authorised LME aluminium, power and EUR/USD inputs."},
 power:{label:"Clean gas spark spread",keys:[],note:"Power less gas fuel and carbon at the stated CCGT efficiency. Requires matched power, TTF gas and EUA carbon inputs."},
 fertiliser:{label:"Fertiliser · gas-only contribution proxy",keys:[],note:"Ammonia benchmark less natural-gas feedstock at the user-entered MWh/tonne coefficient. Excludes other feedstocks, conversion costs, contracts and plant-specific efficiency."},
 custom:{label:"Custom physical scenario",keys:[],note:"Choose the inputs and assumptions yourself. Only complete models with source and observation date are calculated."}
};
const COMPANY_MODEL={"Norsk Hydro":"aluminium","Yara":"fertiliser","Equinor":"upstream","Aker BP":"upstream","Vår Energi":"upstream","Refining company":"refining"};
function getSeries(key){return reference?.series?.find(x=>x.key===key);}
function validRows(key){return (getSeries(key)?.history||[]).filter(x=>typeof x.date==="string"&&Number.isFinite(Date.parse(x.date))&&Number.isFinite(x.value)).sort((a,b)=>a.date.localeCompare(b.date));}
function commonDates(keys){if(!keys.length)return [];const maps=keys.map(k=>new Set(validRows(k).map(x=>x.date)));return [...maps[0]].filter(d=>maps.every(m=>m.has(d))).sort();}
function atDate(key,day){return validRows(key).filter(x=>x.date<=day).at(-1)||null;}
function fmt(v,unit){return Number(v).toLocaleString("en-GB",{maximumFractionDigits:2})+" "+unit;}
function setInput(id,value){const e=$(id);if(e)e.value=value==null?"":String(value);}
function modelFields(model){
 const show={refining:["ceCrude","ceGasoline","ceHeating"],upstream:["ceCrude","ceProductionBpd"],aluminium:["ceAluminium","cePower","ceEurUsd","ceIntensity"],power:["cePower","ceTtf","ceEfficiency","ceCarbon"],fertiliser:["ceAmmonia","ceTtf","ceGasPerTonne","ceEurUsd"],custom:["ceAluminium","cePower","ceEurUsd","ceTtf","ceEfficiency","ceCarbon","ceCrude","ceGasoline","ceHeating","ceProductionBpd","ceAmmonia","ceGasPerTonne"]};
 const active=new Set(show[model]||[]);
 document.querySelectorAll("[data-ce-field]").forEach(e=>{e.hidden=!active.has(e.dataset.ceField);});
}
function showResult(title,value,unit,parts,notice,meta){
 const out=$("companyScenarioResults");out.replaceChildren();
 const article=document.createElement("article");article.className="spread company-result";
 const h=document.createElement("div");h.className="sp-name";h.textContent=title;
 const v=document.createElement("div");v.className="sp-val "+(value>=0?"ok":"bad");v.textContent=fmt(value,unit);
 const detail=document.createElement("div");detail.className="sp-parts";
 for(const [label,amount,u] of parts){const row=document.createElement("span");const a=document.createElement("i");a.textContent=label;const b=document.createElement("b");b.textContent=fmt(amount,u);row.append(a,b);detail.append(row);}
 const p=document.createElement("p");p.className="sub";p.textContent=notice;
 const small=document.createElement("small");small.textContent=meta;
 article.append(h,v,detail,p,small);
 const sensitivity=document.createElement("p");sensitivity.className="sub";
 const changes=parts.filter(([label,amount,u])=>u===unit||u===unit.replace(" electric","")).map(([label,amount])=>label+" +10%: "+fmt(amount*.1,unit)+" change");
 if(changes.length){sensitivity.textContent="Component sensitivity (other inputs fixed): "+changes.join(" · ");article.append(sensitivity);}
 out.append(article);
 $("ceStatus").textContent="Calculated with the figures above.";
}
function init(d){
 const host=$("companyEconomicsWorkspace");if(!host)return;
 const powerRows=(d.europe||[]).filter(z=>z.marketType==="day_ahead"&&z.complete===true&&z.unit==="eurocent/kWh"&&window.NordlData?.comparable(z)&&Array.isArray(z.cents)&&z.cents.length&&z.cents.every(Number.isFinite)&&/^\d{4}-\d{2}-\d{2}$/.test(z.date||"")).map(z=>({zone:z.zone,date:z.date,value:10*z.cents.reduce((a,b)=>a+b,0)/z.cents.length,source:z.sourceUrl}));
 host.innerHTML=`<div class="company-model"><h3>Guided physical-margin workspace</h3>
 <p class="sub">Select an industry model. Nordl automatically loads dated, approved inputs where available. Missing benchmarks remain empty; calculations are local to this browser.</p>
 <div class="company-select-grid">
 <label>Company / exposure<select id="ceCompany"><option value="">General industry model</option><option>Norsk Hydro</option><option>Yara</option><option>Equinor</option><option>Aker BP</option><option>Vår Energi</option><option>Refining company</option></select></label>
 <label>Economic model<select id="ceModel"><option value="refining">Oil refining · 3:2:1</option><option value="upstream">Upstream oil sensitivity</option><option value="aluminium">Aluminium smelting</option><option value="power">Gas-fired power generation</option><option value="fertiliser">Fertiliser gas contribution</option></select></label>
 <label>Input mode<select id="ceScenario"><option value="latest">Latest common verified observations</option><option value="historical">Historical reconstruction</option><option value="custom">My own assumptions</option></select></label>
 <label id="cePowerZoneWrap" hidden>Electricity market<select id="cePowerZone"><option value="">Choose market</option>${powerRows.map((z,i)=>`<option value="${i}">${esc(z.zone)} · ${esc(z.date)}</option>`).join("")}</select></label>
 <label id="ceDateWrap" hidden>Historical date<input id="ceDate" type="date"></label>
 </div>
 <div class="company-source-status" id="ceCoverage" role="status">Loading approved market observations…</div>
 <div class="company-input-grid">
 <label data-ce-field="ceAluminium" hidden>Aluminium benchmark (USD/tonne)<input id="ceAluminium" type="number" min="0" step="any" placeholder="Enter authorised benchmark"></label>
 <label data-ce-field="cePower" hidden>Power (EUR/MWh)<input id="cePower" type="number" step="any" placeholder="Enter dated benchmark"></label>
 <label data-ce-field="ceIntensity" hidden>Electricity intensity (MWh/tonne)<input id="ceIntensity" type="number" min="0.01" step="any" value="14.5"></label>
 <label data-ce-field="ceEurUsd" hidden>EUR/USD rate<input id="ceEurUsd" type="number" min="0" step="any" placeholder="Enter dated rate"></label>
 <label data-ce-field="ceTtf" hidden>TTF gas (EUR/MWh thermal)<input id="ceTtf" type="number" min="0" step="any" placeholder="Enter dated benchmark"></label>
 <label data-ce-field="ceEfficiency" hidden>CCGT efficiency (%)<input id="ceEfficiency" type="number" min="30" max="75" step="any" value="50"></label>
 <label data-ce-field="ceCarbon" hidden>Carbon (EUR/tonne CO₂)<input id="ceCarbon" type="number" min="0" step="any" placeholder="Enter dated benchmark"></label>
 <label data-ce-field="ceCrude">Brent crude (USD/barrel)<input id="ceCrude" type="number" min="0" step="any" placeholder="Load approved data"></label>
 <label data-ce-field="ceGasoline">Gasoline (USD/gallon)<input id="ceGasoline" type="number" min="0" step="any" placeholder="Load approved data"></label>
 <label data-ce-field="ceHeating">Heating oil (USD/gallon)<input id="ceHeating" type="number" min="0" step="any" placeholder="Load approved data"></label>
 <label data-ce-field="ceProductionBpd" hidden>Assumed production (barrels/day)<input id="ceProductionBpd" type="number" min="0" step="any" placeholder="Your assumption"></label>
 <label data-ce-field="ceAmmonia" hidden>Ammonia benchmark (USD/tonne)<input id="ceAmmonia" type="number" min="0" step="any" placeholder="Enter authorised benchmark"></label>
 <label data-ce-field="ceGasPerTonne" hidden>Gas input (MWh thermal/tonne ammonia)<input id="ceGasPerTonne" type="number" min="0" step="any" placeholder="Plant-specific assumption"></label>
 <label>Input source / provider<input id="ceSource" type="text" maxlength="160" placeholder="Source attribution"></label>
 <label>Observation date<input id="ceObservedDate" type="date"></label>
 </div>
 <div class="company-form-actions"><button type="button" id="ceLoad">Load market inputs</button><button type="button" id="ceCalculate">Calculate scenario</button><button type="button" id="ceClear" class="secondary">Clear custom assumptions</button><span id="ceStatus" role="status">Select a model.</span></div>
 <div id="companyScenarioResults" aria-live="polite"></div>
 <p class="sub" id="ceModelNote"></p>
 <details class="company-method"><summary>Model assumptions and data coverage</summary><div id="ceMethod"></div></details>
 </div>`;
 const model=$("ceModel"),company=$("ceCompany"),scenario=$("ceScenario"),status=$("ceStatus"),coverage=$("ceCoverage");
 function note(){const m=MODELS[model.value];$("ceModelNote").textContent=m.note;$("ceMethod").textContent=m.note+" Source dates are kept with each loaded input. No model result is an issuer earnings forecast.";}
 function clearOutput(message){$("companyScenarioResults").replaceChildren();status.textContent=message;}
 function loadInputs(){
  // going back or reloading, the browser can empty these menus before the price file arrives: an empty menu gets its first choice
  for(const e of [company,model,scenario,$("cePowerZone")])if(e.selectedIndex<0)e.selectedIndex=0;
  modelFields(model.value);note();
  $("cePowerZoneWrap").hidden=!["aluminium","power"].includes(model.value)||scenario.value==="custom";
  $("ceDateWrap").hidden=scenario.value!=="historical";
  if(scenario.value==="custom"){coverage.textContent="Custom mode: no market values are filled automatically. Enter source, observation date and assumptions.";clearOutput("Custom assumptions selected.");return;}
  const keys=MODELS[model.value].keys;
  if(!keys.length){let notes=[];if(["aluminium","power"].includes(model.value)){setInput("cePower","");const selected=$("cePowerZone").value;const row=selected===""?null:powerRows[Number(selected)];if(row&&(scenario.value==="latest"||row.date===$("ceDate").value)){setInput("cePower",row.value);notes.push("Power "+row.value.toFixed(2)+" EUR/MWh · "+row.zone+" · "+row.date+" · "+row.source);}}if(["aluminium","fertiliser"].includes(model.value)){const requested=scenario.value==="historical"?$("ceDate").value:"9999-12-31";const fx=reference?.eurUsd?.history?.filter(r=>r.date<=requested).at(-1);if(fx){setInput("ceEurUsd",fx.value);coverage.textContent=(notes.length?notes.join(" · ")+"; ":"")+"EUR/USD "+fx.value+" · ECB via Nordl · "+fx.date+". Enter remaining authorised inputs and their source/date.";clearOutput("Currency input loaded; remaining inputs required.");return;}}coverage.textContent=notes.length?notes.join(" · ")+". Enter remaining dated inputs.":"No approved automatic feed for all inputs in this model. Enter only dated values from sources you are authorised to use.";clearOutput("Some model inputs require your own dated source values.");return;}
  if(!reference){coverage.textContent="Approved EIA history is unavailable. You can still enter authorised custom inputs.";clearOutput("Market reference data unavailable.");return;}
  const dates=commonDates(keys);if(!dates.length){coverage.textContent="No common observation dates across the selected benchmarks.";clearOutput("No matched market observations.");return;}
  const requested=scenario.value==="historical"?$("ceDate").value:dates.at(-1);
  if(scenario.value==="historical"&&!requested){coverage.textContent="Choose a historical date first.";clearOutput("Historical date required.");return;}
  const day=dates.filter(x=>x<=requested).at(-1);
  if(!day){coverage.textContent="No matched market observations on or before the selected date.";clearOutput("No matched historical observations.");return;}
  const vals=keys.map(k=>({key:k,row:atDate(k,day)}));
  if(vals.some(x=>!x.row)){coverage.textContent="One or more benchmark inputs are missing for the selected date.";clearOutput("Incomplete market input set.");return;}
  const map=Object.fromEntries(vals.map(x=>[x.key,x.row.value]));
  if(model.value==="refining"){setInput("ceCrude",map["eia:RBRTE"]);setInput("ceGasoline",map["eia:GASOLINE"]);setInput("ceHeating",map["eia:HEATING-OIL"]);}
  if(model.value==="upstream")setInput("ceCrude",map["eia:RBRTE"]);
  setInput("ceSource","U.S. EIA spot observations via Nordl Market Data");
  setInput("ceObservedDate",day);

  coverage.textContent=vals.length+" approved benchmark input(s) loaded · common observation date "+day+". These are spot observations, not futures or live trading quotes.";
  clearOutput("Inputs loaded. Review assumptions and calculate.");
 }
 function calculate(){
  const modelKey=model.value,src=$("ceSource").value.trim(),day=$("ceObservedDate").value;
  const n=id=>{const v=$(id).value.trim();return v===""?null:Number(v);};
  const need=(ids)=>ids.every(id=>n(id)!==null&&Number.isFinite(n(id))&&(id==="cePower"||n(id)>=0));
  if(!src||!day||day>new Date().toISOString().slice(0,10)){clearOutput("Add source attribution and an observation date before calculating.");return;}
  const meta=src+" · "+day+" · browser-local scenario";
  if(modelKey==="refining"){
   if(!need(["ceCrude","ceGasoline","ceHeating"])){clearOutput("Load all three dated EIA inputs or enter a complete custom set.");return;}
   const crude=n("ceCrude"),gas=n("ceGasoline")*42,dist=n("ceHeating")*42,products=(2*gas+dist)/3,value=products-crude;
   showResult("Indicative 3:2:1 refining crack proxy",value,"USD/barrel",[["Two gasoline barrels",2*gas/3,"USD/barrel"],["One distillate barrel",dist/3,"USD/barrel"],["Crude benchmark",-crude,"USD/barrel"]],MODELS.refining.note,meta);
  }else if(modelKey==="upstream"){
   if(!need(["ceCrude","ceProductionBpd"])){clearOutput("Enter Brent and an assumed production volume.");return;}
   const gross=n("ceCrude")*n("ceProductionBpd");
   showResult("Gross benchmark-linked sales sensitivity",gross,"USD/day",[["Brent benchmark",n("ceCrude"),"USD/barrel"],["Assumed production",n("ceProductionBpd"),"barrels/day"]],MODELS.upstream.note,meta);
  }else if(modelKey==="aluminium"){
   if(!need(["ceAluminium","cePower","ceEurUsd","ceIntensity"])||n("ceIntensity")<=0||n("ceEurUsd")<=0){clearOutput("Enter aluminium, power and EUR/USD inputs.");return;}
   const cost=n("cePower")*n("ceEurUsd")*n("ceIntensity"),value=n("ceAluminium")-cost;
   showResult("Indicative aluminium smelter contribution",value,"USD/tonne",[["Aluminium benchmark",n("ceAluminium"),"USD/tonne"],["Electricity at "+n("ceIntensity")+" MWh/tonne",-cost,"USD/tonne"]],MODELS.aluminium.note,meta);
  }else if(modelKey==="power"){
   if(!need(["cePower","ceTtf","ceEfficiency","ceCarbon"])||n("ceEfficiency")<30||n("ceEfficiency")>75){clearOutput("Enter power, TTF gas, carbon and a CCGT efficiency between 30% and 75%.");return;}
   const eff=n("ceEfficiency")/100,fuel=n("ceTtf")/eff,carbon=n("ceCarbon")*.202/eff,value=n("cePower")-fuel-carbon;
   showResult("Clean gas spark spread",value,"EUR/MWh electric",[["Power",n("cePower"),"EUR/MWh"],["Gas fuel",-fuel,"EUR/MWh"],["Carbon",-carbon,"EUR/MWh"]],MODELS.power.note+" Carbon factor: 0.202 tCO₂/MWh thermal (illustrative natural gas LHV).",meta);
  }else if(modelKey==="fertiliser"){
   if(!need(["ceAmmonia","ceTtf","ceGasPerTonne","ceEurUsd"])||n("ceEurUsd")<=0||n("ceGasPerTonne")<=0){clearOutput("Enter ammonia price, gas price, gas input coefficient and EUR/USD.");return;}
   const gas=n("ceTtf")*n("ceGasPerTonne")*n("ceEurUsd"),value=n("ceAmmonia")-gas;
   showResult("Ammonia less natural-gas feedstock proxy",value,"USD/tonne",[["Ammonia benchmark",n("ceAmmonia"),"USD/tonne"],["Gas feedstock",-gas,"USD/tonne"]],MODELS.fertiliser.note,meta);
  }else{clearOutput("Choose a specific physical model before calculating.");}
 }
 company.addEventListener("change",()=>{const mapped=COMPANY_MODEL[company.value];if(mapped){model.value=mapped;setInput("ceSource","");setInput("ceObservedDate","");}loadInputs();});
 model.addEventListener("change",()=>{company.value="";setInput("ceSource","");setInput("ceObservedDate","");loadInputs();});scenario.addEventListener("change",loadInputs);$("ceDate").addEventListener("change",()=>{if(scenario.value==="historical")loadInputs();});
 $("cePowerZone").addEventListener("change",loadInputs);
 $("ceLoad").addEventListener("click",loadInputs);$("ceCalculate").addEventListener("click",calculate);
 $("ceClear").addEventListener("click",()=>{for(const id of ["ceAluminium","cePower","ceEurUsd","ceTtf","ceCarbon","ceCrude","ceGasoline","ceHeating","ceProductionBpd","ceAmmonia","ceGasPerTonne"])setInput(id,"");setInput("ceSource","");setInput("ceObservedDate","");clearOutput("Custom assumptions cleared.");});
 host.querySelectorAll("input").forEach(input=>input.addEventListener("input",()=>{if(input.id!=="ceDate"){if(["ceCrude","ceGasoline","ceHeating","ceAluminium","cePower","ceEurUsd","ceTtf","ceCarbon","ceAmmonia"].includes(input.id)){scenario.value="custom";$("ceDateWrap").hidden=true;setInput("ceSource","");setInput("ceObservedDate","");coverage.textContent="Market input edited. Re-enter source and observation date for the custom scenario.";}clearOutput("Inputs changed. Recalculate to refresh the result.");}}));
 modelFields(model.value);note();
 if(!referencePromise)referencePromise=window.NordlData.fetch("data/economic-reference-v1.json",{part:"ceCoverage",what:"the public prices"}).then(r=>{if(!r.ok)throw Error("Reference data unavailable");return r.json();}).then(data=>{reference=data;loadInputs();}).catch(()=>{reference=null;loadInputs();});else if(reference)loadInputs();
}
window.NordlCompanyEconomics={render:init};
})();