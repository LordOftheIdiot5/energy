/* Nordl Energy overview (v3): the landing view.
 * Europe map (default) with coloured countries, 3D columns, flow arcs and 24-hour playback; World map from Ember monthly
 * data plus the US grid; key numbers with sparklines; renewable share and power mix through the day; prices as a dot
 * plot; net importers and exporters; gas supply (ENTSOG); Norway reservoirs and zone prices. Every number comes from a
 * collected feed in data/. A country with no recent data is shown as "no data", never zero. CO2 is our own estimate
 * from the generation mix. Hover (or tap) any mark for details. */
(function () {
  'use strict';
  const root = document.getElementById('ov2');
  if (!root) return;
  const front = window.NordlFront || null;   // without that file this page draws everything itself, as before
  // without these two scripts it would stop halfway, on "Loading" or blank: the older overview stands here instead
  if (!window.NordlGeneration || !window.NordlOutages) { dispatchEvent(new Event('energy:overview-v2-failed')); return; }

  /* ---------- small helpers ---------- */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f1 = n => (Math.round(n * 10) / 10).toFixed(1);
  const fmt = (n, d) => n == null || !isFinite(n) ? '–' : n.toLocaleString('en-GB', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  const hk = t => { const d = new Date(t); return isNaN(d) ? '' : d.toISOString().slice(0, 13); };   // hour key, UTC
  const hl = k => k.slice(11, 13) + ':00';                                                               // hour label
  // the hour with its date when it is not today: "15:00", "23 Dec, 15:00". Today is the day in UTC, as in the hours themselves
  const wl = k => (k.slice(0, 10) === new Date().toISOString().slice(0, 10) ? '' : new Date(k + ':00Z').toUTCString().slice(5, 11).replace(/^0/, '') + ', ') + hl(k);
  // Map points for flow neighbours that are not countries on the Europe view (UA, MD, AL, TR, RU, MT, XK): their
  // approximate geographic centres put through the same Equal Earth fit as the view's anchors (median fit error 0.7 px).
  const FLOW_ENDS = { UA: [895.1, 334.2], MD: [843.2, 367.4], AL: [678.4, 484.6], TR: [959.7, 514.5], RU: [987.2, 215.7], MT: [560.8, 589.7], XK: [694.3, 455.1] };
  const sum = a => a.reduce((x, y) => x + y, 0);
  // Use the latest real value a source has, even if it is hours or a day old; only drop values older than 3 days.
  // Values more than 2 hours old carry their age ("as of 09:00 UTC · 5 h ago"); grey means no real value at all.
  const STALE_MS = 72 * 3600e3, AGE_NOTE_MS = (window.OvInsights ? window.OvInsights.FRESH_HOURS : 2) * 3600e3;
  function ageNote(t) {
    const ms = Date.now() - Date.parse(t); if (!(ms > AGE_NOTE_MS)) return '';
    const d = new Date(t), today = new Date().toISOString().slice(0, 10), hm = d.toUTCString().slice(17, 22);
    const when = d.toISOString().slice(0, 10) === today ? hm : d.toUTCString().slice(5, 11) + ' ' + hm, h = Math.round(ms / 3600e3);
    return 'as of ' + when + ' UTC · ' + (h < 48 ? h + ' h ago' : Math.round(h / 24) + ' days ago');
  }
  const NAMES = { NO: 'Norway', SE: 'Sweden', FI: 'Finland', DK: 'Denmark', GB: 'Great Britain', IE: 'Ireland', NL: 'Netherlands', BE: 'Belgium',
    DE: 'Germany', PL: 'Poland', FR: 'France', ES: 'Spain', PT: 'Portugal', IT: 'Italy', CH: 'Switzerland', AT: 'Austria', CZ: 'Czechia',
    SK: 'Slovakia', HU: 'Hungary', RO: 'Romania', GR: 'Greece', EE: 'Estonia', LV: 'Latvia', LT: 'Lithuania', SI: 'Slovenia', HR: 'Croatia',
    BG: 'Bulgaria', RS: 'Serbia', BA: 'Bosnia and Herzegovina', ME: 'Montenegro', MK: 'North Macedonia', LU: 'Luxembourg',
    US: 'United States', CA: 'Canada', MX: 'Mexico', BR: 'Brazil', AR: 'Argentina', CL: 'Chile', CN: 'China', IN: 'India', JP: 'Japan',
    KR: 'South Korea', AU: 'Australia', ZA: 'South Africa', RU: 'Russia', TR: 'Türkiye', SA: 'Saudi Arabia', EG: 'Egypt', NG: 'Nigeria',
    ID: 'Indonesia', VN: 'Vietnam', TH: 'Thailand', KZ: 'Kazakhstan' };
  const ISO3 = { US: 'USA', CA: 'CAN', MX: 'MEX', BR: 'BRA', AR: 'ARG', CL: 'CHL', CN: 'CHN', IN: 'IND', JP: 'JPN', KR: 'KOR', AU: 'AUS',
    ZA: 'ZAF', RU: 'RUS', TR: 'TUR', SA: 'SAU', EG: 'EGY', NG: 'NGA', ID: 'IDN', VN: 'VNM', TH: 'THA', KZ: 'KAZ', NO: 'NOR', SE: 'SWE',
    FI: 'FIN', DK: 'DNK', GB: 'GBR', IE: 'IRL', NL: 'NLD', BE: 'BEL', DE: 'DEU', PL: 'POL', FR: 'FRA', ES: 'ESP', PT: 'PRT', IT: 'ITA',
    CH: 'CHE', AT: 'AUT', CZ: 'CZE', SK: 'SVK', HU: 'HUN', RO: 'ROU', GR: 'GRC', EE: 'EST', LV: 'LVA', LT: 'LTU', SI: 'SVN', HR: 'HRV',
    BG: 'BGR', RS: 'SRB' };
  const EUROPE_SMALL = ['FI', 'DK', 'IE', 'NL', 'BE', 'PT', 'CH', 'AT', 'CZ', 'SK', 'HU', 'RO', 'GR', 'EE', 'LV', 'LT', 'SI', 'HR', 'BG', 'RS'];
  // Lifecycle emission medians, gCO2e/kWh (IPCC AR5 WG3 Annex III). Our estimate, labelled as such.
  const EF = { nuclear: 12, hydro: 24, windOnshore: 11, windOffshore: 12, wind: 11, solar: 45, gas: 490, coal: 820, oil: 650, biomass: 230, other: 300, thermal: 600 };
  const RENEW = ['hydro', 'windOnshore', 'windOffshore', 'wind', 'solar', 'biomass'];
  const MIXCOL = [['nuclear', 'Nuclear', '#a493ff'], ['hydro', 'Hydro', '#3ddbb0'], ['wind', 'Wind', '#5aa9e6'], ['solar', 'Solar', '#f2c879'],
    ['biomass', 'Biomass', '#7fbf6a'], ['gas', 'Gas', '#ff7d66'], ['coal', 'Coal & lignite', '#9b8a78'], ['other', 'Other & oil', '#6b7f90']];
  const groupOf = t => t.startsWith('wind') ? 'wind' : t === 'oil' || t === 'thermal' ? 'other' : t;
  const LAYERS = {
    ren: { name: 'Renewables', what: 'renewable share of generation', unit: ' %', d: 0, max: 100, lo: '< 20 %', hi: '≥ 80 %', bins: [20, 40, 60, 80], ramp: ['#20505a', '#1f7f74', '#2bb08a', '#5fe0a6', '#c4ffd0'] },
    price: { name: 'Price', what: 'day-ahead price, €/MWh', unit: ' €', d: 0, max: 0, lo: '', hi: '', bins: [50, 100, 150, 200], ramp: ['#5b3f8f', '#a03f93', '#e0526f', '#ff8f4a', '#ffd95a'] },
    demand: { name: 'Demand', what: 'electricity demand, GW', unit: ' GW', d: 1, max: 0, lo: 'small', hi: 'large', bins: [5, 15, 30, 50], ramp: ['#27497a', '#2f74b5', '#3fa0dc', '#74c9f2', '#c8f0ff'] },
    co2: { name: 'CO₂', what: 'CO₂ per kWh (our estimate from the mix)', unit: ' g', d: 0, max: 900, lo: '< 100 g', hi: '≥ 500 g', bins: [100, 200, 350, 500], ramp: ['#2f9e74', '#9dbb4a', '#f0c23f', '#f58a3a', '#ef4d5a'] },
    gas: { name: 'Gas use', what: 'gas used in one gas day, GWh (06:00 to 06:00 Brussels time)', unit: ' GWh', d: 0, max: 0, lo: 'small', hi: 'large', bins: [50, 200, 500, 1000], ramp: ['#5a3a2c', '#94492b', '#cf6a2c', '#f59a45', '#ffd08a'] },
    ws: { name: 'Wind + solar', what: 'wind and solar share of generation, last month (Ember)', unit: ' %', d: 0, max: 70, lo: '< 10 %', hi: '≥ 40 %', bins: [10, 20, 30, 40], ramp: ['#20505a', '#1f7f74', '#2bb08a', '#5fe0a6', '#c4ffd0'] },
    wind: { name: 'Wind', what: 'wind share of generation, last month (Ember)', unit: ' %', d: 0, max: 60, lo: '< 5 %', hi: '≥ 30 %', bins: [5, 10, 20, 30], ramp: ['#27497a', '#2f74b5', '#3fa0dc', '#74c9f2', '#c8f0ff'] },
    solar: { name: 'Solar', what: 'solar share of generation, last month (Ember)', unit: ' %', d: 0, max: 40, lo: '< 2 %', hi: '≥ 15 %', bins: [2, 5, 10, 15], ramp: ['#54461f', '#8f6a1c', '#c9941f', '#f5bd33', '#ffe88a'] },
    crude: { name: 'Crude oil output', what: 'crude oil production, thousand barrels a day (JODI, latest month per country)', unit: ' kb/d', d: 0, max: 0, lo: 'small', hi: 'large', bins: [100, 500, 1000, 5000], ramp: ['#3f3560', '#654a9b', '#9067cf', '#bb92f2', '#e6d2ff'] },
    refining: { name: 'Refining', what: 'crude oil refinery intake, thousand barrels a day (JODI, latest month per country)', unit: ' kb/d', d: 0, max: 0, lo: 'small', hi: 'large', bins: [100, 500, 1000, 5000], ramp: ['#3f3560', '#654a9b', '#9067cf', '#bb92f2', '#e6d2ff'] }
  };
  // Cross-border flows: colour and thickness both step up with size (GW). power-map.js uses the same steps.
  const FLOW = { bins: [.25, .5, 1, 2], ramp: ['#4f7fd9', '#2fc4c9', '#e8dc55', '#ff9a33', '#ff4a6e'], steps: ['under 0.25', '0.25\u20130.5', '0.5\u20131', '1\u20132', '2 +'] };
  const EU_LAYERS = ['ren', 'price', 'demand', 'co2', 'gas'], WORLD_LAYERS = ['ws', 'wind', 'solar', 'crude', 'refining'], OIL_LAYERS = ['crude', 'refining'];
  const WORLD_COLS = 24;
  // One format for every layer: [prefix, short unit (map labels), long unit (panels), legend unit, source]
  const FMT = {
    ren: ['', ' %', ' %', '% of generation', 'Energy-Charts (Fraunhofer ISE), Statnett, Energinet, Elexon'],
    price: ['€', '', '/MWh', '€/MWh, day-ahead', 'Energy-Charts / SMARD, Energinet, ENTSO-E, Hva koster strømmen and Elpriset just nu'],
    demand: ['', ' GW', ' GW', 'GW', 'Energy-Charts (Fraunhofer ISE), ENTSO-E, Statnett, Energinet'],
    co2: ['', ' g', ' g/kWh', 'g CO₂ per kWh, estimate', 'Nordl estimate from the generation mix'],
    gas: ['', '', ' GWh', 'GWh per day', 'ENTSOG Transparency Platform, checked against Eurostat and UK government figures'],
    ws: ['', ' %', ' %', '% of generation', 'Ember monthly electricity data'],
    wind: ['', ' %', ' %', '% of generation', 'Ember monthly electricity data'],
    solar: ['', ' %', ' %', '% of generation', 'Ember monthly electricity data'],
    crude: ['', ' kb/d', ' kb/d', 'thousand barrels a day', 'JODI Oil World Database'],
    refining: ['', ' kb/d', ' kb/d', 'thousand barrels a day', 'JODI Oil World Database']
  };
  const val = (l, v, long) => v == null || !isFinite(v) ? '–' : FMT[l][0] + fmt(v, LAYERS[l].d) + (long ? FMT[l][2] : FMT[l][1]);
  // Power cuts on the Europe map: the same Equal Earth fit as build_geo_views.py uses for the shapes and anchors
  function europeXY([lon, lat]) {
    const M = Math.sqrt(3) / 2, th = Math.asin(M * Math.sin(lat * Math.PI / 180)), t2 = th * th, t6 = t2 ** 3, s = 1726.95341;
    const x = lon * Math.PI / 180 * Math.cos(th) / (M * (1.340264 - 3 * 0.081106 * t2 + t6 * (7 * 0.000893 + 9 * 0.003796 * t2))), y = th * (1.340264 - 0.081106 * t2 + t6 * (0.000893 + 0.003796 * t2));
    return [(x + 0.12795079) * s, (1.21931534 - y) * s * 0.66];
  }
  const NODATA = 'url(#ov2hatch)', OUTSIDE = '#101d28', GAS_LITTLE = '#3f7486';

  function scopeFromUrl() {
    const s = new URLSearchParams(location.search).get('scope') || 'region:Europe';
    if (s === 'region:Europe') return { view: 'europe', label: 'Europe', sel: null };
    if (s.startsWith('country:')) { const c3 = s.slice(8); const c2 = Object.keys(ISO3).find(k => ISO3[k] === c3); return { view: 'world', label: NAMES[c2] || 'World', sel: c2 || null }; }
    return { view: 'world', label: s.replace('region:', ''), sel: null };
  }
  const st = Object.assign({ cuts: null, showCuts: true, layer: null, hour: null, timer: null, anim: true }, scopeFromUrl());
  const reduceMotion = () => document.body.classList.contains('reduced') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  const get = u => fetch(u, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);   // power cuts only: they have their own clock
  // Every other file comes through NordlData.load (data-cache.js): one that does not arrive is asked for again and drawn when it
  // comes. Until then the page says "could not be loaded", which is not the same as "no data".
  const GEO = 'data/geo-views-v1.json', GAS = window.NordlGasUse ? [NordlGasUse.FLOWS, NordlGasUse.CHECK, NordlGasUse.YEARLY, NordlGasUse.MONTHLY] : [];
  const FILES = {
    eg: ['data/europe-grid-v1.json', 'generation, demand and power flows for most countries, and grid frequency'],
    en: ['data/energy.json', 'prices, Denmark and the newest figures for Norway'],
    gb: ['data/gb-fuel-mix-v1.json', 'Great Britain'],
    gas: [GAS[0], 'gas'], hydro: ['data/hydro-v1.json', 'hydro reservoirs'], normal: ['data/hydro-normal-v1.json', 'the normal for the reservoirs'], plants: ['data/europe-large-plants-v1.json', 'the largest power plants'],
    ember: ['data/ember-renewables-v1.json', 'wind and solar by country'], us: ['data/us-grid-v1.json', 'the United States grid'], oil: ['data/oil-flow-v1.json', 'crude oil']
  };
  const EU_FILES = ['eg', 'en', 'gb', 'gas', 'hydro', 'normal', 'plants'], WORLD_FILES = ['ember', 'us', 'oil'];
  const LAYER_FILE = { ren: 'eg', demand: 'eg', co2: 'eg', price: 'en', gas: 'gas', ws: 'ember', wind: 'ember', solar: 'ember', crude: 'oil', refining: 'oil' };
  const lost = k => NordlData.lost(FILES[k][0]), NOTLOADED = 'These figures could not be loaded.';
  const none = (text, ...ks) => `<p class="ov2-empty">${ks.some(lost) ? NOTLOADED : text}</p>`;
  // A country without figures: is it because a file is missing? Statnett's Nordic and Baltic figures are in energy.json; they only
  // matter for a country that has nothing now from the Europe file. Countries we never have figures for stay "no data".
  // One whose figures did arrive is never "could not be loaded", also when its use is not known; Great Britain has a file of its own.
  const lostCountry = k => !!st.geo.europe.anchors[k] && !madeOf(k) && ((lost('eg') && !(k === 'GB' && st.d.C.GB && st.d.C.GB.mix)) || (k === 'GB' && lost('gb')) ||
    (['DK', 'NO', 'SE', 'FI', 'EE', 'LV', 'LT'].includes(k) && lost('en') && !(st.d.C[k] && st.d.C[k].mix)));
  const lostPrice = k => lost('en') && (k === 'LU' || Object.keys(st.geo.europe.zones || {}).some(z => zoneCountry(z) === k));
  // the same for the layer on the map
  const lostHere = k => st.view !== 'europe' || st.layer === 'gas' ? lost(LAYER_FILE[st.layer]) : st.layer === 'price' ? lostPrice(k) : lostCountry(k);
  const GONE = 'The figures for this country could not be loaded';
  const use = (path, put) => NordlData.load(path, put).then(put);
  root.innerHTML = '<p class="ov2-loading">Loading the live overview…</p>';
  const core = ['eg', 'en', 'gb'].map(k => NordlData.load(FILES[k][0], doc => {
    st[k] = doc; fresh(); redraw();
    if (k === 'en' && typeof DATA !== 'undefined' && !DATA && window.refreshPublished) refreshPublished();   // the page's header reads this file by itself
  }).then(doc => { st[k] = st[k] || doc; }));
  // without the map there is no overview: after 5 seconds the older panels take its place, and it still comes if the map does
  const noMap = () => { if (st.geo) return; root.innerHTML = '<p class="ov2-loading">The map could not load. The panels below still work.</p>'; dispatchEvent(new Event('energy:overview-v2-failed')); };
  const begin = geo => Promise.all(core).then(() => {
    st.geo = geo;
    ['world', 'europe'].forEach(v => { const g = geo[v] || {}; Object.entries(g.names || {}).forEach(([k, n]) => { if (!NAMES[k] && n) NAMES[k] = n; });
      Object.entries(g.iso3 || {}).forEach(([k, c]) => { if (!ISO3[k] && c && c.length === 3) ISO3[k] = c; }); });
    fresh();
    st.layer = st.view === 'europe' ? 'ren' : 'ws';
    document.body.classList.add('ov2-ready'); document.body.classList.remove('ov2-wait');
    render();
    if (st.view === 'world') loadWorld();
    setInterval(() => { if (!document.hidden && st.cuts && st.showCuts) loadCuts(); }, 600000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && st.cuts && !NordlOutages.usable(st.cuts)) { cutsRefresh(); loadCuts(); } });
    // Gas is a daily figure: gas-use.js picks the complete days and the countries whose figure can be trusted
    if (GAS.length) {
      const part = [], gasNow = () => { const [g, c, y, m] = part; st.gas = NordlGasUse.model(g, c, null, y, m); redraw('europe'); };
      Promise.all(GAS.map((u, i) => NordlData.load(u, doc => { part[i] = doc; gasNow(); }).then(doc => { part[i] = part[i] || doc; }))).then(gasNow);
    } else st.gas = null;
    use('data/briefings/latest.json', bf => { st.brief = briefOk(bf) ? bf : null; if (st.brief) redraw('europe'); });
    use(FILES.plants[0], p => { st.plants = p && Array.isArray(p.rows) ? p : null; redraw('europe'); });
    use(FILES.hydro[0], h => { st.hydroDoc = h; fresh(); redraw('europe'); });
    use(FILES.normal[0], n => { st.normalDoc = n; fresh(); redraw('europe'); });
    // Past hours: energy.json holds the current CET day only, so earlier hours come from our own day-ahead archive.
    const months = [...new Set([0, 30].map(hrs => new Date(Date.now() - hrs * 3600e3).toISOString().slice(0, 7)))];
    const past = [], archNow = () => {
      const rows = past.filter(Boolean).flatMap(x => Array.isArray(x.rows) ? x.rows : []); if (!rows.length) return;
      st.arch = rows; fresh(); redraw('europe'); };
    Promise.all(months.map((m, i) => NordlData.load('data/archive/day-ahead/' + m + '.json', doc => { past[i] = doc; archNow(); }).then(doc => { past[i] = past[i] || doc; }))).then(archNow);
  });
  NordlData.load(GEO, begin).then(geo => { if (geo) return begin(geo); setTimeout(noMap, 5000); });
  addEventListener('nordl:load', e => { if (Object.values(FILES).some(f => f[0] === e.detail.path)) redraw(); });
  // The hour the visitor looks at. One that is not on the line gives the newest figures, never another hour, and st.left says so under
  // the slider until the visitor chooses again. It is read out once, from a place that is not drawn again.
  const aloud = document.createElement('p'); aloud.className = 'ov2-sr'; aloud.setAttribute('role', 'status'); root.after(aloud);
  const leftText = () => { const d = new Date(st.left + ':00Z'); return `${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })} ${hl(st.left)} UTC is no longer on this line. You now see the newest figures.`; };
  function choose(i) { st.hour = i; st.left = null; aloud.textContent = ''; }
  function toHour(key) { const i = st.d.hours.indexOf(key); choose(i < 0 ? null : i); if (i < 0) { st.left = key; aloud.textContent = leftText(); } }
  // The data again after a file came late. The hour the visitor looks at stays the same hour, although the line may now have others.
  function fresh() {
    if (!st.geo) return;
    const at = st.d && st.hour != null ? st.d.hours[st.hour] : st.left;   // one that left the line may be back
    st.d = model(st.eg, st.en, st.gb, st.arch);
    if (st.hydroDoc !== undefined) st.hydro = hydroModel(st.hydroDoc, st.en && st.en.reservoirs, st.normalDoc);
    if (!at || st.d.hours.includes(at)) { if (at) toHour(at); return; }
    // playback is no chosen hour: it goes on with the next hour the line has
    if (st.timer) { const i = st.d.hours.findIndex(h => h > at); st.hour = i < 0 ? null : i; } else if (st.left !== at) toHour(at);
  }
  // Draw again without taking the keyboard's place. During playback the next step draws anyway.
  function redraw(only) {
    if (!st.d || st.timer || (only && st.view !== only)) return;
    const a = document.activeElement, inside = a && a !== document.body && root.contains(a);
    const by = inside && ['id', 'data-view', 'data-layer', 'data-cuts', 'data-play', 'data-hour', 'data-live', 'data-sel'].find(n => a.hasAttribute(n));
    const same = by && `${a.classList[0] ? '.' + a.classList[0] : ''}[${by}="${CSS.escape(a.getAttribute(by))}"]`;
    render();
    const b = inside && ((same && root.querySelector(same)) || root.querySelector('.ov2-loadnote')); if (b) b.focus({ preventScroll: true });
  }
  function loadWorld() {
    if (st.ember !== undefined) return render();
    st.ember = null; render();
    const put = { ember: worldModel, us: usModel, oil: oilModel };
    Promise.all(WORLD_FILES.map(k => NordlData.load(FILES[k][0], doc => { st[k] = put[k](doc); redraw('world'); }))).then(docs => { WORLD_FILES.forEach((k, i) => { st[k] = put[k](docs[i]); }); redraw(); });
  }

  /* ---------- data model ---------- */
  function mixStats(mix) {
    let gen = 0, ren = 0, co2 = 0; const g = {};
    Object.entries(mix).forEach(([t, v]) => { if (v == null || v < 0) return; gen += v; if (RENEW.includes(t)) ren += v; co2 += v * (EF[t] != null ? EF[t] : 300); g[groupOf(t)] = (g[groupOf(t)] || 0) + v; });
    return gen > 0 ? { gen, ren: ren / gen * 100, co2: co2 / gen, groups: g } : null;
  }
  // how many countries an hour has from each source: { 'ENTSO-E': 14, Elexon: 1 }
  const srcCount = (C, h, codes) => codes.reduce((n, k) => { const x = C[k].byHour[h]; if (x && x.gen != null) n[x.src] = (n[x.src] || 0) + 1; return n; }, {});
  const srcText = n => Object.keys(n).sort((a, b) => n[b] - n[a]).map(s => `${s} ${n[s]}`).join(', ');
  function model(eg, en, gb, arch) {
    const C = {}, now = Date.now();
    const put = (k, rec) => { C[k] = Object.assign(C[k] || { code: k, name: NAMES[k] || k, byHour: {} }, rec); };
    const X = window.OvInsights, rowsOf = X && eg ? X.hourRows(eg) : {};   // each hour from one source, src says which
    // 1) The newest figure of each country, its source and its hour: one rule for this page and the power map (generation-now.js)
    const N = NordlGeneration.newest(eg, en, gb, now); Object.entries(N).forEach(([k, c]) => put(k, c));
    // 2) The hours before it, of the countries that have hours from Energy-Charts or ENTSO-E
    Object.keys(N).forEach(k => { if (k === 'GB' || !N[k].area && !N[k].backup && !N[k].backupHours && N[k].provider !== 'Energy-Charts') return;
      // an hour without one of the country's main groups has no share, CO2 or total, only its demand
      (rowsOf[k] || []).forEach(r => {
        const s = r.gap.length ? null : mixStats(r.mix); if (!s && r.load == null) return;
        C[k].byHour[r.h] = Object.assign(s || { gen: null, ren: null, co2: null, groups: null }, { loadMw: r.load != null ? r.load : null, src: r.src, first: r.src === 'Energy-Charts' && NordlGeneration.marked(eg, k) });
      });
    });
    // 3) Great Britain's half-hours averaged to hours
    if (N.GB && N.GB.provider === 'Elexon') { const acc = {}; gb.rows.forEach(x => { const h = hk(x.startUtc); (acc[h] = acc[h] || []).push(NordlGeneration.gbMix(x.fuels || {})); });
      Object.entries(acc).forEach(([h, list]) => { if (list.length < 2) return; const m = {}; list.forEach(x => Object.entries(x).forEach(([t, v]) => { m[t] = (m[t] || 0) + v / list.length; }));
        const s = mixStats(m); if (s) C.GB.byHour[h] = Object.assign(s, { loadMw: null, src: 'Elexon' }); }); }
    const g = en && en.grid;
    Object.values(C).forEach(c => { if (!c.mix) return; const s = mixStats(c.mix); if (s) Object.assign(c, { genMw: s.gen, ren: s.ren, co2: s.co2, groups: s.groups }); });   // no use reported stays not known: what a country makes is not what it uses
    // 4) Prices: hourly €/MWh per zone; current hour per country
    const zh = {}, zinfo = {}, nowKey = hk(now);
    // archived complete days (EUR/MWh), hourly averages; live data below overrides any hour it also has
    const zCountry = z => z === 'DE-LU' ? 'DE' : z === 'IT-North' ? 'IT' : z.slice(0, 2);
    (arch || []).forEach(r => {
      if (!r || !r.zone || !Array.isArray(r.prices) || !r.start_utc || !r.interval_seconds) return;
      const t0 = Date.parse(r.start_utc); if (!isFinite(t0) || now - t0 > 3 * 864e5) return; const acc = {};
      r.prices.forEach((v, i) => { if (v == null || !isFinite(v)) return; const h = hk(t0 + i * r.interval_seconds * 1000); (acc[h] = acc[h] || []).push(v); });
      zh[r.zone] = zh[r.zone] || {}; Object.entries(acc).forEach(([h, a]) => { zh[r.zone][h] = sum(a) / a.length; });
      if (!zinfo[r.zone]) zinfo[r.zone] = { zone: r.zone, name: NAMES[r.zone] || r.zone, country: zCountry(r.zone) };
    });
    (en && en.europe || []).forEach(z => {
      if (z.stale || !z.startsUtc) return; const acc = {};
      // yesterday's and tomorrow's day are kept next to today's: playback has its hours, and midnight has a price
      [z.previousDay, z, z.nextDay].forEach(d => { if (!d || !Array.isArray(d.startsUtc) || !Array.isArray(d.cents)) return;
        d.startsUtc.forEach((t, i) => { const v = d.cents[i]; if (v == null) return; const h = hk(t); (acc[h] = acc[h] || []).push(v * 10); }); });
      zh[z.zone] = zh[z.zone] || {}; Object.entries(acc).forEach(([h, a]) => { zh[z.zone][h] = sum(a) / a.length; });
      zinfo[z.zone] = { zone: z.zone, name: z.name, country: z.country };
    });
    const nz = [];
    (en && en.zones || []).forEach(z => {
      // just after midnight the file can still have yesterday as "today": the stored tomorrow is then the day in force
      const inForce = d => d && Array.isArray(d.hourStartsUtc) && d.hourStartsUtc.map(hk).includes(nowKey);
      const t = !inForce(z.today) && inForce(z.tomorrow) ? z.tomorrow : z.today; if (!t || z.stale || !t.hourStartsUtc || !['NO', 'SE'].includes(z.country)) return;
      const i = t.hourStartsUtc.map(hk).indexOf(nowKey);
      if (z.country === 'NO' && i >= 0) nz.push({ zone: z.zone, label: z.label, nok: t.local[i], prevNok: i > 0 ? t.local[i - 1] : null });
      zh[z.zone] = zh[z.zone] || {};
      [z.yesterday, t, z.tomorrow].forEach(d => { if (!d || !Array.isArray(d.hourStartsUtc) || !Array.isArray(d.eur)) return;
        d.hourStartsUtc.forEach((s, j) => { if (d.eur[j] != null) zh[z.zone][hk(s)] = d.eur[j] * 1000; }); });
      zinfo[z.zone] = { zone: z.zone, name: (z.country === 'NO' ? 'Norway ' : 'Sweden ') + z.zone, country: z.country, nordic: true };
    });
    const priceAt = (k, h) => { const v = Object.values(zinfo).filter(z => (z.country === k || (k === 'LU' && z.zone === 'DE-LU')) && zh[z.zone][h] != null).map(z => zh[z.zone][h]); return v.length ? sum(v) / v.length : null; };
    const pcodes = new Set(Object.values(zinfo).map(z => z.country).concat(['LU']));
    pcodes.forEach(k => { const p = priceAt(k, nowKey); if (p != null) put(k, { price: p }); });
    const zones = Object.values(zinfo).filter(z => zh[z.zone][nowKey] != null).map(z => Object.assign({ eur: zh[z.zone][nowKey] }, z)).sort((a, b) => a.eur - b.eur);
    // 5) Cross-border flows now (Energy-Charts per neighbour, ENTSO-E while it is hours behind; Statnett zone links netted per country)
    const pairs = NordlGeneration.links(eg, STALE_MS), EF = NordlGeneration.flows(eg);
    const net = {}, linkNet = {};
    if (g && g.flows && now - Date.parse(g.checkedAt) < STALE_MS) g.flows.forEach(fl => {
      // Statnett zone names: 'EN' is England (the North Sea Link), so it counts as GB
      const cc = z => z === 'EN' ? 'GB' : z.slice(0, 2), a = cc(fl.from), b = cc(fl.to); if (a === b || fl.mw == null) return;
      linkNet[a] = (linkNet[a] || 0) - fl.mw; linkNet[b] = (linkNet[b] || 0) + fl.mw;
      const [p, q] = [a, b].sort(); net[p + '-' + q] = (net[p + '-' + q] || 0) + (a === p ? fl.mw : -fl.mw);
    });
    // Net import always comes from the reading the country's mix and demand come from. Energy-Charts has it in the same row (step 1).
    // Energinet: demand is production plus exchange in that minute. Statnett: its own links in the same reading, because its
    // production is not complete everywhere (Sweden lacks about 3 GW); not when the mix has stood still for hours or a link is unconfirmed.
    const doubt = new Set((g && g.flowsUnconfirmed || []).flatMap(x => (x.areas || []).map(z => z.slice(0, 2))));
    Object.values(C).forEach(c => {
      if (c.src === 'Energinet') c.netImportMw = c.loadMw - c.genMw;
      else if (c.src === 'Statnett' && linkNet[c.code] != null && !doubt.has(c.code) && Date.parse(g.checkedAt) - Date.parse(c.time) <= AGE_NOTE_MS) c.netImportMw = linkNet[c.code];
    });
    Object.entries(net).forEach(([key, v]) => { if (pairs[key]) return; const [p, q] = key.split('-'); pairs[key] = { from: v >= 0 ? p : q, to: v >= 0 ? q : p, mw: Math.abs(v), at: g.checkedAt, src: 'Statnett' }; });
    // every measured link is kept (small ones are drawn thin and faint, not hidden)
    const flows = Object.values(pairs).sort((a, b) => b.mw - a.mw);
    // 5b) Flows per played-back hour from the same rows' hours (same direction rule; Statnett has no hourly links)
    const flowsAt = {};
    Object.entries(EF).forEach(([k, f]) => {
      const L = f.latest; if (!L || now - Date.parse(L.timeUtc) > STALE_MS) return;
      const nb = (f.neighbours || []).map(n => n.code);
      (f.hourly || []).forEach(row => { const h = hk(row[0]), P = flowsAt[h] = flowsAt[h] || {};
        nb.forEach((o, i) => { const mw = row[i + 1]; if (!o || mw == null) return;
          const from = mw > 0 ? o : k, to = mw > 0 ? k : o, key = [from, to].sort().join('-'); if (!P[key]) P[key] = { from, to, mw: Math.abs(mw) }; }); });
    });
    Object.keys(flowsAt).forEach(h => { flowsAt[h] = Object.values(flowsAt[h]).sort((a, b) => b.mw - a.mw); });
    // 6) Hourly flow volume: every border once. An hour with clearly fewer borders than the others is not a smaller flow: it stays open.
    const fvol = {};
    const most = Math.max(0, ...Object.values(flowsAt).map(a => a.length)); Object.keys(flowsAt).forEach(h => { if (flowsAt[h].length >= .9 * most) fvol[h] = sum(flowsAt[h].map(f => f.mw)); });
    // 7) The hour axis for charts and playback: up to 24 hours in a row, chosen by how much generation has every hour
    const hours = X ? X.lineHours(C, 24, Date.now()) : [];
    // The European line holds the same countries in every hour, so a country that comes or goes does not move it
    const same = X ? X.sameCountries(C, hours) : { codes: [], n: 0, of: 0, share: 0, enough: false, whole: false, missing: [] };
    const loads = Object.keys(C).filter(k => hours.every(h => C[k].byHour[h] && C[k].byHour[h].loadMw != null));
    const series = hours.map(h => {
      let gen = 0, ren = 0, co2 = 0, load = 0; const groups = {};
      loads.forEach(k => { load += C[k].byHour[h].loadMw; });
      if (same.enough) same.codes.forEach(k => { const x = C[k].byHour[h]; gen += x.gen; ren += x.ren * x.gen / 100; co2 += x.co2 * x.gen; Object.entries(x.groups).forEach(([t, v]) => { groups[t] = (groups[t] || 0) + v; }); });
      const ps = zones.map(z => zh[z.zone][h]).filter(v => v != null);
      return { h, n: same.n, nLoad: loads.length, src: srcCount(C, h, same.codes), ren: gen ? ren / gen * 100 : null, co2: gen ? co2 / gen : null, gw: loads.length ? load / 1000 : null, groups, price: ps.length ? sum(ps) / ps.length : null, flows: fvol[h] != null ? fvol[h] / 1000 : null };
    });
    return { C, zones, zh, zinfo, priceAt, nz, flows, flowsAt, hours, series, same, nowKey };
  }
  // Normal is NVE's own median for the week; the whole country is NVE's own row, never the five zones added up.
  function hydroModel(h, nat, norm) {
    if (!h || !Array.isArray(h.rows)) return null;
    const rows = h.rows.filter(r => r.fill_pct != null && r.stored_twh != null && r.fill_pct > 0);
    if (!rows.length) return null;
    const key = r => r.year * 100 + r.week, last = Math.max(...rows.map(key));
    const normalOf = (zone, week) => { const n = ((norm && norm.rows) || []).find(r => r.zone === zone && r.week === week); return n ? n.median_pct : null; };
    const zones = rows.filter(r => key(r) === last).sort((a, b) => a.zone < b.zone ? -1 : 1)
      .map(r => ({ zone: r.zone, fill: r.fill_pct, normal: normalOf(r.zone, r.week), twh: r.stored_twh, cap: r.stored_twh / (r.fill_pct / 100) }));
    const cap = sum(zones.map(z => z.cap)), twh = sum(zones.map(z => z.twh));
    const yr = Math.floor(last / 100), N = nat && nat.national && nat.year === yr && nat.week === last % 100 ? nat.national : null;
    const weeks = ((norm && norm.norway) || []).filter(r => r.year === yr && r.week <= last % 100).map(r => ({ week: r.week, fill: r.fill_pct, normal: normalOf('NO', r.week), twh: r.stored_twh })), W = weeks.find(w => w.week === last % 100);
    return { year: yr, week: last % 100, zones, twh: N && N.twh != null ? N.twh : W ? W.twh : twh, fill: N && N.fill != null ? N.fill * 100 : W ? W.fill : twh / cap * 100, normal: normalOf('NO', last % 100), weeks };
  }
  function worldModel(e) {
    const W = {}; if (!e || !e.monthly) return W;
    e.monthly.geographies.forEach(g => {
      const k = Object.keys(ISO3).find(c => ISO3[c] === g.code); if (!k || !g.rows || !g.rows.length) return;
      const r = g.rows[g.rows.length - 1], wind = r.wind && r.wind.share, solar = r.solar && r.solar.share;
      if (wind == null && solar == null) return;
      W[k] = { code: k, name: NAMES[k], ws: (wind || 0) + (solar || 0), wind, solar, period: r.period };
    });
    return W;
  }
  function usModel(u) {
    if (!u || !Array.isArray(u.authorities)) return null;
    const a = u.authorities.filter(x => x.demandMWh > 0);
    return { date: u.date, demandTwh: sum(a.map(x => x.demandMWh)) / 1e6, genTwh: sum(a.map(x => x.generationMWh || 0)) / 1e6, n: a.length, status: u.dataStatus };
  }

  function oilModel(o) {
    const J = o && o.jodi; if (!J || !Array.isArray(J.countries)) return null;
    const C = {}, pick = (c, m) => { const L = c.latest && c.latest[m]; return L && L.value != null ? { v: L.value, period: L.period, caution: L.quality !== '1' } : null; };
    J.countries.forEach(c => { const crude = pick(c, 'crude_production_kbd'), refining = pick(c, 'refinery_intake_kbd'); if (crude || refining) C[c.area] = { crude, refining }; });
    return { C, attribution: J.attribution };
  }

  /* ---------- value lookup for the map (now or a playback hour) ---------- */
  function valueOf(k, layer) {
    layer = layer || st.layer;
    if (OIL_LAYERS.includes(layer)) { const o = st.oil && st.oil.C[k] && st.oil.C[k][layer]; return o ? o.v : null; }
    if (WORLD_LAYERS.includes(layer)) { const w = (st.ember || {})[k]; return w ? w[layer] : null; }
    const h = st.hour != null ? st.d.hours[st.hour] : null, c = st.d.C[k];
    if (layer === 'price') return h ? st.d.priceAt(k, h) : c ? c.price : null;
    if (layer === 'gas') { const G = !h && st.gas && st.gas.C[k]; return G ? G.value : null; }   // a daily figure has no hours
    if (!c) return null;
    if (h) { const x = c.byHour[h]; if (!x) return null; return { ren: x.ren, demand: x.loadMw != null ? x.loadMw / 1000 : null, co2: x.co2 }[layer]; }
    const v = { ren: c.ren, demand: c.loadMw != null ? c.loadMw / 1000 : null, co2: c.co2 }[layer];
    return v == null ? null : v;
  }

  // Renewable share of a country whose thermal power is not split by fuel: some of it can be bioenergy
  const least = (k, short) => st.view === 'europe' && st.hour == null && st.d.C[k] && st.d.C[k].atLeast ? short ? '≥ ' : 'at least ' : '';
  // Generation figures that are often corrected later: shown with a note, in no European total, line or list of highest and lowest
  const isFirst = k => { const c = st.view === 'europe' && st.d.C[k], x = c && (st.hour != null ? c.byHour[st.d.hours[st.hour]] : c); return !!x && !!x.first && (st.hour == null || x.gen != null); };
  const firstNames = () => { const n = Object.keys(st.geo.europe.anchors).filter(isFirst).map(nameOf).sort(); return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0] || ''; };
  function itemTime(k) {
    if (st.view !== 'europe' || st.hour != null) return null;
    if (st.layer === 'price' || st.layer === 'gas') return null;
    const c = st.d.C[k]; return c ? c.time : null;
  }

  // Gas use with its day, and how it was found; or why a country has no figure
  const gasDay = k => { const G = st.gas && st.gas.C[k]; return G && G.value != null ? `gas day ${NordlGasUse.nice(G.day)}${G.calculated ? ', calculated from flows in and out' : ''}` : ''; };
  const gasWhy = k => { const G = st.gas && st.gas.C[k]; return !G ? 'We have no source with gas figures for this country.' : G.why || ''; };
  const gasLittle = k => { const G = st.gas && st.gas.C[k]; return G && G.little ? NordlGasUse.LITTLE[G.little] : ''; };   // known from yearly figures
  const gasMonth = k => { const G = st.gas && st.gas.C[k]; return G && G.monthly || null; };   // a recent monthly average, never in totals or lists
  const gasNames = codes => codes.filter(k => st.geo.europe.countries[k]).map(k => st.gas.C[k].name).sort().join(', ');
  const gasText = k => gasMonth(k) ? `Monthly figure: ${fmt(gasMonth(k).value)} GWh a day, ${gasMonth(k).text}. Why not a daily figure: ${gasWhy(k)}` : (gasLittle(k) || 'Gas use not known') + '. ' + gasWhy(k);
  // what a country makes at the chosen time, MW; shown where its use is not known
  const madeOf = k => { const c = st.d.C[k], h = st.hour != null ? st.d.hours[st.hour] : null, x = c && (h ? c.byHour[h] : c); return x ? (h ? x.gen : x.genMw) || null : null; };
  const nameOf = k => NAMES[k] || (st.geo.europe.names || {})[k] || k;
  const gasShare = k => { const G = st.gas && st.gas.C[k]; return G && G.share ? `Over a year, this figure adds up to ${Math.round(G.share * 100)} % of the official one.${G.note ? ' ' + G.note : ''}` : ''; };

  /* ---------- drawing helpers ---------- */
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16), m = c => Math.max(0, Math.min(255, Math.round(f < 0 ? c * (1 + f) : c + (255 - c) * f)));
    return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(m).map(v => v.toString(16).padStart(2, '0')).join('');
  }
  function prism(x, y, w, h, base) {
    const d = w * 0.55, e = -w * 0.32, a = x - w / 2, b = x + w / 2, p = arr => arr.map(f1).join(' ');
    return `<polygon points="${p([b, y, b + d, y + e, b + d, y + e - h, b, y - h])}" fill="${shade(base, -0.45)}"/>` +
      `<polygon points="${p([a, y, b, y, b, y - h, a, y - h])}" fill="${base}"/>` +
      `<polygon points="${p([a, y - h, b, y - h, b + d, y + e - h, a + d, y + e - h])}" fill="${shade(base, 0.35)}"/>`;
  }
  const stepOf = (L, v) => L.bins.filter(b => v >= b).length;
  let tips = [];
  const tip = html => { tips.push(html); return ` data-tip="${tips.length - 1}"`; };
  const tipRows = r => r.filter(x => x[1] != null && x[1] !== '–').map(([a, b]) => `<div class="ov2-tr"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('');
  // ---- Today in energy: the daily briefing (data/briefings/latest.json, written by scripts/briefing.py) ----
  const TOPIC = { power: 'Power', gas: 'Gas', oil: 'Oil', world: 'World', tomorrow: 'Tomorrow' };
  function briefOk(b) {
    if (!b || !Array.isArray(b.stories) || !b.stories.length || !b.date) return false;
    return (Date.now() - Date.parse(b.date + 'T00:00:00Z')) / 864e5 < 2;   // today's or yesterday's, never older
  }
  function briefGo(L) {
    if (L.view) {
      stopPlay(); st.view = L.view; st.label = L.view === 'europe' ? 'Europe' : 'World'; st.sel = null;
      st.layer = L.layer || (L.view === 'europe' ? 'ren' : 'ws');
      if (L.hour && st.d && L.view === 'europe' && st.layer !== 'gas') toHour(hk(L.hour)); else choose(null);
      if (L.view === 'world') loadWorld(); else render();
    }
    const how = { behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' };
    const target = L.scroll ? document.getElementById(L.scroll) : L.view ? root.querySelector('.ov2-mapcard') : null;
    if (target) { target.scrollIntoView(how); return; }
    // cards in "Europe and the world" are drawn when that section comes near the screen: go there, then to the card
    const world = L.scroll && /^ov2w-/.test(L.scroll) ? document.getElementById('ov2w') : null;
    if (world) {
      world.scrollIntoView({ behavior: 'auto', block: 'start' });
      let tries = 0; const wait = () => { const t = document.getElementById(L.scroll); if (t) t.scrollIntoView({ behavior: 'auto', block: 'start' }); else if (++tries < 50) setTimeout(wait, 100); };
      wait(); return;
    }
    if (!L.view && L.href && L.href !== '#overview') location.hash = L.href;
  }
  function briefLink(s) {
    const L = s.link || {}, label = esc(L.label || 'Open') + ' <span aria-hidden="true">\u2192</span>';
    const go = L.view || L.scroll;
    return `<a class="ov2-brief-go" href="${esc(L.href || '#overview')}"${go ? ` data-go="${esc(JSON.stringify(L))}"` : ''}>${label}</a>`;
  }
  function briefSrc(s) {
    return `<p class="ov2-brief-src">${esc(s.source || '')}${s.ageNote ? ' \u00b7 ' + esc(s.ageNote) : ''}${s.estimate ? ' \u00b7 <span class="ov2-brief-est">estimate</span>' : ''}</p>`;
  }
  // a published text that was wrong is not rewritten: what is right stands under it (scripts/briefing.py --correct)
  function briefFix(c) {
    if (!c || !c.right) return '';
    const on = new Date(c.corrected + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return `<div class="ov2-brief-fix"><b>Corrected ${esc(on)}.</b> It said: ${esc(c.said)} <span>Right: ${esc(c.right)}</span></div>`;
  }
  function briefSpark(sp) {
    const v = (sp && sp.values || []).filter(x => x != null && isFinite(x)); if (v.length < 3) return '';
    const all = sp.normal != null ? v.concat([sp.normal]) : v, mx = Math.max(...all), mn = Math.min(...all);
    const W = 220, H = 44, X = i => i * W / (v.length - 1), Y = x => H - 4 - (x - mn) / ((mx - mn) || 1) * (H - 8);
    const d = v.map((x, i) => (i ? 'L' : 'M') + f1(X(i)) + ' ' + f1(Y(x))).join(' ');
    const n = sp.normal != null ? `<line x1="0" x2="${W}" y1="${f1(Y(sp.normal))}" y2="${f1(Y(sp.normal))}" class="ov2-brief-norm"/>` : '';
    const lab = `Last ${v.length} values, ${sp.unit || ''}${sp.normal != null ? '; dashed line = normal (' + fmt(sp.normal, Math.abs(sp.normal) < 10 ? 2 : 0) + ')' : ''}`;
    return `<figure class="ov2-brief-spark"><svg viewBox="-3 0 ${W + 6} ${H}" role="img" aria-label="${esc(lab)}">${n}<path d="${d}" fill="none" stroke="#f2a541" stroke-width="2" stroke-linejoin="round"/><circle cx="${f1(X(v.length - 1))}" cy="${f1(Y(v[v.length - 1]))}" r="3.2" fill="#f2a541"/></svg><figcaption>${esc(sp.unit || '')} \u00b7 dashed = normal</figcaption></figure>`;
  }
  function briefPanel() {
    const b = st.brief; if (!b) return '';
    const [lead, ...rest] = b.stories, tm = rest.find(s => s.type === 'tomorrow'), cards = rest.filter(s => s !== tm).slice(0, tm ? 2 : 3).concat(tm ? [tm] : []), dt = new Date(b.date + 'T12:00:00Z'), gen = b.generated ? new Date(b.generated) : null;
    const day = dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
    const card = s => `<article class="ov2-brief-card ov2-t-${esc(s.topic)}"><p class="ov2-brief-tag">${esc(TOPIC[s.topic] || s.topic)}</p><h3>${esc(s.title)}</h3><p class="ov2-brief-d">${esc(s.detail)}</p>${briefFix(s.correction)}${briefSrc(s)}${briefLink(s)}</article>`;
    return `<section class="ov2-card ov2-brief" aria-labelledby="ov2-brief-h">
<div class="ov2-brief-head"><h2 id="ov2-brief-h">Today in energy</h2><span class="ov2-brief-meta">${esc(day)}${gen && !isNaN(gen) ? ' \u00b7 updated ' + esc(gen.toISOString().slice(11, 16)) + ' UTC' : ''}</span><a class="ov2-brief-past" href="briefings.html">Past briefings</a></div>
<article class="ov2-brief-lead ov2-t-${esc(lead.topic)}"><div class="ov2-brief-text"><p class="ov2-brief-tag">${esc(TOPIC[lead.topic] || lead.topic)}</p><h3>${esc(lead.title)}</h3><p class="ov2-brief-d">${esc(lead.detail)}</p>${briefFix(lead.correction)}${briefSrc(lead)}${briefLink(lead)}</div>${briefSpark(lead.spark)}</article>
${rest.length ? `<div class="ov2-brief-cards">${cards.map(card).join('')}</div>` : ''}
</section>`;
  }
  function spark(arr, color, label) {
    const v = arr.filter(x => x != null); if (v.length < 2) return '<div class="ov2-spark"></div>';
    const mx = Math.max(...v), mn = Math.min(...v), X = i => i * 160 / (arr.length - 1), Y = x => 32 - (x - mn) / ((mx - mn) || 1) * 26;
    let d = '', on = false; arr.forEach((x, i) => { if (x == null) { on = false; return; } d += (on ? ' L' : ' M') + f1(X(i)) + ' ' + f1(Y(x)); on = true; });
    let li = arr.length - 1; while (li > 0 && arr[li] == null) li--;
    return `<svg viewBox="-4 0 168 36" role="img" aria-label="${esc(label)}" class="ov2-spark"><path class="ov2-draw" d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/><circle cx="${f1(X(li))}" cy="${f1(Y(arr[li]))}" r="3" fill="${color}"/></svg>`;
  }
  /* ---------- render ---------- */
  function europeNow(only) {
    const C = st.d.C, eu = only || Object.keys(st.geo.europe.anchors);
    let load = 0, nLoad = 0, gen = 0, ren = 0, co2 = 0, n = 0; const groups = {};
    eu.forEach(k => { const c = C[k]; if (!c || !c.mix || !c.genMw) return; if (c.loadMw != null) { load += c.loadMw; nLoad++; } if (c.first) return; n++; gen += c.genMw; ren += c.ren * c.genMw / 100; co2 += c.co2 * c.genMw;
      Object.entries(c.groups || {}).forEach(([t, v]) => { groups[t] = (groups[t] || 0) + v; }); });
    return { n, of: eu.length, load: nLoad ? load : null, nLoad, gen, ren: gen ? ren / gen * 100 : null, co2: gen ? co2 / gen : null, groups };
  }
  // Countries whose generation is shown while their source gives no use (Great Britain): left out of every demand total, and named
  function noUse(h) {
    const names = Object.keys(st.geo.europe.anchors).filter(k => { const c = st.d.C[k], x = c && (h ? c.byHour[h] : c); return x && (h ? x.gen : x.mix && x.genMw) && x.loadMw == null; }).map(nameOf);
    return names.length > 3 ? names.length + ' countries' : names.join(names.length > 2 ? ', ' : ' and ');
  }
  // Which countries the hourly European lines hold, in words
  function lineNote(d) {
    const s = d.same, used = new Set(s.codes.flatMap(k => d.hours.map(h => d.C[k].byHour[h].src))), both = used.has('ENTSO-E') && used.has('Energy-Charts') ? ' Hours are joined from ENTSO-E and Energy-Charts: one source per country and hour, named in the details.' : '';
    const F = Object.values(d.C).filter(c => c.first && c.genMw > 0).map(c => c.name).sort(), first = F.length ? ` Left out, because their first figures are often corrected later: ${F.join(', ')}.` : '';
    if (lost('eg')) return NOTLOADED;
    if (!d.hours.length) return `No country has figures by the hour from the last ${window.OvInsights ? OvInsights.LINE_HOURS : 24} hours.`;
    if (s.whole) return `The same ${s.n} countries in every hour.${both}${first}`;
    const m = s.missing, left = `${m.slice(0, 4).join(', ')}${m.length > 4 ? ` and ${m.length - 4} more` : ''}`;
    return s.enough ? `The same ${s.n} of ${s.of} countries in every hour, with ${Math.round(s.share * 100)} % of the generation shown now. Not in it, because hours or main sources are missing: ${left}.${both}${first}`
      : `Only ${s.n} of ${s.of} countries have figures for every hour, with ${Math.round(s.share * 100)} % of the generation shown now. That is too little for a European line.`;
  }
  function render() {
    tips = [];
    // Without the Europe file only a few countries are left, and without energy.json at most a few stored prices:
    // no European total, line or cheapest zone is made from them
    const isEU = st.view === 'europe', noEU = isEU && lost('eg'), onMap = st.geo.europe.zones || {}, Z = lost('en') ? [] : st.d.zones.filter(z => onMap[z.zone]), S = noEU ? [] : st.d.series, T = europeNow();
    if (noEU) T.ren = T.co2 = null;
    const cheap = Z[0], dear = Z[Z.length - 1];
    const X = window.OvInsights, euCodes = Object.keys(st.geo.europe.anchors), times = {};
    euCodes.forEach(k => { const c = st.d.C[k]; if (c && c.time) times[k] = c.time; });
    const fr = X && isEU ? X.freshness(times, euCodes.length) : null, pic = X && isEU && X.picture(euCodes.map(k => st.d.C[k]).filter(c => c && c.mix && c.genMw).map(c => ({ t: c.time, mw: c.genMw })));
    const old = st.old = pic && pic.old ? pic : null, Q = st.d.same, part = isEU && Q && !Q.whole ? Q : null;
    const why = X && isEU && !noEU ? X.explain(T, S, old && 'around ' + old.at, part && Object.assign({ n: part.n, enough: part.enough }, (({ ren, groups }) => ({ ren, groups }))(europeNow(part.codes)))) : '';
    st.marks = X && isEU && !noEU ? X.markers({ now: Date.now(), hours: st.d.hours, series: S, flows: NordlGeneration.flows(st.eg), zh: st.d.zh, names: NAMES, scope: part ? ` in ${part.n} countries` : '', zoneName: z => (st.d.zinfo[z] || {}).name || z }) : [];
    // Prices are often in for some zones only; the cheapest and dearest are then said to be among those
    // "Reporting" = figures at most 7 hours old; the totals also hold older ones, and then the text says how many are recent
    const late = fr && X.freshness(Object.fromEntries(Object.entries(times).filter(([k]) => !st.d.C[k].first)), euCodes.length).upToDate < T.n;
    // demand has its own count: not every country with generation figures reports its use
    const useAt = Object.fromEntries(Object.entries(times).filter(([k]) => st.d.C[k].mix && st.d.C[k].genMw && st.d.C[k].loadMw != null)), fu = X && isEU ? X.freshness(useAt, euCodes.length) : null, without = isEU ? noUse() : '';
    const nz = Object.keys(st.geo.europe.zones || {}).length, some = Z.length < nz ? `${Z.length} of ${nz} price zones` : '';
    const title = isEU ? (old ? 'Europe\u2019s power around ' + old.at : 'Europe\u2019s power, right now') : (st.label === 'World' || st.label === 'Europe' ? 'The world\u2019s power' : st.label + '\u2019s power');
    const head = isEU
      ? (T.ren != null ? `${Math.round(T.ren)} % of the electricity generated in ${T.n} ${late ? '' : 'reporting '}countries ${old ? 'was renewable. Most of these figures are from ' + old.at + ' or earlier (' + old.ago + ')' : 'is renewable right now'}.` : noEU ? 'Figures for most of Europe could not be loaded, so there is no European total now.' : 'Live generation data is still arriving.') +
        (cheap ? ` ${some ? `Among the ${some} with a price this hour, power is` : old ? 'This hour, power is' : 'Power is'} cheapest in ${esc(cheap.name)} (€${fmt(cheap.eur)}/MWh)${dear && dear !== cheap ? ` and dearest in ${esc(dear.name)} (€${fmt(dear.eur)}/MWh)` : ''}${old || some ? '' : ' this hour'}.` : '')
      : OIL_LAYERS.includes(st.layer) ? 'Where the world\u2019s crude oil is produced and refined, from the latest month each country has reported to JODI. Monthly data with reporting lags.'
      : 'How much of each country\u2019s electricity came from wind and sun last month (Ember, monthly data). Switch to Europe for live, quarter-hourly data.';
    const flowNow = st.d.flows.reduce((a, f) => a + f.mw, 0) / 1000;
    const lineOf = part && part.enough ? `; line = ${part.n} countries` : '';
    const kp = isEU ? [
      ['Demand', noEU || T.load == null ? '–' : fmt(T.load / 1000, 1), 'GW', noEU ? 'could not be loaded' : (fu && fu.upToDate < T.nLoad ? `${T.nLoad} countries, ${fu.upToDate} of them from the last ${X.REPORT_HOURS} hours` : `${T.nLoad} of ${T.of} countries reporting`) + (without ? `; not known for ${without}` : '') + (S.length && S[0].nLoad < T.nLoad ? `; line = ${S[0].nLoad} countries` : ''), S.map(s => s.gw), '#5aa9e6'],
      ['Renewables', T.ren != null ? fmt(T.ren) : '–', '%', noEU ? 'could not be loaded' : (old ? 'share of generation, latest figures' : 'share of generation now') + lineOf, S.map(s => s.ren), '#3ddbb0'],
      ['Day-ahead price', Z.length ? `${fmt(cheap.eur)}–${fmt(dear.eur)}` : '–', '€/MWh', !Z.length && lost('en') ? 'could not be loaded' : `cheapest to dearest ${some ? 'of ' + some : 'zone'}; line = average`, S.map(s => s.price), '#f2a541'],
      ['CO₂ per kWh', T.co2 != null ? fmt(T.co2) : '–', 'g', noEU ? 'could not be loaded' : 'our estimate from the mix' + lineOf, S.map(s => s.co2), '#ff8a73'],
      ['Cross-border flows', noEU ? '–' : fmt(flowNow, 1), 'GW', noEU ? 'could not be loaded' : `${st.d.flows.length} measured links`, S.map(s => s.flows), '#9fd4ff']
    ] : [];
    const layers = isEU ? EU_LAYERS : WORLD_LAYERS;
    root.classList.toggle('ov2-static', !st.anim || reduceMotion());
    if (front) { front.draw(ctx, { T, S, Z, noEU, fr, old, why, part, late, nz, kp, cards: isEU ? charts : null }); wire(); st.anim = false; return; }
    root.innerHTML = `
<div class="ov2-head"><p class="ov2-eyebrow">${isEU ? (old ? 'LATEST FIGURES · Europe' : '<span class="ov2-live" aria-hidden="true"></span>LIVE · Europe') : 'MONTHLY · Ember monthly data'}</p>
<h1 class="ov2-title">${title}</h1>${isEU && fr ? `<p class="ov2-fresh">${esc(old ? `Newest: ${fr.text.slice(5)}` : fr.text)}</p>` : ''}<p class="ov2-lede">${head}</p>${NordlData.lostNote((isEU ? EU_FILES : WORLD_FILES).map(k => FILES[k]))}</div>
${kp.length ? `<div class="ov2-kpis">${kp.map(k => `<div class="ov2-card ov2-kpi"><div class="ov2-k">${k[0]}</div><div class="ov2-v">${k[1]}<span>${k[2]}</span></div><div class="ov2-s">${k[3]}</div>${spark(k[4], k[5], k[0] + ' over the last ' + k[4].length + ' hours')}</div>`).join('')}</div>` : ''}
${isEU && why ? `<p class="ov2-why"><span class="ov2-why-k">Why it\u2019s like this</span> ${esc(why)} <span class="ov2-why-src">From Energy-Charts, ${backupNames(true).length ? 'ENTSO-E, ' : ''}Statnett, Energinet and Elexon data</span></p>` : ''}
${isEU ? briefPanel() : ''}
<section class="ov2-card ov2-mapcard" aria-label="Map">
  <div class="ov2-bar"><div role="group" aria-label="Map area">${[['europe', 'Europe'], ['world', 'World']].map(([v, n]) => `<button type="button" class="ov2-chip${st.view === v ? ' on' : ''}" data-view="${v}" aria-pressed="${st.view === v}">${n}</button>`).join('')}</div>
  <div role="group" aria-label="Map layer">${layers.map(l => `<button type="button" class="ov2-chip${st.layer === l ? ' on' : ''}" data-layer="${l}" aria-pressed="${st.layer === l}"${l === 'gas' && !st.gas ? ' disabled' : ''}>${LAYERS[l].name}</button>`).join('')}</div>
  ${isEU && window.NordlOutages ? `<div role="group" aria-label="Also on the map"><button type="button" class="ov2-chip${st.showCuts ? ' on' : ''}" data-cuts aria-pressed="${st.showCuts}">Power outages (UK)</button></div>` : ''}</div>
  <div class="ov2-mapwrap"><div class="ov2-map">${mapSvg()}${priceNote()}${legend()}${isEU ? `<div class="ov2-cutzoom">${cutZoom()}</div><div class="ov2-cuts">${cutLine()}</div>` + playbar() : ''}</div><aside class="ov2-side" aria-live="polite">${sidePanel(T)}</aside></div>
</section>
${isEU ? charts(T) : ''}
<p class="ov2-src">${sources()}</p>
<div class="ov2-tip" role="status" hidden></div>`;
    wire();
    st.anim = false;
  }

  // Power cuts now (outages-now.js). The file runs out by itself: when no new one can be read, the dots go and the line says so.
  function loadCuts() {
    if (!window.NordlOutages) return;
    return NordlOutages.load(get).then(d => { st.cuts = d || st.cuts || {}; if (!front && st.view === 'europe' && !st.timer && !root.contains(document.activeElement)) render(); else cutsRefresh(); });
  }
  function cutsRefresh() {   // the visitor is using the map: change only the dots and the line, and keep the keyboard's place
    const g = root.querySelector('.ov2-cutdots'), p = root.querySelector('.ov2-cuts'), z = root.querySelector('.ov2-cutzoom'); if (g) g.innerHTML = cutDots(); if (z) z.innerHTML = cutZoom(); if (p) p.innerHTML = cutLine();
  }
  const cutsOn = () => !!front || (st.view === 'europe' && st.hour == null && st.showCuts);
  // a phone's map of Europe is too small to press one power cut on, so the UK stands below it once more, larger
  function cutZoom() {
    if (!cutsOn() || !NordlOutages.usable(st.cuts) || (!front && root.clientWidth >= 640)) return '';
    const V = st.geo.europe;
    return `<svg viewBox="78 136 172 190" role="img" aria-label="Power outages in the UK, larger map" class="ov2-cutsvg"><rect x="78" y="136" width="172" height="190" fill="#0a1722"/><path d="${V.land}" fill="#17303f" stroke="#3a6782" stroke-width=".4"/>${cutDots(.95)}</svg>`;
  }
  function cutDots(size) {
    if (!cutsOn() || !st.cuts) return '';
    const f2 = v => v.toFixed(2), k = size || (root.clientWidth < 640 ? 1.7 : 1.15), O = NordlOutages, path = r => 'M' + r.map(q => europeXY(q).map(f1).join(' ')).join('L') + 'Z';
    const areas = O.covered(st.cuts).map(a => { const d = (a.geometry.type === 'Polygon' ? [a.geometry.coordinates] : a.geometry.coordinates).map(p => p.map(path).join('')).join('');
      return `<path class="ov2-cutarea" data-state="${a.state}" d="${d}" fill="${a.state === 'live' ? 'none' : 'url(#ov2cuthatch)'}" stroke="${a.state === 'live' ? '#eafff8' : O.COLORS.none}" stroke-opacity=".55" stroke-width=".6" pointer-events="none"/>`; }).join('');
    return `<defs><pattern id="ov2cuthatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#0f1b25" fill-opacity=".55"/><line x1="0" y1="0" x2="0" y2="5" stroke="#b9cad8" stroke-width="1.3"/></pattern></defs>${areas}`
      + O.rows(st.cuts).filter(o => o.at).sort((a, b) => (b.customers || 0) - (a.customers || 0)).map(o => { const [x, y] = europeXY(o.at), r = Math.min(7, 2.1 + Math.sqrt(o.customers || 1) * .07) * k, s = r * 1.25;
      return `<path class="ov2-cut" data-kind="${o.kind}" d="${o.kind === 'planned' ? `M${f2(x)} ${f2(y - s)}L${f2(x + s)} ${f2(y)}L${f2(x)} ${f2(y + s)}L${f2(x - s)} ${f2(y)}Z` : `M${f2(x - r)} ${f2(y)}a${f2(r)} ${f2(r)} 0 1 0 ${f2(2 * r)} 0a${f2(r)} ${f2(r)} 0 1 0 ${f2(-2 * r)} 0Z`}" fill="${O.COLORS[o.kind]}" stroke="#fff" stroke-width="${.7 * k}"${tip(`<div class="ov2-tt">Power cut: ${esc(o.name.toLowerCase())}</div>${tipRows(O.details({ customers: o.customers, place: o.place, start: O.when(o.start), end: O.when(o.end), late: Date.parse(o.end) < Date.now(), company: o.company, asOf: O.when(o.asOf), credit: o.credit, rough: o.rough }).filter(q => q[1] != null && !['Credit', 'Position'].includes(q[0])).map(q => q.map(String)))}<div class="ov2-tn">Rough place, not the exact spot.</div>`)}/>`; }).join('');
  }
  function cutLine() {
    if (!cutsOn() || !st.cuts) return '';
    return `${NordlOutages.html(st.cuts)} <a href="map.html?layers=grid,outages#map=5/54.2/-2.6">See them on the full map</a>${NordlOutages.usable(st.cuts) ? `<details class="ov2-cutsrc"><summary>Sources and licences</summary>${esc(NordlOutages.credit(st.cuts))}.</details>` : ''}`;
  }
  // the file is read only when the map comes near the screen, so that the page itself is not slower
  let cutsNear = null;
  function askCuts() {
    if (cutsNear) cutsNear.disconnect(); cutsNear = null;
    const card = root.querySelector(front ? '.fp-cuts' : '.ov2-mapcard'); if (st.cuts || st.cutsAsked || !cutsOn() || !card || !window.NordlOutages) return;
    cutsNear = new IntersectionObserver(e => { if (!e.some(x => x.isIntersecting)) return; cutsNear.disconnect(); st.cutsAsked = true; loadCuts(); }, { rootMargin: '300px' });
    cutsNear.observe(card);
  }

  function wire() {
    askCuts();
    const cuts = root.querySelector('[data-cuts]');
    if (cuts) cuts.onclick = () => { st.showCuts = !st.showCuts; render(); if (st.showCuts && st.cuts && !NordlOutages.usable(st.cuts)) loadCuts(); root.querySelector('[data-cuts]').focus(); };
    const restart = () => { st.anim = true; };
    root.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { stopPlay(); st.view = b.dataset.view; st.label = st.view === 'europe' ? 'Europe' : 'World'; st.sel = null; choose(null); st.layer = st.view === 'europe' ? 'ren' : 'ws'; restart(); if (st.view === 'world') loadWorld(); else render(); });
    root.querySelectorAll('[data-layer]').forEach(b => b.onclick = () => { st.layer = b.dataset.layer; if (st.layer === 'gas') { stopPlay(); st.hour = null; } render(); });
    root.querySelectorAll('[data-go]').forEach(a => a.onclick = e => { let L; try { L = JSON.parse(a.dataset.go); } catch (_) { return; } e.preventDefault(); briefGo(L); });
    root.querySelectorAll('[data-sel]').forEach(el => { const pick = () => { st.sel = el.dataset.sel === st.sel ? null : el.dataset.sel; render(); };
      el.addEventListener('click', pick); el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }); });
    const slider = root.querySelector('#ov2-hour');
    if (slider) slider.oninput = () => { stopPlay(); const v = +slider.value; choose(v >= st.d.hours.length - 1 ? null : v); render(); const s2 = root.querySelector('#ov2-hour'); if (s2) s2.focus(); };
    const play = root.querySelector('[data-play]');
    if (play) play.onclick = () => { if (st.timer) { stopPlay(); render(); } else startPlay(); };
    root.querySelectorAll('[data-hour]').forEach(b => b.onclick = () => { stopPlay(); const i = +b.dataset.hour; choose(i >= st.d.hours.length - 1 ? null : i); render();
      const again = root.querySelector('[data-hour="' + i + '"]:is(.ov2-mkchip,.fp-hours button)'); if (again) again.focus(); });
    const live = root.querySelector('[data-live]');
    if (live) live.onclick = () => { stopPlay(); choose(null); render(); };
    // hover / tap cards
    const box = root.querySelector('.ov2-tip');
    const show = (el, x, y) => { const i = el.getAttribute('data-tip'); if (i == null || tips[i] == null) return; box.innerHTML = tips[i]; box.hidden = false;
      const r = root.getBoundingClientRect(), bw = box.offsetWidth, bh = box.offsetHeight;
      let left = x - r.left + 14, top = y - r.top + 14; if (left + bw > r.width - 4) left = x - r.left - bw - 14; if (left < 4) left = 4; if (y + bh + 20 > innerHeight) top = y - r.top - bh - 14;
      box.style.left = left + 'px'; box.style.top = top + 'px'; };
    root.onpointermove = e => { if (e.pointerType === 'touch') return; const el = e.target.closest && e.target.closest('[data-tip]'); if (el && root.contains(el)) show(el, e.clientX, e.clientY); else box.hidden = true; };
    root.onpointerleave = () => { box.hidden = true; };
    root.onpointerdown = e => { if (e.pointerType !== 'touch') return; const el = e.target.closest && e.target.closest('[data-tip]'); if (el) show(el, e.clientX, e.clientY); else box.hidden = true; };
    root.querySelectorAll('[data-tip][tabindex]').forEach(el => { el.addEventListener('focus', () => { const r = el.getBoundingClientRect(); show(el, r.right, r.top); }); el.addEventListener('blur', () => { box.hidden = true; }); });
  }
  function startPlay() {
    if (st.d.hours.length < 2) return;
    choose(0);
    st.timer = setInterval(() => { if (st.hour == null || st.hour >= st.d.hours.length - 1) { stopPlay(); st.hour = null; render(); return; } st.hour++; if (front) front.step(ctx); else render(); }, reduceMotion() ? 1400 : 700);
    render();
  }
  function stopPlay() { if (st.timer) { clearInterval(st.timer); st.timer = null; } }
  function playbar() {
    const H = st.d.hours, left = st.left && st.hour == null ? `<p class="ov2-mkdetail ov2-left">${esc(leftText())}</p>` : ''; if (H.length < 2) return left;
    if (st.layer === 'gas') return '<p class="ov2-mkdetail">Gas use is shown per day. Many operators report by the hour late or not at all, so there is no hour-by-hour playback on this layer.</p>';
    const i = st.hour == null ? H.length - 1 : st.hour, at = st.hour == null ? (st.old ? 'Latest' + (st.old.at.includes(',') ? ', ' + st.old.at : '') : 'Now') : wl(H[i]) + ' UTC';
    const marks = st.marks || [], chips = window.OvInsights ? OvInsights.pickChips(marks, 6) : [], sel = st.hour != null ? chips.find(m => m.i === st.hour) || marks.find(m => m.i === st.hour) : null;
    return `<div class="ov2-play"><button type="button" class="ov2-chip" data-play aria-label="${st.timer ? 'Pause' : 'Play the last ' + H.length + ' hours'}">${st.timer ? '❚❚ Pause' : '▶ Play ' + H.length + ' h'}</button>
<label class="ov2-slide"><span class="ov2-sr">Hour shown on the map</span><input id="ov2-hour" type="range" min="0" max="${H.length - 1}" step="1" value="${i}" aria-valuetext="${esc(at)}">${marks.map(m => `<span class="ov2-mk ov2-mk-${m.kind}" style="left:calc(8px + (100% - 16px) * ${(m.i / (H.length - 1)).toFixed(4)})" aria-hidden="true"${tip(`<div class="ov2-tt">${esc(wl(m.h))} UTC</div><div class="ov2-tn">${esc(m.detail)}</div>`)}></span>`).join('')}</label>
<span class="ov2-at">${esc(at)}</span>${st.hour != null ? '<button type="button" class="ov2-chip" data-live>Back to now</button>' : ''}</div>${left}
${chips.length ? `<div class="ov2-mkchips" role="group" aria-label="Notable hours in the last ${H.length} hours">${chips.map(m => `<button type="button" class="ov2-mkchip ov2-mk-${m.kind}" data-hour="${m.i}" aria-pressed="${st.hour === m.i || (st.hour == null && m.i === H.length - 1)}" title="${esc(m.detail)}"><i aria-hidden="true"></i>${esc(m.chip)}</button>`).join('')}</div>` : ''}
${sel ? `<p class="ov2-mkdetail">${esc(sel.detail)}</p>` : ''}`;
  }

  // the values of the chosen layer: { items: what stands on the map, zoneMode, hKey }. st.items is what totals and lists are made from
  function mapItems() {
    const isEU = st.view === 'europe', V = st.geo[st.view];
    let codes = Object.keys(V.anchors).filter(k => isEU || !EUROPE_SMALL.includes(k));
    if (!isEU) { const kept = [];   // largest values first; skip a column that would stand on top of a larger one
      codes.filter(k => valueOf(k) != null).sort((a, b) => valueOf(b) - valueOf(a)).forEach(k => { const [x, y] = V.anchors[k];
        if (kept.length < WORLD_COLS && !kept.some(j => Math.hypot(V.anchors[j][0] - x, V.anchors[j][1] - y) < 26)) kept.push(k); });
      codes = kept; }
    // what stands on the map: countries, or bidding zones on the price layer
    const hKey = isEU && st.hour != null ? st.d.hours[st.hour] : isEU ? st.d.nowKey : null;
    const zoneMode = isEU && st.layer === 'price' && V.zones;
    const items = zoneMode
      ? Object.values(st.d.zinfo).filter(z => V.zones[z.zone] && st.d.zh[z.zone] && st.d.zh[z.zone][hKey] != null)
          .map(z => ({ key: z.zone, sel: z.country, code: z.zone, name: z.name || z.zone, v: st.d.zh[z.zone][hKey], at: V.zones[z.zone] }))
      : codes.map(k => ({ key: k, sel: k, code: k, name: NAMES[k] || k, v: valueOf(k), at: V.anchors[k], t: itemTime(k) })).filter(x => x.v != null);
    st.items = isEU ? items.slice() : Object.keys(Object.assign({}, V.countries, V.anchors)).map(k => ({ key: k, code: k, name: NAMES[k] || k, v: valueOf(k) })).filter(x => x.v != null);
    // monthly gas figures: on the same scale, drawn paler with a dashed outline; st.items (total, highest, lowest) does not have them
    if (isEU && st.layer === 'gas') codes.forEach(k => { const m = gasMonth(k); if (m && V.anchors[k]) items.push({ key: k, sel: k, code: k, name: nameOf(k), v: m.value, at: V.anchors[k], month: m }); });
    return { items, zoneMode, hKey };
  }
  function mapSvg() {
    const isEU = st.view === 'europe', V = st.geo[st.view], L = LAYERS[st.layer];
    if (!isEU && st.ember === null) { st.items = []; return '<p class="ov2-loading">Loading world data…</p>'; }
    const narrow = root.clientWidth < 640, pad = isEU ? 60 : 70;
    const vx = isEU && narrow ? 92 : 0, vw = isEU && narrow ? 788 : 1000;
    const { items, zoneMode, hKey } = mapItems();
    const vals = items.map(x => x.v), l0 = st.layer === 'ren';
    const vmax = L.max || Math.max(1, ...vals), H = isEU ? (zoneMode ? 110 : 150) : 95, W = isEU ? (zoneMode ? 11 : 13) : 8;
    const inScope = k => isEU ? !!V.anchors[k] : true;
    const detail = k => {
      if (!isEU) { const w = (st.ember || {})[k], o = st.oil && st.oil.C[k];
        return tipRows([['Wind', w && w.wind != null ? fmt(w.wind, 1) + ' %' : null], ['Solar', w && w.solar != null ? fmt(w.solar, 1) + ' %' : null], ['Power month', w ? w.period : null],
          ['Crude output', o && o.crude ? fmt(o.crude.v) + ' kb/d (' + o.crude.period + ')' : null], ['Refinery intake', o && o.refining ? fmt(o.refining.v) + ' kb/d (' + o.refining.period + ')' : null]]); }
      const c = st.d.C[k], v = l => valueOf(k, l);
      return tipRows([['Renewables', v('ren') != null ? least(k) + fmt(v('ren')) + ' %' : null], ['Price', v('price') != null ? '€' + fmt(v('price')) + '/MWh' : null],
        [c && c.loadKind === 'estimated' && st.hour == null ? 'Demand (est.)' : 'Demand', v('demand') != null ? fmt(v('demand'), 1) + ' GW' : madeOf(k) ? 'not known' : null], ['Made', v('demand') == null && madeOf(k) ? fmt(madeOf(k) / 1000, 1) + ' GW' : null], ['CO₂ (est.)', v('co2') != null ? fmt(v('co2')) + ' g/kWh' : null],
        ['Gas use', v('gas') != null ? fmt(v('gas')) + ' GWh a day' : null], ['Net import', st.hour == null && c && c.netImportMw != null ? fmt(c.netImportMw / 1000, 1) + ' GW' : null]]) +
        (isFirst(k) ? `<div class="ov2-tn ov2-first">${NordlGeneration.FIRST}</div>` : '') +
        (st.hour != null ? `<div class="ov2-tn">${esc(wl(st.d.hours[st.hour]))} UTC${srcAt(c) ? ' · ' + esc(srcAt(c)) : ''}</div>` : st.layer === 'gas' ? `<div class="ov2-tn">${esc(v('gas') != null ? 'ENTSOG, ' + gasDay(k) + '. ' + gasShare(k) : (gasMonth(k) ? 'Average' + gasMonth(k).text.slice(7) + '. ' : '') + gasWhy(k))}</div>` : c && c.time ? `<div class="ov2-tn">${esc(c.src || '')}${ageNote(c.time) ? ' · ' + esc(ageNote(c.time)) : ''}</div>` : '');
    };
    const gap = zoneMode ? priceGap() : [];
    const card = (k, v) => `<div class="ov2-tt">${esc(nameOf(k))}</div>${v == null ? `<div class="ov2-tn">${lostHere(k) ? GONE : isEU && st.layer === 'gas' ? gasMonth(k) ? 'Monthly figure: ' + fmt(gasMonth(k).value) + ' GWh a day' : gasLittle(k) || 'Gas use not known' : gap.some(z => zoneCountry(z) === k) ? st.hour == null ? 'Today\u2019s price has not arrived' : 'No price for this hour' : isEU && st.layer === 'demand' && madeOf(k) ? 'What it uses is not known' : 'No data for this layer'}</div>` : ''}${detail(k)}`;
    let shapes = '';
    Object.entries(V.countries || {}).forEach(([k, d]) => {
      const v = valueOf(k), on = st.sel === k, gas = isEU && st.layer === 'gas', little = gas && v == null && gasLittle(k), mon = gas && v == null && gasMonth(k);
      const fill = v != null ? L.ramp[stepOf(L, v)] : mon ? L.ramp[stepOf(L, mon.value)] : little ? GAS_LITTLE : gas || inScope(k) ? NODATA : OUTSIDE;
      shapes += `<path d="${d}" class="ov2-shape${v == null && !little && !mon ? ' ov2-nd' : ''}" fill="${fill}" fill-opacity="${mon ? on ? .6 : .32 : v == null ? 1 : on ? .95 : .62}" stroke="${on ? '#f2a541' : '#0b1a26'}" stroke-width="${on ? 2 : .6}" data-sel="${k}"${tip(card(k, v))}/>`;
    });
    const cols = [], prev = st.prevH || {}, tween = !st.anim && !reduceMotion(), nextH = {};
    items.forEach((it, i) => {
      const v = it.v, [x, y] = it.at, k = it.key;
      const h = Math.max(6, H * (L.max ? Math.min(1, v / vmax) : Math.sqrt(Math.max(0, v) / vmax)));
      nextH[k] = h;
      const f = prev[k] != null ? prev[k] / h : 0, tw = tween && Math.abs(f - 1) > .02 ? ` class="ov2-tw" style="--f:${f.toFixed(3)}"` : '';
      const tipHtml = zoneMode ? `<div class="ov2-tt">${esc(it.name)}</div>${tipRows([['Day-ahead price', val('price', v, true)], ['Hour', wl(hKey) + ' UTC']])}` : card(k, it.month ? null : v);
      cols.push({ y, k, v, x, h, it, svg: `<g class="ov2-col" style="animation-delay:${(i * 0.03).toFixed(2)}s" data-sel="${it.sel}" tabindex="0" role="button" aria-label="${esc(it.name)}: ${esc((l0 ? least(it.sel) : '') + val(st.layer, v, true))}${it.month ? ', ' + esc(it.month.text) : ''}"${tip(tipHtml)}><ellipse cx="${f1(x + W * .3)}" cy="${f1(y + 1)}" rx="${f1(W * 1.1)}" ry="${f1(W * .4)}" fill="#000" opacity=".45"/><g${tw}>${it.month ? `<g opacity=".5">${prism(x, y, W, h, L.ramp[stepOf(L, v)])}</g><path d="M${f1(x - W / 2)} ${f1(y)}V${f1(y - h)}H${f1(x + W / 2)}V${f1(y)}Z" fill="none" stroke="#e8f4fb" stroke-width="1.2" stroke-dasharray="3 2"/>` : prism(x, y, W, h, L.ramp[stepOf(L, v)])}</g></g>` });
    });
    st.prevH = nextH;
    cols.sort((a, b) => a.y - b.y);
    // labels: the largest values get code + value + unit, the rest their code where there is room.
    // A label never covers another column: it tries above, higher up, then beside its column (with a leader line).
    const placed = [], fsBig = narrow ? 26 : isEU ? 15 : 14, fsSmall = narrow ? 18 : isEU ? 12 : 11, nBig = narrow ? 4 : isEU ? 7 : 6;
    const boxes = cols.map(c => [c.x - W / 2 - 1, c.y - c.h - W * .32 - 2, c.x + W / 2 + W * .55 + 1, c.y + 2, c.k]);
    const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const big = new Set(cols.slice().sort((a, b) => b.v - a.v).slice(0, nBig).map(c => c.k));
    let labels = '';
    cols.slice().sort((a, b) => (big.has(b.k) - big.has(a.k)) || b.v - a.v).forEach(c => {
      const isBig = big.has(c.k); if (!isBig && narrow) return;
      const text = isBig ? `${c.it.code} ${l0 ? least(c.it.sel, true) : ''}${val(st.layer, c.v)}` : c.it.code, fs = isBig ? fsBig : fsSmall, wHalf = text.length * fs * .33 + 4;
      const top = c.y - c.h - W * .32, side = wHalf + W + 6;
      // candidate spots, nearest first: straight above (up to 4 lines higher), then beside the column at several
      // distances and heights (left and right). Far spots get a leader line back to the column.
      const tries = [[c.x, top - 6]];
      for (let k = 1; k <= 4; k++) tries.push([c.x, top - 6 - k * (fs + 2)]);
      [1, 1.7, 2.5].forEach(m => [fs * .9, -fs, fs * 2, -fs * 2.2, fs * 3.2].forEach(dy => { tries.push([c.x + side * m, top + dy]); tries.push([c.x - side * m + W * .3, top + dy]); }));
      tries.sort((p1, p2) => Math.hypot(p1[0] - c.x, p1[1] - top) - Math.hypot(p2[0] - c.x, p2[1] - top));
      let spot = null;
      for (const [x, y] of tries) { const b = [x - wHalf, y - fs * .95, x + wHalf, y + fs * .32];
        if (b[1] < -pad + 2 || b[0] < vx + 2 || b[2] > vx + vw - 2) continue;
        if ((!narrow && boxes.some(o => o[4] !== c.k && hit(b, o))) || placed.some(o => hit(b, o))) continue; spot = [x, y, b]; break; }
      if (!spot) return;
      placed.push(spot[2]);
      const [x, y] = spot, moved = Math.abs(y - (top - 6)) > 1 || x !== c.x;
      if (moved) labels += `<line x1="${f1(c.x + W * .27)}" y1="${f1(top + 1)}" x2="${f1(x + (x > c.x ? -wHalf : x < c.x ? wHalf : 0))}" y2="${f1(x === c.x ? y + fs * .2 : y - fs * .3)}" class="ov2-lead"/>`;
      labels += `<text x="${f1(x)}" y="${f1(y)}" class="ov2-lab${isBig ? '' : ' ov2-lab-s'}" style="font-size:${fs}px">${esc(text)}</text>`;
    });
    let arcs = '';
    // every measured link: thickness by GW, small links thin and faint; arrowhead mid-arc points exporter -> importer.
    // Played-back hours use that hour's rows. Neighbours outside the map's countries get an edge point (FLOW_ENDS).
    const shown = !isEU ? [] : st.hour == null ? st.d.flows : (st.d.flowsAt[st.d.hours[st.hour]] || []);
    const end = k => V.anchors[k] || FLOW_ENDS[k];
    shown.slice().sort((p, q) => p.mw - q.mw).forEach(fl => {
      const a = end(fl.from), b = end(fl.to); if (!a || !b) return;
      const gw = fl.mw / 1000, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2 - Math.hypot(b[0] - a[0], b[1] - a[1]) * .35, d = `M${a[0]} ${a[1]} Q${f1(mx)} ${f1(my)} ${b[0]} ${b[1]}`;
      const fc = FLOW.ramp[stepOf(FLOW, gw)], op = Math.min(1, .55 + gw * .35), w = Math.min(4, .8 + gw * .8), when = st.hour == null ? (st.old ? 'Latest flow' : 'Flow now') : 'Flow at ' + wl(st.d.hours[st.hour]) + ' UTC';
      // arrowhead at the curve's midpoint (t = .5), pointing along its tangent there (parallel to a -> b)
      const px = .25 * a[0] + .5 * mx + .25 * b[0], py = .25 * a[1] + .5 * my + .25 * b[1], ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, s2 = 2.2 + Math.min(3, gw * 1.2);
      arcs += `<g class="ov2-arc" data-flow="${esc(fl.from)}-${esc(fl.to)}"><path d="${d}" fill="none" stroke="${fc}" stroke-opacity="${(.05 + op * .12).toFixed(2)}" stroke-width="${f1(Math.max(6, gw * 3))}" stroke-linecap="round"${tip(`<div class="ov2-tt">${esc(NAMES[fl.from] || fl.from)} → ${esc(NAMES[fl.to] || fl.to)}</div>${tipRows([[when, fl.mw < 1000 ? fmt(fl.mw) + ' MW' : fmt(gw, 2) + ' GW']])}`)}/>`
        + `<path d="${d}" fill="none" stroke="#06101a" stroke-opacity="${f1(op * .6)}" stroke-width="${f1(w + 1.4)}" stroke-linecap="round" pointer-events="none"/>`
        + `<path class="ov2-flow" d="${d}" fill="none" stroke="${fc}" stroke-opacity="${f1(op)}" stroke-width="${f1(w)}" stroke-linecap="round" pointer-events="none"/>`
        + `<path d="M${f1(s2)} 0 L${f1(-s2)} ${f1(s2 * .8)} L${f1(-s2)} ${f1(-s2 * .8)}Z" transform="translate(${f1(px)} ${f1(py)}) rotate(${f1(ang)})" fill="${fc}" fill-opacity="${f1(op)}" stroke="#06101a" stroke-width=".5" pointer-events="none"/></g>`;
    });
    const sel = st.sel && V.anchors[st.sel] ? `<circle class="ov2-pulse" cx="${V.anchors[st.sel][0]}" cy="${V.anchors[st.sel][1]}" r="9" fill="none" stroke="#f2a541" stroke-width="2"/>` : '';
    return `<svg viewBox="${vx} -${pad} ${vw} ${V.h + pad}" role="img" aria-label="${isEU ? 'Map of Europe' : 'World map'}: countries coloured and 3D columns sized by ${esc(L.what)}${st.hour != null ? ' at ' + wl(st.d.hours[st.hour]) + ' UTC' : ''}" class="ov2-svg">
<defs><pattern id="ov2hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#0f1b25"/><line x1="0" y1="0" x2="0" y2="7" stroke="#243a4b" stroke-width="1.6"/></pattern><radialGradient id="ov2sea" cx="50%" cy="40%" r="75%"><stop offset="0" stop-color="#0d2230"/><stop offset="1" stop-color="#060d14"/></radialGradient>
<linearGradient id="ov2land" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a3346"/><stop offset="1" stop-color="#122535"/></linearGradient></defs>
<rect x="-40" y="${-pad - 40}" width="1080" height="${V.h + pad + 80}" fill="url(#ov2sea)"/>
<path d="${V.land}" fill="#0a1824" stroke="#1d3a4e" stroke-width=".8" transform="translate(0 5)"/><path d="${V.land}" fill="url(#ov2land)" stroke="#3a6782" stroke-width=".7"/>
${shapes}<path d="${V.borders}" fill="none" stroke="#2f566e" stroke-width=".7" pointer-events="none"/>${arcs}${cols.map(c => c.svg).join('')}<g class="ov2-cutdots">${cutDots()}</g>${sel}<g pointer-events="none">${labels}</g></svg>`;
  }
  // Bidding zones the map has a place for, but no price at the hour shown. They stay grey; an older price is never used.
  const zoneCountry = z => z === 'DE-LU' ? 'DE' : z.slice(0, 2);
  const zoneName = z => (st.d.zinfo[z] || {}).name || (((st.en && st.en.europe) || []).find(r => r.zone === z) || {}).name || NAMES[zoneCountry(z)] || z;
  function priceGap() {
    const h = st.hour != null ? st.d.hours[st.hour] : st.d.nowKey;
    return Object.keys(st.geo.europe.zones || {}).filter(z => !st.d.zh[z] || st.d.zh[z][h] == null);
  }
  function priceNote() {
    if (st.view !== 'europe' || st.layer !== 'price') return '';
    const gap = priceGap(), all = Object.keys(st.geo.europe.zones || {}).length; if (!gap.length) return '';
    const names = gap.length > 8 ? `${gap.length} of ${all} price zones` : gap.map(zoneName).join(', ');
    if (lost('en')) return `<p class="ov2-pricegap">Prices for ${esc(names)} could not be loaded.</p>`;
    return `<p class="ov2-pricegap">${st.hour == null ? `Today\u2019s price has not arrived for ${esc(names)}. ${gap.length > 1 ? 'They stay' : 'It stays'} grey until it does.` : `No price for this hour for ${esc(names)}.`}</p>`;
  }
  function legend() {
    const l = st.layer, L = LAYERS[l], F = FMT[l], b = L.bins, dd = b.some(x => x % 1) ? 1 : 0, n = x => F[0] + fmt(x, dd);
    const steps = [`under ${n(b[0])}`, `${n(b[0])}–${n(b[1])}`, `${n(b[1])}–${n(b[2])}`, `${n(b[2])}–${n(b[3])}`, `${n(b[3])} +`];
    const isEU = st.view === 'europe', old = (st.items || []).filter(x => x.t && ageNote(x.t)).length;
    const when = !isEU ? (OIL_LAYERS.includes(l) ? 'Latest month each country reported.' : 'Last full month.')
      : st.hour != null ? `Hour shown: ${wl(st.d.hours[st.hour])} UTC.` : l === 'price' ? 'This hour.' : l === 'gas' ? `${st.gas ? NordlGasUse.range(st.gas) + ', the newest complete day for each country. ' : ''}Paler with a dashed column: average per day over a recent month, from Eurostat or the Swiss Federal Office of Energy. Plain blue: a yearly figure from Eurostat shows no gas use, or gas is at most 2 % of all energy used there. Hatched: not known (hover or tap for the reason).` : `Latest value per country${old ? `; ${old} ${old === 1 ? 'is' : 'are'} more than 2 h old (hover for the time)` : ''}.`;
    return `<div class="ov2-legend"><span class="ov2-legend-u">${esc(F[3])}</span>${L.ramp.map((c, i) => `<span class="ov2-lg"><i style="background:${c}"></i>${esc(steps[i])}</span>`).join('')}${isEU && l === 'gas' ? `<span class="ov2-lg"><i style="background:${L.ramp[3]}66;border:1px dashed #e8f4fb;box-sizing:border-box"></i>paler: monthly figure</span><span class="ov2-lg"><i style="background:${GAS_LITTLE}"></i>uses no gas, or very little</span>` : ''}<span class="ov2-lg"><i class="ov2-nodata"></i>${isEU && l === 'gas' ? 'not known' : 'no data'}${lost(LAYER_FILE[l]) ? ', or not loaded' : ''}</span>${isEU ? `<span class="ov2-legend-f"><span class="ov2-legend-u">Power flow between countries, GW</span>${FLOW.ramp.map((c, i) => `<span class="ov2-lg"><i style="background:${c};height:${2 + i}px"></i>${esc(FLOW.steps[i])}</span>`).join('')}</span>` : ''}
<span class="ov2-legend-r">Colour and column height = ${esc(L.what)}${st.layer === 'price' && isEU ? ', one column per bidding zone' : ''}. ${esc(when)}${backupNote()} Source: ${esc(F[4])}.</span></div>`;
  }
  function sidePanel(T) {
    const k = st.sel, isEU = st.view === 'europe', rows = r => r.filter(x => x[1] != null).map(([a, b]) => `<div class="ov2-row"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('');
    if (!isEU) {
      const usBlock = st.us && (k === 'US' || !k) ? `<div class="ov2-sub2">United States grid, ${esc(st.us.date)} (EIA-930, daily${st.us.status === 'preliminary_reported_values' ? ', preliminary' : ''})</div>${rows([['Demand', fmt(st.us.demandTwh, 2) + ' TWh'], ['Generation', fmt(st.us.genTwh, 2) + ' TWh'], ['Balancing authorities', String(st.us.n)]])}` : '';
      const w = k && (st.ember || {})[k], o = k && st.oil && st.oil.C[k];
      const oilRows = o ? rows([['Crude oil output', o.crude ? fmt(o.crude.v) + ' kb/d · ' + o.crude.period : null], ['Refinery intake', o.refining ? fmt(o.refining.v) + ' kb/d · ' + o.refining.period : null]]) : '';
      if (!k) return overviewPanel(T);
      if (k && !w && o) return `<div class="ov2-eyebrow">SELECTED</div><div class="ov2-selname">${esc(NAMES[k] || k)}</div>${oilRows}<p class="ov2-note">Source: JODI Oil World Database.</p>`;
      if (k && !w) return `<div class="ov2-eyebrow">SELECTED</div><div class="ov2-selname">${esc(NAMES[k] || k)}</div><p class="ov2-why">${lost('ember') ? NOTLOADED : 'No monthly wind and solar data for this country in our feed.'}</p>${usBlock}`;
      if (w) return `<div class="ov2-eyebrow">SELECTED · ${esc(w.period)}</div><div class="ov2-selname">${esc(w.name || NAMES[k] || k)}</div>${rows([['Wind', w.wind != null ? fmt(w.wind, 1) + ' %' : null], ['Solar', w.solar != null ? fmt(w.solar, 1) + ' %' : null], ['Wind + solar', fmt(w.ws, 1) + ' %']])}${oilRows}${usBlock}<p class="ov2-note">Share of the country\u2019s electricity generation in ${esc(w.period)}. Source: Ember (CC BY 4.0).</p>`;
    }
    const c = k && st.d.C[k];
    if (!k) return overviewPanel(T);
    const G = st.gas && st.gas.C[k];
    if (!c && (!G || G.value == null)) return `<div class="ov2-eyebrow">SELECTED</div><div class="ov2-selname">${esc(nameOf(k))}</div><p class="ov2-why">${st.layer === 'gas' ? lost('gas') ? NOTLOADED : esc(gasText(k)) : lostHere(k) || lostCountry(k) ? GONE + '.' : 'No recent data for this country.'}</p>`;
    const h = st.hour != null ? st.d.hours[st.hour] : null, x = h && c ? c.byHour[h] : null, v = l => valueOf(k, l);
    const r = [['Renewable share', v('ren') != null ? least(k) + fmt(v('ren')) + ' %' : '–'], ['Price', v('price') != null ? '€' + fmt(v('price')) + '/MWh' : lostPrice(k) ? 'not loaded' : '–'],
      [c && c.loadKind === 'estimated' && !h ? 'Demand (est.)' : 'Demand', v('demand') != null ? fmt(v('demand'), 1) + ' GW' : madeOf(k) ? 'not known' : '–'], ['Made', v('demand') == null && madeOf(k) ? fmt(madeOf(k) / 1000, 1) + ' GW' : null], ['Net import', !h && c && c.netImportMw != null ? fmt(c.netImportMw / 1000, 1) + ' GW' : null],
      ['CO₂ (estimate)', v('co2') != null ? fmt(v('co2')) + ' g/kWh' : '–'], ['Gas use', v('gas') != null ? fmt(v('gas')) + ' GWh a day' : !h && gasMonth(k) ? fmt(gasMonth(k).value) + ' GWh a day (month)' : !h && gasLittle(k) ? (G.little === 'none' ? 'None' : 'Very little') + ` (${G.year})` : null]];
    const gasNote = h ? '' : v('gas') != null ? `Gas use: ENTSOG, ${gasDay(k)}. ${gasShare(k)}` : gasLittle(k) || gasMonth(k) || st.layer === 'gas' ? gasText(k) : '';
    const groups = h ? x && x.groups : c && c.groups;
    return `<div class="ov2-eyebrow">SELECTED${h ? ' · ' + esc(wl(h).toUpperCase()) + ' UTC' : c && c.time && ageNote(c.time) ? ' · ' + esc(ageNote(c.time).toUpperCase()) : ''}</div><div class="ov2-selname">${esc(NAMES[k] || k)}</div>
${rows(r)}${groups ? mixBar(groups) : ''}${isFirst(k) ? `<p class="ov2-note ov2-first">${NordlGeneration.FIRST}</p>` : ''}${x && !x.groups ? '<p class="ov2-note">A main source is missing in this hour, so there is no renewable share or CO₂ figure.</p>' : ''}${(h ? !x : !(c && c.mix)) && lostCountry(k) ? `<p class="ov2-why">${GONE}.</p>` : ''}<p class="ov2-note">Source: ${esc(c && (h ? srcAt(c) || c.src : c.src) || 'ENTSOG')}${c && c.gbNote ? ' (transmission-metered; excludes embedded solar and most embedded wind)' : ''}.${!h && c && c.atLeast ? ' Thermal power is not split by fuel, so bioenergy is not counted as renewable and CO₂ is a rough estimate.' : ''}${!h && c && c.src === 'Energinet' ? ' Demand = production + net import.' : ''}</p>${gasNote ? `<p class="ov2-note">${esc(gasNote)}</p>` : ''}`;
  }
  function overviewPanel(T) {
    if (st.view !== 'europe' && st.ember === null) return '<div class="ov2-eyebrow">WORLD</div><p class="ov2-loading">Loading world data…</p>';
    const l = st.layer, L = LAYERS[l], isEU = st.view === 'europe', h = isEU && st.hour != null ? st.d.hours[st.hour] : null, s = h ? st.d.series[st.hour] : null;
    const rows = r => r.filter(x => x[1] != null).map(([a, b]) => `<div class="ov2-row"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('');
    const byMix = isEU && ['ren', 'co2'].includes(l), items = (st.items || []).filter(x => !byMix || !isFirst(x.sel)).sort((a, b) => b.v - a.v), n = items.length;
    let head = null, sub = '';
    if (lost(LAYER_FILE[l])) return `<div class="ov2-eyebrow">${isEU ? 'EUROPE' : 'WORLD'}</div><p class="ov2-why">${NOTLOADED} ${n ? 'The map shows only the countries that did arrive.' : ''}</p>`;
    const inOf = s && !st.d.same.whole ? `, ${s.n} of ${st.d.same.of} countries` : '';
    if (isEU) {
      if (l === 'ren') { head = s ? s.ren : T.ren; sub = 'renewable share of generation' + inOf; }
      if (l === 'co2') { head = s ? s.co2 : T.co2; sub = 'average, weighted by generation' + inOf; }
      if (l === 'demand') { const w = noUse(h); head = s ? s.gw : T.load == null ? null : T.load / 1000; sub = `total of ${s ? s.nLoad : T.nLoad} countries${w ? `; not known for ${w}` : ''}`; }
      if (l === 'price') { head = n ? sum(items.map(x => x.v)) / n : null; sub = `average of ${n} bidding zones`; }
      if (l === 'gas') { head = n ? sum(items.map(x => x.v)) : null; sub = `total of ${n} countries, not all of Europe`; }
    } else if (OIL_LAYERS.includes(l)) { head = n ? sum(items.map(x => x.v)) : null; sub = `total of ${n} reporting countries`; }
    const top = items.slice(0, 5), low = n > 7 ? items.filter(x => x.v > 0).slice(-5).reverse() : [];
    const guess = x => l === 'demand' && !h && (st.d.C[x.sel] || {}).loadKind === 'estimated' ? ' (est.)' : '', lst = a => rows(a.map(x => [x.name + guess(x), (l === 'ren' ? least(x.sel) : '') + val(l, x.v, true)]));
    const old = items.filter(x => x.t && ageNote(x.t)), ts = old.map(x => x.t).sort(), hm = t => new Date(t).toUTCString().slice(17, 22);
    const oldNote = !old.length ? '' : old.length <= 3 ? 'Older data: ' + old.map(x => x.name + ' ' + ageNote(x.t)).join('; ') + '.'
      : `${old.length === n ? 'All' : old.length + ' of ' + n} values are from ${hm(ts[0])}${hm(ts[0]) !== hm(ts[ts.length - 1]) ? '–' + hm(ts[ts.length - 1]) : ''} UTC (${ageNote(ts[ts.length - 1]).split(' · ')[1]} or older). Hover a country for its time.`;
    const us = !isEU && st.us && !OIL_LAYERS.includes(l) ? `<div class="ov2-sub2">United States grid, ${esc(st.us.date)} (EIA-930, daily${st.us.status === 'preliminary_reported_values' ? ', preliminary' : ''})</div>${rows([['Demand', fmt(st.us.demandTwh, 2) + ' TWh'], ['Generation', fmt(st.us.genTwh, 2) + ' TWh']])}` : '';
    const groups = isEU && ['ren', 'co2', 'demand'].includes(l) ? (s ? s.groups : T.groups) : null;
    return `<div class="ov2-eyebrow">${isEU ? (h ? 'EUROPE AT ' + esc(wl(h).toUpperCase()) + ' UTC' : l === 'gas' && st.gas && st.gas.n ? 'EUROPE · ' + esc(NordlGasUse.range(st.gas).toUpperCase()) : 'EUROPE · LATEST') : 'WORLD'} · ${esc(L.name.toUpperCase())}</div>
${head != null ? `<div class="ov2-selname">${esc(val(l, head, true))}</div><div class="ov2-s">${esc(sub)}</div>` : `<div class="ov2-selname">${n} countries</div><div class="ov2-s">with data on this layer</div>`}
${groups ? mixBar(groups) : ''}${top.length ? `<div class="ov2-sub2">Highest</div>${lst(top)}` : '<p class="ov2-why">No data for this layer yet.</p>'}${low.length ? `<div class="ov2-sub2">Lowest</div>${lst(low)}` : ''}
${byMix && firstNames() ? `<p class="ov2-note ov2-first">Not in the total or the lists: ${esc(firstNames())}. ${NordlGeneration.FIRST}</p>` : ''}${oldNote ? `<p class="ov2-note ov2-age">${esc(oldNote)}</p>` : ''}${isEU && l === 'gas' && st.gas ? `${gasNames(st.gas.monthly) ? `<p class="ov2-note">Monthly average instead, not in the total or the lists: ${esc(st.gas.monthly.filter(k => st.geo.europe.countries[k]).sort((a, b) => gasMonth(b).value - gasMonth(a).value).map(k => nameOf(k) + ' ' + fmt(gasMonth(k).value)).join(', '))} GWh a day.</p>` : ''}${gasNames(st.gas.little) ? `<p class="ov2-note">Uses no gas, or very little: ${esc(gasNames(st.gas.little))} (yearly figures, not in the total or the lists).</p>` : ''}<p class="ov2-note">Not known: ${esc(gasNames(st.gas.grey))}. Tap one for the reason.</p>` : ''}${us}
<p class="ov2-note">Hover or tap a country for its numbers; click to pin it here.</p>`;
  }
  function mixBar(m) {
    const tot = sum(Object.values(m || {})); if (!tot) return '';
    const parts = MIXCOL.filter(x => m[x[0]] > 0);
    return `<div class="ov2-mix" role="img" aria-label="Generation mix: ${parts.map(x => x[1] + ' ' + Math.round(m[x[0]] / tot * 100) + ' %').join(', ')}">${parts.map(x => `<i style="flex:${m[x[0]]};background:${x[2]}"${tip(`<div class="ov2-tt">${x[1]}</div>${tipRows([['Share', Math.round(m[x[0]] / tot * 100) + ' %'], ['Output', fmt(m[x[0]] / 1000, 1) + ' GW']])}`)}></i>`).join('')}</div>`;
  }

  /* ---------- charts ---------- */
  function charts(T) {
    return `<div class="ov2-grid2">
<section class="ov2-card"><h2>Renewable share${lost('eg') || !st.d.series.length ? '' : `, last ${st.d.series.length} hours`}</h2><p class="ov2-sub" id="ov2-line-note">${esc(lineNote(st.d))}</p>${renChart()}</section>
<section class="ov2-card"><h2>Day-ahead price by zone</h2><p class="ov2-sub">This hour, €/MWh · each dot is one bidding zone</p>${priceDots()}</section>
</div>
<div class="ov2-grid2">
<section class="ov2-card"><h2>Where the power comes from</h2><p class="ov2-sub">${lost('eg') ? 'Europe' : T.n + ' countries'} · ${st.old ? 'latest figures' : 'now'}${st.d.same.enough ? `, and through the day${st.d.same.whole ? '' : ` for the ${st.d.same.n} with figures for every hour`}` : ''}</p>${mixCard(T)}</section>
<section class="ov2-card"><h2>Net exporters and importers</h2><p class="ov2-sub">Cross-border balance ${st.old ? 'in the latest figures' : 'right now'}, GW · left sends power out, right takes power in</p>${netBars()}</section>
</div>
<div class="ov2-grid2">
<section class="ov2-card" id="ov2-gas"><h2>Europe\u2019s gas supply</h2><p class="ov2-sub">Where the gas came from, GWh per gas day (ENTSOG)</p>${gasCard()}</section>
<section class="ov2-card"><h2>Norway\u2019s hydro reservoirs</h2><p class="ov2-sub">Fill by price zone${st.hydro ? ', week ' + st.hydro.week + ' of ' + st.hydro.year : ''}</p>${hydroCard()}</section>
</div>
<div class="ov2-grid2">
<section class="ov2-card" id="ov2-freq"><h2>Grid frequency</h2><p class="ov2-sub">Continental Europe, measured in Freiburg (Germany) · the target is 50.000 Hz</p>${freqCard()}</section>
<section class="ov2-card" id="ov2-plants"><h2>${st.old ? 'Plants running, latest figures' : 'Plants running now'}</h2><p class="ov2-sub">How hard each fuel is running, and Europe\u2019s largest plants · <span class="ov2-est">estimate</span></p>${plantsCard()}</section>
</div>
<section class="ov2-card"><h2>Norway — price zones this hour</h2><p class="ov2-sub">NOK/kWh, excl. grid fees and taxes</p>${noTable()}</section>`;
  }
  function renChart() {
    if (lost('eg')) return '';
    const s = st.d.series.filter(p => p.ren != null); if (s.length < 2) return st.d.hours.length === 1 || st.d.hours.length && st.d.same.enough ? '<p class="ov2-empty">Hourly history is still building up.</p>' : '';
    const vs = s.map(p => p.ren), hi = Math.min(100, Math.ceil((Math.max(...vs) + 5) / 10) * 10), lo = Math.max(0, Math.floor((Math.min(...vs) - 5) / 10) * 10);
    const step = 546 / (s.length - 1), X = i => 44 + i * step, Y = v => 200 - (v - lo) / (hi - lo) * 180;
    const d = 'M' + s.map((p, i) => f1(X(i)) + ' ' + f1(Y(p.ren))).join(' L'), pk = vs.indexOf(Math.max(...vs)), last = s.length - 1;
    const hit = s.map((p, i) => `<rect x="${f1(X(i) - step / 2)}" y="10" width="${f1(step)}" height="190" fill="transparent"${tip(`<div class="ov2-tt">${wl(p.h)} UTC</div>${tipRows([['Renewable share', fmt(p.ren, 1) + ' %'], ['Demand', fmt(p.gw, 1) + ' GW'], ['Countries', String(p.n)], ['From', srcText(p.src)]])}`)}/>`).join('');
    const cur = st.hour != null ? s.findIndex(p => p.h === st.d.hours[st.hour]) : -1;
    return `<svg viewBox="0 0 600 230" role="img" aria-label="Renewable share over the last ${s.length} hours, from ${fmt(Math.min(...vs))} to ${fmt(Math.max(...vs))} percent" class="ov2-chart">
<defs><linearGradient id="ov2ar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3ddbb0" stop-opacity=".5"/><stop offset="1" stop-color="#3ddbb0" stop-opacity="0"/></linearGradient><filter id="ov2blur"><feGaussianBlur stdDeviation="4"/></filter></defs>
${[0, 1, 2, 3].map(i => { const v = lo + (hi - lo) * i / 3, y = Y(v); return `<line x1="44" x2="590" y1="${f1(y)}" y2="${f1(y)}" stroke="#1b3040"/><text x="4" y="${f1(y + 4)}" class="ov2-ax">${Math.round(v)} %</text>`; }).join('')}
<text x="44" y="222" class="ov2-ax">${wl(s[0].h)}</text><text x="${f1(X(Math.floor(last / 2)))}" y="222" class="ov2-ax" text-anchor="middle">${hl(s[Math.floor(last / 2)].h)}</text><text x="590" y="222" class="ov2-ax" text-anchor="end">${wl(s[last].h)} UTC</text>
<path d="${d} L${f1(X(last))} 200 L44 200 Z" fill="url(#ov2ar)"/><path d="${d}" fill="none" stroke="#3ddbb0" stroke-width="7" opacity=".45" filter="url(#ov2blur)"/>
<path class="ov2-draw" d="${d}" fill="none" stroke="#7ef5d2" stroke-width="2.6" stroke-linejoin="round"/>
${cur >= 0 ? `<line x1="${f1(X(cur))}" x2="${f1(X(cur))}" y1="14" y2="200" stroke="#f2a541" stroke-width="1.5" stroke-dasharray="3 3"/>` : ''}
<circle class="ov2-pulse" cx="${f1(X(last))}" cy="${f1(Y(vs[last]))}" r="6" fill="none" stroke="#7ef5d2" stroke-width="2"/><circle cx="${f1(X(last))}" cy="${f1(Y(vs[last]))}" r="4.5" fill="#7ef5d2"/>
<circle cx="${f1(X(pk))}" cy="${f1(Y(vs[pk]))}" r="4.5" fill="#06101a" stroke="#7ef5d2" stroke-width="2"/><text x="${f1(Math.min(X(pk) + 10, 470))}" y="${f1(Math.max(Y(vs[pk]) - 10, 12))}" class="ov2-callout">Peak ${fmt(vs[pk])} % · ${hl(s[pk].h)}</text>${hit}</svg>`;
  }
  function priceDots() {
    const Z = st.d.zones; if (!Z.length || lost('en')) return none('No price data for this hour.', 'en');
    let lo = Math.floor(Math.min(...Z.map(z => z.eur)) / 20) * 20, hi = Math.ceil(Math.max(...Z.map(z => z.eur)) / 20) * 20; if (hi <= lo) hi = lo + 20;
    const X = v => 110 + (v - lo) / (hi - lo) * 440, rh = 22, H = 36 + Z.length * rh, P = LAYERS.price, mean = sum(Z.map(z => z.eur)) / Z.length;
    const ticks = []; for (let i = 0; i <= 4; i++) ticks.push(lo + (hi - lo) * i / 4);
    return `<svg viewBox="0 0 600 ${H + 10}" role="img" aria-label="Day-ahead prices this hour from ${fmt(Z[0].eur)} euro in ${esc(Z[0].name)} to ${fmt(Z[Z.length - 1].eur)} euro in ${esc(Z[Z.length - 1].name)}" class="ov2-chart">
<defs><radialGradient id="ov2ball" cx="35%" cy="35%" r="65%"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/></radialGradient><filter id="ov2glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter></defs>
${ticks.map(v => `<line x1="${f1(X(v))}" x2="${f1(X(v))}" y1="8" y2="${H - 14}" stroke="#1b3040"/><text x="${f1(X(v))}" y="${H}" class="ov2-ax" text-anchor="middle">€${Math.round(v)}</text>`).join('')}
<line x1="${f1(X(mean))}" x2="${f1(X(mean))}" y1="12" y2="${H - 14}" stroke="#9fb3c2" stroke-dasharray="3 4"/><text x="${f1(X(mean))}" y="9" class="ov2-ax" text-anchor="middle">average €${fmt(mean)}</text>
${Z.map((z, i) => { const y = 26 + i * rh, x = X(z.eur), c = shade(P.ramp[stepOf(P, z.eur)], .3), right = x > 520;
  return `<g${tip(`<div class="ov2-tt">${esc(z.name)}</div>${tipRows([['Price this hour', '€' + fmt(z.eur, 2) + '/MWh'], ['vs. average', (z.eur >= mean ? '+' : '−') + '€' + fmt(Math.abs(z.eur - mean), 1)]])}`)}><rect x="0" y="${y - rh / 2}" width="600" height="${rh}" fill="transparent"/>
<text x="100" y="${y + 4}" class="ov2-ax" text-anchor="end">${esc(z.zone)}</text><line x1="110" x2="${f1(x)}" y1="${y}" y2="${y}" stroke="${c}" stroke-opacity=".35" stroke-width="2"/>
<circle cx="${f1(x)}" cy="${y}" r="7" fill="${c}" filter="url(#ov2glow)" opacity=".6"/><circle class="ov2-dot" style="animation-delay:${(i * .04).toFixed(2)}s" cx="${f1(x)}" cy="${y}" r="6.5" fill="${c}"/><circle cx="${f1(x)}" cy="${y}" r="6.5" fill="url(#ov2ball)"/>
<text x="${f1(right ? x - 12 : x + 12)}" y="${y + 4}" class="ov2-val" text-anchor="${right ? 'end' : 'start'}">${fmt(z.eur)}</text></g>`; }).join('')}</svg>`;
  }
  function mixCard(T) {
    if (lost('eg')) return none('', 'eg');
    const m = st.hour != null ? st.d.series[st.hour].groups : T.groups, tot = sum(Object.values(m)); if (!tot) return `<p class="ov2-empty">${st.hour != null && !st.d.same.enough ? 'Too few countries have figures for every hour to show a European mix for this one.' : 'No generation data yet.'}</p>`;
    const parts = MIXCOL.filter(x => m[x[0]] > 0).map(x => [x[1], m[x[0]] / tot * 100, x[2], m[x[0]]]);
    const cx = 110, cy = 72, rx = 92, ry = 48, ir = .56, dep = 14, P = (a, k, dy) => [cx + rx * k * Math.cos(a), cy + ry * k * Math.sin(a) + (dy || 0)];
    let a0 = -Math.PI / 2, tops = '', sides = '';
    parts.forEach(([name, pct, c, gw]) => {
      const a1 = a0 + pct / 100 * Math.PI * 2, big = a1 - a0 > Math.PI ? 1 : 0, o0 = P(a0, 1), o1 = P(a1, 1), i0 = P(a0, ir), i1 = P(a1, ir);
      tops += `<path d="M${f1(o0[0])} ${f1(o0[1])} A${rx} ${ry} 0 ${big} 1 ${f1(o1[0])} ${f1(o1[1])} L${f1(i1[0])} ${f1(i1[1])} A${f1(rx * ir)} ${f1(ry * ir)} 0 ${big} 0 ${f1(i0[0])} ${f1(i0[1])} Z" fill="${c}" stroke="#0c1822" stroke-width="1.2"${tip(`<div class="ov2-tt">${esc(name)}</div>${tipRows([['Share', fmt(pct, 1) + ' %'], ['Output', fmt(gw / 1000, 1) + ' GW']])}`)}/>`;
      [[a0, a1], [a0 - 2 * Math.PI, a1 - 2 * Math.PI]].forEach(([s, e]) => { const b0 = Math.max(s, 0), b1 = Math.min(e, Math.PI); if (b1 <= b0) return;
        const p0 = P(b0, 1), p1 = P(b1, 1), q0 = P(b0, 1, dep), q1 = P(b1, 1, dep);
        sides += `<path d="M${f1(p0[0])} ${f1(p0[1])} A${rx} ${ry} 0 0 1 ${f1(p1[0])} ${f1(p1[1])} L${f1(q1[0])} ${f1(q1[1])} A${rx} ${ry} 0 0 0 ${f1(q0[0])} ${f1(q0[1])} Z" fill="${shade(c, -.45)}"/>`; });
      a0 = a1;
    });
    const top = parts.slice().sort((a, b) => b[1] - a[1])[0];
    const ring = `<svg viewBox="0 0 220 140" role="img" aria-label="Generation mix: ${parts.map(p => p[0] + ' ' + Math.round(p[1]) + ' percent').join(', ')}" class="ov2-chart ov2-ring"><ellipse cx="110" cy="90" rx="96" ry="50" fill="#000" opacity=".35"/>${sides}${tops}
<text x="110" y="70" text-anchor="middle" class="ov2-big">${Math.round(top[1])} %</text><text x="110" y="84" text-anchor="middle" class="ov2-ax">${esc(top[0].toLowerCase())}, largest</text></svg>`;
    // stacked area through the day
    const S = st.d.series; let area = '';
    if (S.length > 2 && st.d.same.enough) {
      const totals = S.map(s => sum(MIXCOL.map(x => s.groups[x[0]] || 0))), ymax = Math.max(...totals) || 1, step = 554 / (S.length - 1);
      const X = i => 36 + i * step, Y = v => 150 - v / ymax * 130;
      let base = S.map(() => 0); const layersSvg = [];
      MIXCOL.forEach(([k, , c]) => {
        const top2 = base.map((b, i) => b + (S[i].groups[k] || 0)); if (top2.every((v, i) => v === base[i])) return;
        const d = 'M' + top2.map((v, i) => f1(X(i)) + ' ' + f1(Y(v))).join(' L') + ' L' + base.map((v, i) => [i, v]).reverse().map(([i, v]) => f1(X(i)) + ' ' + f1(Y(v))).join(' L') + ' Z';
        layersSvg.push(`<path d="${d}" fill="${c}" fill-opacity=".85" stroke="#0c1822" stroke-width="1"/>`); base = top2;
      });
      const cur = st.hour != null ? st.hour : -1;
      const hit = S.map((s, i) => `<rect x="${f1(X(i) - step / 2)}" y="20" width="${f1(step)}" height="130" fill="transparent"${tip(`<div class="ov2-tt">${wl(s.h)} UTC</div>${tipRows(MIXCOL.filter(x => s.groups[x[0]] > 0).map(x => [x[1], fmt(s.groups[x[0]] / 1000, 1) + ' GW']))}`)}/>`).join('');
      area = `<svg viewBox="0 0 600 172" role="img" aria-label="Generation by source over the last ${S.length} hours, stacked, in gigawatts" class="ov2-chart">
<line x1="36" x2="590" y1="150" y2="150" stroke="#1b3040"/><text x="0" y="${f1(Y(ymax) + 4)}" class="ov2-ax">${fmt(ymax / 1000)} GW</text>${layersSvg.join('')}
${cur >= 0 ? `<line x1="${f1(X(cur))}" x2="${f1(X(cur))}" y1="16" y2="150" stroke="#f2a541" stroke-width="1.5" stroke-dasharray="3 3"/>` : ''}
<text x="36" y="166" class="ov2-ax">${wl(S[0].h)}</text><text x="590" y="166" class="ov2-ax" text-anchor="end">${wl(S[S.length - 1].h)} UTC</text>${hit}</svg>`;
    }
    return `<div class="ov2-mixwrap">${ring}<div class="ov2-mixlegend">${parts.map(p => `<div><i style="background:${p[2]}"></i><span>${esc(p[0])}</span><b>${Math.round(p[1])} %</b></div>`).join('')}</div></div>${area}`;
  }
  function netBars() {
    if (lost('eg')) return none('', 'eg');
    const eu = Object.keys(st.geo.europe.anchors);
    const list = Object.values(st.d.C).filter(c => c.netImportMw != null && eu.includes(c.code)).map(c => ({ k: c.code, v: c.netImportMw / 1000, from: c.src + (ageNote(c.time) ? ' · ' + ageNote(c.time) : '') })).sort((a, b) => a.v - b.v);
    if (!list.length) return none('No flow data in the latest figures.', 'eg');
    const top = list.length > 16 ? list.slice(0, 8).concat(list.slice(-8)) : list;
    const m = Math.max(...top.map(x => Math.abs(x.v)), .1), rh = 22, H = top.length * rh + 26, X = v => 300 + v / m * 220;
    return `<svg viewBox="0 0 600 ${H}" role="img" aria-label="Net cross-border balance by country: largest exporter ${esc(NAMES[top[0].k] || top[0].k)}, largest importer ${esc(NAMES[top[top.length - 1].k] || top[top.length - 1].k)}" class="ov2-chart">
<line x1="300" x2="300" y1="4" y2="${H - 18}" stroke="#2f566e"/><text x="80" y="${H - 4}" class="ov2-ax">◀ exports</text><text x="520" y="${H - 4}" class="ov2-ax" text-anchor="end">imports ▶</text>
${top.map((x, i) => { const y = 6 + i * rh, x0 = Math.min(X(0), X(x.v)), w = Math.max(2, Math.abs(X(x.v) - X(0))), c = x.v < 0 ? '#3ddbb0' : '#5aa9e6';
  return `<g${tip(`<div class="ov2-tt">${esc(NAMES[x.k] || x.k)}</div>${tipRows([[x.v < 0 ? 'Net export' : 'Net import', fmt(Math.abs(x.v), 2) + ' GW']])}<div class="ov2-tn">${esc(x.from)}</div>`)}><rect x="0" y="${y - 3}" width="600" height="${rh}" fill="transparent"/>
<rect class="ov2-barh" style="animation-delay:${(i * .03).toFixed(2)}s" x="${f1(x0)}" y="${y}" width="${f1(w)}" height="${rh - 8}" rx="4" fill="${c}"/>
<text x="${f1(x.v < 0 ? X(0) + 8 : X(0) - 8)}" y="${y + 11}" class="ov2-ax" text-anchor="${x.v < 0 ? 'start' : 'end'}">${esc(x.k)}</text>
<text x="${f1(x.v < 0 ? x0 - 6 : x0 + w + 6)}" y="${y + 11}" class="ov2-val" text-anchor="${x.v < 0 ? 'end' : 'start'}">${fmt(Math.abs(x.v), 1)}</text></g>`; }).join('')}</svg>`;
  }
  function gasCard() {
    const G = st.gas; if (G === undefined) return '<p class="ov2-empty">Loading gas data…</p>'; if (!G) return none('No gas data available.', 'gas');
    const S = G.supply, day = NordlGasUse.nice, KS = [['lng', 'LNG terminals', '#5aa9e6'], ['outside', 'Pipelines from outside', '#a493ff'], ['storage', 'Storage withdrawal', '#f2a541'], ['production', 'Production', '#7fbf6a']];
    const parts = S ? KS.map(([k, n, c]) => [n, S[k], c]).filter(p => p[1] > 0) : [], tot = sum(parts.map(p => p[1])) || 1;
    const bar = parts.length ? `<div class="ov2-stack" role="img" aria-label="Gas supply sources: ${parts.map(p => p[0] + ' ' + Math.round(p[1] / tot * 100) + ' percent').join(', ')}">${parts.map(p => `<i style="flex:${p[1]};background:${p[2]}"${tip(`<div class="ov2-tt">${esc(p[0])}</div>${tipRows([['Flow', fmt(p[1]) + ' GWh'], ['Share of supply', Math.round(p[1] / tot * 100) + ' %'], ['Gas day', day(S.d)]])}`)}></i>`).join('')}</div>
<div class="ov2-mixlegend">${parts.map(p => `<div><i style="background:${p[2]}"></i><span>${esc(p[0])}</span><b>${Math.round(p[1] / tot * 100)} %</b></div>`).join('')}</div>` : '';
    const D = G.series, ok = D.filter(s => !s.missing.length); let line = '';
    if (ok.length > 2) {
      const ymax = Math.max(...ok.map(s => Math.max(s.lng, s.storage))) || 1, step = 544 / (D.length - 1), X = i => 46 + i * step, Y = v => 120 - v / ymax * 100;
      // a day with a country missing leaves a gap in the line
      const p = k => D.map((s, i) => s.missing.length ? '' : (i && !D[i - 1].missing.length ? 'L' : 'M') + f1(X(i)) + ' ' + f1(Y(s[k])) + (D[i - 1] && !D[i - 1].missing.length || D[i + 1] && !D[i + 1].missing.length ? '' : 'h.1')).join(' ');
      const hit = D.map((s, i) => `<rect x="${f1(X(i) - step / 2)}" y="14" width="${f1(step)}" height="106" fill="transparent"${tip(`<div class="ov2-tt">Gas day ${esc(day(s.d))}</div>${s.missing.length ? `<div class="ov2-tn">Not complete: ${esc(s.missing.join(', '))}</div>` : tipRows([['LNG', fmt(s.lng) + ' GWh'], ['From storage', fmt(s.storage) + ' GWh']])}`)}/>`).join('');
      line = `<svg viewBox="0 0 600 144" role="img" aria-label="LNG send-out and storage withdrawal per gas day, ${esc(day(D[0].d))} to ${esc(day(D[D.length - 1].d))}" class="ov2-chart"><line x1="46" x2="590" y1="120" y2="120" stroke="#1b3040"/>
<text x="0" y="24" class="ov2-ax">${fmt(ymax)}</text><path class="ov2-draw" d="${p('lng')}" fill="none" stroke="#5aa9e6" stroke-width="2.4" stroke-linecap="round"/><path class="ov2-draw" d="${p('storage')}" fill="none" stroke="#f2a541" stroke-width="2.4" stroke-linecap="round"/>
<text x="46" y="138" class="ov2-ax">${esc(day(D[0].d))}</text><text x="590" y="138" class="ov2-ax" text-anchor="end">${esc(day(D[D.length - 1].d))}</text>
<text x="590" y="10" class="ov2-ax" text-anchor="end"><tspan fill="#5aa9e6">━</tspan> LNG  <tspan fill="#f2a541">━</tspan> from storage</text>${hit}</svg>`;
    }
    const head = S ? `<div class="ov2-hydro-head"><div><div class="ov2-v">${fmt(tot)}<span>GWh supplied</span></div><div class="ov2-s">Gas day ${esc(day(S.d))}, the newest with all ${S.n} reporting countries complete</div></div></div>` : '<p class="ov2-empty">No gas day in the last five days has figures from every reporting country.</p>';
    return `${head}
${bar}${line}<p class="ov2-note">${S ? `Largest LNG send-out: ${S.top.map(c => esc(c.name) + ' ' + fmt(c.lng)).join(' · ') || '–'} GWh. ` : ''}"Pipelines from outside" are entry points ENTSOG reports without a reporting neighbour (Norway, North Africa, the Caspian route and others). Some gas that crosses Europe on its way to another country is counted. Provisional.</p>`;
  }
  function hydroCard() {
    const H = st.hydro;
    if (H === undefined) return '<p class="ov2-empty">Loading reservoir data…</p>';
    if (!H) return none('No reservoir data available.', 'hydro');
    const n = H.zones.length, gap = 300 / n, tanks = H.zones.map((z, i) => {
      const x = 30 + i * gap, w = Math.min(34, gap * .5), top = 40, bot = 170, hh = bot - top, lvl = bot - hh * Math.min(1, z.fill / 100),
        nl = z.normal != null ? bot - hh * z.normal / 100 : null, d = w * .55, e = -w * .32, low = z.normal != null && z.fill < z.normal - 5,
        col = low ? '#f2a541' : '#3ddbb0', p = arr => arr.map(f1).join(' ');
      return `<g${tip(`<div class="ov2-tt">${esc(z.zone)}</div>${tipRows([['Fill', fmt(z.fill, 1) + ' %'], ['Normal this week', z.normal != null ? fmt(z.normal, 1) + ' %' : null], ['Stored', fmt(z.twh, 1) + ' TWh']])}`)}><polygon points="${p([x, bot, x + w, bot, x + w + d, bot + e, x + d, bot + e])}" fill="#0a1824"/>
<polygon points="${p([x, top, x + w, top, x + w, bot, x, bot])}" fill="#10212e" stroke="#25405a"/><polygon points="${p([x + w, top, x + w + d, top + e, x + w + d, bot + e, x + w, bot])}" fill="#0c1a25" stroke="#25405a"/>
<g class="ov2-col" style="animation-delay:${(i * .08).toFixed(2)}s">${prism(x + w / 2, bot, w, bot - lvl, col)}</g>
${nl != null ? `<line x1="${f1(x - 4)}" x2="${f1(x + w + d + 2)}" y1="${f1(nl)}" y2="${f1(nl + e * .5)}" stroke="#e7f0f6" stroke-width="2" stroke-dasharray="4 3"/>` : ''}
<text x="${f1(x + w / 2 + d / 2)}" y="${f1(top + e - 8)}" class="ov2-val">${fmt(z.fill)} %</text><text x="${f1(x + w / 2 + d / 2)}" y="190" class="ov2-ax" text-anchor="middle">${esc(z.zone)}</text></g>`; }).join('');
    const W = H.weeks; let trend = '';
    if (W.length > 2) {
      const X = i => 10 + i * (580 / 52), Y = v => 104 - v * .9, path = k => { let d = '', on = false; W.forEach(w => { if (w[k] == null) { on = false; return; } d += (on ? ' L' : ' M') + f1(X(w.week)) + ' ' + f1(Y(w[k])); on = true; }); return d; };
      trend = `<svg viewBox="0 0 600 112" role="img" aria-label="Norway reservoir fill in ${H.year} against the normal level, week by week" class="ov2-chart"><line x1="10" x2="590" y1="104" y2="104" stroke="#1b3040"/>
<path d="${path('normal')}" fill="none" stroke="#9fb3c2" stroke-width="1.6" stroke-dasharray="4 3"/><path class="ov2-draw" d="${path('fill')}" fill="none" stroke="#3ddbb0" stroke-width="2.4"/>
<text x="10" y="12" class="ov2-ax">All of Norway, ${H.year}, week 1–${H.week}</text><text x="590" y="12" class="ov2-ax" text-anchor="end">solid = fill · dashed = normal</text>
${W.map(w => `<rect x="${f1(X(w.week) - 5.5)}" y="14" width="11" height="90" fill="transparent"${tip(`<div class="ov2-tt">Week ${w.week}</div>${tipRows([['Fill', fmt(w.fill, 1) + ' %'], ['Normal', w.normal != null ? fmt(w.normal, 1) + ' %' : null]])}`)}/>`).join('')}</svg>`;
    }
    const diff = H.normal != null ? H.fill - H.normal : null;
    return `<div class="ov2-hydro-head"><div><div class="ov2-v">${fmt(H.fill, 1)}<span>% full</span></div><div class="ov2-s">${fmt(H.twh, 1)} TWh stored${diff != null ? ` · ${fmt(Math.abs(diff), 1)} points ${diff < 0 ? 'below' : 'above'} normal` : ''}</div></div></div>
<svg viewBox="0 0 340 200" role="img" aria-label="Reservoir fill by price zone: ${H.zones.map(z => z.zone + ' ' + Math.round(z.fill) + ' percent').join(', ')}" class="ov2-chart ov2-tanks">${tanks}</svg>
${trend}<p class="ov2-note">Dashed line = NVE\u2019s normal for this week. Amber = more than 5 points below normal. Source: NVE (NLOD), week ${H.week}.</p>`;
  }
  function noTable() {
    const z = st.d.nz.slice().sort((a, b) => a.nok - b.nok); if (!z.length) return none('No Norwegian zone prices for this hour.', 'en');
    return `<table class="ov2-t"><thead><tr><th scope="col" style="width:40%">Zone</th><th scope="col" style="width:20%">Now</th><th scope="col" style="width:20%">Prev. hour</th><th scope="col" style="width:20%">Change</th></tr></thead><tbody>${z.map(r => {
      const ch = r.prevNok ? (r.nok - r.prevNok) / Math.abs(r.prevNok) * 100 : null;
      return `<tr><th scope="row">${esc(r.zone)} <span>${esc(r.label)}</span></th><td>${fmt(r.nok, 3)}</td><td class="ov2-dim">${r.prevNok != null ? fmt(r.prevNok, 3) : '–'}</td><td class="${ch == null ? '' : ch > 0 ? 'ov2-up' : 'ov2-down'}">${ch == null ? '–' : (ch > 0 ? '▲ +' : '▼ −') + fmt(Math.abs(ch)) + ' %'}</td></tr>`; }).join('')}</tbody></table>`;
  }
  function freqCard() {
    const F = window.OvInsights && OvInsights.frequency(st.eg && st.eg.frequency);
    if (!F) return none('No frequency reading from the last 24 hours.', 'eg');
    const R = 200, X = v => 20 + (Math.max(-R, Math.min(R, v)) + R) / (2 * R) * 560, col = { normal: '#3ddbb0', watch: '#f2c879', alert: '#f2a541', emergency: '#ff6b5a' }[F.level];
    const band = (a, b, c) => `<rect x="${f1(X(a))}" y="34" width="${f1(X(b) - X(a))}" height="14" fill="${c}"/>`;
    const gauge = `<svg viewBox="0 0 600 78" role="img" aria-label="Frequency deviation ${F.mhz} millihertz from 50 hertz, on a scale from minus 200 to plus 200" class="ov2-chart">
${band(-200, -50, '#3a2422')}${band(50, 200, '#3a2422')}${band(-50, -20, '#3a3424')}${band(20, 50, '#3a3424')}${band(-20, 20, '#173a33')}
${[-200, -100, -50, -20, 0, 20, 50, 100, 200].map(v => `<line x1="${f1(X(v))}" x2="${f1(X(v))}" y1="48" y2="54" stroke="#4a6578"/><text x="${f1(X(v))}" y="68" class="ov2-ax" text-anchor="middle">${v > 0 ? '+' + v : v}</text>`).join('')}
<text x="20" y="26" class="ov2-ax">mHz from 50 Hz</text><text x="580" y="26" class="ov2-ax" text-anchor="end">green = normal band (±20 mHz)</text>
<path d="M${f1(X(F.mhz))} 30 l-7 -12 h14 z" fill="${col}"/><line x1="${f1(X(F.mhz))}" x2="${f1(X(F.mhz))}" y1="30" y2="52" stroke="${col}" stroke-width="3"/></svg>`;
    const v = F.spark; let line = '';
    if (v.length > 2) {
      const lo = Math.min(49.98, ...v), hi = Math.max(50.02, ...v), W = 560, Y = x => 70 - (x - lo) / (hi - lo) * 60, Xs = i => 20 + i * W / (v.length - 1);
      line = `<svg viewBox="0 0 600 92" role="img" aria-label="Frequency over the last ${v.length} minutes, from ${fmt(Math.min(...v), 3)} to ${fmt(Math.max(...v), 3)} hertz" class="ov2-chart">
<line x1="20" x2="580" y1="${f1(Y(50))}" y2="${f1(Y(50))}" stroke="#9fb3c2" stroke-dasharray="4 4"/><text x="580" y="${f1(Y(50) - 4)}" class="ov2-ax" text-anchor="end">50 Hz</text>
<path class="ov2-draw" d="M${v.map((x, i) => f1(Xs(i)) + ' ' + f1(Y(x))).join(' L')}" fill="none" stroke="#9fd4ff" stroke-width="2" stroke-linejoin="round"/>
<text x="20" y="88" class="ov2-ax">${v.length} min ago</text><text x="580" y="88" class="ov2-ax" text-anchor="end">${esc(F.time.slice(11, 16))} UTC</text></svg>`;
    }
    return `<div class="ov2-hydro-head"><div><div class="ov2-v">${fmt(F.hz, 3)}<span>Hz</span></div><div class="ov2-s">${F.mhz > 0 ? '+' : F.mhz < 0 ? '−' : '±'}${Math.abs(F.mhz)} mHz from 50 Hz · measured ${esc(F.time.slice(11, 16))} UTC${F.ageNote ? ' (' + esc(F.ageNote) + ')' : ''}</div></div></div>
${gauge}<p class="ov2-meaning ov2-lv-${F.level}">${esc(F.meaning)}</p>${line}
<p class="ov2-note">One-minute means of the measured frequency, refreshed about every 30 minutes. Source: Energy-Charts.info (Fraunhofer ISE), CC BY 4.0.</p>`;
  }
  function plantsCard() {
    const X = window.OvInsights, eg = st.eg; if (!X || !eg) return none('No data.', 'eg');
    const now = Date.now(), mix = {};
    Object.entries(eg.countries || {}).forEach(([k, c]) => { const L = c.latest; if (L && L.mixMw && !NordlGeneration.early(eg, k) && now - Date.parse(L.timeUtc) <= 6 * 3600e3) mix[k] = L.mixMw; });
    const U = X.utilisation(eg.installed, mix), nC = Object.keys(U.u).length;
    if (!U.byFuel.length && Object.keys(eg.installed || {}).length) return '<p class="ov2-empty">No country has generation figures from the last 6 hours, so nothing can be shown here now.</p>';
    if (!U.byFuel.length) return '<p class="ov2-empty">Installed capacity per country is still being collected; this card fills in as countries arrive.</p>';
    const COL = { nuclear: '#a493ff', hydro: '#3ddbb0', windOnshore: '#5aa9e6', windOffshore: '#5aa9e6', solar: '#f2c879', gas: '#ff7d66', coal: '#9b8a78', biomass: '#7fbf6a', oil: '#6b7f90' };
    const FN = Object.fromEntries(X.FUELS);
    const fuels = U.byFuel.filter(f => f.installedGw >= 1).sort((a, b) => b.installedGw - a.installedGw);
    const util = `<div class="ov2-util" role="list" aria-label="Output now as a share of installed capacity, by fuel">${fuels.map(f => `<div class="ov2-urow" role="listitem"${tip(`<div class="ov2-tt">${esc(f.name)}</div>${tipRows([['Running now', fmt(f.nowGw, 1) + ' GW'], ['Installed', fmt(f.installedGw, 1) + ' GW'], ['Countries', String(f.n)]])}`)}><span class="ov2-un">${esc(f.name)}</span><span class="ov2-ub"><i style="width:${f.pct.toFixed(1)}%;background:${COL[f.fuel]}"></i></span><b>${fmt(f.pct)} %</b><span class="ov2-uv">${fmt(f.nowGw)} of ${fmt(f.installedGw)} GW</span></div>`).join('')}</div>`;
    const P = X.plantsNow(st.plants, U.u, 8);
    const list = P.length ? `<h3 class="ov2-h3">Largest plants by estimated output now</h3><ol class="ov2-plants">${P.map(p => `<li${tip(`<div class="ov2-tt">${esc(p.name)}</div>${tipRows([['Estimated now', '≈ ' + fmt(p.est) + ' MW'], ['Installed', fmt(p.mw) + ' MW'], [FN[p.fuel] + ' in ' + (NAMES[p.country] || p.country) + ' now', fmt(p.util * 100) + ' % of installed']])}<div class="ov2-tn">Estimate, not a reading from the plant</div>`)}><span class="ov2-pn">${p.wiki ? `<a href="${esc(p.wiki)}" rel="noopener" target="_blank">${esc(p.name)}</a>` : esc(p.name)}</span><span class="ov2-pc">${esc(NAMES[p.country] || p.country)} · ${esc(FN[p.fuel])}</span><span class="ov2-ub"><i style="width:${(p.util * 100).toFixed(1)}%;background:${COL[p.fuel]}"></i></span><b>≈ ${fmt(p.est)} <span>of ${fmt(p.mw)} MW</span></b></li>`).join('')}</ol>` : '';
    const yrs = [...new Set(Object.values(eg.installed || {}).map(r => r.year))].sort().join(', ');
    return `${util}${list}<p class="ov2-note">${nC} countries with known installed capacity and output from the last 6 hours (each country's newest published quarter-hour; capacity years ${esc(yrs)}). Plant figures are estimates: plant size × the share of that fuel\u2019s capacity running in that country now, so plants under maintenance are not seen. Output and capacity: Energy-Charts.info (Fraunhofer ISE), CC BY 4.0. Plant list: ${esc((st.plants && st.plants.attribution) || 'Global Energy Monitor, CC BY 4.0')}.</p>`;
  }
  // Countries shown from ENTSO-E now, by name; hours: also those whose earlier hours alone are from there
  const backupNames = hours => Object.values(st.d.C).filter(c => c.backup || hours && c.backupHours).map(c => c.name).sort();
  // the source of a country's figures in the hour that is played back
  const srcAt = c => { const x = c && st.hour != null && c.byHour[st.d.hours[st.hour]]; return !x ? '' : x.src === 'ENTSO-E' && c.area ? x.src + ', ' + c.area : x.src || ''; };
  const backupNote = () => { if (st.view === 'europe' && st.hour != null && ['ren', 'demand', 'co2'].includes(st.layer)) { const t = srcText(srcCount(st.d.C, st.d.hours[st.hour], Object.keys(st.d.C))); const none = st.d.flows.length && !(st.d.flowsAt[st.d.hours[st.hour]] || []).length;
      return (t ? ` Countries in this hour by source: ${t}.` : '') + (none ? ' No cross-border flows are reported for this hour yet.' : ''); }
    const n = st.view === 'europe' && ['ren', 'demand', 'co2'].includes(st.layer) ? backupNames(st.hour != null).length : 0;
    return n ? ` ${n} ${n === 1 ? 'country is' : 'countries are'} from ENTSO-E now, because Energy-Charts is hours behind.` : ''; };
  // Whose flows are on the page now
  const flowNote = () => { const gone = ['GB', 'UA', 'TR', 'MA'].filter(k => !st.d.flows.some(f => f.from === k || f.to === k)).map(k => k === 'MA' ? 'Morocco' : nameOf(k)); return st.d.flows.some(f => f.src === 'ENTSO-E') ? ['Flows from ENTSO-E Transparency Platform now, because Energy-Charts is hours behind. Luxembourg is counted with Germany' + (gone.length ? `; no figures for the borders with ${gone.length > 1 ? gone.slice(0, -1).join(', ') + ' and ' : ''}${gone[gone.length - 1]}` : '')] : []; };
  function sources() {
    const bk = backupNames(), past = backupNames(true).filter(n => !bk.includes(n));
    const a = st.view === 'europe'
      ? ['Generation, demand and flows: Energy-Charts.info (Fraunhofer ISE), CC BY 4.0, largely based on ENTSO-E data', ...(bk.length ? ['Generation and demand from ENTSO-E Transparency Platform now, because Energy-Charts is hours behind: ' + bk.join(', ') + '. Earlier hours ENTSO-E does not have are from Energy-Charts where the two agree'] : []), ...flowNote(), ...(past.length ? ['Earlier hours from ENTSO-E Transparency Platform: ' + past.join(', ')] : []), 'Nordic and Baltic: Statnett driftsdata', 'Denmark: Energinet, Energi Data Service', 'Great Britain: Elexon BMRS',
        'Prices: Energy-Charts / Bundesnetzagentur SMARD (CC BY 4.0) and Hva koster strømmen', 'Grid frequency and installed capacity: Energy-Charts.info (Fraunhofer ISE), CC BY 4.0', 'Power plants: Global Energy Monitor, Global Integrated Power Tracker, CC BY 4.0', 'Gas: ' + (st.gas && st.gas.attribution || 'ENTSOG TP https://transparency.entsog.eu/') + ' (Nordl is not sponsored or endorsed by ENTSOG)', 'Reservoirs: NVE (NLOD)']
      : ['Ember, Monthly Electricity Data (CC BY 4.0), adapted by Nordl', 'US grid: EIA Form EIA-930 (public domain)', (st.oil && st.oil.attribution) || 'Source: JODI Oil World Database (jodidata.org), adapted by Nordl'];
    return a.map(esc).join(' · ') + (st.view === 'europe' ? ' · CO₂ is our estimate from the generation mix (IPCC lifecycle medians).' : '') + ' · Map: Natural Earth (public domain). Each country shows its own data time; countries without recent data are left grey.';
  }
  // what front-page.js uses of this file: figures, rules and small helpers, so that there is one of each
  const ctx = { root, st, europeNow, NAMES, FLOW_ENDS, esc, fmt, hl, wl, valueOf, least, isFirst, firstNames, lineNote, lost, lostHere, nameOf, madeOf, gasText, gasMonth, gasLittle, gasDay, gasNames, noUse, ageNote, reduceMotion, leftText,
    mapItems, sidePanel, overviewPanel, priceGap, priceNote, sources, srcAt, backupNote, briefSpark, briefLink, briefSrc, briefFix, cutZoom, cutLine, lostFiles: () => NordlData.lostNote((st.view === 'europe' ? EU_FILES : WORLD_FILES).map(k => FILES[k])), load: NordlData.load, hour: i => { stopPlay(); choose(i); render(); }, play: () => { if (st.timer) { stopPlay(); render(); } else startPlay(); },
    show: (view, layer) => { stopPlay(); choose(null); Object.assign(st, { view, layer, sel: view === st.view ? st.sel : null, label: view === 'europe' ? 'Europe' : 'World' }); if (view === 'world') loadWorld(); else render(); } };
  let rw = 0, rt = 0;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { const w = root.clientWidth; if (st.d && Math.abs(w - rw) > 60) { rw = w; render(); } }, 150); });
})();
