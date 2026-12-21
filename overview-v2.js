/* Nordl Energy overview v2: the landing view.
 * Europe map (default) and World map with 3D columns over coloured countries, key numbers, 24 h renewable share,
 * prices by zone, power mix and cross-border flows. Every number comes from a collected feed in data/; a country
 * with no recent data is shown as "no data", never as zero. CO2 is our own estimate from the generation mix. */
(function () {
  'use strict';
  const root = document.getElementById('ov2');
  if (!root) return;

  const SVGNS = 'http://www.w3.org/2000/svg';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f1 = n => (Math.round(n * 10) / 10).toFixed(1);
  const fmt = (n, d) => n == null || !isFinite(n) ? '–' : n.toLocaleString('en-GB', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  const STALE_MS = 6 * 3600e3;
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
  // Lifecycle emission medians, gCO2e/kWh (IPCC AR5 WG3 Annex III); oil from the same range. Our estimate, labelled as such.
  const EF = { nuclear: 12, hydro: 24, windOnshore: 11, windOffshore: 12, wind: 11, solar: 45, gas: 490, coal: 820, oil: 650, biomass: 230, other: 300, thermal: 600 };
  const RENEW = ['hydro', 'windOnshore', 'windOffshore', 'wind', 'solar', 'biomass'];
  const MIXCOL = [['nuclear', 'Nuclear', '#a493ff'], ['wind', 'Wind', '#5aa9e6'], ['hydro', 'Hydro', '#3ddbb0'], ['solar', 'Solar', '#f2c879'],
    ['gas', 'Gas', '#ff7d66'], ['coal', 'Coal & lignite', '#9b8a78'], ['biomass', 'Biomass', '#7fbf6a'], ['other', 'Other & oil', '#6b7f90']];
  const LAYERS = {
    ren: { name: 'Renewables', what: 'renewable share of generation', unit: ' %', max: 100, lo: '< 20 %', hi: '≥ 80 %', bins: [20, 40, 60, 80], ramp: ['#1c4a4a', '#1f6f60', '#26a07f', '#3ddbb0', '#8af7d6'] },
    price: { name: 'Price', what: 'day-ahead price this hour, €/MWh', unit: ' €', max: 0, lo: '< 50 €', hi: '≥ 110 €', bins: [50, 70, 90, 110], ramp: ['#3d3a24', '#6f5a22', '#a87a23', '#e09a2e', '#ffc35a'] },
    demand: { name: 'Demand', what: 'demand, GW', unit: ' GW', max: 0, lo: 'small', hi: 'large', bins: [5, 15, 30, 50], ramp: ['#1f3d63', '#285a8c', '#3a7fc0', '#5aa9e6', '#9fd4ff'] },
    co2: { name: 'CO₂', what: 'CO₂ per kWh (our estimate from the mix)', unit: ' g', max: 900, lo: '< 100 g', hi: '≥ 500 g', bins: [100, 200, 350, 500], ramp: ['#2a6b55', '#6f8a45', '#b38a3a', '#d9663f', '#ff6b5a'] },
    ws: { name: 'Wind + solar', what: 'wind and solar share of generation, last month (Ember)', unit: ' %', max: 60, lo: '< 10 %', hi: '≥ 40 %', bins: [10, 20, 30, 40], ramp: ['#1c4a4a', '#1f6f60', '#26a07f', '#3ddbb0', '#8af7d6'] }
  };

  function scopeFromUrl() {
    const s = new URLSearchParams(location.search).get('scope') || 'region:Europe';
    if (s === 'region:Europe') return { view: 'europe', label: 'Europe', sel: null };
    if (s.startsWith('country:')) { const c3 = s.slice(8); const c2 = Object.keys(ISO3).find(k => ISO3[k] === c3); return { view: 'world', label: NAMES[c2] || 'World', sel: c2 || null }; }
    return { view: 'world', label: s.replace('region:', ''), sel: null };
  }
  const st = Object.assign({ layer: null, geo: null, d: null }, scopeFromUrl());

  const get = u => fetch(u, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);
  root.innerHTML = '<p class="ov2-loading">Loading the live overview…</p>';
  Promise.all(['data/geo-views-v1.json', 'data/europe-grid-v1.json', 'data/energy.json', 'data/gb-fuel-mix-v1.json'].map(get)).then(([geo, eg, en, gb]) => {
    if (!geo) { root.innerHTML = '<p class="ov2-loading">The map could not load. The panels below still work.</p>'; return; }
    st.geo = geo; st.d = model(eg, en, gb); st.eg = eg; st.en = en; st.gb = gb;
    st.layer = st.view === 'europe' ? 'ren' : 'ws';
    document.body.classList.add('ov2-ready');
    render();
    if (st.view === 'world') loadWorld();
    get('data/hydro-v1.json').then(h => { st.hydro = hydroModel(h, en && en.reservoirs); if (st.view === 'europe') render(); });
  });
  function loadWorld() {
    if (st.ember !== undefined) return render();
    st.ember = null; render();
    get('data/ember-renewables-v1.json').then(e => { st.ember = worldModel(e); render(); });
  }

  /* ---------- data model: one record per ISO2 country ---------- */
  function hourNow(starts) {
    const now = Date.now(); let idx = -1;
    starts.forEach((s, i) => { if (Date.parse(s) <= now) idx = i; });
    return idx;
  }
  function model(eg, en, gb) {
    const C = {}, now = Date.now();
    const put = (k, rec) => { C[k] = Object.assign(C[k] || { code: k, name: NAMES[k] || k }, rec); };
    // 1) Energy-Charts mix (15-min, per-country fetchedAt)
    if (eg && eg.countries) Object.entries(eg.countries).forEach(([k, c]) => {
      const L = c.latest; if (!L || !L.mixMw || now - Date.parse(L.timeUtc) > STALE_MS) return;
      put(k, { mix: L.mixMw, loadMw: L.loadMw, netImportMw: L.netImportMw, time: L.timeUtc, src: 'Energy-Charts', hourly: c.hourly });
    });
    // 2) Statnett Nordic + Baltic, only where Energy-Charts has nothing fresh
    const g = en && en.grid;
    if (g && g.byCountry && now - Date.parse(g.checkedAt) < STALE_MS) Object.entries(g.byCountry).forEach(([k, m]) => {
      if (C[k] && C[k].mix) return;
      const mix = { hydro: m.hydro, wind: m.wind, nuclear: m.nuclear, thermal: m.thermal, other: m.other };
      put(k, { mix, loadMw: m.consumption, time: g.checkedAt, src: 'Statnett' });
    });
    // 3) Great Britain from Elexon (transmission-metered: excludes embedded solar and most embedded wind)
    if (gb && Array.isArray(gb.rows) && gb.rows.length) {
      const r = gb.rows[gb.rows.length - 1], F = r.fuels || {};
      if (now - Date.parse(r.startUtc) < STALE_MS) put('GB', { mix: { wind: F.WIND || 0, hydro: F.NPSHYD || 0, biomass: F.BIOMASS || 0, nuclear: F.NUCLEAR || 0,
        gas: (F.CCGT || 0) + (F.OCGT || 0), coal: F.COAL || 0, oil: F.OIL || 0, other: F.OTHER || 0 }, time: r.startUtc, src: 'Elexon', gbNote: true });
    }
    Object.values(C).forEach(c => {
      if (!c.mix) return;
      let gen = 0, ren = 0, co2 = 0;
      Object.entries(c.mix).forEach(([t, v]) => { if (v == null || v < 0) return; gen += v; if (RENEW.includes(t)) ren += v; co2 += v * (EF[t] != null ? EF[t] : 300); });
      if (gen > 0) { c.genMw = gen; c.ren = ren / gen * 100; c.co2 = co2 / gen; }
      if (c.loadMw == null) c.loadMw = gen;
    });
    // 4) Prices: current hour, €/MWh, averaged per country over its zones
    const zp = {};
    (en && en.europe || []).forEach(z => {
      if (z.stale || !z.startsUtc) return; const i = hourNow(z.startsUtc); if (i < 0) return;
      const per = Math.max(1, Math.round(3600 / (z.intervalSeconds || 3600))), h0 = i - (i % per);
      const vals = z.cents.slice(h0, h0 + per).filter(v => v != null); if (!vals.length) return;
      const v = vals.reduce((a, b) => a + b, 0) / vals.length * 10;
      const prev = z.cents.slice(Math.max(0, h0 - per), h0).filter(x => x != null);
      zp[z.zone] = { zone: z.zone, name: z.name, country: z.country, eur: v, prevEur: prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length * 10 : null };
    });
    const nz = [];
    (en && en.zones || []).forEach(z => {
      const t = z.today; if (!t || z.stale || !t.hourStartsUtc) return; const i = hourNow(t.hourStartsUtc); if (i < 0) return;
      if (z.country !== 'NO') return;
      nz.push({ zone: z.zone, label: z.label, nok: t.local[i], prevNok: i > 0 ? t.local[i - 1] : null, eur: t.eur[i] * 1000 });
    });
    const byC = {};
    Object.values(zp).forEach(z => { const k = z.country === 'DE' && z.zone === 'DE-LU' ? 'DE' : z.country; (byC[k] = byC[k] || []).push(z.eur); });
    if (zp['DE-LU']) (byC.LU = byC.LU || []).push(zp['DE-LU'].eur);
    nz.forEach(z => (byC.NO = byC.NO || []).push(z.eur));
    Object.entries(byC).forEach(([k, a]) => put(k, { price: a.reduce((x, y) => x + y, 0) / a.length }));
    // 5) Cross-border flows (Energy-Charts per-neighbour net, positive = import into the reporting country)
    const pairs = {}, codeOf = {};
    if (eg && eg.flows) Object.entries(eg.flows).forEach(([k, f]) => {
      (f.neighbours || []).forEach(n => { codeOf[n.id] = n.code; });
      const L = f.latest; if (!L || !L.byNeighbourMw || now - Date.parse(L.timeUtc) > STALE_MS) return;
      Object.entries(L.byNeighbourMw).forEach(([id, mw]) => {
        const o = codeOf[id]; if (!o || mw == null) return;
        const from = mw > 0 ? o : k, to = mw > 0 ? k : o, key = [from, to].sort().join('-');
        if (!pairs[key]) pairs[key] = { from, to, mw: Math.abs(mw) };
      });
    });
    // Statnett links are zone to zone (SE3 -> FI): net them per country pair
    const net = {};
    if (g && g.flows && now - Date.parse(g.checkedAt) < STALE_MS) g.flows.forEach(fl => {
      const a = fl.from.slice(0, 2), b = fl.to.slice(0, 2); if (a === b || fl.mw == null) return;
      const [p, q] = [a, b].sort(), key = p + '-' + q; net[key] = (net[key] || 0) + (a === p ? fl.mw : -fl.mw);
    });
    Object.entries(net).forEach(([key, v]) => { if (pairs[key]) return; const [p, q] = key.split('-'); pairs[key] = { from: v >= 0 ? p : q, to: v >= 0 ? q : p, mw: Math.abs(v) }; });
    const flows = Object.values(pairs).filter(p => p.mw >= 50).sort((a, b) => b.mw - a.mw);
    return { C, zones: Object.values(zp).sort((a, b) => a.eur - b.eur), nz, flows };
  }
  function hydroModel(h, nat) {
    if (!h || !Array.isArray(h.rows)) return null;
    const rows = h.rows.filter(r => r.fill_pct != null && r.stored_twh != null && r.fill_pct > 0);
    if (!rows.length) return null;
    const key = r => r.year * 100 + r.week, last = Math.max(...rows.map(key));
    const zones = rows.filter(r => key(r) === last).sort((a, b) => a.zone < b.zone ? -1 : 1)
      .map(r => ({ zone: r.zone, fill: r.fill_pct, normal: r.normal_pct, twh: r.stored_twh, cap: r.stored_twh / (r.fill_pct / 100) }));
    const cap = zones.reduce((a, z) => a + z.cap, 0), twh = zones.reduce((a, z) => a + z.twh, 0);
    const normal = zones.every(z => z.normal != null) ? zones.reduce((a, z) => a + z.normal * z.cap, 0) / cap : null;
    const yr = Math.floor(last / 100), byWeek = {};
    rows.filter(r => r.year === yr).forEach(r => { const w = byWeek[r.week] = byWeek[r.week] || { twh: 0, cap: 0, ncap: 0, nw: 0, n: 0 };
      const c = r.stored_twh / (r.fill_pct / 100); w.twh += r.stored_twh; w.cap += c; w.n++; if (r.normal_pct != null) { w.ncap += r.normal_pct * c; w.nw += c; } });
    const weeks = Object.keys(byWeek).map(Number).sort((a, b) => a - b).filter(w => byWeek[w].n === zones.length)
      .map(w => ({ week: w, fill: byWeek[w].twh / byWeek[w].cap * 100, normal: byWeek[w].nw ? byWeek[w].ncap / byWeek[w].nw : null }));
    // NVE's own national total when it is for the same week (the zone sum differs slightly from it)
    const N = nat && nat.national && nat.year === yr && nat.week === last % 100 ? nat.national : null;
    return { year: yr, week: last % 100, zones, twh: N && N.twh != null ? N.twh : twh, fill: N && N.fill != null ? N.fill * 100 : twh / cap * 100, normal, weeks, updated: h.backfilled_at || h.generated };
  }
  function worldModel(e) {
    const W = {}; if (!e || !e.monthly) return W;
    e.monthly.geographies.forEach(g => {
      const k = Object.keys(ISO3).find(c => ISO3[c] === g.code); if (!k || !g.rows || !g.rows.length) return;
      const r = g.rows[g.rows.length - 1], ws = ((r.wind && r.wind.share) || 0) + ((r.solar && r.solar.share) || 0);
      W[k] = { code: k, name: NAMES[k], ws, wind: r.wind && r.wind.share, solar: r.solar && r.solar.share, period: r.period };
    });
    return W;
  }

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
  function layerValue(k) {
    const c = st.view === 'world' && st.layer === 'ws' ? (st.ember || {})[k] : st.d.C[k];
    if (!c) return null;
    return { ren: c.ren, price: c.price, demand: c.loadMw != null ? c.loadMw / 1000 : null, co2: c.co2, ws: c.ws }[st.layer];
  }
  function spark(arr, color, id) {
    const v = arr.filter(x => x != null); if (v.length < 2) return '';
    const mx = Math.max(...v), mn = Math.min(...v), X = i => i * 160 / (arr.length - 1), Y = x => 32 - (x - mn) / ((mx - mn) || 1) * 26;
    let d = '', on = false; arr.forEach((x, i) => { if (x == null) { on = false; return; } d += (on ? ' L' : ' M') + f1(X(i)) + ' ' + f1(Y(x)); on = true; });
    return `<svg viewBox="0 0 160 36" aria-hidden="true" class="ov2-spark"><path class="ov2-draw" d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/></svg>`;
  }

  /* ---------- Europe aggregates ---------- */
  function europeTotals() {
    const C = st.d.C, eu = Object.keys(st.geo.europe.anchors);
    let load = 0, gen = 0, ren = 0, co2 = 0, n = 0; const mix = {};
    eu.forEach(k => { const c = C[k]; if (!c || !c.mix) return; n++; load += c.loadMw || 0; gen += c.genMw || 0; ren += (c.ren || 0) * (c.genMw || 0) / 100; co2 += (c.co2 || 0) * (c.genMw || 0);
      Object.entries(c.mix).forEach(([t, v]) => { if (v == null || v < 0) return; const g = t.startsWith('wind') ? 'wind' : t === 'oil' || t === 'thermal' ? 'other' : t; mix[g] = (mix[g] || 0) + v; }); });
    // 24 h renewable share from Energy-Charts hourly rows (countries with all hours present)
    const F = st.eg && st.eg.hourlyFields, hr = [];
    if (F) {
      const idx = n => F.indexOf(n), gi = ['nuclearMw', 'hydroMw', 'windOnshoreMw', 'windOffshoreMw', 'solarMw', 'gasMw', 'coalMw', 'oilMw', 'biomassMw', 'otherMw'].map(idx),
        ri = ['hydroMw', 'windOnshoreMw', 'windOffshoreMw', 'solarMw', 'biomassMw'].map(idx);
      Object.values(C).forEach(c => (c.hourly || []).forEach(row => {
        const t = row[0]; let g = 0, r = 0; gi.forEach(i => { if (row[i + 1] != null) g += row[i + 1]; }); ri.forEach(i => { if (row[i + 1] != null) r += row[i + 1]; });
        if (g <= 0) return; const h = hr.find(x => x.t === t) || (hr.push({ t, g: 0, r: 0, n: 0 }), hr[hr.length - 1]); h.g += g; h.r += r; h.n++;
      }));
      hr.sort((a, b) => a.t < b.t ? -1 : 1);
    }
    const nMax = hr.reduce((m, h) => Math.max(m, h.n), 0), series = hr.filter(h => h.n === nMax).map(h => ({ t: h.t, v: h.r / h.g * 100, gw: h.g / 1000 }));
    return { n, of: eu.length, load, gen, ren: gen ? ren / gen * 100 : null, co2: gen ? co2 / gen : null, mix, series, seriesN: nMax };
  }

  /* ---------- render ---------- */
  function priceBands() {
    const v = Object.values(st.d.C).map(c => c.price).concat(st.d.zones.map(z => z.eur)).filter(x => x != null && isFinite(x));
    if (v.length < 2) return; const lo = Math.min(...v), hi = Math.max(...v), w = (hi - lo) / 5 || 1, P = LAYERS.price;
    P.bins = [1, 2, 3, 4].map(i => Math.round(lo + w * i)); P.lo = '\u2264 \u20ac' + Math.round(lo + w); P.hi = '\u2265 \u20ac' + Math.round(lo + 4 * w);
  }
  function render() {
    priceBands();
    const T = europeTotals(), Z = st.d.zones, isEU = st.view === 'europe';
    const cheap = Z[0], dear = Z[Z.length - 1];
    const fresh = Object.values(st.d.C).filter(c => c.time).map(c => c.time).sort().pop();
    const title = isEU ? 'Europe\u2019s power, right now' : (st.label === 'World' ? 'The world\u2019s power' : st.label + '\u2019s power');
    const head = isEU
      ? (T.ren != null ? `${Math.round(T.ren)} % of the electricity generated in ${T.n} reporting countries is renewable right now.` : 'Live generation data is still arriving.') +
        (cheap ? ` Power is cheapest in ${esc(cheap.name)} (€${fmt(cheap.eur)}/MWh)${dear && dear !== cheap ? ` and dearest in ${esc(dear.name)} (€${fmt(dear.eur)}/MWh)` : ''} this hour.` : '')
      : 'Wind and solar share of each country\u2019s electricity last month (Ember, monthly data). Switch to Europe for live, quarter-hourly data.';
    const series = T.series;
    const kp = isEU ? [
      ['Demand', fmt(T.load / 1000, 1), 'GW', `${T.n} of ${T.of} countries reporting`, series.map(s => s.gw), '#5aa9e6'],
      ['Renewables', T.ren != null ? fmt(T.ren) : '–', '%', 'share of generation now', series.map(s => s.v), '#3ddbb0'],
      ['Day-ahead price', Z.length ? `${fmt(cheap.eur)}–${fmt(dear.eur)}` : '–', '€/MWh', Z.length ? `${Z.length} price zones this hour` : 'no price data', [], '#f2a541'],
      ['CO₂ per kWh', T.co2 != null ? fmt(T.co2) : '–', 'g', 'our estimate from the mix', [], '#ff8a73'],
      ['Cross-border flows', fmt(st.d.flows.reduce((a, f) => a + f.mw, 0) / 1000, 1), 'GW', `${st.d.flows.length} measured links`, [], '#9fd4ff']
    ] : [];
    root.innerHTML = `
<div class="ov2-head">
  <div><p class="ov2-eyebrow">${isEU ? '<span class="ov2-live" aria-hidden="true"></span>' : ''}${isEU ? 'LIVE' : 'MONTHLY'} · ${isEU && fresh ? 'newest data ' + esc(new Date(fresh).toUTCString().slice(17, 22)) + ' UTC' : 'Ember monthly data'}</p>
  <h1 class="ov2-title">${title}</h1><p class="ov2-lede">${head}</p></div>
</div>
${kp.length ? `<div class="ov2-kpis">${kp.map((k, i) => `<div class="ov2-card ov2-kpi"><div class="ov2-k">${k[0]}</div><div class="ov2-v">${k[1]}<span>${k[2]}</span></div><div class="ov2-s">${k[3]}</div>${spark(k[4], k[5], i)}</div>`).join('')}</div>` : ''}
<section class="ov2-card ov2-mapcard" aria-label="Map">
  <div class="ov2-bar"><div role="group" aria-label="Map area">${[['europe', 'Europe'], ['world', 'World']].map(([v, n]) => `<button type="button" class="ov2-chip${st.view === v ? ' on' : ''}" data-view="${v}" aria-pressed="${st.view === v}">${n}</button>`).join('')}</div>
  <div role="group" aria-label="Map layer">${(isEU ? ['ren', 'price', 'demand', 'co2'] : ['ws']).map(l => `<button type="button" class="ov2-chip${st.layer === l ? ' on' : ''}" data-layer="${l}" aria-pressed="${st.layer === l}">${LAYERS[l].name}</button>`).join('')}</div></div>
  <div class="ov2-mapwrap"><div class="ov2-map">${mapSvg()}${legend()}</div><aside class="ov2-side" aria-live="polite">${sidePanel(T)}</aside></div>
</section>
${isEU ? charts(T) : ''}
<p class="ov2-src">${sources()}</p>`;
    root.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { st.view = b.dataset.view; st.label = st.view === 'europe' ? 'Europe' : 'World'; st.sel = null; st.layer = st.view === 'europe' ? 'ren' : 'ws'; if (st.view === 'world') loadWorld(); else render(); });
    root.querySelectorAll('[data-layer]').forEach(b => b.onclick = () => { st.layer = b.dataset.layer; render(); });
    root.querySelectorAll('[data-sel]').forEach(el => { const pick = () => { st.sel = el.dataset.sel; render(); };
      el.addEventListener('click', pick); el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }); });
  }

  function mapSvg() {
    const V = st.geo[st.view], isEU = st.view === 'europe', L = LAYERS[st.layer], pad = isEU ? 60 : 70;
    if (!isEU && st.ember === null) return '<p class="ov2-loading">Loading world data…</p>';
    const codes = Object.keys(V.anchors).filter(k => isEU || !['FI', 'DK', 'IE', 'NL', 'BE', 'PT', 'CH', 'AT', 'CZ', 'SK', 'HU', 'RO', 'GR', 'EE', 'LV', 'LT', 'SI', 'HR', 'BG', 'RS'].includes(k));
    const vals = codes.map(layerValue).filter(v => v != null);
    const vmax = L.max || Math.max(1, ...vals), H = isEU ? 150 : 95, W = isEU ? 13 : 8;
    let shapes = '', cols = [], labels = '';
    Object.entries(V.countries || {}).forEach(([k, d]) => {
      const v = layerValue(k), on = st.sel === k, nm = esc(NAMES[k] || k);
      const tip = v == null ? `${nm}: no recent data` : `${nm}: ${fmt(v, st.layer === 'demand' ? 1 : 0)}${L.unit}`;
      shapes += `<path d="${d}" class="ov2-shape" fill="${v == null ? '#152633' : L.ramp[stepOf(L, v)]}" fill-opacity="${v == null ? 1 : on ? .95 : .62}" stroke="${on ? '#f2a541' : '#0b1a26'}" stroke-width="${on ? 2 : .6}" data-sel="${k}" tabindex="-1"><title>${tip}</title></path>`;
    });
    codes.forEach((k, i) => {
      const v = layerValue(k); if (v == null) return; const [x, y] = V.anchors[k];
      const h = Math.max(6, H * (L.max ? Math.min(1, v / vmax) : Math.sqrt(v / vmax)));
      cols.push({ y, k, v, x, h, svg: `<g class="ov2-col" style="animation-delay:${(i * 0.03).toFixed(2)}s" data-sel="${k}" tabindex="0" role="button" aria-label="${esc(NAMES[k] || k)}: ${fmt(v, st.layer === 'demand' ? 1 : 0)}${L.unit}"><ellipse cx="${f1(x + W * .3)}" cy="${f1(y + 1)}" rx="${f1(W * 1.1)}" ry="${f1(W * .4)}" fill="#000" opacity=".45"/>${prism(x, y, W, h, L.ramp[stepOf(L, v)])}</g>` });
    });
    cols.sort((a, b) => a.y - b.y);
    const placed = [];
    cols.slice().sort((a, b) => b.v - a.v).filter(c => { const x = c.x, y = c.y - c.h - 8; if (placed.some(p => Math.abs(p[0] - x) < 70 && Math.abs(p[1] - y) < 34)) return false; placed.push([x, y]); return true; }).slice(0, isEU ? 7 : 6).forEach(c => { labels += `<text x="${f1(c.x)}" y="${f1(c.y - c.h - 8)}" class="ov2-lab" font-size="${isEU ? 15 : 12}">${c.k} ${fmt(c.v, st.layer === 'demand' ? 1 : 0)}${L.unit}</text>`; });
    let arcs = '';
    if (isEU) st.d.flows.slice(0, 14).forEach(fl => {
      const a = V.anchors[fl.from], b = V.anchors[fl.to]; if (!a || !b) return;
      const gw = fl.mw / 1000, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2 - Math.hypot(b[0] - a[0], b[1] - a[1]) * .35, d = `M${a[0]} ${a[1]} Q${f1(mx)} ${f1(my)} ${b[0]} ${b[1]}`;
      arcs += `<path d="${d}" fill="none" stroke="#5aa9e6" stroke-opacity=".25" stroke-width="${f1(Math.max(1.5, gw * 2.2))}" stroke-linecap="round"/><path class="ov2-flow" d="${d}" fill="none" stroke="#9fd4ff" stroke-width="${f1(Math.max(.8, gw * .7))}" stroke-linecap="round"><title>${fl.from} → ${fl.to}: ${fmt(gw, 1)} GW</title></path>`;
    });
    const sel = st.sel && V.anchors[st.sel] ? `<circle class="ov2-pulse" cx="${V.anchors[st.sel][0]}" cy="${V.anchors[st.sel][1]}" r="9" fill="none" stroke="#f2a541" stroke-width="2"/>` : '';
    return `<svg viewBox="0 -${pad} 1000 ${V.h + pad}" role="img" aria-label="${isEU ? 'Map of Europe' : 'World map'}: countries coloured and 3D columns sized by ${esc(L.what)}" class="ov2-svg">
<defs><radialGradient id="ov2sea" cx="50%" cy="40%" r="75%"><stop offset="0" stop-color="#0d2230"/><stop offset="1" stop-color="#060d14"/></radialGradient>
<linearGradient id="ov2land" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a3346"/><stop offset="1" stop-color="#122535"/></linearGradient></defs>
<rect x="-40" y="${-pad - 40}" width="1080" height="${V.h + pad + 80}" fill="url(#ov2sea)"/>
<path d="${V.land}" fill="#0a1824" stroke="#1d3a4e" stroke-width=".8" transform="translate(0 5)"/><path d="${V.land}" fill="url(#ov2land)" stroke="#3a6782" stroke-width=".7"/>
${shapes}<path d="${V.borders}" fill="none" stroke="#2f566e" stroke-width=".7"/>${arcs}${cols.map(c => c.svg).join('')}${sel}${labels}</svg>`;
  }
  function legend() {
    const L = LAYERS[st.layer];
    return `<div class="ov2-legend"><span>${L.lo}</span>${L.ramp.map(c => `<i style="background:${c}"></i>`).join('')}<span>${L.hi}</span><i class="ov2-nodata"></i><span>no recent data</span><span class="ov2-legend-r">Colour and column height = ${esc(L.what)}</span></div>`;
  }
  function sidePanel(T) {
    const k = st.sel, isEU = st.view === 'europe';
    if (!isEU) {
      const w = k && (st.ember || {})[k];
      if (k && !w) return `<div class="ov2-eyebrow">SELECTED</div><div class="ov2-selname">${esc(NAMES[k] || k)}</div><p class="ov2-why">No monthly wind and solar data for this country in our feed.</p>`;
      if (w) return `<div class="ov2-eyebrow">SELECTED · ${esc(w.period)}</div><div class="ov2-selname">${esc(w.name)}</div>${rows([['Wind', fmt(w.wind, 1) + ' %'], ['Solar', fmt(w.solar, 1) + ' %'], ['Wind + solar', fmt(w.ws, 1) + ' %']])}<p class="ov2-note">Share of the country\u2019s electricity generation in ${esc(w.period)}. Source: Ember (CC BY 4.0).</p>`;
      const all = Object.values(st.ember || {}).sort((a, b) => b.ws - a.ws);
      return `<div class="ov2-eyebrow">HIGHEST WIND + SOLAR SHARE</div>${rows(all.slice(0, 8).map(w => [w.name, fmt(w.ws, 1) + ' %']))}<p class="ov2-note">Click a country for details.</p>`;
    }
    const c = k && st.d.C[k];
    if (!k) return `<div class="ov2-eyebrow">SELECTED</div><div class="ov2-selname">Europe</div>${rows([['Countries reporting', `${T.n} / ${T.of}`], ['Demand', fmt(T.load / 1000, 1) + ' GW'], ['Generation', fmt(T.gen / 1000, 1) + ' GW'], ['Renewable share', T.ren != null ? fmt(T.ren) + ' %' : '–'], ['CO₂ (estimate)', T.co2 != null ? fmt(T.co2) + ' g/kWh' : '–']])}${mixBar(T.mix)}<p class="ov2-note">Click a country for its own numbers.</p>`;
    if (!c || (!c.mix && c.price == null)) return `<div class="ov2-eyebrow">SELECTED</div><div class="ov2-selname">${esc(NAMES[k] || k)}</div><p class="ov2-why">No recent data for this country yet. Energy-Charts countries are refreshed in rotation, so it may appear within the hour.</p>`;
    const m = {}; if (c.mix) Object.entries(c.mix).forEach(([t, v]) => { if (v == null || v < 0) return; const g = t.startsWith('wind') ? 'wind' : t === 'oil' || t === 'thermal' ? 'other' : t; m[g] = (m[g] || 0) + v; });
    return `<div class="ov2-eyebrow">SELECTED${c.time ? ' · ' + esc(new Date(c.time).toUTCString().slice(17, 22)) + ' UTC' : ''}</div><div class="ov2-selname">${esc(c.name)}</div>
${rows([['Renewable share', c.ren != null ? fmt(c.ren) + ' %' : '–'], ['Price this hour', c.price != null ? '€' + fmt(c.price) + '/MWh' : '–'], ['Demand', c.loadMw != null ? fmt(c.loadMw / 1000, 1) + ' GW' : '–'],
  ['Net import', c.netImportMw != null ? fmt(c.netImportMw / 1000, 1) + ' GW' : '–'], ['CO₂ (estimate)', c.co2 != null ? fmt(c.co2) + ' g/kWh' : '–']])}
${c.mix ? mixBar(m) : ''}<p class="ov2-note">Source: ${esc(c.src || 'day-ahead prices')}${c.gbNote ? ' (transmission-metered; excludes embedded solar and most embedded wind)' : ''}.</p>`;
  }
  const rows = r => r.map(([a, b]) => `<div class="ov2-row"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('');
  function mixBar(m) {
    const tot = Object.values(m).reduce((a, b) => a + b, 0); if (!tot) return '';
    return `<div class="ov2-mix" role="img" aria-label="Generation mix: ${MIXCOL.filter(x => m[x[0]]).map(x => x[1] + ' ' + Math.round(m[x[0]] / tot * 100) + ' %').join(', ')}">${MIXCOL.filter(x => m[x[0]] > 0).map(x => `<i style="flex:${m[x[0]]};background:${x[2]}" title="${x[1]} ${Math.round(m[x[0]] / tot * 100)} %"></i>`).join('')}</div>`;
  }

  function charts(T) {
    // 24 h renewable share
    const s = T.series; let line = '';
    if (s.length > 1) {
      const vs = s.map(p => p.v), hi = Math.min(100, Math.ceil((Math.max(...vs) + 5) / 10) * 10), lo = Math.max(0, Math.floor((Math.min(...vs) - 5) / 10) * 10);
      const X = i => 44 + i * (546 / (s.length - 1)), Y = v => 200 - (v - lo) / (hi - lo) * 180;
      const d = 'M' + s.map((p, i) => f1(X(i)) + ' ' + f1(Y(p.v))).join(' L'), pk = vs.indexOf(Math.max(...vs)), last = s.length - 1;
      const tl = i => new Date(s[i].t).toUTCString().slice(17, 22);
      line = `<svg viewBox="0 0 600 230" role="img" aria-label="Renewable share over the last ${s.length} hours, from ${fmt(Math.min(...vs))} to ${fmt(Math.max(...vs))} percent" class="ov2-chart">
<defs><linearGradient id="ov2ar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3ddbb0" stop-opacity=".5"/><stop offset="1" stop-color="#3ddbb0" stop-opacity="0"/></linearGradient><filter id="ov2blur"><feGaussianBlur stdDeviation="4"/></filter></defs>
${[0, 1, 2, 3].map(i => { const v = lo + (hi - lo) * i / 3, y = Y(v); return `<line x1="44" x2="590" y1="${f1(y)}" y2="${f1(y)}" stroke="#1b3040"/><text x="4" y="${f1(y + 4)}" class="ov2-ax">${Math.round(v)} %</text>`; }).join('')}
<text x="44" y="222" class="ov2-ax">${tl(0)}</text><text x="${f1(X(Math.floor(last / 2)))}" y="222" class="ov2-ax" text-anchor="middle">${tl(Math.floor(last / 2))}</text><text x="590" y="222" class="ov2-ax" text-anchor="end">${tl(last)} UTC</text>
<path d="${d} L${f1(X(last))} 200 L44 200 Z" fill="url(#ov2ar)"/><path d="${d}" fill="none" stroke="#3ddbb0" stroke-width="7" opacity=".45" filter="url(#ov2blur)"/>
<path class="ov2-draw" d="${d}" fill="none" stroke="#7ef5d2" stroke-width="2.6" stroke-linejoin="round"/>
<circle class="ov2-pulse" cx="${f1(X(last))}" cy="${f1(Y(vs[last]))}" r="6" fill="none" stroke="#7ef5d2" stroke-width="2"/><circle cx="${f1(X(last))}" cy="${f1(Y(vs[last]))}" r="4.5" fill="#7ef5d2"/>
<circle cx="${f1(X(pk))}" cy="${f1(Y(vs[pk]))}" r="4.5" fill="#06101a" stroke="#7ef5d2" stroke-width="2"/><text x="${f1(Math.min(X(pk) + 10, 480))}" y="${f1(Y(vs[pk]) - 10)}" class="ov2-callout">Peak ${fmt(vs[pk])} % · ${tl(pk)}</text></svg>`;
    } else line = '<p class="ov2-empty">Hourly history is still building up.</p>';
    // prices
    const Z = st.d.zones.length > 12 ? pickSpread(st.d.zones, 12) : st.d.zones;
    const pmax = Math.max(1, ...Z.map(z => z.eur)), step = Z.length ? 550 / Z.length : 0;
    const P = LAYERS.price;
    const bars = Z.map((z, i) => { const x = 40 + i * step + step / 2 - 6, h = Math.max(4, z.eur / pmax * 150);
      return `<g class="ov2-col" style="animation-delay:${(i * .05).toFixed(2)}s">${prism(x, 196, Math.min(26, step * .5), h, P.ramp[stepOf(P, z.eur)])}<title>${esc(z.name)}: €${fmt(z.eur, 1)}/MWh</title></g><text x="${f1(x + 4)}" y="${f1(196 - h - 14)}" class="ov2-val">${fmt(z.eur)}</text><text x="${f1(x + 4)}" y="215" class="ov2-ax" text-anchor="middle">${esc(z.zone)}</text>`; }).join('');
    // flows ribbons (top exporters -> importers)
    const fl = st.d.flows.slice(0, 9), ribbons = sankey(fl);
    // mix ring
    const ring = mixRing(T.mix);
    return `<div class="ov2-grid2">
<section class="ov2-card"><h2>Renewable share, last ${s.length} hours</h2><p class="ov2-sub">${T.seriesN} countries with complete hourly data (Energy-Charts)</p>${line}</section>
<section class="ov2-card"><h2>Day-ahead price by zone</h2><p class="ov2-sub">This hour, €/MWh · cheapest on the left</p>${Z.length ? `<svg viewBox="0 0 600 230" role="img" aria-label="Day-ahead prices this hour from ${fmt(Z[0].eur)} to ${fmt(Z[Z.length - 1].eur)} euro per megawatt hour" class="ov2-chart"><line x1="20" x2="590" y1="196" y2="196" stroke="#1b3040"/>${bars}</svg>` : '<p class="ov2-empty">No price data for this hour.</p>'}</section>
</div>
<div class="ov2-grid2">
<section class="ov2-card"><h2>Where the power comes from</h2><p class="ov2-sub">${T.n} reporting countries · share of generation now</p>${ring}</section>
<section class="ov2-card"><h2>Who sends power to whom</h2><p class="ov2-sub">Largest measured cross-border flows now, GW</p>${ribbons}</section>
</div>
<div class="ov2-grid2">
<section class="ov2-card"><h2>Norway\u2019s hydro reservoirs</h2><p class="ov2-sub">Fill by price zone${st.hydro ? ', week ' + st.hydro.week + ' of ' + st.hydro.year : ''}</p>${hydroCard()}</section>
<section class="ov2-card"><h2>Norway — price zones this hour</h2><p class="ov2-sub">NOK/kWh, excl. grid fees and taxes</p>${noTable()}</section>
</div>`;
  }
  function hydroCard() {
    const H = st.hydro;
    if (H === undefined) return '<p class="ov2-empty">Loading reservoir data…</p>';
    if (!H) return '<p class="ov2-empty">No reservoir data available.</p>';
    const n = H.zones.length, gap = 300 / n, tanks = H.zones.map((z, i) => {
      const x = 30 + i * gap, w = Math.min(34, gap * .5), top = 40, bot = 170, hh = bot - top, lvl = bot - hh * Math.min(1, z.fill / 100),
        nl = z.normal != null ? bot - hh * z.normal / 100 : null, d = w * .55, e = -w * .32, low = z.normal != null && z.fill < z.normal - 5,
        col = low ? '#f2a541' : '#3ddbb0', p = arr => arr.map(f1).join(' ');
      return `<g><polygon points="${p([x, bot, x + w, bot, x + w + d, bot + e, x + d, bot + e])}" fill="#0a1824"/>
<polygon points="${p([x, top, x + w, top, x + w, bot, x, bot])}" fill="#10212e" stroke="#25405a"/><polygon points="${p([x + w, top, x + w + d, top + e, x + w + d, bot + e, x + w, bot])}" fill="#0c1a25" stroke="#25405a"/>
<g class="ov2-col" style="animation-delay:${(i * .08).toFixed(2)}s">${prism(x + w / 2, bot, w, bot - lvl, col)}</g>
${nl != null ? `<line x1="${f1(x - 4)}" x2="${f1(x + w + d + 2)}" y1="${f1(nl)}" y2="${f1(nl + e * .5)}" stroke="#e7f0f6" stroke-width="2" stroke-dasharray="4 3"/>` : ''}
<text x="${f1(x + w / 2 + d / 2)}" y="${f1(top + e - 8)}" class="ov2-val">${fmt(z.fill)} %</text>
<text x="${f1(x + w / 2 + d / 2)}" y="190" class="ov2-ax" text-anchor="middle">${esc(z.zone)}</text>
<title>${esc(z.zone)}: ${fmt(z.fill, 1)} % full (${fmt(z.twh, 1)} TWh)${z.normal != null ? `, normal for this week ${fmt(z.normal, 1)} %` : ''}</title></g>`; }).join('');
    const W = H.weeks; let trend = '';
    if (W.length > 2) {
      const X = i => 10 + i * (580 / 52), Y = v => 104 - v * .9, path = k => { let d = '', on = false; W.forEach(w => { if (w[k] == null) { on = false; return; } d += (on ? ' L' : ' M') + f1(X(w.week)) + ' ' + f1(Y(w[k])); on = true; }); return d; };
      trend = `<svg viewBox="0 0 600 112" role="img" aria-label="Norway reservoir fill in ${H.year} against the normal level, week by week" class="ov2-chart"><line x1="10" x2="590" y1="104" y2="104" stroke="#1b3040"/>
<path d="${path('normal')}" fill="none" stroke="#9fb3c2" stroke-width="1.6" stroke-dasharray="4 3"/><path class="ov2-draw" d="${path('fill')}" fill="none" stroke="#3ddbb0" stroke-width="2.4"/>
<text x="10" y="12" class="ov2-ax">All of Norway, ${H.year}, week 1–${H.week}</text><text x="590" y="12" class="ov2-ax" text-anchor="end">solid = fill · dashed = normal</text></svg>`;
    }
    const diff = H.normal != null ? H.fill - H.normal : null;
    return `<div class="ov2-hydro-head"><div><div class="ov2-v">${fmt(H.fill, 1)}<span>% full</span></div><div class="ov2-s">${fmt(H.twh, 1)} TWh stored${diff != null ? ` · ${fmt(Math.abs(diff), 1)} points ${diff < 0 ? 'below' : 'above'} normal` : ''}</div></div></div>
<svg viewBox="0 0 340 200" role="img" aria-label="Reservoir fill by price zone: ${H.zones.map(z => z.zone + ' ' + Math.round(z.fill) + ' percent').join(', ')}" class="ov2-chart">${tanks}</svg>
${trend}<p class="ov2-note">Dashed line = normal for this week (median of earlier years). Amber = more than 5 points below normal. Source: NVE (NLOD), week ${H.week}.</p>`;
  }
  function pickSpread(a, n) { const out = []; for (let i = 0; i < n; i++) out.push(a[Math.round(i * (a.length - 1) / (n - 1))]); return out; }
  function mixRing(m) {
    const tot = Object.values(m).reduce((a, b) => a + b, 0); if (!tot) return '<p class="ov2-empty">No generation data yet.</p>';
    const parts = MIXCOL.filter(x => m[x[0]] > 0).map(x => [x[1], m[x[0]] / tot * 100, x[2]]);
    const cx = 150, cy = 98, rx = 120, ry = 62, ir = .56, dep = 18, P = (a, k, dy) => [cx + rx * k * Math.cos(a), cy + ry * k * Math.sin(a) + (dy || 0)];
    let a0 = -Math.PI / 2, tops = '', sides = '';
    parts.forEach(([, pct, c]) => {
      const a1 = a0 + pct / 100 * Math.PI * 2, big = a1 - a0 > Math.PI ? 1 : 0, o0 = P(a0, 1), o1 = P(a1, 1), i0 = P(a0, ir), i1 = P(a1, ir);
      tops += `<path d="M${f1(o0[0])} ${f1(o0[1])} A${rx} ${ry} 0 ${big} 1 ${f1(o1[0])} ${f1(o1[1])} L${f1(i1[0])} ${f1(i1[1])} A${f1(rx * ir)} ${f1(ry * ir)} 0 ${big} 0 ${f1(i0[0])} ${f1(i0[1])} Z" fill="${c}" stroke="#0c1822" stroke-width="1.2"/>`;
      [[a0, a1], [a0 - 2 * Math.PI, a1 - 2 * Math.PI]].forEach(([s, e]) => { const b0 = Math.max(s, 0), b1 = Math.min(e, Math.PI); if (b1 <= b0) return;
        const p0 = P(b0, 1), p1 = P(b1, 1), q0 = P(b0, 1, dep), q1 = P(b1, 1, dep);
        sides += `<path d="M${f1(p0[0])} ${f1(p0[1])} A${rx} ${ry} 0 0 1 ${f1(p1[0])} ${f1(p1[1])} L${f1(q1[0])} ${f1(q1[1])} A${rx} ${ry} 0 0 0 ${f1(q0[0])} ${f1(q0[1])} Z" fill="${shade(c, -.45)}"/>`; });
      a0 = a1;
    });
    const top = parts.slice().sort((a, b) => b[1] - a[1])[0];
    return `<svg viewBox="0 0 300 190" role="img" aria-label="Generation mix: ${parts.map(p => p[0] + ' ' + Math.round(p[1]) + ' percent').join(', ')}" class="ov2-chart"><ellipse cx="150" cy="118" rx="124" ry="66" fill="#000" opacity=".35"/>${sides}${tops}
<text x="150" y="94" text-anchor="middle" class="ov2-big">${Math.round(top[1])} %</text><text x="150" y="110" text-anchor="middle" class="ov2-ax">${esc(top[0].toLowerCase())}, largest</text></svg>
<div class="ov2-mixlegend">${parts.map(p => `<div><i style="background:${p[2]}"></i><span>${esc(p[0])}</span><b>${Math.round(p[1])} %</b></div>`).join('')}</div>`;
  }
  function sankey(fl) {
    if (!fl.length) return '<p class="ov2-empty">No flow data right now.</p>';
    const ex = [...new Set(fl.map(f => f.from))], im = [...new Set(fl.map(f => f.to))], totalGw = fl.reduce((a, f) => a + f.mw, 0) / 1000;
    const H = 210, gap = 6, sc = Math.min(14, (H - gap * Math.max(ex.length, im.length)) / Math.max(totalGw, .1));
    const tot = (list, side) => list.map(c => fl.filter(f => f[side] === c).reduce((a, f) => a + f.mw / 1000, 0));
    const exT = tot(ex, 'from'), imT = tot(im, 'to'), yL = {}, yR = {}; let y = 8;
    ex.forEach((c, i) => { yL[c] = y; y += exT[i] * sc + gap; }); y = 8; im.forEach((c, i) => { yR[c] = y; y += imT[i] * sc + gap; });
    const oL = Object.assign({}, yL), oR = Object.assign({}, yR);
    const rib = fl.map(f => { const h = f.mw / 1000 * sc, y0 = oL[f.from], y1 = oR[f.to]; oL[f.from] += h; oR[f.to] += h;
      return `<path d="M70 ${f1(y0)} C170 ${f1(y0)} 170 ${f1(y1)} 270 ${f1(y1)} L270 ${f1(y1 + h)} C170 ${f1(y1 + h)} 170 ${f1(y0 + h)} 70 ${f1(y0 + h)} Z" fill="url(#ov2rib)" opacity=".55"><title>${f.from} → ${f.to}: ${fmt(f.mw / 1000, 1)} GW</title></path><path class="ov2-flow" d="M70 ${f1(y0 + h / 2)} C170 ${f1(y0 + h / 2)} 170 ${f1(y1 + h / 2)} 270 ${f1(y1 + h / 2)}" fill="none" stroke="#e7fbff" stroke-opacity=".7" stroke-width="1.2"/>`; }).join('');
    const nodes = ex.map((c, i) => `<rect x="60" y="${f1(yL[c])}" width="10" height="${f1(Math.max(2, exT[i] * sc))}" rx="3" fill="#3ddbb0"/><text x="54" y="${f1(yL[c] + exT[i] * sc / 2 + 4)}" text-anchor="end" class="ov2-node">${c} ${fmt(exT[i], 1)}</text>`).join('') +
      im.map((c, i) => `<rect x="270" y="${f1(yR[c])}" width="10" height="${f1(Math.max(2, imT[i] * sc))}" rx="3" fill="#5aa9e6"/><text x="286" y="${f1(yR[c] + imT[i] * sc / 2 + 4)}" class="ov2-node">${fmt(imT[i], 1)} ${c}</text>`).join('');
    return `<svg viewBox="0 0 340 ${Math.max(140, y + 6)}" role="img" aria-label="Largest cross-border flows: ${fl.slice(0, 4).map(f => f.from + ' to ' + f.to + ' ' + fmt(f.mw / 1000, 1) + ' gigawatts').join(', ')}" class="ov2-chart"><defs><linearGradient id="ov2rib" x1="0" x2="1"><stop offset="0" stop-color="#3ddbb0" stop-opacity=".75"/><stop offset="1" stop-color="#5aa9e6" stop-opacity=".75"/></linearGradient></defs>${rib}${nodes}</svg><p class="ov2-note">Left sends, right receives.</p>`;
  }
  function noTable() {
    const z = st.d.nz.slice().sort((a, b) => a.nok - b.nok); if (!z.length) return '<p class="ov2-empty">No Norwegian zone prices for this hour.</p>';
    return `<table class="ov2-t"><thead><tr><th scope="col" style="width:40%">Zone</th><th scope="col" style="width:20%">Now</th><th scope="col" style="width:20%">Prev. hour</th><th scope="col" style="width:20%">Change</th></tr></thead><tbody>${z.map(r => {
      const ch = r.prevNok ? (r.nok - r.prevNok) / Math.abs(r.prevNok) * 100 : null;
      return `<tr><th scope="row">${esc(r.zone)} <span>${esc(r.label)}</span></th><td>${fmt(r.nok, 3)}</td><td class="ov2-dim">${r.prevNok != null ? fmt(r.prevNok, 3) : '–'}</td><td class="${ch == null ? '' : ch > 0 ? 'ov2-up' : 'ov2-down'}">${ch == null ? '–' : (ch > 0 ? '+' : '−') + fmt(Math.abs(ch)) + ' %'}</td></tr>`; }).join('')}</tbody></table>`;
  }
  function sources() {
    const a = st.view === 'europe'
      ? ['Generation, demand and flows: Energy-Charts.info (Fraunhofer ISE), CC BY 4.0, largely based on ENTSO-E data', 'Nordic and Baltic: Statnett driftsdata', 'Great Britain: Elexon BMRS', 'Prices: Energy-Charts / Bundesnetzagentur SMARD (CC BY 4.0) and Hva koster strømmen', 'Reservoirs: NVE (NLOD)']
      : ['Ember, Monthly Electricity Data (CC BY 4.0), adapted by Nordl'];
    return a.map(esc).join(' · ') + (st.view === 'europe' ? ' · CO₂ is our estimate from the generation mix (IPCC lifecycle medians).' : '') + ' Map: Natural Earth (public domain). Each country shows its own data time; countries without recent data are left grey.';
  }
})();
