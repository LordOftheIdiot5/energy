// Region power maps (power-map.html?region=world|europe|north-america|south-america|asia|china).
// Each region shows only its own power data: country markers (size = operating capacity, colour = renewable share),
// power plants, and in Europe the live mix, prices, flows and grid frequency. Missing data is grey and listed.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (v, d = 0) => v == null || !isFinite(v) ? null : v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  const FRESH_MS = 7 * 3600e3;            // up to 7 hours counts as up to date (older is not shown) ...
  const NOTE_MS = 2 * 3600e3;             // ... but over 2 hours a figure shows its age and is never called live or "now"
  const isOld = t => Date.now() - Date.parse(t) > NOTE_MS, hoursAgo = t => Math.round((Date.now() - Date.parse(t)) / 3600e3) + ' h ago';
  // "as of 09:00 UTC \u00b7 5 h ago", with the date when it was yesterday; nothing for a figure of the last two hours
  function ageNote(t) {
    if (!t || !isOld(t)) return ''; const d = new Date(t).toUTCString(), today = new Date().toUTCString();
    return 'as of ' + (d.slice(0, 16) === today.slice(0, 16) ? '' : d.slice(5, 11) + ' ') + d.slice(17, 22) + ' UTC \u00b7 ' + hoursAgo(t);
  }
  const oldest = ts => ts.filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  const NONE = '#5b6470';                 // grey = no data
  const FUEL = {                          // same colours as the Overview
    coal: ['Coal', '#9b8a78'], gas: ['Gas', '#ff7d66'], oil: ['Oil', '#6b7f90'], nuclear: ['Nuclear', '#a493ff'], hydro: ['Hydro', '#3ddbb0'],
    wind: ['Wind', '#5aa9e6'], solar: ['Solar', '#f2c879'], bioenergy: ['Bioenergy', '#7fbf6a'], geothermal: ['Geothermal', '#d98fb8'], other: ['Other', '#8a94a3']
  };
  const WRI_FUEL = { Coal: 'coal', Gas: 'gas', Oil: 'oil', Petcoke: 'oil', Nuclear: 'nuclear', Hydro: 'hydro', Wind: 'wind', Solar: 'solar',
    Biomass: 'bioenergy', Waste: 'bioenergy', Geothermal: 'geothermal' };
  const GEM_GROUP = { coal: 'coal', gas: 'gas', 'oil/gas': 'gas', oil: 'oil', nuclear: 'nuclear', hydro: 'hydro', hydropower: 'hydro', wind: 'wind', solar: 'solar',
    bioenergy: 'bioenergy', geothermal: 'geothermal' };
  // Sequential scale for renewable share (one hue, dark to light on the dark map)
  const SEQ = [[0, '#17413b'], [25, '#1f6f5e'], [50, '#2fa486'], [75, '#5fd3ae'], [100, '#b8f2dc']];
  const REGIONS = {
    world: { name: 'World', bounds: [[-170, -50], [180, 72]], globe: true, plantsMinMw: 300 },
    europe: { name: 'Europe', continent: 'Europe', bounds: [[-25, 34], [42, 71]], live: true },
    'north-america': { name: 'North America', continent: 'North America', bounds: [[-168, 7], [-52, 72]], us: true, plantsMinMw: 50 },
    'south-america': { name: 'South America', continent: 'South America', bounds: [[-92, -56], [-32, 14]], plantsMinMw: 20 },
    asia: { name: 'Asia', continent: 'Asia', bounds: [[26, -11], [150, 55]], plantsMinMw: 200 },
    china: { name: 'China', country: 'CHN', bounds: [[73, 18], [135, 53.5]], plantsMinMw: 50 }
  };
  // Cross-border flows: colour and width step up with size, same steps as the Overview map (FLOW in overview-v2.js)
  const FLOW = { bins: [250, 500, 1000, 2000], ramp: ['#4f7fd9', '#2fc4c9', '#e8dc55', '#ff9a33', '#ff4a6e'], steps: ['under 0.25', '0.25\u20130.5', '0.5\u20131', '1\u20132', '2 +'] };
  const FLOW_COLOUR = ['step', ['get', 'mw'], FLOW.ramp[0]].concat(...FLOW.bins.map((b, i) => [b, FLOW.ramp[i + 1]]));
  const key = (new URLSearchParams(location.search).get('region') || 'world').toLowerCase();
  const R = REGIONS[key] ? Object.assign({ key }, REGIONS[key]) : Object.assign({ key: 'world' }, REGIONS.world);
  const st = { map: null, data: {}, countries: [], layers: { countries: true, plants: true, flows: true } };

  async function get(url) { try { const r = await fetch(url, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch { return null; } }
  const inRegion = c => R.country ? c.code === R.country : R.continent ? c.continent === R.continent : true;
  const inBounds = ([lon, lat]) => lon >= R.bounds[0][0] && lon <= R.bounds[1][0] && lat >= R.bounds[0][1] && lat <= R.bounds[1][1];

  // ---- the files --------------------------------------------------------------------------------------------
  // data-cache.js asks again for one that does not come. Until it is here its figures are "not loaded", which is not the same as "no data".
  const FILES = { rp: ['data/region-power-v1.json', 'operating capacity by country'], ember: ['data/ember-renewables-v1.json', 'yearly wind and solar shares'],
    ...(R.live ? { eg: ['data/europe-grid-v1.json', 'generation, flows and grid frequency'], en: ['data/energy.json', 'day-ahead prices and Nordic generation'],
      gb: ['data/gb-fuel-mix-v1.json', 'generation in Great Britain'], lp: ['data/europe-large-plants-v1.json', 'the power plants on the map'] }
      : { wri: ['data/global-plants-wri-v130.json', 'the power plants on the map'] }),
    ...(R.us ? { us: ['data/us-grid-v1.json', 'demand and generation in the United States'] } : {}) };
  const gone = (...keys) => keys.some(k => FILES[k] && !st.data[k]);
  const without = (...keys) => gone(...keys) ? 'not loaded' : 'no data';
  function sayLost() {
    const el = $('pmLost'), html = NordlData.lostNote(Object.keys(FILES).filter(k => gone(k)).map(k => FILES[k])); if (el.dataset.says === html) return;
    const had = el.contains(document.activeElement); el.innerHTML = el.dataset.says = html; if (had && el.firstElementChild) el.firstElementChild.focus({ preventScroll: true });
  }

  // ---- figures ----------------------------------------------------------------------------------------------
  function emberLatest(ember) {                      // wind + solar share of generation, latest year per country
    const out = {};
    ((ember && ember.yearly && ember.yearly.geographies) || []).forEach(g => {
      const r = (g.rows || [])[g.rows.length - 1]; if (!r) return;
      const s = r.solar || {}, w = r.wind || {}, sh = (s.share || 0) + (w.share || 0);
      const twh = (s.twh || 0) + (w.twh || 0);
      const gen = s.share > 0 ? s.twh / (s.share / 100) : w.share > 0 ? w.twh / (w.share / 100) : null;
      out[g.code] = { year: r.period, share: s.share == null && w.share == null ? null : sh, twh, gen };
    });
    return out;
  }
  function europeLive(eg, en, gb, now) {               // live mix, price and flows per country (≤ 7 h old)
    const live = {};
    // the same figure per country as the Overview (generation-now.js); this page shows none over seven hours old
    Object.entries(NordlGeneration.newest(eg, en, gb, now)).forEach(([cc, c]) => { if (!(c.genMw > 0) || !(now - Date.parse(c.time) <= FRESH_MS)) return;
      live[cc] = { genMw: c.genMw, loadMw: c.loadMw, ren: c.ren, at: c.time, src: c.src, provider: c.provider, atLeast: !!c.atLeast, first: !!c.first }; });
    const prices = {};
    ((en && en.europe) || []).forEach(z => {
      if (z.stale || !Array.isArray(z.startsUtc) || !Array.isArray(z.cents)) return;
      let i = -1; z.startsUtc.forEach((t, j) => { if (Date.parse(t) <= now) i = j; });
      if (i < 0 || z.cents[i] == null || now - Date.parse(z.startsUtc[i]) > 3600e3) return;
      const cc = z.zone === 'DE-LU' ? 'DE' : z.country || z.zone.slice(0, 2);
      (prices[cc] = prices[cc] || []).push(z.cents[i] * 10);
    });
    ((en && en.zones) || []).forEach(z => {
      const t = z.today; if (!t || z.stale || !Array.isArray(t.hourStartsUtc) || !Array.isArray(t.eur)) return;
      let i = -1; t.hourStartsUtc.forEach((s, j) => { if (Date.parse(s) <= now) i = j; });
      if (i >= 0 && t.eur[i] != null && now - Date.parse(t.hourStartsUtc[i]) <= 3600e3) (prices[z.country] = prices[z.country] || []).push(t.eur[i] * 1000);
    });
    Object.keys(prices).forEach(cc => { const a = prices[cc]; if (live[cc]) live[cc].price = a.reduce((x, y) => x + y, 0) / a.length; else live[cc] = { price: a.reduce((x, y) => x + y, 0) / a.length }; });
    const flows = {};
    Object.entries((eg && eg.flows) || {}).forEach(([cc, f]) => {
      const l = f.latest; if (!l || !l.byNeighbourMw || now - Date.parse(l.timeUtc) > FRESH_MS) return;
      const code = {}; (f.neighbours || []).forEach(n => { code[n.id] = n.code; });
      Object.entries(l.byNeighbourMw).forEach(([id, mw]) => {
        const nb = code[id]; if (!nb || mw == null) return;
        const k = [cc, nb].sort().join('-'); if (flows[k]) return;
        // positive = import into the reporting country
        flows[k] = mw >= 0 ? { from: nb, to: cc, mw, at: l.timeUtc } : { from: cc, to: nb, mw: -mw, at: l.timeUtc };
      });
    });
    let freq = null; const fq = eg && eg.frequency && eg.frequency.latest;
    if (fq && fq.hz && now - Date.parse(fq.timeUtc) <= 3600e3) freq = fq;
    return { live, flows: Object.values(flows), freq };
  }
  // Europe colours by the live share only (no yearly fallback, so one measure per map); grey = no live data
  const SHARE = c => !R.live ? ['ember'] : c && c.a2 === 'GB' ? ['eg', 'gb'] : ['eg', 'en'];      // the files that a country's share comes from
  function shareOf(c) { return R.live ? (c.live && c.live.ren != null ? c.live.ren : null) : c.ember && c.ember.share != null ? c.ember.share : null; }
  function colourFor(v) {
    if (v == null) return NONE;
    for (let i = SEQ.length - 1; i >= 0; i--) if (v >= SEQ[i][0]) return SEQ[i][1];
    return SEQ[0][1];
  }

  // ---- panel ------------------------------------------------------------------------------------------------
  function kpi(label, value, note, ...files) {      // files: what the figure is made from
    if (gone(...files)) return `<div><dt>${esc(label)}</dt><dd class="pm-na">Not loaded</dd></div>`;
    return `<div><dt>${esc(label)}</dt>${value == null ? `<dd class="pm-na">No data</dd>` : `<dd>${value}${note ? `<small>${esc(note)}</small>` : ''}</dd>`}</div>`;
  }
  // whose generation figures are on the page, with the countries
  const MAKERS = { 'Energy-Charts': 'https://www.energy-charts.info/', 'ENTSO-E': 'https://transparency.entsoe.eu/', Statnett: 'https://www.statnett.no/', Energinet: 'https://www.energidataservice.dk/', Elexon: 'https://bmrs.elexon.co.uk/' };
  function madeBy(cs) {
    const by = {}; cs.forEach(c => { if (c.live && c.live.genMw) (by[c.live.provider] = by[c.live.provider] || []).push(c.name); });
    return Object.keys(by).sort((a, b) => by[b].length - by[a].length).map(p => `generation from <a href="${MAKERS[p] || '#'}">${esc(p)}</a>: ${esc(by[p].sort().join(', '))}`);
  }
  function renderPanel() {
    const cs = st.countries, D = st.data, ages = [];
    const capGw = {}; cs.forEach(c => Object.entries(c.gw).forEach(([f, v]) => { capGw[f] = (capGw[f] || 0) + v; }));
    const totalGw = Object.values(capGw).reduce((a, v) => a + v, 0), plants = cs.reduce((a, c) => a + c.plants, 0);
    const em = cs.filter(c => c.ember && c.ember.gen), emGen = em.reduce((a, c) => a + c.ember.gen, 0), emWs = em.reduce((a, c) => a + c.ember.twh, 0);
    const years = [...new Set(em.map(c => c.ember.year))].sort();
    const kp = [];
    const badge = $('pmBadge');
    if (R.live) {
      const lv = cs.filter(c => c.live && c.live.genMw && !c.live.first), firsts = cs.filter(c => c.live && c.live.first).map(c => c.name);      // first figures are in no total
      const gen = lv.reduce((a, c) => a + c.live.genMw, 0), ren = lv.reduce((a, c) => a + c.live.genMw * c.live.ren / 100, 0);
      const pr = cs.filter(c => c.live && c.live.price != null), avgP = pr.length ? pr.reduce((a, c) => a + c.live.price, 0) / pr.length : null;
      const big = D.eu.flows.slice().sort((a, b) => b.mw - a.mw)[0];
      // one figure over two hours old is enough: the sum is then not from now
      const old = lv.filter(c => isOld(c.live.at)), first = oldest(lv.map(c => c.live.at)), now = lv.length > 0 && !old.length, part = old.length ? ', ' + (old.length < lv.length ? 'oldest ' : '') + ageNote(first) : '';
      // a missing file adds a note and never takes the count or the age away; without the countries or the main source there is nothing to count
      const main = gone('rp', 'eg'), cut = main || gone('en', 'gb');
      badge.textContent = (now ? 'Live · ' : lv.length ? 'Latest figures · ' : main ? 'Not loaded · ' : 'No recent generation figures · ') + R.name; badge.className = 'pm-eyebrow';
      $('pmLede').textContent = main && !lv.length ? '' : now ? `${lv.length} of ${cs.length} countries reporting live generation.`
        : `${lv.length} of ${cs.length} countries have generation figures from the last 7 hours.` + (old.length ? ` ${old.length === lv.length ? 'All' : old.length} over 2 hours old (oldest: ${ageNote(first)}).` : '');
      if (cut) $('pmLede').textContent = ($('pmLede').textContent + ' Some of the figures have not loaded, so not all countries are counted.').trim();
      if (firsts.length) $('pmLede').textContent += ` Not in the totals: ${firsts.join(', ')}. ${NordlGeneration.FIRST}`;
      kp.push(kpi(now ? 'Generation now' : 'Generation, latest', gen ? fmt(gen / 1000) + ' GW' : null, lv.length + ' countries' + part, 'rp', 'eg'));
      kp.push(kpi(now ? 'Renewable share now' : 'Renewable share, latest', gen ? fmt(100 * ren / gen) + ' %' : null, 'hydro, wind, solar, biomass' + part, 'rp', 'eg'));
      kp.push(kpi('Average day-ahead price', avgP != null ? '€' + fmt(avgP) + '/MWh' : null, pr.length + ' countries, this hour', 'rp', 'en'));
      kp.push(!big && !gone('eg') ? `<div><dt>Largest flow</dt><dd class="pm-na">Not known<small>no figures from the last 7 hours</small></dd></div>` : kpi('Largest flow', big ? fmt(big.mw / 1000, 1) + ' GW' : null, big ? name(big.from) + ' → ' + name(big.to) + (isOld(big.at) ? ', ' + ageNote(big.at) : '') : '', 'eg'));
      kp.push(kpi('Grid frequency', D.eu.freq ? fmt(D.eu.freq.hz, 3) + ' Hz' : null, D.eu.freq ? 'Continental Europe, ' + hhmm(D.eu.freq.timeUtc) + ' UTC' : '', 'eg'));
      kp.push(kpi('Operating capacity', fmt(totalGw) + ' GW', fmt(plants) + ' plants (GEM)', 'rp'));
    } else {
      badge.textContent = (R.us ? 'Daily US data + yearly' : 'Yearly data') + ' · ' + R.name; badge.className = 'pm-eyebrow pm-yearly';
      $('pmLede').textContent = R.us ? 'Live hourly generation is not collected for this region yet. United States figures are the latest full day from EIA-930; the rest are yearly.'
        : 'Live generation, prices and flows are not collected for this region yet. These figures are yearly: operating capacity and the wind and solar share of generation.';
      kp.push(kpi('Operating capacity', fmt(totalGw) + ' GW', (R.country ? '' : cs.length + ' countries, ') + 'GEM ' + ((D.rp || {}).release || ''), 'rp'));
      kp.push(kpi('Power plants', fmt(plants), 'operating units grouped by plant', 'rp'));
      kp.push(kpi('Wind + solar share', emGen ? fmt(100 * emWs / emGen, 1) + ' %' : null, years.length ? 'of generation, ' + years[years.length - 1] + ' (Ember)' : '', 'rp', 'ember'));
      if (!R.country) kp.push(kpi('Largest fleet', cs[0] ? fmt(Object.values(cs[0].gw).reduce((a, v) => a + v, 0)) + ' GW' : null, cs[0] ? cs[0].name : '', 'rp'));
      if (R.us && !D.us) kp.push(kpi('US demand, average', null, '', 'us'), kpi('US generation, average', null, '', 'us'));
      if (R.us && D.us) {
        const a = D.us.authorities || [], dem = a.reduce((x, y) => x + (y.demandMWh || 0), 0), gen = a.reduce((x, y) => x + (y.generationMWh || 0), 0);
        kp.push(kpi('US demand, average', dem ? fmt(dem / 24 / 1000) + ' GW' : null, D.us.date + ' · ' + a.length + ' balancing authorities'));
        kp.push(kpi('US generation, average', gen ? fmt(gen / 24 / 1000) + ' GW' : null, 'EIA-930, preliminary'));
        ages.push(D.us.date);
      }
    }
    $('pmKpis').innerHTML = kp.join('');
    { const all = [...$('pmKpis').children], held = all.filter(x => !x.querySelector('.pm-na')); (held.length ? held : all).slice(0, 2).forEach(x => x.classList.add('pm-main')); }   // what the folded panel of a phone shows
    // layers + legends
    const L = [`<label class="pm-layer"><input type="checkbox" data-layer="countries" ${st.layers.countries ? 'checked' : ''}> Countries <small>size = capacity</small></label>
      <div class="pm-scale" style="background:linear-gradient(90deg,${SEQ.map(s => s[1]).join(',')})" aria-hidden="true"></div>
      <div class="pm-scale-lab"><span>0 %</span><span>${R.live ? (cs.some(c => c.live && c.live.at) && !cs.some(c => c.live && c.live.at && isOld(c.live.at)) ? 'Renewable share of generation now' : 'Renewable share, latest figures') : 'Wind + solar share, latest year'}</span><span>100 %</span></div>
      <div class="pm-keys"><span class="pm-key"><span class="pm-sw" style="background:${NONE}"></span>${gone(...SHARE(), 'gb', 'rp') ? 'No data, or not loaded' : 'No data'}</span></div>`];
    L.push(`<label class="pm-layer"><input type="checkbox" data-layer="plants" ${st.layers.plants ? 'checked' : ''}> Power plants <small>${R.live ? '≥ 250 MW, GEM 2026' : '≥ ' + R.plantsMinMw + ' MW, WRI 2021 snapshot'}</small></label>
      <div class="pm-keys">${Object.keys(FUEL).filter(f => f !== 'other').map(f => `<span class="pm-key"><span class="pm-sw" style="background:${FUEL[f][1]}"></span>${FUEL[f][0]}</span>`).join('')}</div>`);
    const flowAt = R.live ? oldest(D.eu.flows.map(x => x.at)) : null;
    if (R.live) L.push(`<label class="pm-layer"><input type="checkbox" data-layer="flows" ${st.layers.flows ? 'checked' : ''}> Cross-border flows${flowAt && !isOld(flowAt) ? ' now' : ''} <small>GW${gone('eg') ? ', not loaded' : !flowAt ? ', no figures from the last 7 hours' : isOld(flowAt) ? ', oldest ' + ageNote(flowAt) : ''}</small></label>
      <div class="pm-keys">${FLOW.ramp.map((c, i) => `<span class="pm-key"><span class="pm-sw" style="background:${c}"></span>${FLOW.steps[i]}</span>`).join('')}</div>`);
    $('pmLayers').innerHTML = L.join('');
    $('pmLayers').querySelectorAll('input[data-layer]').forEach(i => i.addEventListener('change', () => { st.layers[i.dataset.layer] = i.checked; applyVisibility(); }));
    // capacity by fuel
    const max = Math.max(...Object.values(capGw), 0.001);
    $('pmCap').innerHTML = Object.keys(FUEL).filter(f => capGw[f] > 0).sort((a, b) => capGw[b] - capGw[a]).map(f =>
      `<div class="pm-cap-row"><b>${FUEL[f][0]}</b><span class="pm-cap-bar" style="width:${(100 * capGw[f] / max).toFixed(1)}%;background:${FUEL[f][1]}"></span><span>${fmt(capGw[f], capGw[f] < 10 ? 1 : 0)} GW</span></div>`).join('')
      || `<p class="pm-na">${gone('rp') ? 'Not loaded' : 'No data'}</p>`;
    // countries table
    const shareH = R.live ? 'Renewable' : 'Wind+solar';
    $('pmTop').innerHTML = gone('rp') ? '<p class="pm-na">Not loaded</p>' : `<table class="pm-table"><thead><tr><th>Country</th><th>GW</th><th>${shareH}</th>${R.live ? '<th>€/MWh</th>' : '<th>Plants</th>'}</tr></thead><tbody>${
      cs.slice(0, R.country ? 1 : 15).map(c => { const s = shareOf(c), tot = Object.values(c.gw).reduce((a, v) => a + v, 0);
        return `<tr><td><button type="button" data-code="${esc(c.code)}">${esc(c.name)}</button></td><td>${fmt(tot, tot < 10 ? 1 : 0)}</td><td>${s == null ? `<span class="pm-na">${without(...SHARE(c))}</span>` : (R.live && c.live.atLeast ? '≥ ' : '') + fmt(s) + ' %' + (R.live && isOld(c.live.at) ? `<small class="pm-old">${hoursAgo(c.live.at)}</small>` : '') + (R.live && c.live.first ? '<small class="pm-old">first figures</small>' : '')}</td>${
          R.live ? `<td>${c.live && c.live.price != null ? fmt(c.live.price) : `<span class="pm-na">${without('en')}</span>`}</td>` : `<td>${fmt(c.plants)}</td>`}</tr>`; }).join('')}</tbody></table>`
      + (cs.length > 15 && !R.country ? `<p class="pm-na" style="font-size:11px;margin:4px 0 0">Largest 15 of ${cs.length} by capacity; all are on the map.</p>` : '');
    $('pmTop').querySelectorAll('button[data-code]').forEach(b => b.addEventListener('click', () => focusCountry(b.dataset.code)));
    // what is missing here
    const miss = R.live ? ['Live data for countries outside the ENTSO-E area (Great Britain: large plants only, small solar and wind are not in its figures)', 'Power lines and substations (on the world infrastructure map)']
      : ['Live generation mix', 'Day-ahead prices', 'Cross-border flows', 'Grid frequency'].concat(R.us ? [] : ['Demand'], ['Power lines and substations (on the world infrastructure map)']);
    $('pmMissing').innerHTML = miss.map(m => `<li>${esc(m)}</li>`).join('');
    const src = ['<a href="https://globalenergymonitor.org/projects/global-integrated-power-tracker/">Global Energy Monitor</a> (capacity' + (R.live ? ', plants' : '') + ', CC BY 4.0)',
      '<a href="https://ember-energy.org/">Ember</a> (wind and solar share, CC BY 4.0)'];
    if (R.live) src.push(...madeBy(cs), '<a href="https://www.energy-charts.info/">Energy-Charts</a> (flows, frequency, CC BY 4.0)', 'day-ahead prices as on the Overview');
    else src.push('<a href="https://datasets.wri.org/datasets/global-power-plant-database">WRI Global Power Plant Database</a> (plants, 2021 snapshot, CC BY 4.0)');
    if (R.us) src.push('<a href="https://www.eia.gov/electricity/gridmonitor/">EIA-930</a> (US demand and generation)');
    $('pmSources').innerHTML = 'Sources: ' + src.join(' · ') + '. Country markers sit at the middle of each country\'s plants; they are not facility locations.';
  }
  const name = cc => { const c = st.byCode2[cc]; return c ? c.name : cc; };
  const hhmm = t => new Date(t).toISOString().slice(11, 16);

  // ---- map --------------------------------------------------------------------------------------------------
  function countryGeo() {
    return { type: 'FeatureCollection', features: st.countries.filter(c => c.at).map(c => {
      const s = shareOf(c), tot = Object.values(c.gw).reduce((a, v) => a + v, 0);
      return { type: 'Feature', geometry: { type: 'Point', coordinates: c.at }, properties: { code: c.code, name: c.name, gw: tot, colour: colourFor(s), share: s == null ? -1 : s } };
    }) };
  }
  function plantGeo() {
    const D = st.data, f = [];
    if (R.live && D.lp) (D.lp.rows || []).forEach(r => {
      const p = { name: r[1], group: r[3], mw: r[4], lon: r[5], lat: r[6] };   // fields: id, name, country, group, mw, lon, lat, wiki
      if (p.lon == null || p.lat == null || !inBounds([p.lon, p.lat])) return;
      const fu = GEM_GROUP[String(p.group || '').toLowerCase()] || 'other';
      f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { name: p.name, mw: p.mw, fuel: fu, colour: FUEL[fu][1], src: 'GEM 2026-09' } });
    });
    else if (D.wri) {
      const codes = new Set(st.countries.map(c => c.code));
      (D.wri.rows || []).forEach(p => {
        if (!p.geometry || !(p.capacity_mw >= R.plantsMinMw)) return;
        if (R.key !== 'world' && !codes.has(p.country)) return;
        const fu = WRI_FUEL[p.fuel] || 'other';
        f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: p.geometry }, properties: { name: p.name, mw: p.capacity_mw, fuel: fu, colour: FUEL[fu][1], src: 'WRI 2021' } });
      });
    }
    return { type: 'FeatureCollection', features: f };
  }
  function flowGeo() {
    const f = [];
    if (R.live) st.data.eu.flows.forEach(x => {
      const a = st.byCode2[x.from], b = st.byCode2[x.to]; if (!a || !b || !a.at || !b.at || x.mw < 50) return;
      f.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [a.at, b.at] }, properties: { mw: x.mw, at: x.at, label: a.name + ' → ' + b.name } });
    });
    f.sort((p, q) => p.properties.mw - q.properties.mw);   // largest drawn last, on top
    return { type: 'FeatureCollection', features: f };
  }
  function addLayers() {
    const map = st.map;
    map.addSource('plants', { type: 'geojson', data: plantGeo() });
    map.addLayer({ id: 'plants', type: 'circle', source: 'plants', paint: {
      'circle-color': ['get', 'colour'], 'circle-opacity': 0.8, 'circle-stroke-color': '#070d14', 'circle-stroke-width': 0.6,
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['interpolate', ['linear'], ['sqrt', ['get', 'mw']], 4, 1, 70, 4], 6, ['interpolate', ['linear'], ['sqrt', ['get', 'mw']], 4, 2.5, 70, 11]] } });
    if (R.live) {
      map.addSource('flows', { type: 'geojson', data: flowGeo() });
      map.addLayer({ id: 'flows', type: 'line', source: 'flows', layout: { 'line-cap': 'round' }, paint: {
        'line-color': FLOW_COLOUR, 'line-opacity': 0.85, 'line-width': ['interpolate', ['linear'], ['get', 'mw'], 50, 1, 1000, 2.5, 5000, 8] } });
      // arrowheads point from exporter to importer (lines run from -> to)
      map.addLayer({ id: 'flows-arrow', type: 'symbol', source: 'flows', layout: { 'symbol-placement': 'line-center', 'text-field': '▶', 'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['get', 'mw'], 50, 9, 5000, 16], 'text-keep-upright': false, 'text-allow-overlap': true, 'text-rotation-alignment': 'map' },
        paint: { 'text-color': FLOW_COLOUR, 'text-halo-color': '#070d14', 'text-halo-width': 1 } });
    }
    map.addSource('countries', { type: 'geojson', data: countryGeo() });
    map.addLayer({ id: 'countries', type: 'circle', source: 'countries', paint: {
      'circle-color': ['get', 'colour'], 'circle-opacity': 0.85, 'circle-stroke-color': '#e8eef5', 'circle-stroke-width': 1.2, 'circle-stroke-opacity': 0.6,
      'circle-radius': ['interpolate', ['linear'], ['sqrt', ['get', 'gw']], 0, 4, 5, 9, 15, 18, 40, 30] } });
    map.addLayer({ id: 'countries-label', type: 'symbol', source: 'countries', minzoom: R.key === 'world' ? 2.6 : 2, layout: {
      'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, 1.6], 'text-anchor': 'top', 'text-optional': true },
      paint: { 'text-color': '#e8eef5', 'text-halo-color': '#070d14', 'text-halo-width': 1.4 } });
    if (!st.drawn) ['countries', 'plants', 'flows'].forEach(id => {
      if (!map.getLayer(id)) return;
      map.on('click', id, e => popup(id, e));
      map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
    });
    applyVisibility();
  }
  function applyVisibility() {
    const map = st.map; if (!map) return;
    [['countries', 'countries'], ['countries-label', 'countries'], ['plants', 'plants'], ['flows', 'flows'], ['flows-arrow', 'flows']].forEach(([id, k]) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', st.layers[k] ? 'visible' : 'none');
    });
  }
  function countryHtml(c) {
    const tot = Object.values(c.gw).reduce((a, v) => a + v, 0), top = Object.entries(c.gw).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const rows = [`<p>Operating capacity ${fmt(tot, tot < 10 ? 1 : 0)} GW · ${fmt(c.plants)} plants</p>`,
      `<p>Largest: ${top.map(([f, v]) => FUEL[f][0] + ' ' + fmt(v, v < 10 ? 1 : 0) + ' GW').join(', ')}</p>`];
    if (R.live) rows.push(c.live && c.live.ren != null ? `<p>Renewable share ${isOld(c.live.at) ? '' : 'now '}${c.live.atLeast ? 'at least ' : ''}${fmt(c.live.ren)} % of ${fmt(c.live.genMw / 1000, 1)} GW (${ageNote(c.live.at) || hhmm(c.live.at) + ' UTC'})</p><p>Source: ${esc(c.live.src)}${c.live.atLeast ? '. Its thermal power is not split by fuel, so biomass is not counted.' : ''}</p>${c.live.first ? `<p>${NordlGeneration.FIRST}</p>` : ''}` : `<p class="pm-na">${gone(...SHARE(c)) ? 'Generation not loaded' : 'No generation figures from the last 7 hours'}</p>`,
      c.live && c.live.price != null ? `<p>Day-ahead price now €${fmt(c.live.price)}/MWh</p>` : `<p class="pm-na">${gone('en') ? 'Price not loaded' : 'No price this hour'}</p>`);
    rows.push(c.ember && c.ember.share != null ? `<p>Wind + solar ${fmt(c.ember.share, 1)} % of generation (${esc(c.ember.year)})</p>` : `<p class="pm-na">${gone('ember') ? 'Yearly wind and solar data not loaded' : 'No yearly wind and solar data'}</p>`);
    return `<div class="pm-pop"><h3>${esc(c.name)}</h3>${rows.join('')}</div>`;
  }
  function popup(id, e) {
    const f = e.features && e.features[0]; if (!f) return; const p = f.properties; let html;
    if (id === 'countries') html = countryHtml(st.byCode[p.code]);
    else if (id === 'plants') html = `<div class="pm-pop"><h3>${esc(p.name)}</h3><p>${FUEL[p.fuel][0]} · ${fmt(+p.mw)} MW</p><p>Source: ${esc(p.src)}</p></div>`;
    else html = `<div class="pm-pop"><h3>${esc(p.label)}</h3><p>${fmt(+p.mw)} MW ${isOld(p.at) ? ageNote(p.at) : 'now'} (Energy-Charts)</p></div>`;
    new maplibregl.Popup({ closeButton: true, maxWidth: '280px' }).setLngLat(e.lngLat).setHTML(html).addTo(st.map);
  }
  function focusCountry(code) {
    const c = st.byCode[code]; if (!c || !c.at || !st.map) return;
    st.focused = true; st.map.flyTo({ center: c.at, zoom: Math.max(st.map.getZoom(), R.key === 'china' ? 4 : 4.5), essential: true });
    new maplibregl.Popup({ maxWidth: '280px' }).setLngLat(c.at).setHTML(countryHtml(c)).addTo(st.map);
  }

  const small = matchMedia('(max-width: 760px), (max-height: 500px)');
  // a phone gives the map the room that the header and the figures leave
  function room() {
    const s = document.documentElement.style, p = $('pmPanel').getBoundingClientRect(), side = !$('pmPanel').classList.contains('pm-closed') && innerHeight <= 500;
    s.setProperty('--pm-head', Math.round(document.querySelector('.pm-top').offsetHeight) + 'px'); s.setProperty('--pm-foot', (side ? 0 : Math.round(p.height)) + 'px'); s.setProperty('--pm-side', (side ? Math.round(p.width) : 0) + 'px');
  }
  // the start position on a phone: the whole globe, or the whole region, in the room there is
  function whole(map) {
    const w = map.getContainer().clientWidth, h = map.getContainer().clientHeight; if (!w || !h) return;
    if (!R.globe) { map.fitBounds(R.bounds, { padding: 12, duration: 0 }); return; }
    // the globe is seen from close by: its edge on the screen lies at r * sqrt(d / (d + 2r)), where r is its radius in pixels and d the distance of the camera
    const want = Math.max(40, Math.min(w, h) / 2 - 10), d = map.transform.cameraToCenterDistance; let a = want, b = want * 8;
    for (let i = 0; i < 40; i++) { const r = (a + b) / 2; if (r * Math.sqrt(d / (d + 2 * r)) < want) a = r; else b = r; }
    map.jumpTo({ center: [20, 30], zoom: Math.log2(2 * Math.PI * a * Math.cos(30 * Math.PI / 180) / 512) });
  }
  async function start() {
    document.title = R.name + ' power map | Nordl Energy';
    $('pmTitle').textContent = R.name + ' power map';
    document.querySelectorAll('.pm-regions a').forEach(a => { if (a.dataset.region === R.key) a.setAttribute('aria-current', 'page'); });
    const tg = document.querySelector('.pm-panel-toggle');
    const panel = $('pmPanel'), fold = shut => { panel.classList.toggle('pm-closed', shut); panel.scrollTop = 0; tg.setAttribute('aria-expanded', String(!shut)); room(); };
    tg.addEventListener('click', () => fold(!panel.classList.contains('pm-closed')));
    panel.addEventListener('click', () => { if (small.matches && panel.classList.contains('pm-closed')) fold(false); });
    if (typeof ResizeObserver === 'function') { const watch = new ResizeObserver(room); [panel, document.querySelector('.pm-top')].forEach(x => watch.observe(x)); }
    small.addEventListener('change', room); addEventListener('resize', room); room();
    const asked = (new URLSearchParams(location.search).get('country') || '').toUpperCase();      // a country chosen in the menu's search
    $('pmStatus').textContent = 'Loading data…';
    // Energy-Charts uses two-letter codes; GEM/Ember use three-letter ones
    const A2 = { AUT: 'AT', BIH: 'BA', BEL: 'BE', BGR: 'BG', CHE: 'CH', CZE: 'CZ', DEU: 'DE', DNK: 'DK', EST: 'EE', ESP: 'ES', FIN: 'FI', FRA: 'FR', GRC: 'GR',
      HRV: 'HR', HUN: 'HU', IRL: 'IE', ITA: 'IT', LTU: 'LT', LUX: 'LU', LVA: 'LV', MKD: 'MK', NLD: 'NL', NOR: 'NO', POL: 'PL', PRT: 'PT', ROU: 'RO', SRB: 'RS',
      SWE: 'SE', SVN: 'SI', SVK: 'SK', GBR: 'GB', MNE: 'ME', ALB: 'AL', XKX: 'XK', MDA: 'MD', UKR: 'UA' };
    // everything on the page from the files that are here
    function build() {
      const { rp, ember, eg, en, gb } = st.data, em = emberLatest(ember); st.data.eu = R.live ? europeLive(eg, en, gb, Date.now()) : { flows: [], live: {} };
      st.byCode = {}; st.byCode2 = {};
      st.countries = Object.entries((rp && rp.countries) || {}).map(([code, c]) => Object.assign({ code, a2: A2[code] || null, ember: em[code] || null }, c))
        .filter(inRegion).map(c => { if (c.a2 && st.data.eu.live[c.a2]) c.live = st.data.eu.live[c.a2]; return c; })
        .sort((a, b) => Object.values(b.gw).reduce((x, y) => x + y, 0) - Object.values(a.gw).reduce((x, y) => x + y, 0));
      st.countries.forEach(c => { st.byCode[c.code] = c; if (c.a2) st.byCode2[c.a2] = c; });
      renderPanel(); sayLost();
    }
    const draw = () => { const m = st.map; [['plants', plantGeo], ['flows', flowGeo], ['countries', countryGeo]].forEach(([id, geo]) => { const x = m && m.getSource(id); if (x) x.setData(geo()); }); };
    st.data = {};
    await Promise.all(Object.entries(FILES).map(async ([k, [path]]) => { const d = await NordlData.load(path, late => { st.data[k] = late; build(); draw(); }); if (d) st.data[k] = d; }));
    addEventListener('nordl:load', sayLost);
    build();
    // a page left open gets older too: read again every ten minutes, and count the ages from the time it is then
    if (R.live) setInterval(async () => {
      if (document.hidden) return; const [g, n, b] = await Promise.all([get('data/europe-grid-v1.json'), get('data/energy.json'), get('data/gb-fuel-mix-v1.json')]); if (g) st.data.eg = g; if (n) st.data.en = n; if (b) st.data.gb = b;
      st.data.eu = europeLive(st.data.eg, st.data.en, st.data.gb, Date.now()); st.countries.forEach(c => { c.live = (c.a2 && st.data.eu.live[c.a2]) || undefined; }); renderPanel(); sayLost();
      const m = st.map; if (m && m.getSource('flows')) m.getSource('flows').setData(flowGeo()); if (m && m.getSource('countries')) m.getSource('countries').setData(countryGeo());
    }, 600000);
    if (!window.maplibregl) { $('pmStatus').textContent = 'The map library could not load; the figures still apply.'; return; }
    const STYLE = 'https://tiles.openfreemap.org/styles/dark'; let map;
    try { map = st.map = new maplibregl.Map({ container: 'pmMap', style: STYLE,
      ...(R.globe ? { center: small.matches ? [20, 30] : [-5, 25], zoom: small.matches ? 0.8 : 2.1 } : { bounds: R.bounds }),
      fitBoundsOptions: { padding: small.matches ? 12 : { top: 70, bottom: 30, left: 390, right: 30 } }, attributionControl: { compact: true }, renderWorldCopies: false }); }
    catch { $('pmStatus').textContent = 'This device could not start the map; the figures still apply.'; return; }
    window.__pm = map;
    // until the visitor moves the map it shows the whole again after each change of its room: figures opened, phone turned, address bar gone
    let moved = false; const refit = () => { if (small.matches && !moved && !st.focused) whole(map); };
    map.on('movestart', e => { if (e.originalEvent) moved = true; });
    map.on('resize', () => requestAnimationFrame(() => { const c = map.getCanvas(), b = map.getContainer(); if (b.clientHeight && (c.clientWidth !== b.clientWidth || c.clientHeight !== b.clientHeight)) map.resize(); else refit(); }));
    // the credits fold at the first touch or after five seconds, as OpenStreetMap asks for; the i button opens them again
    if (small.matches) { const line = map.getContainer().querySelector('.maplibregl-ctrl-attrib'); let asked = false; const foldCredits = () => { if (!asked) line.classList.remove('maplibregl-compact-show'); };
      line.addEventListener('click', () => { asked = line.classList.contains('maplibregl-compact-show'); }); map.getCanvasContainer().addEventListener('pointerdown', foldCredits, { once: true });
      const seen = () => { if (line.textContent.includes('OpenStreetMap')) { map.off('sourcedata', seen); setTimeout(foldCredits, 5000); } }; map.on('sourcedata', seen); }
    if (window.NordlMapLost) NordlMapLost.watch(map, () => map.setStyle(STYLE, { diff: false }));
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.on('style.load', () => { try { map.setProjection({ type: R.globe ? 'globe' : 'mercator' }); } catch {} refit(); if (st.drawn) addLayers(); });   // the second time after lost graphics
    map.on('load', () => { addLayers(); st.drawn = true; $('pmStatus').textContent = ''; document.body.dataset.ready = '1'; if (asked) focusCountry(asked); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
