import {ingest as ingestInternationalFuel,archiveRaw as archiveInternationalFuel} from './intl-fuel-ingest.mjs';
import {ROUTES as INTL_FUEL_ROUTES,readInternational} from './intl-fuel-read.mjs';
import {ECONOMICS_STATISTICAL_SERIES,ECONOMICS_MARKET_SERIES} from './economics-series.mjs';
import {STATISTICAL_PERMITTED} from './statistical-permitted.mjs';
import {ROUTES as ECONOMICS_ROUTES,readEconomics} from './economics.mjs';
const VERSION = "3.1.0";
const PAGE_SIZE = 10;
const MAX_SERIES = 80;
const MAX_DAYS = 366;
const MAX_RETRIES = 2;
const DRIVSTOFFPRISER_STATIONS_URL = "https://drivstoffpriser.github.io/Drivstoffpriser-App/data/stations.json";
const DRIVSTOFFPRISER_PRICES_URL = "https://drivstoffpriser.github.io/Drivstoffpriser-App/data/prices.json";
const DRIVSTOFFPRISER_MAX_AGE_MS = 48 * 60 * 60 * 1000;
const DRIVSTOFFPRISER_LICENSE = "ODbL-1.0";

// EIA Open Data API v2 (public domain). The eia.gov web pages refuse automated clients since 2026-12-18.
export const EIA_SERIES = {
  "OIL-BRENT":["petroleum/pri/spt","RBRTE","$/BBL"],
  "OIL-WTI":["petroleum/pri/spt","RWTC","$/BBL"],
  "GAS-HENRY-HUB":["natural-gas/pri/fut","RNGWHHD","$/MMBTU"],
  "FUEL-HEATING-OIL":["petroleum/pri/spt","EER_EPD2F_PF4_Y35NY_DPG","$/GAL"],
  "FUEL-GASOLINE":["petroleum/pri/spt","EER_EPMRU_PF4_Y35NY_DPG","$/GAL"],
  "FUEL-JET-USGC":["petroleum/pri/spt","EER_EPJK_PF4_RGC_DPG","$/GAL"]
};

function json(data,status=200) {
  return new Response(
    JSON.stringify(data,null,2),
    {
      status,
      headers:{
        "Content-Type":"application/json",
        "Cache-Control":"no-store"
      }
    }
  );
}

const nowISO = () => new Date().toISOString();

const isoDate = d =>
  d.toISOString().slice(0,10);

const sleep = ms =>
  new Promise(resolve =>
    setTimeout(resolve,ms)
  );

function startDate(days) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate()-days);
  return isoDate(d);
}

function errorText(e) {
  return String(
    e?.message || e
  ).slice(0,500);
}

function database(env) {
  if (
    !env.DB ||
    typeof env.DB.prepare !== "function"
  ) {
    throw Error("D1 binding DB unavailable");
  }

  return env.DB;
}

function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return false;
  }

  const d = new Date(s+"T00:00:00Z");

  return Number.isFinite(d.getTime()) &&
    isoDate(d) === s;
}

function numberValue(value) {
  const s = String(value).trim();

  if (
    !/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/
      .test(s)
  ) {
    return null;
  }

  const n = Number(s.replace(/,/g,""));

  return Number.isFinite(n) ? n : null;
}

// ==================================================
// NETWORK FETCH WITH BOUNDED RETRIES
// ==================================================

async function getText(url) {
  let lastError;

  for (
    let attempt=1;
    attempt<=MAX_RETRIES;
    attempt++
  ) {
    try {
      const r = await fetch(url,{
        signal:AbortSignal.timeout(20000),
        headers:{
          "User-Agent":"Nordl-Market-Data/2.3"
        }
      });

      if (!r.ok) {
        const e = Error(
          "Source HTTP "+r.status
        );

        e.permanent =
          r.status>=400 &&
          r.status<500 &&
          ![408,429].includes(r.status);

        throw e;
      }

      const text = await r.text();

      if (!text.trim()) {
        throw Error("Empty source response");
      }

      return text;

    } catch(e) {
      lastError=e;

      if (
        e.permanent ||
        attempt===MAX_RETRIES
      ) {
        throw e;
      }

      await sleep(2000*attempt);
    }
  }

  throw lastError;
}

// ==================================================
// CSV PARSER
// ==================================================

function parseCSV(raw) {
  raw=raw.replace(/^\uFEFF/,"").trim();

  const separator =
    raw.split(/\r?\n/)[0].includes(";")
      ? ";" : ",";

  const rows=[];
  let row=[];
  let field="";
  let quoted=false;

  for(let i=0;i<raw.length;i++) {
    const c=raw[i];

    if(c==='"') {
      if(quoted && raw[i+1]==='"') {
        field+='"';
        i++;
      } else {
        quoted=!quoted;
      }
    } else if(c===separator && !quoted) {
      row.push(field.trim());
      field="";
    } else if(c==="\n" && !quoted) {
      row.push(field.trim());
      rows.push(row);
      row=[];
      field="";
    } else if(c!=="\r") {
      field+=c;
    }
  }

  if(quoted) {
    throw Error("Invalid CSV quotation");
  }

  if(field.length || row.length) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows;
}

function csvRecords(raw,required) {
  const rows=parseCSV(raw);

  if(rows.length<2) {
    throw Error("No CSV observations");
  }

  const headers=rows[0];

  for(const k of required) {
    if(!headers.includes(k)) {
      throw Error("Missing CSV field: "+k);
    }
  }

  return rows.slice(1)
    .filter(r=>r.some(v=>v!==""))
    .map(r=>{
      if(r.length!==headers.length) {
        throw Error("Invalid CSV row length");
      }

      return Object.fromEntries(
        headers.map((k,i)=>[k,r[i]])
      );
    });
}

function normalizeRows(
  rows,from,positive=false,to=isoDate(new Date())
) {
  const map=new Map();
  const today=isoDate(new Date());

  for(const r of rows) {
    if(!validDate(r.date)) {
      throw Error("Invalid observation date");
    }

    if(
      r.date<from ||
      r.date>today || r.date>to ||
      !Number.isFinite(r.value)
    ) {
      continue;
    }

    if(positive && r.value<=0) {
      continue;
    }

    if(
      map.has(r.date) &&
      map.get(r.date)!==r.value
    ) {
      throw Error("Conflicting observations");
    }

    map.set(r.date,r.value);
  }

  const result=[...map.entries()]
    .sort((a,b)=>a[0].localeCompare(b[0]));

  if(
    result.length<2 ||
    result.length>MAX_DAYS+1
  ) {
    throw Error(
      "Unexpected observation count: "+
      result.length
    );
  }

  return result;
}

// ==================================================
// NORGES BANK
// ==================================================

async function collectNB(series,from,to=isoDate(new Date())) {
  const m=/^FX-([A-Z]{3})-NOK$/
    .exec(series.series_id);

  if(!m) {
    throw Error("Invalid Norges Bank series");
  }

  const c=m[1];

  const url=
    "https://data.norges-bank.no/api/data/EXR/"+
    "B."+c+".NOK.SP"+
    "?format=csv&locale=en&startPeriod="+from+"&endPeriod="+to;

  const records=csvRecords(
    await getText(url),
    [
      "BASE_CUR",
      "QUOTE_CUR",
      "UNIT_MULT",
      "TIME_PERIOD",
      "OBS_VALUE"
    ]
  );

  const rows=[];

  for(const r of records) {
    if(
      r.BASE_CUR!==c ||
      r.QUOTE_CUR!=="NOK"
    ) {
      throw Error("Currency identity mismatch");
    }

    if(!["0","2"].includes(r.UNIT_MULT)) {
      throw Error(
        "Unsupported multiplier: "+r.UNIT_MULT
      );
    }

    const n=numberValue(r.OBS_VALUE);

    if(n===null) continue;

    rows.push({
      date:r.TIME_PERIOD,
      value:n/Math.pow(
        10,Number(r.UNIT_MULT)
      )
    });
  }

  return normalizeRows(rows,from,true,to);
}

// ==================================================
// EUROPEAN CENTRAL BANK
// ==================================================

async function collectECB(series,from,to=isoDate(new Date())) {
  const m=/^FX-EUR-([A-Z]{3})$/
    .exec(series.series_id);

  if(!m) {
    throw Error("Invalid ECB series");
  }

  const c=m[1];

  const url=
    "https://data-api.ecb.europa.eu/service/data/EXR/"+
    "D."+c+".EUR.SP00.A"+
    "?format=csvdata&startPeriod="+from+"&endPeriod="+to;

  const records=csvRecords(
    await getText(url),
    [
      "CURRENCY",
      "CURRENCY_DENOM",
      "UNIT_MULT",
      "TIME_PERIOD",
      "OBS_VALUE"
    ]
  );

  const rows=[];

  for(const r of records) {
    if(
      r.CURRENCY!==c ||
      r.CURRENCY_DENOM!=="EUR" ||
      r.UNIT_MULT!=="0"
    ) {
      throw Error("Unexpected ECB metadata");
    }

    const n=numberValue(r.OBS_VALUE);

    if(n===null) continue;

    rows.push({
      date:r.TIME_PERIOD,
      value:n
    });
  }

  return normalizeRows(rows,from,true,to);
}

// ==================================================
// ENERGINET DAY-AHEAD PRICES (Energi Data Service, CC BY 4.0)
// Daily mean of every reported price in the Danish delivery day.
// Hourly Elspotprices until the 15-minute switch, DayAheadPrices after.
// Incomplete days are skipped, never filled. Negative means are kept.
// ==================================================
export const ENERGINET_SWITCH="2025-10-01";
export const ENERGINET_SERIES={"POWER-DA-DK1":"DK1","POWER-DA-DK2":"DK2"};
// CE19: generation-weighted ("capture") day-ahead prices from settled hourly production (ProductionConsumptionSettlement).
// Self-consumed solar is left out: it is never sold at the day-ahead price.
export const ENERGINET_CAPTURE_SERIES={"POWER-CAPTURE-WIND-DK1":["DK1","wind"],"POWER-CAPTURE-WIND-DK2":["DK2","wind"],
  "POWER-CAPTURE-SOLAR-DK1":["DK1","solar"],"POWER-CAPTURE-SOLAR-DK2":["DK2","solar"]};
export const ENERGINET_GENERATION_DATASET="ProductionConsumptionSettlement";
export const ENERGINET_GENERATION={
  wind:["OffshoreWindLt100MW_MWh","OffshoreWindGe100MW_MWh","OnshoreWindLt50kW_MWh","OnshoreWindGe50kW_MWh"],
  solar:["SolarPowerLt10kW_MWh","SolarPowerGe10Lt40kW_MWh","SolarPowerGe40kW_MWh"]
};
export const ENERGINET_GENERATION_COLUMNS="HourUTC,HourDK,PriceArea,"+[...ENERGINET_GENERATION.wind,...ENERGINET_GENERATION.solar].join(",");

// Group by the Danish delivery date (timeKey); an interval is identified by its UTC time (idKey), because the
// Danish clock repeats an hour when summer time ends.
function energinetDailyMeans(records,timeKey,priceKey,perDay,idKey=timeKey) {
  const days=new Map();
  for(const r of records) {
    const t=r[timeKey], v=r[priceKey], id=r[idKey];
    if([t,id].some(x=>typeof x!=="string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(x))) throw Error("Invalid Energinet time");
    if(v===null || v===undefined) continue;
    if(typeof v!=="number" || !Number.isFinite(v)) throw Error("Invalid Energinet price");
    const d=t.slice(0,10), a=days.get(d)||{sum:0,n:0,seen:new Set()};
    if(a.seen.has(id)) throw Error("Duplicate Energinet interval");
    a.seen.add(id); a.sum+=v; a.n++; days.set(d,a);
  }
  const rows=[];
  for(const [date,a] of days) {
    // DST days have 23 or 25 hours; anything outside that range is a gap.
    if(a.n<perDay*23/24 || a.n>perDay*25/24) continue;
    rows.push({date,value:Math.round(a.sum/a.n*1e4)/1e4});
  }
  return rows;
}

// Hourly prices keyed by UTC hour ("YYYY-MM-DDTHH"). 15-minute prices are averaged over complete hours only.
function energinetHourlyPrices(records,utcKey,priceKey,perHour) {
  const hours=new Map();
  for(const r of records) {
    const id=r[utcKey], v=r[priceKey];
    if(typeof id!=="string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(id)) throw Error("Invalid Energinet time");
    if(v===null || v===undefined) continue;
    if(typeof v!=="number" || !Number.isFinite(v)) throw Error("Invalid Energinet price");
    const h=id.slice(0,13), a=hours.get(h)||{sum:0,seen:new Set()};
    if(a.seen.has(id)) throw Error("Duplicate Energinet interval");
    a.seen.add(id); a.sum+=v; hours.set(h,a);
  }
  const out=new Map();
  for(const [h,a] of hours) if(a.seen.size===perHour) out.set(h,a.sum/perHour);
  return out;
}

// Hours in a Danish delivery day: 23 on the last Sunday of March, 25 on the last Sunday of October (EU summer time).
function dkDayHours(date) {
  const d=new Date(date+"T00:00:00Z"), m=d.getUTCMonth();
  const lastSunday=d.getUTCDay()===0 && d.getUTCDate()+7>new Date(Date.UTC(d.getUTCFullYear(),m+1,0)).getUTCDate();
  return lastSunday && m===2 ? 23 : lastSunday && m===9 ? 25 : 24;
}

// Generation-weighted day-ahead price per Danish delivery day: sum(price x MWh) / sum(MWh).
// A day counts only when every one of its hours (23, 24 or 25) has a price and a settled volume, and the volume is
// positive. Days with a gap or a negative settled volume are skipped, never filled.
function energinetCaptureDaily(records,prices,columns) {
  const days=new Map();
  for(const r of records) {
    const t=r.HourDK, id=r.HourUTC;
    if([t,id].some(x=>typeof x!=="string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(x))) throw Error("Invalid Energinet time");
    const vals=columns.map(c=>r[c]).filter(v=>v!==null && v!==undefined);
    if(vals.some(v=>typeof v!=="number" || !Number.isFinite(v))) throw Error("Invalid Energinet volume");
    const d=t.slice(0,10), h=id.slice(0,13), a=days.get(d)||{pq:0,q:0,seen:new Set(),gap:false};
    if(a.seen.has(h)) throw Error("Duplicate Energinet interval");
    a.seen.add(h);
    const p=prices.get(h);
    if(!vals.length || p===undefined || vals.some(v=>v<0)) a.gap=true;
    else { const q=vals.reduce((x,v)=>x+v,0); a.pq+=p*q; a.q+=q; }
    days.set(d,a);
  }
  const rows=[];
  for(const [date,a] of days) {
    if(a.gap || a.seen.size!==dkDayHours(date) || !(a.q>0)) continue;
    rows.push({date,value:Math.round(a.pq/a.q*1e4)/1e4});
  }
  return rows;
}

async function collectEnerginet(series,from,to=isoDate(new Date()),env={}) {
  const capture=ENERGINET_CAPTURE_SERIES[series.series_id];
  const area=capture?capture[0]:ENERGINET_SERIES[series.series_id];
  if(!area) throw Error("Invalid Energinet series");
  const filter=encodeURIComponent(JSON.stringify({PriceArea:[area]}));
  const shift=(d,n)=>isoDate(new Date(Date.parse(d)+n*86400000));
  // One extra day each side: the API's day boundary need not be the Danish delivery day; normalizeRows trims to [from,to].
  const read=async(dataset,columns,start,end)=>{
    const url="https://api.energidataservice.dk/dataset/"+dataset+"?start="+shift(start,-1)+"&end="+shift(end,2)+
      "&filter="+filter+"&columns="+columns+"&limit=0";
    const pushed=env.ENERGINET_PUSHED;
    // A push carries each dataset once per area: series of the same area share it.
    const sameArea=Object.entries({...ENERGINET_SERIES,...Object.fromEntries(Object.entries(ENERGINET_CAPTURE_SERIES).map(([k,v])=>[k,v[0]]))})
      .filter(([,a])=>a===area).map(([k])=>k);
    const body=pushed ? (pushed[series.series_id]?.[dataset] ?? sameArea.map(k=>pushed[k]?.[dataset]).find(Boolean)) : JSON.parse(await getText(url));
    if(pushed && !body) throw Error("Dataset not in Energinet push: "+dataset);
    if(!Array.isArray(body.records)) throw Error("Invalid Energinet response");
    // Pushed records must name their area; the API may omit it when filtered.
    if(body.records.some(r=>pushed ? r.PriceArea!==area : r.PriceArea!==undefined && r.PriceArea!==area)) throw Error("Price area mismatch");
    return body.records;
  };
  if(capture) {
    const prices=new Map();
    if(from<ENERGINET_SWITCH) {
      const end=to<ENERGINET_SWITCH?to:"2025-09-30";
      for(const [h,v] of energinetHourlyPrices(await read("Elspotprices","HourUTC,HourDK,PriceArea,SpotPriceEUR",from,end),"HourUTC","SpotPriceEUR",1)) prices.set(h,v);
    }
    if(to>=ENERGINET_SWITCH) {
      const start=from>ENERGINET_SWITCH?from:ENERGINET_SWITCH;
      for(const [h,v] of energinetHourlyPrices(await read("DayAheadPrices","TimeUTC,TimeDK,PriceArea,DayAheadPriceEUR",start,to),"TimeUTC","DayAheadPriceEUR",4)) prices.set(h,v);
    }
    const gen=await read(ENERGINET_GENERATION_DATASET,ENERGINET_GENERATION_COLUMNS,from,to);
    return normalizeRows(energinetCaptureDaily(gen,prices,ENERGINET_GENERATION[capture[1]]),from,false,to);
  }
  const rows=[];
  if(from<ENERGINET_SWITCH) {
    const end=to<ENERGINET_SWITCH?to:"2025-09-30";
    rows.push(...energinetDailyMeans(await read("Elspotprices","HourUTC,HourDK,PriceArea,SpotPriceEUR",from,end),"HourDK","SpotPriceEUR",24,"HourUTC"));
  }
  if(to>=ENERGINET_SWITCH) {
    const start=from>ENERGINET_SWITCH?from:ENERGINET_SWITCH;
    rows.push(...energinetDailyMeans(await read("DayAheadPrices","TimeUTC,TimeDK,PriceArea,DayAheadPriceEUR",start,to),"TimeDK","DayAheadPriceEUR",96,"TimeUTC"));
  }
  return normalizeRows(rows,from,false,to);
}

// ==================================================
// EIA ENERGY PRICES
// ==================================================

export function eiaApiRows(body,spec) {
  const data=body?.response?.data;
  if(!Array.isArray(data)) throw Error("Invalid EIA API response");
  const rows=[];
  for(const r of data) {
    if(r.series!==spec[1]) throw Error("EIA series identity mismatch");
    if(r.units!==spec[2]) throw Error("EIA unit mismatch");
    if(r.value===null || r.value==="" || r.value===undefined) continue;
    const value=Number(r.value);
    if(!Number.isFinite(value)) throw Error("Invalid EIA value");
    rows.push({date:r.period,value});
  }
  return rows;
}

async function collectEIA(series,from,to=isoDate(new Date()),env={}) {
  const spec=EIA_SERIES[series.series_id];
  if(!spec) throw Error("Unknown EIA series");
  if(env.EIA_PUSHED) {
    const pushed=env.EIA_PUSHED[series.series_id];
    if(!pushed) throw Error("Series not in EIA push");
    return normalizeRows(eiaApiRows(pushed,spec),from,true,to);
  }
  if(!env.EIA_API_KEY) throw Error("EIA_API_KEY not configured");
  const q=new URLSearchParams([["api_key",env.EIA_API_KEY],["frequency","daily"],["data[0]","value"],
    ["facets[series][]",spec[1]],["start",from],["end",to],["sort[0][column]","period"],["sort[0][direction]","asc"],["length","5000"]]);
  let body;
  try {
    body=JSON.parse(await getText("https://api.eia.gov/v2/"+spec[0]+"/data/?"+q));
  } catch(e) {
    // Never surface the request URL (it carries the key).
    throw Error(String(e?.message||e).split(env.EIA_API_KEY).join("[key]"));
  }
  return normalizeRows(eiaApiRows(body,spec),from,true,to);
}

// Pushed collections (GitHub reads providers whose edge refuses Cloudflare egress, then posts here):
// POST /import/eia, /import/energinet  (Bearer EIA_INGEST_TOKEN, never the admin token).
// Body: {"from","to","series":{SERIES_ID: <provider response(s)>}}. The data goes through collectSource,
// so source permission, enabled series, identity, unit/area, range and storage checks are unchanged.
const PUSH_SOURCES={
  eia:{ids:()=>EIA_SERIES,envKey:"EIA_PUSHED",maxBytes:4_000_000},
  energinet:{ids:()=>({...ENERGINET_SERIES,...ENERGINET_CAPTURE_SERIES}),envKey:"ENERGINET_PUSHED",maxBytes:12_000_000}
};
async function ingestPushed(request,env,source) {
  const cfg=PUSH_SOURCES[source];
  if(!env.EIA_INGEST_TOKEN || env.EIA_INGEST_TOKEN===env.ADMIN_TOKEN || request.headers.get("Authorization")!=="Bearer "+env.EIA_INGEST_TOKEN) return json({error:"Unauthorized"},401);
  if(request.method!=="POST") return json({error:"Method not allowed"},405);
  const text=await request.text();
  if(text.length>cfg.maxBytes) return json({error:"Payload too large"},413);
  let body;
  try { body=JSON.parse(text); } catch { return json({error:"Invalid JSON"},400); }
  const {from,to,series}=body||{};
  if(!validDate(from) || !validDate(to) || from>to || to>isoDate(new Date()) || (Date.parse(to)-Date.parse(from))/86400000>366) return json({error:"Invalid range"},400);
  if(!series || typeof series!=="object" || Array.isArray(series)) return json({error:"Invalid series"},400);
  const ids=Object.keys(series);
  if(!ids.length || ids.some(id=>!Object.hasOwn(cfg.ids(),id))) return json({error:"Unknown series"},400);
  const pushedEnv={...env,[cfg.envKey]:series};
  const results=[];
  for(const id of ids) results.push(await collectSource(pushedEnv,source,30,0,"push",false,id,{from,to}));
  return json({version:VERSION,source,from,to,results});
}


/* Statistics Norway table 09654: observed national monthly retail averages.
   CC BY 4.0. These are not station quotes or daily prices. */
async function collectSSB(series,from,to=isoDate(new Date())) {
  const productCode = series.series_id === "SSB-FUEL-PETROL95" ? "031"
    : series.series_id === "SSB-FUEL-DIESEL" ? "035" : null;
  if(!productCode) throw Error("Unknown SSB fuel series");
  const query = {
    query:[
      {code:"PetroleumProd",selection:{filter:"item",values:["031","035"]}},
      {code:"Tid",selection:{filter:"top",values:["13"]}}
    ],
    response:{format:"json-stat2"}
  };
  const response=await fetch("https://data.ssb.no/api/v0/no/table/09654",{
    method:"POST",
    signal:AbortSignal.timeout(20000),
    headers:{
      "Content-Type":"application/json",
      "Accept":"application/json",
      "User-Agent":"Nordl-Market-Data/3.0 (Statistics Norway table 09654)"
    },
    body:JSON.stringify(query)
  });
  if(!response.ok) throw Error("SSB HTTP "+response.status);
  const data=await response.json();
  const productIndex=data?.dimension?.PetroleumProd?.category?.index;
  const timeIndex=data?.dimension?.Tid?.category?.index;
  if(!productIndex||!timeIndex||!Array.isArray(data.value))
    throw Error("Unexpected SSB JSON-stat2 structure");
  const products=Object.entries(productIndex).sort((a,b)=>Number(a[1])-Number(b[1])).map(x=>x[0]);
  const periods=Object.entries(timeIndex).sort((a,b)=>Number(a[1])-Number(b[1])).map(x=>x[0]);
  const productPosition=products.indexOf(productCode);
  if(productPosition<0||!periods.length||data.value.length!==products.length*periods.length)
    throw Error("Unexpected SSB fuel dimensions or cell count");
  const rows=[];
  for(let j=0;j<periods.length;j++){
    const m=/^(\d{4})M(0[1-9]|1[0-2])$/.exec(periods[j]);
    if(!m) throw Error("Invalid SSB monthly period");
    const value=data.value[productPosition*periods.length+j];
    if(value===null||value===undefined) continue;
    if(typeof value!=="number"||!Number.isFinite(value)||value<=0)
      throw Error("Invalid SSB retail price");
    rows.push({date:m[1]+"-"+m[2]+"-01",value});
  }
  if(rows.length<6) throw Error("Insufficient SSB monthly fuel history");
  return normalizeRows(rows,"1986-08-01",true,to);
}

const ADAPTERS={
  "norges-bank":collectNB,
  "ecb":collectECB,
  "eia":collectEIA,
  "ssb":collectSSB,
  "energinet":collectEnerginet
};

// ==================================================
// NORWEGIAN COMMUNITY STATION FUEL PRICES
// Drivstoffpriser public export; ODbL 1.0 share-alike.
// Export timestamps are not price timestamps. Stale price
// observations are excluded from the current-price table.
// ==================================================
async function readBoundedJSON(url,maxBytes,fetcher=fetch) {
  const response=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(20000),headers:{"User-Agent":"Nordl-Market-Data/3.1 (ODbL community fuel export)","Accept":"application/json"}});
  if(!response.ok)throw Error("Drivstoffpriser HTTP "+response.status);
  const reader=response.body.getReader(),chunks=[];let size=0;
  try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes)throw Error("Drivstoffpriser response too large");chunks.push(value);}}
  finally {await reader.cancel().catch(()=>{});}
  const raw=new Uint8Array(size);let offset=0;for(const c of chunks){raw.set(c,offset);offset+=c.byteLength;}
  const text=new TextDecoder("utf-8",{fatal:true}).decode(raw);
  return {raw,data:JSON.parse(text)};
}
async function sha256Hex(bytes) {
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
}
function parseDrivstoffpriser(stationsExport,pricesExport,now=Date.now()) {
  const stations=stationsExport?.stations,prices=pricesExport?.prices;
  if(!Array.isArray(stations)||!Array.isArray(prices)||stations.length<100||stations.length>10000||prices.length>100000)throw Error("Unexpected Drivstoffpriser export shape");
  const stationMap=new Map(),stationRows=[];
  for(const s of stations){
    if(!s||typeof s.id!=="string"||!s.id||s.id.length>200||typeof s.name!=="string"||!s.name.trim()||!Number.isFinite(s.latitude)||!Number.isFinite(s.longitude)||Math.abs(s.latitude)>90||Math.abs(s.longitude)>180)throw Error("Invalid station record");
    if(stationMap.has(s.id))throw Error("Duplicate station id");
    const row={station_id:s.id,name:s.name.trim().slice(0,200),brand:typeof s.brand==="string"?s.brand.slice(0,100):null,address:typeof s.address==="string"?s.address.slice(0,200):null,city:typeof s.city==="string"?s.city.slice(0,100):null,latitude:s.latitude,longitude:s.longitude};
    stationMap.set(s.id,row);stationRows.push(row);
  }
  const accepted=[],stale=[],seen=new Set(),types=new Set(["petrol95","petrol98","diesel"]);
  for(const p of prices){
    if(!p||typeof p.stationId!=="string"||!stationMap.has(p.stationId)||!types.has(p.fuelType)||!Number.isFinite(p.price)||p.price<5||p.price>50||!Number.isSafeInteger(p.reportCount)||p.reportCount<1||typeof p.updatedAt!=="string")throw Error("Invalid price record");
    const key=p.stationId+"|"+p.fuelType;if(seen.has(key))throw Error("Duplicate station fuel price");seen.add(key);
    const time=Date.parse(p.updatedAt);if(!Number.isFinite(time)||time>now+5*60*1000)throw Error("Invalid or future price timestamp");
    const row={station_id:p.stationId,fuel_type:p.fuelType,price_nok_litre:p.price,reported_at:new Date(time).toISOString(),report_count:p.reportCount};
    if(now-time>DRIVSTOFFPRISER_MAX_AGE_MS)stale.push(row);else accepted.push(row);
  }
  if(!stationRows.length)throw Error("Empty station directory");
  if(stationsExport.count!==stations.length||pricesExport.count!==prices.length)throw Error("Drivstoffpriser export count mismatch");
  for(const [label,value] of [["station",stationsExport.exportedAt],["price",pricesExport.exportedAt]]){
    const exportTime=Date.parse(value||"");
    if(!Number.isFinite(exportTime)||exportTime>now+5*60*1000||now-exportTime>7*24*60*60*1000)throw Error("Stale or invalid "+label+" export timestamp");
  }
  return {stations:stationRows,prices:accepted,stale_prices:stale,stations_exported_at:stationsExport.exportedAt,prices_exported_at:pricesExport.exportedAt,station_count:stationRows.length,price_count:accepted.length,stale_price_count:stale.length,license:DRIVSTOFFPRISER_LICENSE};
}
async function collectDrivstoffpriser(fetcher=fetch,now=Date.now()) {
  const [s,p]=await Promise.all([
    readBoundedJSON(DRIVSTOFFPRISER_STATIONS_URL,5*1024*1024,fetcher),
    readBoundedJSON(DRIVSTOFFPRISER_PRICES_URL,5*1024*1024,fetcher)
  ]);
  const parsed=parseDrivstoffpriser(s.data,p.data,now);
  parsed.stations_sha256=await sha256Hex(s.raw);parsed.prices_sha256=await sha256Hex(p.raw);
  parsed.source_url="https://drivstoffpriser.github.io/Drivstoffpriser-App/data/";
  return parsed;
}
async function collectStationFuel(env,trigger="manual",fetcher=fetch) {
  const db=database(env),source="drivstoffpriser";
  if(!await sourceAllowed(db,source))return {source,status:"disabled"};
  const owner=crypto.randomUUID(),now=Date.now();
  const claim=await db.prepare("INSERT INTO market_collection_lock(source_id,owner,expires_ms) VALUES(?,?,?) ON CONFLICT(source_id) DO UPDATE SET owner=excluded.owner,expires_ms=excluded.expires_ms WHERE market_collection_lock.expires_ms<=?").bind(source,owner,now+900000,now).run();
  if(claim.meta.changes!==1)return {source,status:"busy"};
  const started=Date.now(),runId=crypto.randomUUID(),startedAt=nowISO();let result;
  try {
    if(!await sourceAllowed(db,source))return {source,status:"permission_revoked"};
    result=await collectDrivstoffpriser(fetcher,now);
    if(!await sourceAllowed(db,source))return {source,status:"permission_revoked"};
    await db.prepare("INSERT INTO fuel_station_import_runs(run_id,source_id,started_at,status,stations_exported_at,prices_exported_at,stations_sha256,prices_sha256,station_count,price_count,stale_price_count,license) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").bind(runId,source,startedAt,"running",result.stations_exported_at,result.prices_exported_at,result.stations_sha256,result.prices_sha256,result.station_count,result.price_count,result.stale_price_count,result.license).run();
    let stationWritten=0,priceWritten=0;
    for(let i=0;i<result.stations.length;i+=40){
      if(!await sourceAllowed(db,source))throw Error("Source permission revoked during import");
      const batch=await db.batch(result.stations.slice(i,i+40).map(s=>db.prepare("INSERT INTO fuel_stations(station_id,name,brand,address,city,latitude,longitude,source_id,source_updated_at,retrieved_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(station_id) DO UPDATE SET name=excluded.name,brand=excluded.brand,address=excluded.address,city=excluded.city,latitude=excluded.latitude,longitude=excluded.longitude,source_updated_at=excluded.source_updated_at,retrieved_at=excluded.retrieved_at").bind(s.station_id,s.name,s.brand,s.address,s.city,s.latitude,s.longitude,source,result.stations_exported_at,nowISO())));
      stationWritten+=batch.reduce((n,r)=>n+(r.meta?.changes||0),0);
    }
    for(let i=0;i<result.prices.length;i+=40){
      if(!await sourceAllowed(db,source))throw Error("Source permission revoked during import");
      const batch=await db.batch(result.prices.slice(i,i+40).flatMap(p=>[
        db.prepare("INSERT OR IGNORE INTO fuel_station_price_history(station_id,fuel_type,price_nok_litre,reported_at,report_count,source_id,source_sha256,imported_at) VALUES(?,?,?,?,?,?,?,?)").bind(p.station_id,p.fuel_type,p.price_nok_litre,p.reported_at,p.report_count,source,result.prices_sha256,nowISO()),
        db.prepare("INSERT INTO fuel_station_prices(station_id,fuel_type,price_nok_litre,reported_at,report_count,source_id,source_sha256,imported_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(station_id,fuel_type) DO UPDATE SET price_nok_litre=excluded.price_nok_litre,reported_at=excluded.reported_at,report_count=excluded.report_count,source_sha256=excluded.source_sha256,imported_at=excluded.imported_at WHERE excluded.reported_at>fuel_station_prices.reported_at").bind(p.station_id,p.fuel_type,p.price_nok_litre,p.reported_at,p.report_count,source,result.prices_sha256,nowISO())
      ]));
      priceWritten+=batch.reduce((n,r)=>n+(r.meta?.changes||0),0);
    }
    const status=result.prices.length?"success":"stations_only_no_fresh_prices";
    await db.batch([
      db.prepare("UPDATE fuel_station_import_runs SET completed_at=?,status=?,stations_written=?,prices_written=?,error_message=? WHERE run_id=?").bind(nowISO(),status,stationWritten,priceWritten,result.prices.length?null:"No station price reports newer than the 48-hour freshness threshold; station directory refreshed.",runId),
      db.prepare("INSERT INTO market_collection_runs(run_id,source_id,started_at,completed_at,status,rows_received,rows_written,error_message) VALUES(?,?,?,?,?,?,?,?)").bind(runId,source,startedAt,nowISO(),result.prices.length?"success":"partial",result.station_count+result.prices.length,stationWritten+priceWritten,result.prices.length?null:"Station directory refreshed; no current price observations.")
    ]);
    return {source,trigger,status,stations:result.station_count,prices_received:result.price_count,stale_prices:result.stale_price_count,stations_written:stationWritten,prices_written:priceWritten,station_exported_at:result.stations_exported_at,price_exported_at:result.prices_exported_at,license:result.license,duration_ms:Date.now()-started};
  } catch(e) {
    if(result?.stations_sha256)await db.prepare("UPDATE fuel_station_import_runs SET completed_at=?,status='failed',error_message=? WHERE run_id=?").bind(nowISO(),errorText(e),runId).run().catch(()=>{});
    throw e;
  } finally {await db.prepare("DELETE FROM market_collection_lock WHERE source_id=? AND owner=?").bind(source,owner).run();}
}

// ==================================================
// DATABASE STORAGE
// ==================================================

async function storeRows(
  env,series,rows,now,projectionOnly=false
) {
  const db=database(env);
  const id=series.series_id;

  let written=0;

  for(let i=0;!projectionOnly&&i<rows.length;i+=40) {
    const statements=rows
      .slice(i,i+40)
      .map(([date,value])=>
        db.prepare(`
          INSERT INTO market_observations
          (
            series_id,
            observation_date,
            value,
            retrieved_at
          )
          VALUES (?,?,?,?)

          ON CONFLICT(series_id,observation_date)
          DO UPDATE SET
            value=excluded.value,
            retrieved_at=excluded.retrieved_at,
            revision=market_observations.revision+1

          WHERE
            market_observations.value
              IS NOT excluded.value
        `).bind(id,date,value,now)
      );

    const batch=await db.batch(statements);

    written+=batch.reduce(
      (sum,r)=>sum+(r.meta?.changes||0),0
    );
  }

  const history=await db.prepare(`
    SELECT observation_date,value,retrieved_at
    FROM market_observations
    WHERE series_id=?
    ORDER BY observation_date DESC
    LIMIT 2
  `).bind(id).all();

  const l=history.results[0];
  const p=history.results[1];

  const change=
    p && p.value>0
      ? (l.value/p.value-1)*100
      : null;

  await db.prepare(`
    INSERT INTO market_latest
    (
      series_id,
      observation_date,
      value,
      previous_value,
      change_pct,
      retrieved_at
    )
    VALUES (?,?,?,?,?,?)

    ON CONFLICT(series_id)
    DO UPDATE SET
      observation_date=excluded.observation_date,
      value=excluded.value,
      previous_value=excluded.previous_value,
      change_pct=excluded.change_pct,
      retrieved_at=excluded.retrieved_at

    WHERE
      excluded.observation_date >=
        market_latest.observation_date

      AND (
        excluded.observation_date
          IS NOT market_latest.observation_date
        OR excluded.value
          IS NOT market_latest.value
        OR excluded.previous_value
          IS NOT market_latest.previous_value
        OR excluded.change_pct
          IS NOT market_latest.change_pct
      )
  `).bind(
    id,
    l.observation_date,
    l.value,
    p?.value??null,
    change,
    l.retrieved_at
  ).run();

  return {
    series:id,
    status:"success",
    observations:rows.length,
    written,
    latest:{
      observation_date:l.observation_date,
      value:l.value
    },
    change_pct:change
  };
}

// ==================================================
// SOURCE PERMISSIONS
// ==================================================

async function sourceAllowed(db,source) {
  const p=await db.prepare(`
    SELECT enabled,
           collection_allowed,
           retention_allowed
    FROM market_sources
    WHERE source_id=?
  `).bind(source).first();

  return Boolean(
    p &&
    p.enabled===1 &&
    p.collection_allowed===1 &&
    p.retention_allowed===1
  );
}

// ==================================================
// COLLECTION RUN
// ==================================================

async function collectSource(
  env,
  source,
  days=30,
  offset=0,
  trigger="manual",
  allPages=false,
  singleSeries=null,range=null
) {
  const db=database(env);

  if(!Object.hasOwn(ADAPTERS,source)) {
    throw Error("Unsupported provider");
  }

  if(!await sourceAllowed(db,source)) {
    return {
      source,
      status:"disabled"
    };
  }

  const started=Date.now();
  const now=nowISO();
  const from=range?.from ?? startDate(days);
  const to=range?.to ?? isoDate(new Date());
  const runId=crypto.randomUUID();

  let series=[];

  if(singleSeries) {
    const row=await db.prepare(`
      SELECT *
      FROM market_series
      WHERE source_id=?
        AND series_id=?
        AND enabled=1
    `).bind(source,singleSeries).first();

    if(row) series.push(row);

  } else {
    const limit=allPages
      ? MAX_SERIES+1
      : PAGE_SIZE;

    const result=await db.prepare(`
      SELECT *
      FROM market_series
      WHERE source_id=?
        AND enabled=1
      ORDER BY series_id
      LIMIT ? OFFSET ?
    `).bind(
      source,limit,offset
    ).all();

    series=result.results;
  }

  if(series.length>MAX_SERIES) {
    throw Error("Provider series budget exceeded");
  }

  if(!series.length) {
    return {
      source,
      status:"no_series"
    };
  }

  await db.prepare(`
    INSERT INTO market_collection_runs
    (
      run_id,
      source_id,
      started_at,
      status
    )
    VALUES (?,?,?,'running')
  `).bind(runId,source,now).run();

  await db.prepare(`
    INSERT INTO market_run_details
    (run_id,trigger_type,series_count)
    VALUES (?,?,?)
  `).bind(
    runId,trigger,series.length
  ).run();

  let received=0;
  let written=0;
  let succeeded=0;
  let failed=0;

  const results=[];
  const errors=[];

  // Process instruments in small groups.
  // Each instrument retains independent
  // error handling.

  for(let i=0;i<series.length;i+=3) {
    const group=series.slice(i,i+3);

    const groupResults=await Promise.all(
      group.map(async s=>{
        try {
          const rows=await ADAPTERS[source](
            s,from,to,env
          );

          return await storeRows(
            env,s,rows,now
          );

        } catch(e) {
          return {
            series:s.series_id,
            status:"failed",
            error:errorText(e)
          };
        }
      })
    );

    for(const r of groupResults) {
      results.push(r);

      if(r.status==="success") {
        succeeded++;
        received+=r.observations;
        written+=r.written;
      } else {
        failed++;
        errors.push(
          r.series+": "+r.error
        );
      }
    }

    if(i+3<series.length) {
      await sleep(500);
    }
  }

  const status=
    failed===0
      ? "success"
      : succeeded>0
        ? "partial"
        : "failed";

  await db.batch([
    db.prepare(`
      UPDATE market_collection_runs
      SET completed_at=?,
          status=?,
          rows_received=?,
          rows_written=?,
          error_message=?
      WHERE run_id=?
    `).bind(
      nowISO(),
      status,
      received,
      written,
      errors.length
        ? errors.join("; ").slice(0,2000)
        : null,
      runId
    ),

    db.prepare(`
      UPDATE market_run_details
      SET succeeded=?,
          failed=?,
          duration_ms=?
      WHERE run_id=?
    `).bind(
      succeeded,
      failed,
      Date.now()-started,
      runId
    )
  ]);

  return {
    version:VERSION,
    source,
    trigger,
    run_id:runId,
    status,
    days,
    offset,
    all_pages:allPages,
    series_count:series.length,
    succeeded,
    failed,
    received,
    written,
    duration_ms:Date.now()-started,
    results
  };
}

// ==================================================
// ALL PROVIDERS
// ==================================================

async function collectAll(
  env,days,trigger="manual"
) {
  const results=[];

  for(const source of Object.keys(ADAPTERS)) {
    // EIA and Energinet arrive by push from GitHub (/import/...); they refuse Cloudflare egress.
    if(Object.hasOwn(PUSH_SOURCES,source)) continue;
    try {
      results.push(
        await collectSource(
          env,
          source,
          days,
          0,
          trigger,
          true
        )
      );

    } catch(e) {
      results.push({
        source,
        status:"failed",
        error:errorText(e)
      });
    }
  }

  return {
    version:VERSION,
    trigger,
    results
  };
}

// ==================================================
// HEALTH
// ==================================================

async function health(env) {
  const db=database(env);

  const observations=await db.prepare(`
    SELECT COUNT(*) AS total
    FROM market_observations
  `).first();

  const series=await db.prepare(`
    SELECT COUNT(*) AS total
    FROM market_series
    WHERE enabled=1
  `).first();

  const registered=await db.prepare(`
    SELECT COUNT(*) AS total
    FROM market_series
  `).first();

  const latest=await db.prepare(`
    SELECT COUNT(*) AS total
    FROM market_latest l
    JOIN market_series s
      ON s.series_id=l.series_id
    WHERE s.enabled=1
  `).first();

  const sources=await db.prepare(`
    SELECT source_id
    FROM market_sources
    WHERE enabled=1
  `).all();

  const activeSources=sources.results
    .filter(s=>
      Object.hasOwn(ADAPTERS,s.source_id)
    );

  return {
    status:"online",
    version:VERSION,
    database:"connected",
    automatic_collection:
      env.AUTO_COLLECT==="true",
    enabled_market_sources:
      activeSources.length,
    registered_series:registered.total,
    enabled_series:series.total,
    series_with_data:latest.total,
    observations:observations.total
  };
}

// ==================================================
// FRESHNESS MONITORING
// ==================================================

async function freshness(env) {
  const db=database(env);

  const rows=await db.prepare(`
    SELECT
      s.series_id,
      s.source_id,
      s.name,
      s.frequency,
      s.unit,
      l.observation_date,
      l.retrieved_at,
      l.value
    FROM market_series s
    LEFT JOIN market_latest l
      ON l.series_id=s.series_id
    WHERE s.enabled=1
    ORDER BY s.source_id,s.series_id
  `).all();

  return rows.results.map(r=>({...r,...assessFreshness(r)}));
}
function assessFreshness(r,now=Date.now()){
 const thresholds={daily:4,business_day:4,weekly:10,monthly:45,quarterly:120,annual:450,yearly:450};
 const frequency=String(r.frequency||"").toLowerCase();
 const threshold=thresholds[frequency]??null;
 const date=r.observation_date;
 const parsed=typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)?Date.parse(date+"T00:00:00Z"):NaN;
 const valid=Number.isFinite(parsed)&&new Date(parsed).toISOString().slice(0,10)===date;
 const age=valid?Math.floor((now-parsed)/86400000):null;
 const freshness=!date?"missing":!valid||age<0?"invalid":threshold===null?"review":age<=threshold?"recent":"review";
 return {age_days:age,freshness,review_after_days:threshold,freshness_policy:"provisional-frequency-v2"};
}
// ==================================================
// RUN HISTORY
// ==================================================

async function runs(env) {
  const db=database(env);

  const result=await db.prepare(`
    SELECT
      r.*,
      COALESCE(
        d.trigger_type,
        'legacy'
      ) AS trigger_type,
      d.series_count,
      d.succeeded,
      d.failed,
      d.duration_ms
    FROM market_collection_runs r
    LEFT JOIN market_run_details d
      ON d.run_id=r.run_id
    ORDER BY r.started_at DESC
    LIMIT 30
  `).all();

  return result.results;
}

// ==================================================
// WORKER API
// ==================================================

function statisticalFreshness(r,clock=Date.now()){
 const p=r.period,f=String(r.frequency||"").toLowerCase();let date=null;
 if(typeof p==="string"){
 if(/^\d{4}-\d{2}-\d{2}$/.test(p))date=p;
 else if(/^\d{4}-(0[1-9]|1[0-2])$/.test(p)&&f==="monthly")date=p+"-01";
 else if(/^\d{4}-?Q[1-4]$/.test(p)&&f==="quarterly")date=p.slice(0,4)+"-"+String((Number(p.slice(-1))-1)*3+1).padStart(2,"0")+"-01";
 else if(/^\d{4}$/.test(p)&&["annual","yearly"].includes(f))date=p+"-01-01";
 }
 if(!date)return {age_days:null,freshness:p?"review":"missing",freshness_policy:"statistical-period-start-v1"};
 const a=assessFreshness({...r,observation_date:date},clock);
 return {...a,freshness_policy:"statistical-period-start-v1",period_start:date};
}
async function publicData(request,env,url) {
  if(request.method !== "GET") return json({error:"Method not allowed"},405);
  const db=database(env);
  const gate="s.enabled=1 AND p.enabled=1 AND p.retention_allowed=1 AND p.publication_allowed=1";
  const join=" FROM market_series s JOIN market_sources p ON p.source_id=s.source_id ";
  const fields="s.series_id,s.name,s.unit,s.currency,s.frequency,s.category,s.observation_type,s.source_id,s.source_url";
  const id=url.searchParams.get("series");
  const limit=Number(url.searchParams.get("limit")||100);
  const offset=Number(url.searchParams.get("offset")||0);
  if(!Number.isInteger(limit)||limit<1||limit>500||!Number.isInteger(offset)||offset<0||offset>100000) return json({error:"Invalid pagination"},400);
  let sql,args;
  switch(url.pathname){
    case "/api/v1/fuel/stations": {
      const allowed="p.source_id='drivstoffpriser' AND p.enabled=1 AND p.retention_allowed=1 AND p.publication_allowed=1";
      sql="SELECT s.station_id,s.name,s.brand,s.address,s.city,s.latitude,s.longitude,s.source_updated_at,s.retrieved_at,'ODbL-1.0' AS database_license,'Drivstoffpriser contributors' AS attribution,'https://drivstoffpriser.github.io/Drivstoffpriser-App/data/' AS source_url,'https://opendatacommons.org/licenses/odbl/1-0/' AS license_url FROM fuel_stations s JOIN market_sources p ON p.source_id=s.source_id WHERE "+allowed+" ORDER BY s.city,s.name LIMIT ? OFFSET ?";
      args=[limit,offset];break;
    }
    case "/api/v1/fuel/history": {
      const station=url.searchParams.get("station"),fuel=url.searchParams.get("fuel");
      if(!station||station.length>200||!["petrol95","petrol98","diesel"].includes(fuel))return json({error:"Station and supported fuel required"},400);
      const allowed="p.source_id='drivstoffpriser' AND p.enabled=1 AND p.retention_allowed=1 AND p.publication_allowed=1";
      sql="SELECT h.station_id,h.fuel_type,h.price_nok_litre,h.reported_at,h.report_count,h.imported_at,h.source_sha256,'community_reported' AS observation_type,'User-reported price; not a live station quote' AS price_note,'ODbL-1.0' AS database_license,'Drivstoffpriser contributors' AS attribution FROM fuel_station_price_history h JOIN fuel_station_prices v ON v.station_id=h.station_id AND v.fuel_type=h.fuel_type JOIN market_sources p ON p.source_id=h.source_id WHERE "+allowed+" AND h.station_id=? AND h.fuel_type=? ORDER BY h.reported_at DESC LIMIT ? OFFSET ?";
      args=[station,fuel,limit,offset];break;
    }
    case "/api/v1/fuel/prices": {
      const allowed="p.source_id='drivstoffpriser' AND p.enabled=1 AND p.retention_allowed=1 AND p.publication_allowed=1";
      sql="SELECT s.station_id,s.name,s.brand,s.city,s.latitude,s.longitude,v.fuel_type,v.price_nok_litre,v.reported_at,v.report_count,v.imported_at,'community_reported' AS observation_type,'User-reported price; not a live station quote' AS price_note,ROUND((julianday('now')-julianday(v.reported_at))*24,1) AS age_hours,CASE WHEN julianday('now')-julianday(v.reported_at)<=2 THEN 'recent' ELSE 'stale' END AS freshness,'ODbL-1.0' AS database_license,'Drivstoffpriser contributors' AS attribution,'https://drivstoffpriser.github.io/Drivstoffpriser-App/data/' AS source_url,'https://opendatacommons.org/licenses/odbl/1-0/' AS license_url FROM fuel_station_prices v JOIN fuel_stations s ON s.station_id=v.station_id JOIN market_sources p ON p.source_id=v.source_id WHERE "+allowed+" ORDER BY v.reported_at DESC,s.city,s.name LIMIT ? OFFSET ?";
      args=[limit,offset];break;
    }
    case "/api/v1/carbon/auctions":
    case "/api/v1/carbon/revenue": {
      const gate=" EXISTS (SELECT 1 FROM market_sources p WHERE p.source_id='eex-carbon-review' AND p.enabled=1 AND p.retention_allowed=1 AND p.publication_allowed=1)";
      if(url.pathname.endsWith("/auctions")){
        sql="SELECT a.auction_id,a.auction_date,a.contract,a.auction_name,a.status,a.price,a.volume,a.revenue FROM carbon_reviewed_auction a WHERE "+gate+" ORDER BY a.auction_date DESC,a.auction_id LIMIT ? OFFSET ?";
      }else{
        sql="SELECT substr(a.auction_date,1,4) AS year,b.allocation_code,SUM(b.revenue_eur) AS revenue_eur,COUNT(*) AS allocation_count FROM carbon_reviewed_auction a JOIN carbon_allocation_revision b ON b.auction_id=a.auction_id AND b.workbook_sha256=a.workbook_sha256 WHERE a.status<>'cancelled' AND "+gate+" GROUP BY year,b.allocation_code ORDER BY year DESC,b.allocation_code LIMIT ? OFFSET ?";
      }
      args=[limit,offset];break;
    }
    case "/api/v1/coverage":
      sql="SELECT s.source_id,COUNT(*) AS registered_series,COUNT(l.observation_date) AS series_with_data,MIN(l.observation_date) AS oldest_latest,MAX(l.observation_date) AS newest_latest"+join+" LEFT JOIN market_latest l ON l.series_id=s.series_id WHERE "+gate+" GROUP BY s.source_id ORDER BY s.source_id LIMIT ? OFFSET ?";args=[limit,offset];break;
    case "/api/v1/freshness":
      sql="SELECT "+fields+",l.observation_date,l.value,l.retrieved_at"+join+" LEFT JOIN market_latest l ON l.series_id=s.series_id WHERE "+gate+" ORDER BY s.series_id LIMIT ? OFFSET ?"; args=[limit,offset];break;
    case "/api/v1/catalogue":
      sql="SELECT "+fields+join+" WHERE "+gate+" ORDER BY s.series_id LIMIT ? OFFSET ?";
      args=[limit,offset]; break;
    case "/api/v1/batch/latest":
      {const ids=url.searchParams.getAll("series");if(!ids.length||ids.length>40||ids.some(x=>!x||x.length>200)||new Set(ids).size!==ids.length)return json({error:"Invalid series batch"},400);sql="SELECT "+fields+",l.observation_date,l.value,l.retrieved_at"+join+" JOIN market_latest l ON l.series_id=s.series_id WHERE "+gate+" AND s.series_id IN ("+ids.map(()=>"?").join(",")+") ORDER BY s.series_id";args=ids;break;}
    case "/api/v1/latest":
      sql="SELECT "+fields+",l.observation_date,l.value,l.retrieved_at"+join+" JOIN market_latest l ON l.series_id=s.series_id WHERE "+gate+" ORDER BY s.series_id LIMIT ? OFFSET ?";
      args=[limit,offset]; break;
    case "/api/v1/history":
      if(!id||id.length>200) return json({error:"Series required"},400);
      sql="SELECT o.series_id,o.observation_date,o.value,o.revision,o.retrieved_at"+join+" JOIN market_observations o ON o.series_id=s.series_id WHERE "+gate+" AND s.series_id=? ORDER BY o.observation_date DESC LIMIT ? OFFSET ?";
      args=[id,limit,offset]; break;
    case "/api/v1/statistical/coverage":
    case "/api/v1/statistical/batch/latest":
    case "/api/v1/statistical/freshness":
    case "/api/v1/statistical/latest":
    case "/api/v1/statistical/catalogue":
    case "/api/v1/statistical/history": {
      // Explicit dataset allowlist; commodity-specific rights require separate review.
      const permitted=STATISTICAL_PERMITTED;
      const base=" FROM statistical_series s JOIN market_datasets d ON d.dataset_id=s.dataset_id JOIN market_sources p ON p.source_id=d.source_id ";
      if(url.pathname==="/api/v1/statistical/coverage"){sql="SELECT s.dataset_id,p.source_id,COUNT(*) AS registered_series,SUM(CASE WHEN EXISTS (SELECT 1 FROM statistical_observations o WHERE o.series_id=s.series_id) THEN 1 ELSE 0 END) AS series_with_data"+base+" WHERE "+permitted+" GROUP BY s.dataset_id,p.source_id ORDER BY s.dataset_id LIMIT ? OFFSET ?";args=[limit,offset];} else if(url.pathname==="/api/v1/statistical/batch/latest"||url.pathname==="/api/v1/statistical/freshness"){
 const batch=url.pathname.endsWith("/batch/latest"),ids=url.searchParams.getAll("series");
 if(batch&&(!ids.length||ids.length>40||ids.some(x=>!x||x.length>200)||new Set(ids).size!==ids.length))return json({error:"Invalid series batch"},400);
 sql="SELECT s.series_id,s.dataset_id,s.geography,s.frequency,s.unit,s.name,d.source_url,p.source_id,o.period,o.value,o.observation_status,o.revision,o.retrieved_at"+base+" LEFT JOIN statistical_observations o ON o.series_id=s.series_id AND o.period=(SELECT MAX(z.period) FROM statistical_observations z WHERE z.series_id=s.series_id) WHERE "+permitted+(batch?" AND s.series_id IN ("+ids.map(()=>"?").join(",")+")":"")+" ORDER BY s.series_id"+(batch?"":" LIMIT ? OFFSET ?");
 args=batch?ids:[limit,offset];
 } else if(url.pathname.endsWith("/catalogue")){
        sql="SELECT s.series_id,s.dataset_id,s.geography,s.frequency,s.unit,s.dimensions_json,s.name,d.source_url"+base+" WHERE "+permitted+" ORDER BY s.series_id LIMIT ? OFFSET ?";
        args=[limit,offset];
      } else if(url.pathname.endsWith("/latest")){
        sql="SELECT s.series_id,s.dataset_id,s.geography,s.frequency,s.unit,s.name,o.period,o.value,o.observation_status,o.revision,o.retrieved_at"+base+" JOIN statistical_observations o ON o.series_id=s.series_id AND o.period=(SELECT MAX(z.period) FROM statistical_observations z WHERE z.series_id=s.series_id) WHERE "+permitted+" AND (? IS NULL OR s.series_id=?) ORDER BY s.series_id LIMIT ? OFFSET ?";
        args=[id,id,limit,offset];
      } else {
        if(!id||id.length>200) return json({error:"Series required"},400);
        sql="SELECT o.series_id,o.period,o.value,o.observation_status,o.revision,o.retrieved_at"+base+" JOIN statistical_observations o ON o.series_id=s.series_id WHERE "+permitted+" AND s.series_id=? ORDER BY o.period DESC LIMIT ? OFFSET ?";
        args=[id,limit,offset];
      }
      break;
    }
    case "/api/v1/sources":
      sql="SELECT DISTINCT p.source_id,p.name,p.website,p.license_url,p.license_status"+join+" WHERE "+gate+" ORDER BY p.source_id LIMIT ? OFFSET ?";
      args=[limit,offset]; break;
    default:return json({error:"Not found"},404);
  }
  const result=await db.prepare(sql).bind(...args).all();
  return new Response(JSON.stringify({version:VERSION,items:["/api/v1/statistical/freshness","/api/v1/statistical/batch/latest"].includes(url.pathname)?result.results.map(r=>({...r,...statisticalFreshness(r)})):["/api/v1/freshness","/api/v1/batch/latest"].includes(url.pathname)?result.results.map(r=>({...r,...assessFreshness(r)})):result.results,limit,offset}),{headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
}
function normalizeGas(rows,market){
 const allowed=["TTF","FIN","LTU","LVA-EST","ETF"]; if(!allowed.includes(market))throw Error("Unsupported market"); const days=new Map();
 for(const r of rows){
  if(typeof r.date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!Number.isFinite(Date.parse(r.date))||new Date(r.date).toISOString().slice(0,10)!==r.date||r.benchmark!==market+"-NGP"||r.unit!=="EUR/MWh"||r.status!=="final"||typeof r.value!=="number"||!Number.isFinite(r.value))throw Error("Invalid TTF observation");
  if(days.has(r.date)&&days.get(r.date)!==r.value)throw Error("Conflicting TTF observation");
  days.set(r.date,r.value);
 }
 return [...days].sort(([a],[b])=>a.localeCompare(b)).map(([date,value])=>({series_id:"GAS-"+market+"-NGP",date,value}));
}
function parseGasCSV(text,market){
 const lines=text.replace(/^\uFEFF/,"").trim().split(/\r?\n/);
 const split=s=>s.split(";").map(x=>x.trim());
 const h=split(lines.shift());
 const dk=market==="ETF";
 const dateKey=dk?"Gas Day":"Delivery date";
 const priceKey=dk?"EEX ETF Neutral Gas Price (EUR/MWh)":market==="LTU"?"LTU NGP (€/MWh)":"Index Value (€/MWh)";
 const di=h.indexOf(dateKey),pi=h.indexOf(priceKey),ni=h.indexOf("Index name");
 if(di<0||pi<0||(!dk&&ni<0))throw Error("Unknown header "+market);
 const rows=[],extra=[]; const fields=dk?[]:[["VOLUME",market==="LTU"?"IndexVolume (MWh)":"Index Volume (MWh)","MWh"],["TRADES","Number of trades","count"],...(market==="LTU"?[["NGP-LOWER","LTU NGP -10% (€/MWh)","EUR/MWh"],["NGP-UPPER","LTU NGP +10% (€/MWh)","EUR/MWh"],["MARGINAL-BUY","LTU Marginal Buy Price (€/MWh)","EUR/MWh"],["MARGINAL-SELL","LTU Marginal Sell Price (€/MWh)","EUR/MWh"]]:[])]; for(const [,header] of fields)if(!h.includes(header))throw Error("Missing "+header);
 for(const line of lines){
 if(!line.trim())continue;
 const c=split(line);let date=c[di];
 if(/^\d{2}\/\d{2}\/\d{4}$/.test(date)){const [d,m,y]=date.split("/");date=y+"-"+m+"-"+d;}
 if(!dk&&c[ni]!==market+" Neutral Gas Price "+date)throw Error("Index mismatch "+line);
 if(!/^-?\d+(\.\d+)?$/.test(c[pi]||""))throw Error("Invalid price "+line);
 for(const [suffix,header,unit] of fields){const raw=c[h.indexOf(header)];if(!/^-?\d+(\.\d+)?$/.test(raw||""))throw Error("Invalid "+header);const value=Number(raw);if(!Number.isFinite(value)||(unit==="count"&&(!Number.isSafeInteger(value)||value<0))||(unit==="MWh"&&value<0))throw Error("Invalid "+header);extra.push({series_id:"GAS-"+market+"-"+suffix,date,value,unit});} rows.push({date,benchmark:market+"-NGP",unit:"EUR/MWh",status:"final",value:Number(c[pi])});
 }
 
 const result=normalizeGas(rows,market).map(r=>({...r,unit:"EUR/MWh"})); const seen=new Map();for(const r of [...result,...extra]){const key=r.series_id+"|"+r.date;if(seen.has(key)&&seen.get(key).value!==r.value)throw Error("Conflicting field");seen.set(key,r);}return [...seen.values()].sort((a,b)=>a.series_id.localeCompare(b.series_id)||a.date.localeCompare(b.date));
}
const files=Object.freeze({TTF:"TTF_NGP_60_Days.csv",FIN:"FIN_NGP_60_Days.csv",LTU:"LTU_NGP_60_Days.csv","LVA-EST":"LVA-EST_NGP_60_Days.csv",ETF:"ETF_NGP_45_Days.csv"});
async function collectGasMarket(market,permission,fetcher=fetch){
 if(!Object.hasOwn(files,market))throw Error("Unsupported market");
 if(!permission||permission.enabled!==1||permission.collection_allowed!==1||permission.retention_allowed!==1)return {status:"disabled",rows:[]};
 const url="https://gasandregistry.eex.com/Gas/NGP/"+files[market];
 const response=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error("Gas source HTTP "+response.status);
 const reader=response.body.getReader();let size=0;const decoder=new TextDecoder("utf-8",{fatal:true});let text="";
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536)throw Error("Gas response too large");text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}
 const rows=parseGasCSV(text,market);
 if(!rows.length)throw Error("Empty gas dataset");
 return {status:"validated",source_url:url,rows};
}
async function collectRegionalGas(env,trigger="manual"){
 const db=database(env),source="eex-gas-review";
 if(!await sourceAllowed(db,source))return {source,status:"disabled"};
 const owner=crypto.randomUUID(),now=Date.now();
 const claim=await db.prepare("INSERT INTO market_collection_lock(source_id,owner,expires_ms) VALUES(?,?,?) ON CONFLICT(source_id) DO UPDATE SET owner=excluded.owner,expires_ms=excluded.expires_ms WHERE market_collection_lock.expires_ms<=?").bind(source,owner,now+900000,now).run();
 if(claim.meta.changes!==1)return {source,status:"busy"};
 try{return await collectRegionalGasUnlocked(env,trigger);}
 finally{await db.prepare("DELETE FROM market_collection_lock WHERE source_id=? AND owner=?").bind(source,owner).run();}
}
async function collectRegionalGasUnlocked(env,trigger="manual") {
 const db=database(env),source="eex-gas-review";
 if(!await sourceAllowed(db,source))return {source,status:"disabled"};
 const registered=(await db.prepare("SELECT * FROM market_series WHERE source_id=? AND enabled=1").bind(source).all()).results;
 if(!registered.length)return {source,status:"no_series"};
 const results=[],errors=[],runId=crypto.randomUUID(),started=Date.now(),now=nowISO();
 let received=0,written=0,revoked=false;
 await db.batch([
 db.prepare("INSERT INTO market_collection_runs(run_id,source_id,started_at,completed_at,status) VALUES(?,?,?,?,?)").bind(runId,source,now,now,"running"),
 db.prepare("INSERT INTO market_run_details(run_id,trigger_type,series_count) VALUES(?,?,?)").bind(runId,trigger,registered.length)
 ]);
 for(const market of ["TTF","FIN","LTU","LVA-EST","ETF"]){
  const eligible=registered.filter(s=>s.series_id.startsWith("GAS-"+market+"-"));
  if(!eligible.length)continue;
  if(!await sourceAllowed(db,source)){revoked=true;break;}
  let data;
  try{data=await collectGasMarket(market,{enabled:1,collection_allowed:1,retention_allowed:1});}
  catch(e){errors.push(market+": "+errorText(e));continue;}
  for(const s of eligible){
   if(!await sourceAllowed(db,source)){revoked=true;break;}
   try{
    const current=await db.prepare("SELECT enabled,unit FROM market_series WHERE series_id=? AND source_id=?").bind(s.series_id,source).first();
    if(!current||current.enabled!==1)continue;
    const rows=data.rows.filter(r=>r.series_id===s.series_id);
    if(!rows.length||rows.some(r=>r.unit!==current.unit))throw Error("Gas series mismatch");
    received+=rows.length;
    const result=await storeRows(env,s,rows.map(r=>[r.date,r.value]),nowISO());
    results.push(result);written+=Number(result.written||0);
   }catch(e){errors.push(s.series_id+": "+errorText(e));}
  }
  if(revoked)break;
 }
 const succeeded=results.filter(r=>r.status==="success").length,failed=registered.length-succeeded;
 const status=revoked?"permission_revoked":failed===0?"success":succeeded?"partial":"failed";
 await db.batch([
 db.prepare("UPDATE market_collection_runs SET completed_at=?,status=?,rows_received=?,rows_written=?,error_message=? WHERE run_id=?").bind(nowISO(),status,received,written,errors.join("; ").slice(0,2000)||null,runId),
 db.prepare("UPDATE market_run_details SET succeeded=?,failed=?,duration_ms=? WHERE run_id=?").bind(succeeded,failed,Date.now()-started,runId)
 ]);
 return {source,status,trigger,run_id:runId,results,succeeded,failed,received,written};
}
async function verifyCarbonBatch(raw,expected,kind){
 if(!(raw instanceof Uint8Array)||raw.byteLength>131072||!["auctions","allocations"].includes(kind)||!/^[a-f0-9]{64}$/.test(expected||""))throw Error("Invalid batch envelope");
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",raw)),x=>x.toString(16).padStart(2,"0")).join("");
 if(digest!==expected)throw Error("Batch hash mismatch");
 const rows=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
 if(!Array.isArray(rows)||rows.length<1||rows.length>200)throw Error("Invalid batch size");
 const seen=new Set();
 for(const r of rows){
  const id=kind==="auctions"?r.id:r.auction_id, hash=kind==="auctions"?r.sha256:r.workbook_sha256;
  if(typeof id!=="string"||!id||id.length>512||!/^[a-f0-9]{64}$/.test(hash||""))throw Error("Invalid record identity");
  if(kind==="allocations"&&(!/^[A-Z]{2}$/.test(r.allocation_code||"")||!Number.isFinite(r.revenue_eur)||r.revenue_eur<0))throw Error("Invalid allocation");
  if(kind==="auctions"&&(!["successful","cancelled","historical-unspecified"].includes(r.status)||!["T2PA","T3PA","EAA2","EAA3"].includes(r.contract)||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!Number.isSafeInteger(r.row)||r.row<1))throw Error("Invalid auction");
  const key=JSON.stringify([id,hash,kind==="allocations"?r.allocation_code:null]);if(seen.has(key))throw Error("Duplicate record");seen.add(key);
 }
 return rows;
}
// CE20: GitHub pushes EEX primary-auction rows in the same signed batch format, with the ingest token (never the
// admin token). Rows that pass this strict check are approved automatically (owner decision, 19 Dec 2026); every
// other row is stored but waits for manual approval, as on the admin route.
export function carbonAutoApprovable(r,today=isoDate(new Date())){
 return r.contract==="T3PA"&&r.status==="successful"&&validDate(r.date)&&r.date<=today&&
  typeof r.auction==="string"&&/^Auction\b/.test(r.auction)&&r.id===r.date+"|"+r.contract+"|"+r.auction&&
  /^[a-f0-9]{64}$/.test(r.sha256||"")&&Number.isFinite(r.price)&&r.price>=1&&r.price<=1000&&
  Number.isSafeInteger(r.volume)&&r.volume>0;
}
async function pushCarbonBatch(request,env){
 if(!env.EIA_INGEST_TOKEN||env.EIA_INGEST_TOKEN===env.ADMIN_TOKEN||request.headers.get("Authorization")!=="Bearer "+env.EIA_INGEST_TOKEN)return json({error:"Unauthorized"},401);
 if(request.method!=="POST")return json({error:"Method not allowed"},405);
 if(request.headers.get("X-Batch-Kind")!=="auctions")return json({error:"Only auction batches are pushed"},400);
 return importCarbonBatch(request,env,true);
}
async function importCarbonBatch(request,env,autoApprove=false){
 const db=database(env);
 if(!await sourceAllowed(db,"eex-carbon-review"))return json({error:"Source disabled"},403);
 const kind=request.headers.get("X-Batch-Kind"), hash=request.headers.get("X-Batch-SHA256");
 if(!request.body)return json({error:"Missing body"},400);
 const reader=request.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>131072)return json({error:"Batch too large"},413);chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
 const raw=new Uint8Array(size);let offset=0;for(const c of chunks){raw.set(c,offset);offset+=c.byteLength;}
 let rows;try{rows=await verifyCarbonBatch(raw,hash,kind);}catch(e){return json({error:"Invalid batch"},400);}
 const receipt=await db.prepare("SELECT kind,record_count FROM carbon_import_receipt WHERE sha256=?").bind(hash).first();
 if(receipt)return receipt.kind===kind&&receipt.record_count===rows.length?json({status:"already_imported",count:rows.length}):json({error:"Receipt mismatch"},409);
 if(!await sourceAllowed(db,"eex-carbon-review"))return json({error:"Source disabled"},403);
 const now=nowISO();
 // A pushed workbook revision may already be stored from an overlapping window: keep the first copy.
 const insert=autoApprove?"INSERT OR IGNORE INTO":"INSERT INTO";
 const statements=rows.map(r=>kind==="auctions"?db.prepare(insert+" carbon_auction_revision VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(r.id,r.sha256,r.date,r.auction,r.contract,r.time_raw,r.status,r.price,r.volume,r.revenue,r.bids,r.cover_ratio,r.source,r.row,now):db.prepare("INSERT INTO carbon_allocation_revision VALUES(?,?,?,?,?)").bind(r.auction_id,r.workbook_sha256,r.allocation_code,r.revenue_eur,r.method));
 const approved=autoApprove?rows.filter(r=>carbonAutoApprovable(r)):[];
 for(const r of approved)statements.push(db.prepare("INSERT INTO carbon_approved_revision(auction_id,workbook_sha256,reviewed_at) VALUES(?,?,?) ON CONFLICT(auction_id) DO UPDATE SET workbook_sha256=excluded.workbook_sha256,reviewed_at=excluded.reviewed_at").bind(r.id,r.sha256,now));
 statements.push(db.prepare("INSERT INTO carbon_import_receipt VALUES(?,?,?,?)").bind(hash,kind,rows.length,now));
 await db.batch(statements);
 return json(autoApprove?{status:"imported",count:rows.length,approved:approved.length}:{status:"imported",count:rows.length});
}
function parseFan(html,year,month){
 if(typeof html!=="string"||html.length>1048576)throw Error("HTML size");
 const clean=s=>s.replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi,"").replace(/<[^>]*>/g,"").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").trim().replace(/\s+/g," ");
 const header=["Date","Market Price","Net Asset Value","Bid/Ask Midpoint","Volume","Net Assets"];
 const tables=[],stack=[];
 for(const token of html.matchAll(/<!--[\s\S]*?-->|<[^>]+>|[^<]+/g)){
  const x=token[0],tag=x.match(/^<\s*(\/?)\s*([a-z0-9]+)/i);
  if(!tag){if(stack.length){const t=stack.at(-1);if(t.cell&&!t.sup)t.cell.push(x);}continue;}
  const end=tag[1]==="/",name=tag[2].toLowerCase();
  if(name==="table"&&!end){stack.push({rows:[],row:null,cell:null,sup:0});continue;}
  if(!stack.length)continue;
  const t=stack.at(-1);
  if(name==="table"&&end){tables.push(stack.pop().rows);continue;}
  if(name==="tr"){if(!end)t.row=[];else if(t.row){t.rows.push(t.row);t.row=null;}continue;}
  if(name==="td"||name==="th"){if(!end&&t.row)t.cell=[];else if(end&&t.cell&&t.row){t.row.push(clean(t.cell.join("")));t.cell=null;}continue;}
  if(name==="sup")t.sup=Math.max(0,t.sup+(end?-1:1));
 }
 const matching=tables.filter(t=>t.some(r=>JSON.stringify(r)===JSON.stringify(header)));
 if(matching.length!==1)throw Error("Ambiguous or missing table");
 const rows=matching[0];
 const starts=rows.map((r,i)=>JSON.stringify(r)===JSON.stringify(header)?i:-1).filter(i=>i>=0);
 if(starts.length!==1)throw Error("Ambiguous or missing header");
 const out=new Map(),metrics=["MARKET-CLOSE","NAV","MIDPOINT","VOLUME","NET-ASSETS"];
 for(const r of rows.slice(starts[0]+1)){
  if(r.length!==6||!/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(r[0]))break;
  const [m,d,y]=r[0].split("/").map(Number),date=new Date(Date.UTC(y,m-1,d));
  if(y!==year||m!==month||date.getUTCDate()!==d)throw Error("Invalid date");
  for(let i=0;i<5;i++){const raw=r[i+1];if(["","N/A","--"].includes(raw))continue;
   if(!/^\$?[0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?$/.test(raw))throw Error("Invalid number");
   const value=Number(raw.replace(/[$,]/g,""));if(!Number.isFinite(value)||(i<3&&value<=0)||(i===3&&!Number.isSafeInteger(value)))throw Error("Invalid metric");
   const series_id="ETF-FAN-"+metrics[i],day=date.toISOString().slice(0,10),key=series_id+"|"+day;
   if(out.has(key)&&out.get(key).value!==value)throw Error("Conflicting record");
   out.set(key,{series_id,date:day,value,unit:i===3?"shares":"USD",raw,precision:"reported"});
  }
 }
 if(!out.size)throw Error("No observations");
 return [...out.values()];
}
async function collectFan(year,month,permission,fetcher=fetch){
 if(!permission||permission.enabled!==1||permission.collection_allowed!==1||permission.retention_allowed!==1)return {status:"disabled",rows:[]};
 if(!Number.isInteger(year)||year<2008||year>new Date().getUTCFullYear()||!Number.isInteger(month)||month<1||month>12)throw Error("Invalid month");
 const url=new URL("https://www.ftportfolios.com/Retail/Etf/EtfPriceHistory.aspx");
 url.searchParams.set("Print","Y");url.searchParams.set("Ticker","FAN");url.searchParams.set("begin",month+"/1/"+year);
 const response=await fetcher(url.toString(),{redirect:"error",signal:AbortSignal.timeout(20000)});
 if(!response.ok||!response.body)throw Error("Issuer response rejected");
 const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});let size=0,html="",chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1048576)throw Error("Response too large");chunks.push(value);html+=decoder.decode(value,{stream:true});}html+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");return {status:"validated",source_url:url.toString(),rows:parseFan(html,year,month).map(r=>({...r,source_url:url.toString(),source_sha256:hash}))};
}
async function collectFanMonth(env,year,month,trigger="manual"){
 const db=database(env),source="first-trust-etf-review";
 if(!await sourceAllowed(db,source))return {source,status:"disabled"};
 if(!Number.isInteger(year)||year<2008||!Number.isInteger(month)||month<1||month>12||Date.UTC(year,month-1,1)>Date.now())return {source,status:"invalid_month"};
 const owner=crypto.randomUUID(),started=Date.now(),now=nowISO();
 const claim=await db.prepare("INSERT INTO market_collection_lock(source_id,owner,expires_ms) VALUES(?,?,?) ON CONFLICT(source_id) DO UPDATE SET owner=excluded.owner,expires_ms=excluded.expires_ms WHERE market_collection_lock.expires_ms<=?").bind(source,owner,started+900000,started).run();
 if(claim.meta.changes!==1)return {source,status:"busy"};
 try{
 const series=(await db.prepare("SELECT * FROM market_series WHERE source_id=? AND enabled=1").bind(source).all()).results;
 if(!series.length)return {source,status:"no_series"};
 await db.batch([db.prepare("INSERT INTO market_collection_runs(run_id,source_id,started_at,status) VALUES(?,?,?,?)").bind(owner,source,now,"running"),db.prepare("INSERT INTO market_run_details(run_id,trigger_type,series_count) VALUES(?,?,?)").bind(owner,trigger,series.length)]);
 const results=[],errors=[];let received=0,written=0,revoked=false;
 try{
 if(!await sourceAllowed(db,source))revoked=true;
 else{
 const data=await collectFan(year,month,{enabled:1,collection_allowed:1,retention_allowed:1});
 for(const s of series){
  if(!await sourceAllowed(db,source)){revoked=true;break;}
  try{
   const current=await db.prepare("SELECT enabled,unit FROM market_series WHERE series_id=? AND source_id=?").bind(s.series_id,source).first();
   if(!current||current.enabled!==1)continue;
   const rows=data.rows.filter(r=>r.series_id===s.series_id);
   if(!rows.length||rows.some(r=>r.unit!==current.unit))throw Error("ETF series mismatch");
   received+=rows.length;const batch=await storeEvidenceRows(db,s.series_id,rows,nowISO());const count=batch.filter((_,i)=>i%2===0).reduce((n,r)=>n+(r.meta?.changes||0),0);const result=await storeRows(env,s,rows.map(r=>[r.date,r.value]),nowISO(),true);results.push({...result,written:count});written+=count;
  }catch(e){errors.push(s.series_id+": "+errorText(e));}
 }
 }
 }catch(e){errors.push(errorText(e));}
 const succeeded=results.length,failed=series.length-succeeded,status=revoked?"permission_revoked":failed===0?"success":succeeded?"partial":"failed";
 await db.batch([db.prepare("UPDATE market_collection_runs SET completed_at=?,status=?,rows_received=?,rows_written=?,error_message=? WHERE run_id=?").bind(nowISO(),status,received,written,errors.join("; ").slice(0,2000)||null,owner),db.prepare("UPDATE market_run_details SET succeeded=?,failed=?,duration_ms=? WHERE run_id=?").bind(succeeded,failed,Date.now()-started,owner)]);
 return {source,status,year,month,run_id:owner,results,succeeded,failed,received,written};
 }finally{await db.prepare("DELETE FROM market_collection_lock WHERE source_id=? AND owner=?").bind(source,owner).run();}
}
function normalizeValuation(ticker,date,fields){
 const metrics={URA:["NAV","MARKET-PRICE","NET-ASSETS","SHARES-OUTSTANDING"],KRBN:["NAV","MARKET-PRICE","NET-ASSETS","SHARES-OUTSTANDING"],BDRY:["NAV","MARKET-CLOSE","NET-ASSETS","SHARES-OUTSTANDING"]};
 if(!metrics[ticker]||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error("Invalid identity/date");
 return metrics[ticker].map(metric=>{
 const raw=fields[metric];if(typeof raw!=="string")throw Error("Missing metric");
 const m=raw.trim().match(/^\$?([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)(?:\s*(B|M|billion|million))?$/i);
 if(!m)throw Error("Invalid metric");
 const scale=m[2]?(/^b/i.test(m[2])?1e9:1e6):1;
 if(scale!==1&&metric!=="NET-ASSETS")throw Error("Unexpected scale");
 const value=Number(m[1].replace(/,/g,""))*scale;
 if(!Number.isFinite(value)||value<=0||(metric==="SHARES-OUTSTANDING"&&!Number.isSafeInteger(value)))throw Error("Invalid value");
 return {series_id:"ETF-"+ticker+"-"+metric,date,value,unit:metric==="SHARES-OUTSTANDING"?"shares":"USD",raw,precision:scale===1?"reported":"rounded"};
 });
}
function tokens(html){
 return html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,"").split(/<[^>]*>/).map(s=>s.replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/&#36;/g,"$").trim().replace(/\s+/g," ")).filter(Boolean);
}
function section(a,start,end){const i=a.indexOf(start);if(i<0)throw Error("Missing section "+start);const j=a.indexOf(end,i+1);if(j<0)throw Error("Missing end "+end);return a.slice(i,j);}
function field(a,label){const hits=a.map((x,i)=>x===label?i:-1).filter(i=>i>=0);if(hits.length!==1||!a[hits[0]+1])throw Error("Missing or ambiguous "+label);return a[hits[0]+1];}
function date(a){const m=a.join(" ").match(/Data as of\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/);if(!m)throw Error("Missing date");return m[3]+"-"+m[1].padStart(2,"0")+"-"+m[2].padStart(2,"0");}
function parseIssuer(ticker,html){
 const a=tokens(html);let fund,price,fields;
 if(ticker==="KRBN"){
 fund=section(a,"Fund Details","Daily Performance");price=section(a,"Daily Net Asset Value (NAV) and Market Price","Daily Premium Discount");
 if(field(fund,"Ticker")!==ticker)throw Error("Ticker mismatch");
 const i=a.indexOf("Daily Net Asset Value (NAV) and Market Price");price=[...a.slice(i-2,i),...price];
 fields={"NAV":field(price,"NAV"),"MARKET-PRICE":field(price,"Market Price"),"NET-ASSETS":field(fund,"Net Assets"),"SHARES-OUTSTANDING":field(fund,"Shares Outstanding")};
 }else if(ticker==="BDRY"){
 fund=section(a,"Key Information","Month-End");price=section(a,"NAV/Market Price","Premium/Discount History");
 if(field(fund,"Ticker")!==ticker)throw Error("Ticker mismatch");
 fields={"NAV":field(price,"Net Asset Value:"),"MARKET-CLOSE":field(price,"Closing Price:"),"NET-ASSETS":field(fund,"Net Assets"),"SHARES-OUTSTANDING":field(fund,"Shares Outstanding")};
 }else throw Error("Unsupported ticker");
 const fd=date(fund),pd=date(price);
 return normalizeValuation(ticker,pd,fields).map(r=>({...r,date:r.series_id.endsWith("NET-ASSETS")||r.series_id.endsWith("SHARES-OUTSTANDING")?fd:pd}));
}
const sources={KRBN:"https://kraneshares.com/etf/krbn/",BDRY:"https://amplifyetfs.com/bdry/"};
async function collectIssuer(ticker,permission,fetcher=fetch){
 if(!Object.hasOwn(sources,ticker))throw Error("Unknown issuer");
 if(!permission||permission.enabled!==1||permission.collection_allowed!==1||permission.retention_allowed!==1)return {status:"disabled",rows:[]};
 const url=sources[ticker],response=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(20000)});
 if(!response.ok||!response.body)throw Error("Issuer HTTP "+response.status);
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4194304)throw Error("Response too large");chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
 const raw=new Uint8Array(size);let offset=0;for(const c of chunks){raw.set(c,offset);offset+=c.byteLength;}
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",raw)),x=>x.toString(16).padStart(2,"0")).join("");
 const rows=parseIssuer(ticker,new TextDecoder("utf-8",{fatal:true}).decode(raw));
 for(const r of rows){if(!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!Number.isFinite(Date.parse(r.date))||new Date(r.date).toISOString().slice(0,10)!==r.date||r.date>new Date().toISOString().slice(0,10))throw Error("Invalid reporting date");}
 return {status:"validated",rows:rows.map(r=>({...r,source_url:url,source_sha256:hash}))};
}
async function storeEvidenceRows(db,id,rows,now){
 if(!Array.isArray(rows)||!rows.length||rows.length>40)throw Error("Invalid evidence batch");
 const statements=[];
 for(const r of rows){
 if(r.series_id!==id||!Number.isFinite(r.value)||typeof r.raw!=="string"||!["reported","rounded"].includes(r.precision)||!/^[a-f0-9]{64}$/.test(r.source_sha256)||!/^https:\/\//.test(r.source_url))throw Error("Invalid evidence");
 statements.push(db.prepare("INSERT INTO market_observations(series_id,observation_date,value,retrieved_at) VALUES(?,?,?,?) ON CONFLICT(series_id,observation_date) DO UPDATE SET value=excluded.value,retrieved_at=excluded.retrieved_at,revision=market_observations.revision+1 WHERE market_observations.value IS NOT excluded.value").bind(id,r.date,r.value,now));
 statements.push(db.prepare("INSERT INTO market_observation_evidence(series_id,observation_date,revision,raw_value,normalized_value,precision,source_url,source_sha256,retrieved_at) SELECT series_id,observation_date,revision,?,?,?,?,?,? FROM market_observations WHERE series_id=? AND observation_date=? ON CONFLICT(series_id,observation_date,revision,source_sha256) DO NOTHING").bind(r.raw,r.value,r.precision,r.source_url,r.source_sha256,now,id,r.date));
 }
 return db.batch(statements);
}
const tanMetrics={nav:["NAV","USD"],marketValue:["MARKET-VALUE","USD"],sharesOutstanding:["SHARES-OUTSTANDING","shares"],closingPrice:["MARKET-CLOSE","USD"],openingPrice:["MARKET-OPEN","USD"],oneDayNetAssetValueChangePercent:["NAV-CHANGE","percent"],"30dayAverageTradingVolume":["AVERAGE-VOLUME-30D","shares"],previousDayTradingVolume:["VOLUME","shares"],bidAskMidpoint:["MIDPOINT","USD"],bidAskMidpointPremiumDiscount:["MIDPOINT-PREMIUM","USD"],bidAskMidpointPremiumDiscountPercentage:["MIDPOINT-PREMIUM-PCT","percent"]};
function tanDate(d){if(typeof d!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d||d>new Date().toISOString().slice(0,10))throw Error("Invalid date");return d;}
function parseTan(obj,kind){
 if(obj.cusip!=="46138G706"||obj.currency!=="USD")throw Error("Identity mismatch");
 const rows=[];
 function add(id,unit,value,d){if(typeof value!=="number"||!Number.isFinite(value)||(unit==="shares"&&(!Number.isSafeInteger(value)||value<0))||(["NAV","MARKET-VALUE","MARKET-CLOSE","MARKET-OPEN","MIDPOINT"].includes(id)&&value<=0))throw Error("Invalid "+id);rows.push({series_id:"ETF-TAN-"+id,date:tanDate(d),value,unit,raw:String(value),precision:"reported"});}
 if(kind==="prices"){for(const [key,[id,unit]] of Object.entries(tanMetrics))add(id,unit,obj[key],key==="openingPrice"?obj.openingPriceEffectiveBusinessDate:obj.effectiveDate);}
 else if(kind==="keyStats"){for(const [name,id] of [["ytd","YTD"],["secYield30Day","SEC-YIELD-30D"]]){const a=obj.keyStats.filter(x=>x.name===name);if(a.length!==1)throw Error("Missing or duplicate "+name);add(id,"percent",a[0].value,a[0].asOfDate);}}
 else throw Error("Unknown response");
 return rows;
}
const tanBase="https://dng-api.invesco.com/cache/v1/accounts/en_US/shareclasses/46138G706/";
const endpoints={prices:tanBase+"prices?idType=cusip&variationType=priceListing&productType=ETF&productSubType=ETF",keyStats:tanBase+"keyStats?idType=cusip&productType=ETF"};
async function collectTan(permission,fetcher=fetch){
 if(!permission||permission.enabled!==1||permission.collection_allowed!==1||permission.retention_allowed!==1)return {status:"disabled",rows:[],errors:[]};
 const rows=[],errors=[];
 for(const [kind,url] of Object.entries(endpoints)){
 try{
 const res=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(20000),headers:{Accept:"application/json"}});
 if(!res.ok||!res.body)throw Error("HTTP "+res.status);
 const reader=res.body.getReader(),chunks=[];let n=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>65536)throw Error("Response too large");chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
 const raw=new Uint8Array(n);let offset=0;for(const c of chunks){raw.set(c,offset);offset+=c.byteLength;}
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",raw)),x=>x.toString(16).padStart(2,"0")).join("");
 const parsed=parseTan(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw)),kind);
 rows.push(...parsed.map(r=>({...r,source_url:url,source_sha256:hash})));
 }catch(e){errors.push({kind,error:String(e.message)});}
 }
 return {status:errors.length?(rows.length?"partial":"failed"):"validated",rows,errors};
}
async function collectIssuerMarket(env,ticker,trigger="manual"){
 const db=database(env),source=({KRBN:"kraneshares-etf-review",BDRY:"amplify-etf-review",TAN:"invesco-etf-review"})[ticker];
 if(!source)throw Error("Unknown issuer");
 if(!await sourceAllowed(db,source))return {source,status:"disabled"};
 const owner=crypto.randomUUID(),now=Date.now();
 const claim=await db.prepare("INSERT INTO market_collection_lock(source_id,owner,expires_ms) VALUES(?,?,?) ON CONFLICT(source_id) DO UPDATE SET owner=excluded.owner,expires_ms=excluded.expires_ms WHERE market_collection_lock.expires_ms<=?").bind(source,owner,now+900000,now).run();
 if(claim.meta.changes!==1)return {source,status:"busy"};
 try{
 const series=(await db.prepare("SELECT * FROM market_series WHERE source_id=? AND enabled=1").bind(source).all()).results;
 if(!series.length)return {source,status:"no_series"};
 await db.batch([db.prepare("INSERT INTO market_collection_runs(run_id,source_id,started_at,status) VALUES(?,?,?,?)").bind(owner,source,nowISO(),"running"),db.prepare("INSERT INTO market_run_details(run_id,trigger_type,series_count) VALUES(?,?,?)").bind(owner,trigger,series.length)]);
 const results=[],errors=[];let received=0,written=0,revoked=false;
 try{
 if(!await sourceAllowed(db,source))revoked=true;
 else{
 const permission={enabled:1,collection_allowed:1,retention_allowed:1}; const data=ticker==="TAN"?await collectTan(permission,async (url,options)=>{if(!await sourceAllowed(db,source))throw Error("Permission revoked");return fetch(url,options);}):await collectIssuer(ticker,permission); if(data.errors)errors.push(...data.errors.map(e=>e.kind+": "+e.error));
 for(const s of series){
 if(!await sourceAllowed(db,source)){revoked=true;break;}
 try{
 const current=await db.prepare("SELECT enabled,unit FROM market_series WHERE series_id=? AND source_id=?").bind(s.series_id,source).first();
 if(!current||current.enabled!==1)continue;
 const rows=data.rows.filter(r=>r.series_id===s.series_id);
 if(!rows.length||rows.some(r=>r.unit!==current.unit))throw Error("Issuer series mismatch");
 received+=rows.length;
 const batch=await storeEvidenceRows(db,s.series_id,rows,nowISO());
 written+=batch.filter((_,i)=>i%2===0).reduce((n,r)=>n+(r.meta?.changes||0),0);
 results.push(await storeRows(env,s,rows.map(r=>[r.date,r.value]),nowISO(),true));
 }catch(e){errors.push(s.series_id+": "+errorText(e));}
 }
 }
 }catch(e){errors.push(errorText(e));}
 const succeeded=results.length,failed=series.length-succeeded,status=revoked?"permission_revoked":failed===0?"success":succeeded?"partial":"failed";
 await db.batch([db.prepare("UPDATE market_collection_runs SET completed_at=?,status=?,rows_received=?,rows_written=?,error_message=? WHERE run_id=?").bind(nowISO(),status,received,written,errors.join("; ").slice(0,2000)||null,owner),db.prepare("UPDATE market_run_details SET succeeded=?,failed=?,duration_ms=? WHERE run_id=?").bind(succeeded,failed,Date.now()-now,owner)]);
 return {source,status,results,succeeded,failed,received,written};
 }finally{await db.prepare("DELETE FROM market_collection_lock WHERE source_id=? AND owner=?").bind(source,owner).run();}
}
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    const path=url.pathname;
    const method=request.method;
    if(path==="/import/fuel") return ingestInternationalFuel(request,env);
    if(path==="/import/eia") return ingestPushed(request,env,"eia");
    if(path==="/import/energinet") return ingestPushed(request,env,"energinet");
    if(path==="/import/carbon/push") return pushCarbonBatch(request,env);
    if(path==="/import/fuel/archive") return archiveInternationalFuel(request,env);
    if(path.startsWith("/api/v1/")) {
      const auth=request.headers.get("Authorization");
      const admin=Boolean(env.ADMIN_TOKEN && auth==="Bearer "+env.ADMIN_TOKEN);
      const energy=Boolean(env.ENERGY_READ_TOKEN && env.ENERGY_READ_TOKEN!==env.ADMIN_TOKEN && auth==="Bearer "+env.ENERGY_READ_TOKEN);
      if(!admin && !energy)return json({error:"Unauthorized"},401);
      if(!admin){
        const ids=new Set(["OIL-BRENT","OIL-WTI","GAS-HENRY-HUB","FUEL-HEATING-OIL","FUEL-GASOLINE","FX-USD-NOK","FX-EUR-NOK","FX-EUR-GBP","FX-EUR-USD","SSB-FUEL-PETROL95","SSB-FUEL-DIESEL",...ECONOMICS_MARKET_SERIES]);
        if(method!=="GET")return json({error:"Forbidden"},403);
        if(path==="/api/v1/history"){
          const q=url.searchParams.getAll("series");
          if(q.length!==1 || !ids.has(q[0]))return json({error:"Forbidden"},403);
        }else if(path==="/api/v1/statistical/history"){
          // CE01: only the statistical series the economics models use
          const q=url.searchParams.getAll("series");
          if(q.length!==1||!ECONOMICS_STATISTICAL_SERIES.has(q[0]))return json({error:"Forbidden"},403);
        }else if(path==="/api/v1/statistical/batch/latest"){
          const q=url.searchParams.getAll("series");
          if(!q.length||q.some(x=>!ECONOMICS_STATISTICAL_SERIES.has(x)))return json({error:"Forbidden"},403);
        }else if(ECONOMICS_ROUTES.has(path)){
          // CE12: read-only economics results; inputs pass the same publication gates
        }else if(INTL_FUEL_ROUTES.has(path)){
          // read-only international fuel tables; publication gate checked in the module
        }else if(path==="/api/v1/fuel/stations"||path==="/api/v1/fuel/prices"||path==="/api/v1/fuel/history"){
          if(method!=="GET")return json({error:"Forbidden"},403);
        }else if(path==="/api/v1/batch/latest"){
          const q=url.searchParams.getAll("series");
          if(!q.length || q.some(x=>!ids.has(x)))return json({error:"Forbidden"},403);
        }else return json({error:"Forbidden"},403);
      }
      if(ECONOMICS_ROUTES.has(path)){
        if(method!=="GET")return json({error:"Method not allowed"},405);
        try { return await readEconomics(url,{prepare:q=>database(env).prepare(q)}); } catch(e) { return json({error:e.status?e.message:"Data unavailable"},e.status||503); }
      }
      if(INTL_FUEL_ROUTES.has(path)){
        if(method!=="GET")return json({error:"Method not allowed"},405);
        try { return await readInternational(url,database(env)); } catch(e) { return json({error:"Data unavailable"},503); }
      }
      try { return await publicData(request,env,url); } catch(e) { return json({error:"Data unavailable"},503); }
    }

    if(path==="/" && method==="GET") {
      return json({
        service:"Nordl Market Data Engine",
        version:VERSION,
        status:"online",
        adapters:Object.keys(ADAPTERS)
      });
    }

    if(
      !env.ADMIN_TOKEN ||
      request.headers.get("Authorization")
        !== "Bearer "+env.ADMIN_TOKEN
    ) {
      return json({
        error:"Unauthorized"
      },401);
    }

    try {
      const db=database(env);
      if(path==="/collect/station-fuel" && method==="POST") return json(await collectStationFuel(env,"manual"));
      if(path==="/collect/issuer-etf" && method==="POST") return json(await collectIssuerMarket(env,url.searchParams.get("ticker")));
      if(path==="/collect/fan" && method==="POST") return json(await collectFanMonth(env,Number(url.searchParams.get("year")),Number(url.searchParams.get("month"))));
      if(path==="/import/carbon" && method==="POST") return await importCarbonBatch(request,env);
      if(path==="/collect/regional-gas" && method==="POST") return json(await collectRegionalGas(env));

      if(
        path==="/health" &&
        method==="GET"
      ) {
        return json(await health(env));
      }

      if(
        path==="/diagnostics" &&
        method==="GET"
      ) {
        const test=await db.prepare(
          "SELECT 1 AS connected"
        ).first();

        return json({
          version:VERSION,
          database_connected:
            test?.connected===1,
          admin_token_configured:
            Boolean(env.ADMIN_TOKEN),
          automatic_collection:
            env.AUTO_COLLECT==="true",
          adapters:Object.keys(ADAPTERS),
          max_series_per_provider:MAX_SERIES,
          retries:MAX_RETRIES
        });
      }

      if(
        path==="/collect" &&
        method==="POST"
      ) {
        const source=
          url.searchParams.get("source")
          || "norges-bank";

        const days=Number(
          url.searchParams.get("days")
          || 30
        );

        const offset=Number(
          url.searchParams.get("offset")
          || 0
        );

        const allPages=
          url.searchParams.get("all")!=="0";

        const singleSeries=
          url.searchParams.get("series");
        const from=url.searchParams.get("from");
        const to=url.searchParams.get("to");
        let range=null;
        if(from!==null || to!==null){
          if(!singleSeries || !Object.hasOwn(ADAPTERS,source) || offset!==0 || !validDate(from) || !validDate(to) || from>to || to>isoDate(new Date()) || (Date.parse(to)-Date.parse(from))/86400000>=366 || url.searchParams.has("days")) return json({error:"Invalid historical range"},400);
          range={from,to};
        }

        if(
          !Number.isInteger(days) ||
          days<7 ||
          days>MAX_DAYS ||
          !Number.isInteger(offset) ||
          offset<0 ||
          offset>1000
        ) {
          return json({
            error:"Invalid collection parameters"
          },400);
        }

        if(source==="all") {
          if(
            days>30 ||
            offset!==0 ||
            singleSeries
          ) {
            return json({
              error:"Invalid combined run parameters"
            },400);
          }

          return json(
            await collectAll(
              env,days,"manual"
            )
          );
        }

        if(
          days>30 &&
          allPages &&
          !singleSeries
        ) {
          return json({
            error:
              "Use all=0 or a single series for backfill"
          },400);
        }

        return json(
          await collectSource(
            env,
            source,
            days,
            offset,
            "manual",
            allPages,
            singleSeries,range
          )
        );
      }

      if(
        path==="/runs" &&
        method==="GET"
      ) {
        return json(await runs(env));
      }

      if(
        path==="/freshness" &&
        method==="GET"
      ) {
        return json(
          await freshness(env)
        );
      }

      const queries={
        "/latest":`
          SELECT
            l.*,
            s.name,
            s.unit,
            s.category,
            s.frequency,
            s.source_id,
            s.observation_type
          FROM market_latest l
          JOIN market_series s
            ON l.series_id=s.series_id
          ORDER BY l.series_id
        `,
        "/series":`
          SELECT *
          FROM market_series
          ORDER BY series_id
        `,
        "/sources":`
          SELECT *
          FROM market_sources
          ORDER BY source_id
        `
      };

      if(
        method==="GET" &&
        Object.hasOwn(queries,path)
      ) {
        const result=await db.prepare(
          queries[path]
        ).all();

        return json(result.results);
      }

      return json({
        error:"Not found"
      },404);

    } catch(e) {
      console.error(errorText(e));

      return json({
        version:VERSION,
        status:"failed",
        error:errorText(e)
      },500);
    }
  },

  // ================================================
  // AUTOMATIC COLLECTION
  // ================================================

  async scheduled(controller,env,ctx) {
    if(env.AUTO_COLLECT!=="true") {
      console.log(
        "Automatic collection disabled"
      );
      return;
    }

    ctx.waitUntil(
      collectAll(env,14,"scheduled").then(async result=>{ const time=new Date(controller.scheduledTime); if(time.getUTCHours()===17) return {market:result,gas:await collectRegionalGas(env,"scheduled"),station_fuel:await collectStationFuel(env,"scheduled").catch(e=>({status:"failed",error:errorText(e)}))}; if(time.getUTCHours()===22){const etf=await collectFanMonth(env,time.getUTCFullYear(),time.getUTCMonth()+1,"scheduled"); const issuers=[];for(const ticker of ["KRBN","BDRY","TAN"]){try{issuers.push(await collectIssuerMarket(env,ticker,"scheduled"));}catch(e){issuers.push({ticker,status:"failed",error:errorText(e)});}} return {market:result,etf,issuers,station_fuel:await collectStationFuel(env,"scheduled").catch(e=>({status:"failed",error:errorText(e)}))};} return result; })
        .then(result=>{
          console.log(
            JSON.stringify(result)
          );
        })
        .catch(e=>{
          console.error(
            "Scheduled collection failed",
            errorText(e)
          );
          throw e;
        })
    );
  }
};