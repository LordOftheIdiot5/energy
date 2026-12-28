/* US grid (us-grid.html): one grid operator's day, from data/us-grid-v1.json (EIA-930, first figures). Only a file that passes validate() is shown.
 * No total for the country, no guess for what is missing, and no word on whether an operator has enough power.
 * The functions at the top draw nothing, so node can test them (tests/test_us_grid_browser.cjs). */
(function (g) {
  'use strict';
function validate(d){
 if(!d||d.schemaVersion!==1||d.source!=="U.S. Energy Information Administration, Form EIA-930"||d.dataStatus!=="preliminary_reported_values"||!Array.isArray(d.authorities)||d.authorityCount!==d.authorities.length||d.coreCount!==7||d.authorities.length>100||!/^\d{4}-\d\d-\d\d$/.test(d.date)||!/^[a-f0-9]{64}$/.test(d.sourceSha256))throw Error("Invalid EIA snapshot");
 const seen=new Set(),core=new Set();
 const start=Date.parse(d.date+"T00:00:00Z");
 const retrieved=Date.parse(d.retrievedAt),last=Date.parse(d.sourceLastHourEndingUtc);
 if(!Number.isFinite(start)||!Number.isFinite(retrieved)||!Number.isFinite(last)||start+86400000>Date.now()||retrieved>Date.now()+120000||last<start+86400000)throw Error("Invalid source date");
 for(const r of d.authorities){
  if(seen.has(r.code)||!/^[A-Z0-9]{2,8}$/.test(r.code)||r.date!==d.date||r.hours!==24||!Array.isArray(r.hourly)||r.hourly.length!==24||!Array.isArray(r.daily)||r.daily.length>14)throw Error("Invalid authority");
  seen.add(r.code);if(r.coreMarket)core.add(r.code);
  r.hourly.forEach((v,i)=>{if(Date.parse(v.hourEndingUtc)!==start+(i+1)*3600000||!Number.isFinite(v.demandMW)||v.demandMW<=0||!Number.isFinite(v.generationMW))throw Error("Invalid hour")});
 }
 if(["CISO","ERCO","ISNE","MISO","NYIS","PJM","SWPP"].some(c=>!core.has(c)))throw Error("Incomplete core day");
 return d
}
  const fin = v => typeof v === 'number' && Number.isFinite(v), n0 = v => Math.round(v).toLocaleString('en-GB'), n1 = v => (Math.abs(v) < 10 ? v.toFixed(1) : n0(v)), gw = v => n1(v / 1000) + ' GW', gwh = v => n1(v / 1000) + ' GWh';
  const day = s => new Date(s.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }), short = s => new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), month = s => day(s + '-01').replace(/^1 /, ''), clock = s => s.slice(11, 16);
  const NAME = { SOCO: 'Southern Company, the Southeast', TVA: 'Tennessee Valley Authority', FPL: 'Florida Power & Light', DUK: 'Duke Energy Carolinas', CPLE: 'Duke Energy Progress East', CPLW: 'Duke Energy Progress West', FPC: 'Duke Energy Florida', BPAT: 'Bonneville Power Administration', LDWP: 'Los Angeles Water and Power', AZPS: 'Arizona Public Service', SRP: 'Salt River Project, Arizona', NEVP: 'Nevada Power', PACE: 'PacifiCorp East', PACW: 'PacifiCorp West', PSCO: 'Public Service Company of Colorado', TEC: 'Tampa Electric', AECI: 'Associated Electric Cooperative', LGEE: 'Louisville Gas and Electric, Kentucky Utilities', SCEG: 'Dominion Energy South Carolina', SC: 'Santee Cooper, South Carolina', PSEI: 'Puget Sound Energy', PGE: 'Portland General Electric', IPCO: 'Idaho Power', BANC: 'Balancing Authority of Northern California', WACM: 'Western Area Power, Rocky Mountains', WALC: 'Western Area Power, Desert Southwest', WAUW: 'Western Area Power, Upper Great Plains', NWMT: 'NorthWestern Energy, Montana', JEA: 'JEA, Jacksonville', SCL: 'Seattle City Light', TPWR: 'Tacoma Power', AVA: 'Avista', PNM: 'Public Service Company of New Mexico', TEPC: 'Tucson Electric Power', EPE: 'El Paso Electric', TIDC: 'Turlock Irrigation District', IID: 'Imperial Irrigation District', TAL: 'City of Tallahassee', GVL: 'Gainesville', HST: 'City of Homestead', CHPD: 'Chelan County, Washington', DOPD: 'Douglas County, Washington', GCPD: 'Grant County, Washington', FMPP: 'Florida Municipal Power Pool', SEC: 'Seminole Electric Cooperative, Florida' };
  const PLACE = { PJM: 'PJM, from New Jersey to Chicago', MISO: 'MISO, the Midwest and south to Louisiana', ERCO: 'ERCOT, most of Texas', SWPP: 'SPP, the Great Plains', CISO: 'CAISO, most of California', NYIS: 'NYISO, New York State', ISNE: 'ISO New England' }, label = r => PLACE[r.code] || NAME[r.code] || r.name;
  const REGION = { CAL: 'California', CAR: 'The Carolinas', CENT: 'Central', FLA: 'Florida', MIDA: 'Mid-Atlantic', MIDW: 'Midwest', NE: 'New England', NW: 'Northwest', NY: 'New York', SE: 'Southeast', SW: 'Southwest', TEN: 'Tennessee', TEX: 'Texas' };
  // how far the use was from the forecast of the day before, or null when the forecast has holes
  const miss = r => (!fin(r.forecastErrorMWh) || !(r.forecastMWh > 0) ? null : { gwh: gwh(Math.abs(r.forecastErrorMWh)), text: `${(Math.abs(r.forecastErrorMWh) / r.forecastMWh * 100).toFixed(1)} % ${r.forecastErrorMWh < 0 ? 'less' : 'more'} than` });
  // wind and sun by hour for one operator, or null. A kind the operator does not report stays null, never zero; an hour with a hole stays a hole
  const KINDS = { wind: ['windWithoutStorageMW', 'windWithStorageMW'], sun: ['solarWithoutStorageMW', 'solarWithStorageMW'] };
  function windSun(d, r) {
    const p = d.renewableGeneration, a = p && p.schemaVersion === 1 && p.dataStatus === 'preliminary_reported_values' && p.units === 'MW' && p.date === d.date && p.sourceSha256 === d.sourceSha256 && Array.isArray(p.authorities) ? p.authorities.find(x => x.code === r.code) : null;
    if (!a || !Array.isArray(a.hourly) || a.hourly.length !== 24 || a.hourly.some((h, i) => h.hourEndingUtc !== r.hourly[i].hourEndingUtc)) return null;
    const one = keys => { const told = keys.filter(k => a.hourly.some(h => fin(h[k]))); if (!told.length) return null;
      const v = a.hourly.map(h => (told.every(k => fin(h[k])) ? told.reduce((q, k) => q + h[k], 0) : null)), whole = v.every(fin), sum = whole ? v.reduce((q, x) => q + x, 0) : null;
      return { v, sum, share: whole && r.generationMWh > 0 ? sum / r.generationMWh * 100 : null, store: told.includes(keys[1]) }; };
    const o = { wind: one(KINDS.wind), sun: one(KINDS.sun) }; return o.wind || o.sun ? o : null;
  }
  function windSunText(o) {
    const part = (q, w) => (!q ? `The operator reports no figure for ${w}.` : q.sum == null ? `Some hours have no figure for ${w}, so there is no sum for the day.` : q.v.every(x => x === 0) ? `The operator reports zero ${w} for the whole day.` : `${w === 'wind' ? 'Wind' : 'Sun'} made ${gwh(q.sum)}${q.share == null ? '' : `, ${q.share > 0 && q.share < 1 ? 'less than 1' : Math.round(q.share)} % of what was made in the area`}.`);
    return `${part(o.wind, 'wind')} ${part(o.sun, 'sun')}`;
  }
  const api = { validate, gw, gwh, miss, label, REGION, windSun, windSunText };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), P = g.NordlParts, esc = P.esc, S = { d: undefined, code: 'PJM', plans: undefined }, C = { use: 'var(--nl-hydro)', made: 'var(--nl-go)', plan: 'var(--nl-sun)' };
  { const q = (new URLSearchParams(location.search).get('operator') || '').toUpperCase(); if (/^[A-Z0-9]{2,8}$/.test(q)) S.code = q; }
  const now = () => S.d && S.d.authorities.find(r => r.code === S.code);
  function say() {
    const title = 'The US grid, operator by operator', r = now(); if (!r) return { title, lead: S.d === null ? 'We have no approved figures for the US grid right now.' : 'Loading the figures.' };
    return { title, lead: `${label(r)} used ${gwh(r.demandMWh)} of power on ${day(S.d.date)}. At the most it was ${gw(r.peakDemandMW)}, in the hour that ended at ${clock(r.peakHourEndingUtc)} UTC.`, fresh: `First figures from the operators, by EIA. They can be corrected later.`,
      figs: [[n1(r.peakDemandMW / 1000), 'GW', 'the highest use'], [n0(r.demandMWh / 1000), 'GWh', 'used that day'], [n0(r.generationMWh / 1000), 'GWh', 'made in the area']] };
  }
  const DOT = { building: '#59e5bd', built: '#c9a6ff' }; let dots = [];
  const frame = NordlMapFrame.create($('top'), { label: 'Power in the United States', detail: false, codes: () => ['US'], say, area: 'world',
    views: { now: { name: 'Power plants today', area: 'world', at: [-97, 38, 2.1], layers: ['plants'], say, note: 'The dots are power plants from an older worldwide list. The figures are for the operator you choose below. We have no map of the operators’ areas.' }, next: { name: 'Being built', area: 'world', at: [-97, 38, 2.1], layers: ['plans'], say: sayNext } },
    extra: { plans: { name: 'Being built', marks: () => dots, key: [[DOT.building, 'Being built'], [DOT.built, 'Built, not yet in use']], note: 'One dot a project, from the EIA’s list of new power plants.' } },
    country: () => ({ now: false, notes: ['We do not add the operators up: some have no complete figures for the day.'] }), intro: () => '<p>Choose an operator below the map to see its day.</p>', lost: () => (S.plans === null ? '<p>The list of new power plants could not be loaded.</p>' : '') });
  const sums = () => { const o = {}; for (const r of S.plans ? S.plans.rows : []) { const q = o[r[5]] || (o[r[5]] = { n: 0, power: 0, store: 0 }); q.n++; q[/battery|storage/.test(r[3]) ? 'store' : 'power'] += r[4] || 0; } return o; };
  function sayNext() { const b = S.plans && sums().building; if (!b) return { title: 'New power plants in the US', lead: S.plans === null ? 'The list could not be loaded.' : 'Loading the list.' }; return { title: 'New power plants in the US', lead: `${n0(b.n)} projects are being built. They can make ${gw(b.power)}, and store or give back ${gw(b.store)}.`, fresh: `EIA’s list for ${month(S.plans.release)}. The owners report it themselves.`, figs: [[n0(b.power / 1000), 'GW', 'that makes power'], [n0(b.store / 1000), 'GW', 'of storage, kept apart']] }; }

  function choices() {   // the seven large markets first. Filled here from the list each time, so going back never leaves it empty
    const s = $('authority'), l = S.d.authorities.slice().sort((a, b) => Number(b.coreMarket) - Number(a.coreMarket) || label(a).localeCompare(label(b))); if (!now()) S.code = 'PJM';
    const opt = r => `<option value="${esc(r.code)}">${esc(label(r))}</option>`; if (s.options.length !== l.length) s.innerHTML = `<optgroup label="The seven large markets">${l.filter(r => r.coreMarket).map(opt).join('')}</optgroup><optgroup label="Other operators">${l.filter(r => !r.coreMarket).map(opt).join('')}</optgroup>`; s.disabled = false; s.value = S.code;
  }
  function draw() {
    frame.update(); if (!S.d) { if (S.d === null) { $('status').textContent = 'No approved figures for the US grid are here right now. We show nothing instead of a guess. EIA has its own page, linked at the bottom.'; for (const i of ['usAnswer', 'usHours', 'usWind', 'usWindSay', 'usWindSrc', 'usDays', 'usTop', 'usTable', 'usAll']) $(i).innerHTML = ''; $('authority').disabled = true; $('authority').innerHTML = '<option>Not available</option>'; $('usAgain').hidden = false; } return; }
    choices(); $('usAgain').hidden = true; const r = now(), h = r.hourly, off = miss(r);
    $('usAnswer').innerHTML = `<p class="np-big"><b>${esc(label(r))} used ${gwh(r.demandMWh)} on ${day(S.d.date)}.</b> ${off ? `That was ${off.text} the operator had expected the day before.` : 'The operator gave no complete forecast for the day.'}</p><div class="np-figs"><div><b>${gw(r.peakDemandMW)}</b><span>highest use</span><small>In the hour that ended at ${clock(r.peakHourEndingUtc)} UTC.</small></div><div><b>${gwh(r.demandMWh)}</b><span>used in 24 hours</span></div><div><b>${gwh(r.generationMWh)}</b><span>made in the area</span><small>The difference is traded with neighbours. The figures do not always add up.</small></div>${off ? `<div><b>${off.gwh}</b><span>away from the forecast</span><small>This is not a lack of power.</small></div>` : ''}</div>`;
    P.plot($('usHours'), { n: 24, label: `${label(r)}: power by the hour, GW`, start: h.findIndex(x => x.hourEndingUtc === r.peakHourEndingUtc), series: [{ v: h.map(x => x.demandMW / 1000), c: C.use, w: 3 }, { v: h.map(x => x.generationMW / 1000), c: C.made }, { v: h.map(x => (fin(x.forecastMW) ? x.forecastMW / 1000 : null)), c: C.plan, d: '7 5' }], ticks: h.map((x, i) => [i, clock(x.hourEndingUtc)]).filter((q, i) => i % 6 === 5 || !i),
      say: i => `<b>The hour to ${clock(h[i].hourEndingUtc)} UTC</b>: used ${gw(h[i].demandMW)}, made ${gw(h[i].generationMW)}, forecast ${fin(h[i].forecastMW) ? gw(h[i].forecastMW) : 'not given'}.` });
    const W = windSun(S.d, r), mw = (q, i) => (q && fin(q.v[i]) ? gw(q.v[i]) : 'not given'); $('usWindKey').hidden = !W;
    $('usWindSay').innerHTML = W ? `<b>${esc(windSunText(W))}</b>` : 'We have no wind or sun figures for this operator that day.';
    if (W) P.plot($('usWind'), { n: 24, label: `${label(r)}: wind and sun by the hour, GW`, start: 23, series: [W.wind && { v: W.wind.v.map(x => (x == null ? null : x / 1000)), c: C.use, w: 3 }, W.sun && { v: W.sun.v.map(x => (x == null ? null : x / 1000)), c: C.plan, w: 3 }].filter(Boolean), ticks: h.map((x, i) => [i, clock(x.hourEndingUtc)]).filter((q, i) => i % 6 === 5 || !i),
      say: i => `<b>The hour to ${clock(h[i].hourEndingUtc)} UTC</b>: wind ${mw(W.wind, i)}, sun ${mw(W.sun, i)}.` }); else $('usWind').innerHTML = '';
    $('usWindSrc').textContent = `GW, as the operator reports it.${W && ((W.sun && W.sun.store) || (W.wind && W.wind.store)) ? ' Plants built together with batteries are counted in. Their figure can go below zero while the batteries charge.' : ''} Small solar panels on roofs are normally not in these figures.`;
    const D = r.daily; P.plot($('usDays'), { n: D.length, label: `${label(r)}: power by the day, GWh`, start: D.length - 1, series: [{ v: D.map(x => x.demandMWh / 1000), c: C.use, bars: true }, { v: D.map(x => x.generationMWh / 1000), c: C.made }], ticks: D.map((x, i) => [i, short(x.date)]).filter((q, i) => i % 3 === 0), say: i => `<b>${day(D[i].date)}</b>: used ${gwh(D[i].demandMWh)}, made ${gwh(D[i].generationMWh)}.` });
    $('usTable').innerHTML = P.table(`${esc(label(r))}, ${day(S.d.date)}, MW`, ['Hour to, UTC', 'Used', 'Forecast', 'Made', 'Wind', 'Sun', 'Exchange, as EIA gives it'], h.map((x, i) => [clock(x.hourEndingUtc), x.demandMW, x.forecastMW, x.generationMW, W && W.wind && W.wind.v[i], W && W.sun && W.sun.v[i], x.interchangeMW].map((v, i) => (i ? fin(v) ? n0(v) : 'not given' : v))));
    const l = S.d.authorities.slice().sort((a, b) => b.peakDemandMW - a.peakDemandMW); $('usTop').innerHTML = P.rank(l.slice(0, 10).map(q => [label(q), q.peakDemandMW, gw(q.peakDemandMW), q.code === r.code ? 'var(--nl-sun)' : C.use]));
    $('usAll').innerHTML = P.table(`All ${l.length} operators with complete figures, ${day(S.d.date)}`, ['Operator', 'Part of the country', 'Highest use, GW', 'Used, GWh', 'Made, GWh'], l.map(q => [esc(label(q)), esc(REGION[q.region] || q.region), n1(q.peakDemandMW / 1000), n0(q.demandMWh / 1000), n0(q.generationMWh / 1000)]));
    const age = (Date.now() - Date.parse(S.d.date + 'T00:00:00Z')) / 864e5, hours = Math.max(0, Math.floor((Date.now() - Date.parse(S.d.retrievedAt)) / 36e5));
    $('status').textContent = `${age > 3 ? 'These figures are older than usual. ' : ''}The newest day with all 24 hours is ${day(S.d.date)}. We fetched it ${hours < 2 ? 'within the last two hours' : hours + ' hours ago'}.${hours >= 36 ? ' A new fetch is overdue, so we show the last approved figures.' : ''}`;
    const b = sums(), q = b.building; $('usNew').innerHTML = q ? `<p class="np-big"><b>${n0(q.n)} power and storage projects are being built.</b> They can make ${gw(q.power)}, and store or give back ${gw(q.store)}. ${b.built ? `${n0(b.built.n)} more are built, but not yet in use.` : ''}</p><p><a class="nl-more" href="planned-projects.html?area=us">See the projects</a></p><p class="nl-src">EIA’s list for ${month(S.plans.release)}, reported by the owners. The list has no operator for each project, so we cannot say how much is in one operator’s area.</p>` : S.plans === null ? '<p class="np-none">The list of new power plants could not be loaded.</p>' : '<p>Loading the list.</p>';
  }
  function load() {
    g.NordlData.json('data/us-grid-v1.json').then(validate).then(d => { S.d = d; }).catch(() => { S.d = null; }).then(() => { draw(); document.body.dataset.ready = '1'; });
    if (!S.plans) g.NordlData.json('data/planned-us-v1.json').then(d => { S.plans = d; dots = d.rows.filter(r => DOT[r[5]]).map(r => ({ at: [r[0], r[1]], kind: 'spot', colour: DOT[r[5]], size: r[4] >= 600 ? 5 : r[4] >= 150 ? 4 : r[4] >= 30 ? 3 : 2.2, html: `<b>${esc(r[2])}</b>${esc(r[3].charAt(0).toUpperCase() + r[3].slice(1))}, ${n0(r[4])} MW` })); }).catch(() => { S.plans = null; }).then(draw);
  }
  $('authority').addEventListener('change', () => { S.code = $('authority').value; const u = new URL(location.href); u.searchParams.set('operator', S.code); history.replaceState(null, '', u); draw(); });
  $('usAgain').addEventListener('click', load); addEventListener('pageshow', () => { if (S.d) choices(); });
  $('usSave').addEventListener('click', () => { const r = now(), W = r && windSun(S.d, r); if (r) P.csv(`nordl-us-grid-${r.code}-${S.d.date}.csv`, ['hour_ending_utc', 'demand_mw', 'forecast_mw', 'generation_mw', 'interchange_mw_as_reported', 'wind_mw', 'solar_mw', 'source'], r.hourly.map((x, i) => [x.hourEndingUtc, x.demandMW, x.forecastMW, x.generationMW, x.interchangeMW, W && W.wind ? W.wind.v[i] : null, W && W.sun ? W.sun.v[i] : null, 'EIA-930, preliminary'])); });
  load();
})(typeof window === 'object' ? window : globalThis);
