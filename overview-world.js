/* Nordl Energy overview: "Europe and the world" section, below the live overview (overview-v2.js).
 * Prices across Europe by quarter-hour, renewable share by country and hour, 30 days of gas supply, wind and solar
 * worldwide since 2011, crude oil prices, tanker traffic through the main chokepoints, the largest crude producers
 * and the US grid by region. Every number comes from a collected feed in data/. Missing values are grey, never zero.
 * Renders only once the live overview is ready (body.ov2-ready); otherwise the fallback page stays as it is. */
(function () {
  'use strict';
  const root = document.getElementById('ov2w');
  if (!root) return;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f1 = n => (Math.round(n * 10) / 10).toFixed(1);
  const fmt = (n, d) => n == null || !isFinite(n) ? '–' : n.toLocaleString('en-GB', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  const sum = a => a.reduce((x, y) => x + y, 0);
  const mean = a => a.length ? sum(a) / a.length : null;
  const hk = t => { const d = new Date(t); return isNaN(d) ? '' : d.toISOString().slice(0, 13); };
  // the same files and the same tries as the live overview (NordlData.load in data-cache.js)
  const FILES = { en: ['data/energy.json', 'prices'], eg: ['data/europe-grid-v1.json', 'renewable share by country'], gas: ['data/entsog-gas-flows-v1.json', 'gas'],
    ember: ['data/ember-renewables-v1.json', 'wind and solar worldwide'], oil: ['data/oil-flow-v1.json', 'oil'], us: ['data/us-grid-v1.json', 'the US grid'],
    geo: ['data/geo-views-v1.json', 'country names'], gasCheck: ['data/gas-use-check-v1.json', 'gas'] };
  const lost = k => NordlData.lost(FILES[k][0]);
  const MISSING = '#152633';
  const NAMES = { NO: 'Norway', SE: 'Sweden', FI: 'Finland', DK: 'Denmark', GB: 'Great Britain', IE: 'Ireland', NL: 'Netherlands', BE: 'Belgium', DE: 'Germany',
    PL: 'Poland', FR: 'France', ES: 'Spain', PT: 'Portugal', IT: 'Italy', CH: 'Switzerland', AT: 'Austria', CZ: 'Czechia', SK: 'Slovakia', HU: 'Hungary',
    RO: 'Romania', GR: 'Greece', EE: 'Estonia', LV: 'Latvia', LT: 'Lithuania', SI: 'Slovenia', HR: 'Croatia', BG: 'Bulgaria', RS: 'Serbia',
    BA: 'Bosnia and Herzegovina', ME: 'Montenegro', MK: 'North Macedonia', LU: 'Luxembourg', US: 'United States', SA: 'Saudi Arabia', BR: 'Brazil',
    CA: 'Canada', CN: 'China', KZ: 'Kazakhstan', KW: 'Kuwait', MX: 'Mexico', NG: 'Nigeria', LY: 'Libya', VE: 'Venezuela', IQ: 'Iraq', AE: 'United Arab Emirates',
    IR: 'Iran', RU: 'Russia', DZ: 'Algeria', AO: 'Angola', OM: 'Oman', QA: 'Qatar', CO: 'Colombia', AZ: 'Azerbaijan', IN: 'India', ID: 'Indonesia',
    MY: 'Malaysia', EG: 'Egypt', AR: 'Argentina', AU: 'Australia', JP: 'Japan', KR: 'South Korea', TR: 'Türkiye' };
  const US_REGIONS = { CAL: 'California', CAR: 'Carolinas', CENT: 'Central', FLA: 'Florida', MIDA: 'Mid-Atlantic', MIDW: 'Midwest', NE: 'New England',
    NW: 'Northwest', NY: 'New York', SE: 'Southeast', SW: 'Southwest', TEN: 'Tennessee', TEX: 'Texas' };
  // sequential ramps (one hue, dark to light) for heatmaps
  const RAMP_PRICE = ['#3d2f16', '#6f4f1c', '#a87323', '#e09a2e', '#ffc35a', '#ffe3a8'];
  const RAMP_REN = ['#14363a', '#1c5550', '#21786a', '#2aa184', '#3ddbb0', '#a6f7de'];
  const lerp = (a, b, t) => Math.round(a + (b - a) * t);
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  function rampAt(ramp, t) {
    t = Math.max(0, Math.min(1, t)); const x = t * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(x)), a = hex(ramp[i]), b = hex(ramp[i + 1]), u = x - i;
    return '#' + a.map((v, j) => lerp(v, b[j], u).toString(16).padStart(2, '0')).join('');
  }
  let tips = [];
  const tip = html => { tips.push(html); return ` data-tip="${tips.length - 1}"`; };
  const tipRows = r => r.filter(x => x[1] != null && x[1] !== '–').map(([a, b]) => `<div class="ov2-tr"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('');

  /* ---------- start once the live overview is ready, and when the section is near the screen ---------- */
  let started = false;
  function start() {
    if (started || !document.body.classList.contains('ov2-ready')) return;
    started = true; mo.disconnect();
    root.innerHTML = '<p class="ov2-loading">Loading Europe and the world…</p>';
    const put = (k, doc) => { D[k] = D[k] || doc; };
    const go = () => Promise.all(Object.keys(FILES).map(k => NordlData.load(FILES[k][0], doc => { put(k, doc); if (drawn) render(); }).then(doc => put(k, doc))))
      .then(() => { const geo = D.geo; drawn = true; addEventListener('nordl:load', e => { if (Object.values(FILES).some(f => f[0] === e.detail.path)) render(); });
        Object.entries((geo && geo.world && geo.world.names) || {}).forEach(([k, n]) => { if (!NAMES[k] && n) NAMES[k] = n; });
        render(); });
    if ('IntersectionObserver' in window) { const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '600px 0px' }); io.observe(root); }
    else go();
  }
  const D = {}; let drawn = false;
  const mo = new MutationObserver(start);
  mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  start();
  let rw = 0, rt = 0;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (D.en !== undefined && Math.abs(root.clientWidth - rw) > 80) { rw = root.clientWidth; render(); } }, 200); });

  /* ---------- render ---------- */
  function render() {
    const across = [...root.querySelectorAll('.ov2-scrollx')].map(x => x.scrollLeft), again = root.contains(document.activeElement);
    tips = []; rw = root.clientWidth;
    root.innerHTML = `
<div class="ov2-head"><p class="ov2-eyebrow">EUROPE AND THE WORLD</p><h2 class="ov2-title ov2-title-2">The bigger picture</h2>
<p class="ov2-lede">Every price zone through the day, every country\u2019s renewable share hour by hour, a month of gas, two decades of wind and sun, and the oil that moves through the world\u2019s narrowest sea lanes.</p>${NordlData.lostNote(['en', 'eg', 'gas', 'ember', 'oil', 'us'].map(k => FILES[k]))}</div>
<section class="ov2-card"><h2>Prices across Europe today</h2><p class="ov2-sub">Day-ahead price by bidding zone and quarter-hour, €/MWh (UTC). Darker = cheaper, lighter = dearer; grey = not published.</p>${priceHeat()}</section>
<section class="ov2-card"><h2>Renewable share, country by country</h2><p class="ov2-sub">Share of each country\u2019s generation from hydro, wind, solar and biomass, by hour (UTC). Grey = not reported yet, or one of the country\u2019s main sources is missing in that hour. The average needs at least half of the hours.${D.eg && D.eg.backup && Object.keys(D.eg.backup.countries || {}).length ? ' Hours are from ENTSO-E or Energy-Charts, one source per country and hour.' : ''}</p>${renHeat()}</section>
<div class="ov2-grid2">
<section class="ov2-card"><h2>A month of gas</h2><p class="ov2-sub">Where Europe\u2019s gas came from each gas day, GWh per day (ENTSOG)</p>${gasMonth()}</section>
<section class="ov2-card"><h2>Wind and solar, worldwide</h2><p class="ov2-sub">Share of the world\u2019s electricity, 2011 onwards (Ember, yearly)</p>${emberWorld()}</section>
</div>
<div class="ov2-grid2">
<section class="ov2-card" id="ov2w-oil"><h2>Crude oil prices</h2><p class="ov2-sub">Brent and WTI spot, US dollars per barrel, last 12 months (EIA)</p>${oilPrices()}</section>
<section class="ov2-card" id="ov2w-choke"><h2>Tankers counted in the chokepoints</h2><p class="ov2-sub">Tankers per day, 7-day average, last 12 months (IMF PortWatch, estimated from ship positions)</p>${chokepoints()}</section>
</div>
<div class="ov2-grid2">
<section class="ov2-card"><h2>Largest crude oil producers</h2><p class="ov2-sub">Thousand barrels a day, latest month each country reported (JODI)</p>${producers()}</section>
<section class="ov2-card"><h2>The US grid by region</h2><p class="ov2-sub">Electricity demand, one day (EIA-930, preliminary)</p>${usGrid()}</section>
</div>
<p class="ov2-src">${esc(sources())}</p>
<div class="ov2-tip" role="status" hidden></div>`;
    if (across.length === 2) root.querySelectorAll('.ov2-scrollx').forEach((x, i) => { x.scrollLeft = across[i] || 0; });
    if (again) { const n = root.querySelector('.ov2-loadnote'); if (n) n.focus({ preventScroll: true }); }
    wireTips();
  }
  function wireTips() {
    const box = root.querySelector('.ov2-tip');
    const show = (el, x, y) => { const i = el.getAttribute('data-tip'); if (i == null || tips[i] == null) return; box.innerHTML = tips[i]; box.hidden = false;
      const r = root.getBoundingClientRect(), bw = box.offsetWidth, bh = box.offsetHeight;
      let left = x - r.left + 14, top = y - r.top + 14; if (left + bw > r.width - 4) left = x - r.left - bw - 14; if (left < 4) left = 4; if (y + bh + 20 > innerHeight) top = y - r.top - bh - 14;
      box.style.left = left + 'px'; box.style.top = top + 'px'; };
    root.onpointermove = e => { if (e.pointerType === 'touch') return; const el = e.target.closest && e.target.closest('[data-tip]'); if (el && root.contains(el)) show(el, e.clientX, e.clientY); else box.hidden = true; };
    root.onpointerleave = () => { box.hidden = true; };
    root.onpointerdown = e => { if (e.pointerType !== 'touch') return; const el = e.target.closest && e.target.closest('[data-tip]'); if (el) show(el, e.clientX, e.clientY); else box.hidden = true; };
  }
  const empty = (t, k) => `<p class="ov2-empty">${k && lost(k) ? 'These figures could not be loaded.' : esc(t)}</p>`;
  function legendRamp(ramp, lo, hi) {
    return `<div class="ov2-legend"><span>${esc(lo)}</span>${[0, .2, .4, .6, .8, 1].map(t => `<i style="background:${rampAt(ramp, t)}"></i>`).join('')}<span>${esc(hi)}</span><i class="ov2-nodata"></i><span>not published</span></div>`;
  }

  /* 1. prices: zones x quarter-hours */
  function priceHeat() {
    const Z = ((D.en && D.en.europe) || []).filter(z => !z.stale && Array.isArray(z.startsUtc) && z.startsUtc.length);
    if (!Z.length) return empty('No price data published for today.', 'en');
    const slots = [...new Set(Z.flatMap(z => z.startsUtc))].sort(), n = slots.length;
    const rows = Z.map(z => { const m = {}; z.startsUtc.forEach((t, i) => { if (z.cents[i] != null) m[t] = z.cents[i] * 10; }); const v = Object.values(m); return { z, m, avg: mean(v), min: Math.min(...v), max: Math.max(...v) }; })
      .sort((a, b) => a.avg - b.avg);
    const all = rows.flatMap(r => Object.values(r.m)), lo = Math.min(...all), hi = Math.max(...all);
    const L = 92, R = 64, W = 1000, cw = (W - L - R) / n, rh = 22, H = rows.length * rh + 34, now = Date.now();
    const ni = slots.findIndex((t, i) => Date.parse(t) <= now && (i === n - 1 || Date.parse(slots[i + 1]) > now));
    let cells = '';
    rows.forEach((r, j) => { const y = 6 + j * rh;
      slots.forEach((t, i) => { const v = r.m[t], x = L + i * cw;
        cells += `<rect x="${f1(x)}" y="${y}" width="${f1(cw + .4)}" height="${rh - 2}" fill="${v == null ? MISSING : rampAt(RAMP_PRICE, (v - lo) / ((hi - lo) || 1))}"${tip(`<div class="ov2-tt">${esc(r.z.name || r.z.zone)}</div>${tipRows([['Time (UTC)', t.slice(11, 16)], ['Price', v == null ? 'not published' : '€' + fmt(v, 2) + '/MWh']])}`)}/>`; });
      cells += `<text x="${L - 8}" y="${y + 15}" class="ov2-ax" text-anchor="end">${esc(r.z.zone)}</text><text x="${W - R + 8}" y="${y + 15}" class="ov2-val ov2-val-l">${fmt(r.avg)}</text>`; });
    const ticks = slots.map((t, i) => [t, i]).filter(([t]) => t.slice(14, 16) === '00' && +t.slice(11, 13) % 3 === 0);
    const day = slots[0].slice(0, 10) === slots[n - 1].slice(0, 10) ? slots[0].slice(0, 10) : slots[0].slice(0, 10) + ' – ' + slots[n - 1].slice(0, 10);
    return `<div class="ov2-scrollx"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Day-ahead prices by zone and quarter-hour for ${esc(day)}: from ${fmt(lo)} to ${fmt(hi)} euro per megawatt-hour; cheapest day average ${esc(rows[0].z.zone)}, dearest ${esc(rows[rows.length - 1].z.zone)}" class="ov2-chart ov2-heat">
${cells}${ni >= 0 ? `<line x1="${f1(L + (ni + .5) * cw)}" x2="${f1(L + (ni + .5) * cw)}" y1="2" y2="${H - 26}" stroke="#f3fbff" stroke-width="1.5"/><text x="${f1(L + (ni + .5) * cw)}" y="${H - 14}" class="ov2-ax ov2-now" text-anchor="middle">now</text>` : ''}
${ticks.map(([t, i]) => `<text x="${f1(L + i * cw)}" y="${H - 2}" class="ov2-ax">${t.slice(11, 16)}</text>`).join('')}<text x="${W - R + 8}" y="${H - 2}" class="ov2-ax">day avg</text></svg></div>
${legendRamp(RAMP_PRICE, '€' + fmt(lo), '€' + fmt(hi) + '/MWh')}`;
  }

  /* 2. renewable share: countries x hours */
  function renHeat() {
    const eg = D.eg; if (!eg || !eg.countries || !eg.hourlyFields || !window.OvInsights) return empty('No hourly generation data available.', 'eg');
    const REN = ['hydro', 'windOnshore', 'windOffshore', 'wind', 'solar', 'biomass'];
    const rows = [];
    Object.entries(OvInsights.hourRows(eg)).forEach(([k, list]) => {
      const m = {}, src = {};
      // the same hours, sources and rule as the overview: no share for an hour without one of the country's main groups (m[h] = null)
      list.forEach(x => { let g = 0, r = 0; src[x.h] = x.src; Object.entries(x.mix).forEach(([t, v]) => { if (v < 0) return; g += v; if (REN.includes(t)) r += v; }); if (x.gap.length) m[x.h] = null; else if (g > 0) m[x.h] = r / g * 100; });
      if (Object.keys(m).length) rows.push({ k, m, src, first: window.NordlGeneration && NordlGeneration.marked(eg, k) && Object.values(src).includes('Energy-Charts') });
    });
    if (!rows.length) return empty('No hourly generation data available.', 'eg');
    const hours = [...new Set(rows.flatMap(r => Object.keys(r.m)))].sort().slice(-24), n = hours.length;
    rows.forEach(r => { const v = hours.map(h => r.m[h]).filter(x => x != null); r.avg = v.length >= n / 2 ? mean(v) : null; r.last = [...hours].reverse().map(h => r.m[h]).find(x => x != null); });
    // first figures that are often corrected later stand below the others and are not the highest or lowest
    rows.sort((a, b) => !!a.first - !!b.first || (b.avg == null ? -1 : b.avg) - (a.avg == null ? -1 : a.avg));
    const known = rows.filter(r => r.avg != null && !r.first), first = rows.filter(r => r.first).map(r => NAMES[r.k] || r.k), ends = known.length ? `; highest average ${NAMES[known[0].k] || known[0].k} ${fmt(known[0].avg)} percent, lowest ${NAMES[known[known.length - 1].k] || known[known.length - 1].k} ${fmt(known[known.length - 1].avg)} percent` : '';
    const L = 130, R = 64, W = 1000, cw = (W - L - R) / n, rh = 18, H = rows.length * rh + 30;
    let cells = '';
    rows.forEach((r, j) => { const y = 6 + j * rh, name = NAMES[r.k] || r.k;
      hours.forEach((h, i) => { const v = r.m[h];
        cells += `<rect x="${f1(L + i * cw)}" y="${y}" width="${f1(cw - 1)}" height="${rh - 2}" rx="2" fill="${v == null ? MISSING : rampAt(RAMP_REN, v / 100)}"${tip(`<div class="ov2-tt">${esc(name)}</div>${tipRows([['Hour (UTC)', h.slice(11, 13) + ':00'], ['Renewable share', v === null ? 'a main source is missing' : v == null ? 'not reported yet' : fmt(v, 1) + ' %'], ...(v == null ? [] : [['Source', r.src[h]]])])}`)}/>`; });
      cells += `<text x="${L - 8}" y="${y + 12}" class="ov2-ax" text-anchor="end">${esc(name)}</text><text x="${W - R + 8}" y="${y + 12}" class="ov2-val ov2-val-l">${r.avg != null ? fmt(r.avg) + ' %' : '–'}</text>`; });
    return `<div class="ov2-scrollx"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Renewable share by country and hour over the last ${n} hours${esc(ends)}" class="ov2-chart ov2-heat">
${cells}${hours.map((h, i) => +h.slice(11, 13) % 3 === 0 ? `<text x="${f1(L + i * cw)}" y="${H - 2}" class="ov2-ax">${h.slice(11, 13)}:00</text>` : '').join('')}<text x="${W - R + 8}" y="${H - 2}" class="ov2-ax">average</text></svg></div>
${legendRamp(RAMP_REN, '0 %', '100 %').replace('not published', 'not reported yet')}${first.length ? `<p class="ov2-note ov2-first">${esc(first.join(', '))}: ${NordlGeneration.FIRST.charAt(0).toLowerCase() + NordlGeneration.FIRST.slice(1)}</p>` : ''}`;
  }

  /* 3. gas: 30 gas days */
  function gasMonth() {
    const m = window.NordlGasUse && NordlGasUse.model(D.gas, D.gasCheck); if (!m) return empty('No daily gas data available.', 'gas');
    // days on which every reporting country is complete; use is the sum of the countries whose figure can be trusted
    const S = m.series.map((s, i) => Object.assign({ i, use: m.usedOn(s.d) }, s)).filter(s => !s.missing.length);
    if (S.length < 3) return empty('Not enough complete gas days yet.');
    const N = m.series.length;
    const K = [['lng', 'LNG terminals', '#5aa9e6'], ['outside', 'Pipelines from outside', '#a493ff'], ['storage', 'Storage withdrawal', '#f2a541'], ['production', 'Production', '#7fbf6a']];
    const top = S.map(s => sum(K.map(k => s[k[0]]))), ymax = Math.max(...top, ...S.map(s => s.use || 0)) * 1.05 || 1;
    const W = 600, X0 = 44, step = (W - X0 - 10) / (N - 1), X = i => X0 + S[i].i * step, Y = v => 190 - v / ymax * 170;
    // neighbouring days are joined; a day that is not complete leaves a gap
    const runs = []; S.forEach((s, i) => { if (i && s.i === S[i - 1].i + 1) runs[runs.length - 1].push(i); else runs.push([i]); });
    let base = S.map(() => 0), areas = '';
    K.forEach(([k, , c]) => { const t2 = base.map((b, i) => b + S[i][k]);
      const at = (i, y, e) => f1(X(i) + e) + ' ' + f1(Y(y)), one = r => r.length < 2 ? 2 : 0;
      areas += `<path d="${runs.map(r => { const e = one(r), a = e ? [[r[0], -e], [r[0], e]] : r.map(i => [i, 0]); return 'M' + a.map(([i, d]) => at(i, t2[i], d)).join(' L') + ' L' + a.slice().reverse().map(([i, d]) => at(i, base[i], d)).join(' L') + ' Z'; }).join(' ')}" fill="${c}" fill-opacity=".85" stroke="#0c1822" stroke-width="1"/>`; base = t2; });
    const use = runs.map(r => r.filter(i => S[i].use != null).map((i, n, a) => (n && a[n - 1] === i - 1 ? 'L' : 'M') + f1(X(i)) + ' ' + f1(Y(S[i].use))).join(' ')).join(' ');
    const hit = S.map((s, i) => `<rect x="${f1(X(i) - step / 2)}" y="16" width="${f1(step)}" height="174" fill="transparent"${tip(`<div class="ov2-tt">Gas day ${esc(s.d)}</div>${tipRows(K.map(k => [k[1], fmt(s[k[0]]) + ' GWh'])).concat(tipRows([[`Used in ${m.trusted} countries`, s.use != null ? fmt(s.use) + ' GWh' : null]]))}`)}/>`).join('');
    const last = S[S.length - 1], first = S[0];
    const ticks = [0, .25, .5, .75, 1].map(t => Math.round(t * ymax / 1000) * 1000).filter((v, i, a) => a.indexOf(v) === i);
    return `<svg viewBox="0 0 ${W} 214" role="img" aria-label="Gas supply by source, and gas use in ${m.trusted} countries, ${S.length} gas days from ${esc(first.d)} to ${esc(last.d)}, gigawatt-hours per day" class="ov2-chart">
${ticks.map(v => `<line x1="${X0}" x2="${W - 10}" y1="${f1(Y(v))}" y2="${f1(Y(v))}" stroke="#1b3040"/><text x="0" y="${f1(Y(v) + 4)}" class="ov2-ax">${fmt(v / 1000)}k</text>`).join('')}
${areas}<path d="${use}" fill="none" stroke="#f3fbff" stroke-width="2.2" stroke-dasharray="5 4"/>
<text x="${X0}" y="208" class="ov2-ax">${esc(first.d.slice(5))}</text><text x="${W - 10}" y="208" class="ov2-ax" text-anchor="end">${esc(last.d.slice(5))}</text>${hit}</svg>
<div class="ov2-mixlegend">${K.map(k => `<div><i style="background:${k[2]}"></i><span>${esc(k[1])}</span><b>${fmt(last[k[0]])}</b></div>`).join('')}<div><i class="ov2-dash"></i><span>Used in ${m.trusted} countries</span><b>${last.use != null ? fmt(last.use) : '–'}</b></div></div>
<p class="ov2-note">GWh on gas day ${esc(last.d)} (06:00–06:00 CET). A day is left out, as a gap, when a country\u2019s figures are not complete. "Used" covers only the ${m.trusted} countries whose figure fits official statistics, so it leaves out ${esc(m.never.join(', '))} and must not be read against total supply. Provisional TSO data; Nordl is not sponsored or endorsed by ENTSOG.</p>`;
  }

  /* 4. wind and solar, worldwide (Ember yearly) */
  function emberWorld() {
    const y = D.ember && D.ember.yearly && D.ember.yearly.geographies; if (!y) return empty('No Ember data available.', 'ember');
    const w = y.find(g => g.name === 'World'); if (!w || !w.rows || w.rows.length < 3) return empty('No world totals available.');
    const R = w.rows.filter(r => r.solar && r.wind && r.solar.share != null && r.wind.share != null);
    const W = 600, X0 = 40, step = (W - X0 - 70) / (R.length - 1), X = i => X0 + i * step, ymax = Math.ceil((R[R.length - 1].solar.share + R[R.length - 1].wind.share) / 5) * 5 + 5, Y = v => 180 - v / ymax * 160;
    const wind = R.map(r => r.wind.share), both = R.map(r => r.wind.share + r.solar.share);
    const area = (top, bot, c) => `<path d="M${top.map((v, i) => f1(X(i)) + ' ' + f1(Y(v))).join(' L')} L${bot.map((v, i) => [i, v]).reverse().map(([i, v]) => f1(X(i)) + ' ' + f1(Y(v))).join(' L')} Z" fill="${c}" fill-opacity=".9" stroke="#0c1822" stroke-width="1"/>`;
    const last = R[R.length - 1], hit = R.map((r, i) => `<rect x="${f1(X(i) - step / 2)}" y="16" width="${f1(step)}" height="164" fill="transparent"${tip(`<div class="ov2-tt">World, ${esc(r.period)}</div>${tipRows([['Wind', fmt(r.wind.share, 1) + ' % · ' + fmt(r.wind.twh) + ' TWh'], ['Solar', fmt(r.solar.share, 1) + ' % · ' + fmt(r.solar.twh) + ' TWh'], ['Wind + solar', fmt(r.wind.share + r.solar.share, 1) + ' %']])}`)}/>`).join('');
    const chart = `<svg viewBox="0 0 ${W} 204" role="img" aria-label="World wind and solar share of electricity from ${esc(R[0].period)} to ${esc(last.period)}: ${fmt(both[0], 1)} percent rising to ${fmt(both[both.length - 1], 1)} percent" class="ov2-chart">
${[0, ymax / 2, ymax].map(v => `<line x1="${X0}" x2="${W - 70}" y1="${f1(Y(v))}" y2="${f1(Y(v))}" stroke="#1b3040"/><text x="0" y="${f1(Y(v) + 4)}" class="ov2-ax">${fmt(v)} %</text>`).join('')}
${area(wind, R.map(() => 0), '#5aa9e6')}${area(both, wind, '#f2c879')}
<text x="${f1(X(R.length - 1) + 8)}" y="${f1(Y(wind[wind.length - 1] / 2) + 4)}" class="ov2-ax">Wind ${fmt(last.wind.share, 1)} %</text><text x="${f1(X(R.length - 1) + 8)}" y="${f1(Y((wind[wind.length - 1] + both[both.length - 1]) / 2) + 4)}" class="ov2-ax">Solar ${fmt(last.solar.share, 1)} %</text>
<text x="${X0}" y="198" class="ov2-ax">${esc(R[0].period)}</text><text x="${f1(X(R.length - 1))}" y="198" class="ov2-ax" text-anchor="end">${esc(last.period)}</text>${hit}</svg>`;
    // leaders among large systems: countries generating at least 100 TWh a year
    const big = y.filter(g => g.type === 'Country or economy' && g.rows && g.rows.length).map(g => { const r = g.rows[g.rows.length - 1]; const tw = r.wind && r.solar && r.wind.share ? r.wind.twh / (r.wind.share / 100) : null;
      return { name: g.name, r, total: tw, ws: r.wind && r.solar ? (r.wind.share || 0) + (r.solar.share || 0) : null, hist: g.rows.map(x => x.wind && x.solar ? (x.wind.share || 0) + (x.solar.share || 0) : null) }; })
      .filter(g => g.total != null && g.total >= 100 && g.ws != null && g.r.period === last.period).sort((a, b) => b.ws - a.ws).slice(0, 6);
    const spark = h => { const v = h.filter(x => x != null); if (v.length < 2) return ''; const mx = Math.max(...v, 1), X2 = i => i * 70 / (h.length - 1), Y2 = x => 18 - x / mx * 16;
      return `<svg viewBox="0 0 72 20" class="ov2-mini" aria-hidden="true"><path d="M${h.map((x, i) => x == null ? null : f1(X2(i)) + ' ' + f1(Y2(x))).filter(Boolean).join(' L')}" fill="none" stroke="#3ddbb0" stroke-width="1.6"/></svg>`; };
    return `<div class="ov2-hydro-head"><div><div class="ov2-v">${fmt(both[both.length - 1], 1)}<span>% of world power in ${esc(last.period)}</span></div><div class="ov2-s">up from ${fmt(both[0], 1)} % in ${esc(R[0].period)}</div></div></div>${chart}
<div class="ov2-sub2">Highest wind + solar share among countries generating over 100 TWh a year, ${esc(last.period)}</div>
<table class="ov2-t ov2-t-s"><tbody>${big.map(g => `<tr><th scope="row">${esc(g.name)}</th><td>${spark(g.hist)}</td><td>${fmt(g.ws, 1)} %</td></tr>`).join('')}</tbody></table>`;
  }

  /* 5. crude oil prices */
  function oilPrices() {
    const s = D.oil && D.oil.prices && D.oil.prices.series; if (!s || !s.RBRTE) return empty('No oil prices available.', 'oil');
    const ser = [['RBRTE', 'Brent', '#f2a541'], ['RWTC', 'WTI', '#5aa9e6']].filter(x => s[x[0]] && s[x[0]].points && s[x[0]].points.length).map(([k, n, c]) => [n, c, s[k].points]);
    const end = ser.map(x => x[2][x[2].length - 1][0]).sort().pop(), start = new Date(Date.parse(end) - 365 * 864e5).toISOString().slice(0, 10);
    ser.forEach(x => { x[2] = x[2].filter(p => p[0] >= start && p[1] != null); });
    const all = ser.flatMap(x => x[2].map(p => p[1])), lo = Math.floor(Math.min(...all) / 5) * 5, hi = Math.ceil(Math.max(...all) / 5) * 5;
    const W = 600, X0 = 34, t0 = Date.parse(start), t1 = Date.parse(end), X = d => X0 + (Date.parse(d) - t0) / (t1 - t0) * (W - X0 - 64), Y = v => 180 - (v - lo) / (hi - lo) * 160;
    const ly = ser.map(([, , p]) => Y(p[p.length - 1][1]) + 4);
    if (ly.length === 2 && Math.abs(ly[0] - ly[1]) < 14) { const m = (ly[0] + ly[1]) / 2, up = ly[0] <= ly[1] ? 0 : 1; ly[up] = m - 7; ly[1 - up] = m + 7; }
    const lines = ser.map(([n, c, p], i) => `<path class="ov2-draw" d="M${p.map(q => f1(X(q[0])) + ' ' + f1(Y(q[1]))).join(' L')}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>`
      + `<circle cx="${f1(X(p[p.length - 1][0]))}" cy="${f1(Y(p[p.length - 1][1]))}" r="3.5" fill="${c}"/><text x="${f1(X(p[p.length - 1][0]) + 8)}" y="${f1(ly[i])}" class="ov2-val ov2-val-l">${n} $${fmt(p[p.length - 1][1], 2)}</text>`).join('');
    // hover: one band per week
    const weeks = []; for (let t = t0; t < t1; t += 7 * 864e5) weeks.push(t);
    const near = (p, t) => { let b = null; p.forEach(q => { const d = Math.abs(Date.parse(q[0]) - t); if (d < 4 * 864e5 && (!b || d < b.d)) b = { d, q }; }); return b && b.q; };
    const hit = weeks.map(t => { const x = X(new Date(t).toISOString().slice(0, 10)), w = (W - X0 - 64) / weeks.length;
      return `<rect x="${f1(x)}" y="16" width="${f1(w)}" height="164" fill="transparent"${tip(`<div class="ov2-tt">Week of ${new Date(t).toISOString().slice(0, 10)}</div>${tipRows(ser.map(([n, , p]) => { const q = near(p, t + 3.5 * 864e5); return [n, q ? '$' + fmt(q[1], 2) + ' (' + q[0] + ')' : null]; }))}`)}/>`; }).join('');
    const months = []; for (let d = new Date(t0); d <= new Date(t1); d.setUTCMonth(d.getUTCMonth() + 3)) months.push(d.toISOString().slice(0, 7));
    const b = ser[0][2], chg = b.length > 1 ? (b[b.length - 1][1] - b[0][1]) / b[0][1] * 100 : null;
    return `<div class="ov2-hydro-head"><div><div class="ov2-v">$${fmt(b[b.length - 1][1], 2)}<span>Brent, ${esc(b[b.length - 1][0])}</span></div><div class="ov2-s">${chg == null ? '' : (chg >= 0 ? '+' : '−') + fmt(Math.abs(chg)) + ' % over 12 months'}</div></div></div>
<svg viewBox="0 0 ${W} 200" role="img" aria-label="Brent and WTI crude oil spot prices over the last 12 months, between ${lo} and ${hi} US dollars per barrel" class="ov2-chart">
${[lo, (lo + hi) / 2, hi].map(v => `<line x1="${X0}" x2="${W - 64}" y1="${f1(Y(v))}" y2="${f1(Y(v))}" stroke="#1b3040"/><text x="0" y="${f1(Y(v) + 4)}" class="ov2-ax">$${fmt(v)}</text>`).join('')}
${lines}${months.map(m => `<text x="${f1(X(m + '-01'))}" y="196" class="ov2-ax">${m}</text>`).join('')}${hit}</svg>${usStocks()}`;
  }
  function usStocks() {
    const s = D.oil && D.oil.us_weekly && D.oil.us_weekly.series; if (!s) return '';
    const ser = [['WCESTUS1', 'Commercial', '#9fd4ff'], ['WCSSTUS1', 'Strategic reserve', '#a493ff']].filter(x => s[x[0]] && (s[x[0]].points || []).length > 4)
      .map(([k, n, c]) => [n, c, s[k].points.filter(q => q[1] != null).slice(-52)]);
    if (!ser.length) return '';
    const all = ser.flatMap(x => x[2].map(q => q[1] / 1000)), lo = Math.floor(Math.min(...all) / 50) * 50, hi = Math.ceil(Math.max(...all) / 50) * 50;
    const t0 = Math.min(...ser.map(x => Date.parse(x[2][0][0]))), t1 = Math.max(...ser.map(x => Date.parse(x[2][x[2].length - 1][0])));
    const W = 600, X0 = 34, X = d => X0 + (Date.parse(d) - t0) / ((t1 - t0) || 1) * (W - X0 - 150), Y = v => 110 - (v - lo) / ((hi - lo) || 1) * 90;
    const out = ser.map(([n, c, p]) => { const l = p[p.length - 1], f = p[0], ch = (l[1] - f[1]) / 1000;
      return `<path d="M${p.map(q => f1(X(q[0])) + ' ' + f1(Y(q[1] / 1000))).join(' L')}" fill="none" stroke="${c}" stroke-width="2"/><text x="${f1(X(l[0]) + 8)}" y="${f1(Y(l[1] / 1000) + 4)}" class="ov2-val ov2-val-l">${esc(n)} ${fmt(l[1] / 1000)} M</text>`
        + p.map(q => `<circle cx="${f1(X(q[0]))}" cy="${f1(Y(q[1] / 1000))}" r="6" fill="transparent"${tip(`<div class="ov2-tt">${esc(n)}, week of ${esc(q[0])}</div>${tipRows([['US crude stocks', fmt(q[1] / 1000, 1) + ' million barrels'], ['Change over the year', (ch >= 0 ? '+' : '−') + fmt(Math.abs(ch), 1) + ' M']])}`)}/>`).join(''); }).join('');
    return `<div class="ov2-sub2">US crude oil stocks, million barrels, weekly (EIA)</div>
<svg viewBox="0 0 ${W} 128" role="img" aria-label="US commercial and strategic reserve crude stocks over the last year, million barrels" class="ov2-chart">
${[lo, hi].map(v => `<line x1="${X0}" x2="${W - 150}" y1="${f1(Y(v))}" y2="${f1(Y(v))}" stroke="#1b3040"/><text x="0" y="${f1(Y(v) + 4)}" class="ov2-ax">${fmt(v)}</text>`).join('')}${out}
<text x="${X0}" y="126" class="ov2-ax">${new Date(t0).toISOString().slice(0, 10)}</text><text x="${W - 150}" y="126" class="ov2-ax" text-anchor="end">${new Date(t1).toISOString().slice(0, 10)}</text></svg>`;
  }

  /* 6. chokepoints: small multiples */
  function chokepoints() {
    const P = D.oil && D.oil.portwatch; if (!P || !Array.isArray(P.chokepoints)) return empty('No chokepoint data available.', 'oil');
    const F = P.chokepoint_fields || [], it = F.indexOf('tanker transits'), ia = F.indexOf('all transits');
    const items = P.chokepoints.map(c => {
      let d = (c.days || []).filter(x => x[it] != null);
      // the newest days can be incomplete while ship positions are still processed: drop trailing days far below the month's typical traffic
      const med = (() => { const v = d.slice(-30).map(x => x[ia]).filter(x => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : 0; })();
      while (d.length && ia >= 0 && med > 0 && d[d.length - 1][ia] < med * .5) d = d.slice(0, -1);
      d = d.slice(-365);
      const ma = d.map((x, i) => i < 6 ? null : mean(d.slice(i - 6, i + 1).map(y => y[it])));
      const yr = mean(d.map(x => x[it])), now = ma[ma.length - 1];
      return { name: c.name, d, ma, yr, now, end: d.length ? d[d.length - 1][0] : null };
    }).filter(c => c.d.length > 14).sort((a, b) => b.yr - a.yr);
    if (!items.length) return empty('No chokepoint data available.', 'oil');
    const mx = Math.max(...items.flatMap(c => c.ma.filter(x => x != null)));
    const cell = c => { const v = c.ma, n = v.length, X = i => i * 180 / (n - 1), Y = x => 44 - x / mx * 40;
      let d = '', on = false; v.forEach((x, i) => { if (x == null) { on = false; return; } d += (on ? ' L' : ' M') + f1(X(i)) + ' ' + f1(Y(x)); on = true; });
      const ch = c.now != null && c.yr ? (c.now - c.yr) / c.yr * 100 : null, low = ch != null && ch < -25;
      return `<div class="ov2-sm"${tip(`<div class="ov2-tt">${esc(c.name)}</div>${tipRows([['Tankers/day, last 7 days', fmt(c.now, 1)], ['12-month average', fmt(c.yr, 1)], ['Data through', c.end]])}`)}><div class="ov2-sm-h"><span>${esc(c.name)}</span><b class="${low ? 'ov2-up' : ''}">${fmt(c.now, 1)}</b></div>
<svg viewBox="0 0 180 46" class="ov2-chart" aria-hidden="true"><path d="${d} L180 44 L0 44 Z" fill="${low ? '#f2a541' : '#5aa9e6'}" fill-opacity=".18"/><path d="${d}" fill="none" stroke="${low ? '#f2a541' : '#5aa9e6'}" stroke-width="1.6"/></svg>
<div class="ov2-s">${ch == null ? '' : (ch >= 0 ? '+' : '−') + fmt(Math.abs(ch)) + ' % vs 12-month average'}</div></div>`; };
    const end = items.map(c => c.end).sort().pop(), note = window.ShipCount ? ShipCount.say(ShipCount.hormuz(D.oil)) : '';
    return `<div class="ov2-smgrid" role="img" aria-label="Tanker transits through ${items.length} chokepoints; ${items.map(c => c.name + ' ' + fmt(c.now, 1) + ' a day').join(', ')}">${items.map(cell).join('')}</div>
<p class="ov2-note">Same scale in every panel. Amber = more than 25 % below its 12-month average. Through ${esc(end)}; the newest days are left out while they are still clearly incomplete. Estimates from AIS ship positions, not official counts.</p>${note ? `<p class="ov2-note"><b>${esc(note.split('. ')[0])}.</b> ${esc(note.slice(note.indexOf('. ') + 2))}</p>` : ''}`;
  }

  /* 7. crude producers */
  function producers() {
    const J = D.oil && D.oil.jodi; if (!J || !Array.isArray(J.countries)) return empty('No JODI data available.', 'oil');
    const L = J.countries.map(c => { const x = c.latest && c.latest.crude_production_kbd; return x && x.value != null ? { k: c.area, v: x.value, p: x.period, caution: x.quality !== '1', q: x.quality, ref: c.latest.refinery_intake_kbd } : null; })
      .filter(Boolean).sort((a, b) => b.v - a.v).slice(0, 12);
    if (!L.length) return empty('No JODI data available.', 'oil');
    const mx = L[0].v, rh = 24, W = 600, X0 = 150, H = L.length * rh + 8, X = v => v / mx * (W - X0 - 110);
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Largest crude oil producers reporting to JODI: ${L.slice(0, 5).map(x => (NAMES[x.k] || x.k) + ' ' + fmt(x.v) + ' thousand barrels a day').join(', ')}" class="ov2-chart">
${L.map((x, i) => { const y = 4 + i * rh, name = NAMES[x.k] || x.k, r = x.ref && x.ref.value != null ? x.ref : null;
  return `<g${tip(`<div class="ov2-tt">${esc(name)}</div>${tipRows([['Crude production', fmt(x.v) + ' kb/d'], ['Month', x.p], ['Refinery intake', r ? fmt(r.value) + ' kb/d (' + r.period + ')' : null], ['JODI quality', x.q === '1' ? 'comparable' : x.q === '2' ? 'use with caution' : 'not assessed']])}`)}><rect x="0" y="${y - 2}" width="${W}" height="${rh}" fill="transparent"/>
<text x="${X0 - 8}" y="${y + 13}" class="ov2-ax" text-anchor="end">${esc(name)}</text><rect class="ov2-barh" style="animation-delay:${(i * .04).toFixed(2)}s" x="${X0}" y="${y + 2}" width="${f1(Math.max(2, X(x.v)))}" height="${rh - 9}" rx="4" fill="#9a6bc0"${x.caution ? ' fill-opacity=".6"' : ''}/>
<text x="${f1(X0 + X(x.v) + 6)}" y="${y + 13}" class="ov2-val ov2-val-l">${fmt(x.v)} <tspan class="ov2-ax">${esc(x.p)}</tspan></text></g>`; }).join('')}</svg>
<p class="ov2-note">Countries report with different lags, so months differ. Lighter bars: JODI marks the figure "use with caution" or "not assessed". Countries that do not report to JODI are not shown.</p>`;
  }

  /* 8. US grid by region */
  function usGrid() {
    const u = D.us; if (!u || !Array.isArray(u.authorities)) return empty('No US grid data available.', 'us');
    const by = {}, hourly = {};
    u.authorities.forEach(a => { if (!(a.demandMWh > 0)) return; by[a.region] = (by[a.region] || 0) + a.demandMWh;
      (a.hourly || []).forEach(h => { if (h.demandMW > 0) hourly[h.hourEndingUtc] = (hourly[h.hourEndingUtc] || 0) + h.demandMW; }); });
    const R = Object.entries(by).sort((a, b) => b[1] - a[1]), tot = sum(R.map(r => r[1]));
    if (!R.length) return empty('No US grid data available.', 'us');
    const H = Object.entries(hourly).sort((a, b) => a[0] < b[0] ? -1 : 1), W = 600;
    const mx = R[0][1], rh = 20, X0 = 110, bars = `<svg viewBox="0 0 ${W} ${R.length * rh + 6}" role="img" aria-label="US electricity demand by region on ${esc(u.date)}: largest ${esc(US_REGIONS[R[0][0]] || R[0][0])}" class="ov2-chart">
${R.map(([k, v], i) => { const y = 3 + i * rh, w = v / mx * (W - X0 - 120);
  return `<g${tip(`<div class="ov2-tt">${esc(US_REGIONS[k] || k)}</div>${tipRows([['Demand', fmt(v / 1000) + ' GWh'], ['Share of US total', fmt(v / tot * 100, 1) + ' %']])}`)}><rect x="0" y="${y - 2}" width="${W}" height="${rh}" fill="transparent"/>
<text x="${X0 - 8}" y="${y + 12}" class="ov2-ax" text-anchor="end">${esc(US_REGIONS[k] || k)}</text><rect class="ov2-barh" style="animation-delay:${(i * .03).toFixed(2)}s" x="${X0}" y="${y + 2}" width="${f1(Math.max(2, w))}" height="${rh - 7}" rx="4" fill="#5aa9e6"/>
<text x="${f1(X0 + w + 6)}" y="${y + 12}" class="ov2-val ov2-val-l">${fmt(v / 1000)} GWh</text></g>`; }).join('')}</svg>`;
    let curve = '';
    if (H.length > 3) {
      const v = H.map(h => h[1] / 1000), lo = Math.floor(Math.min(...v) / 50) * 50, hi = Math.ceil(Math.max(...v) / 50) * 50, step = (W - 44) / (H.length - 1), X = i => 34 + i * step, Y = x => 70 - (x - lo) / ((hi - lo) || 1) * 60;
      curve = `<svg viewBox="0 0 ${W} 92" role="img" aria-label="US hourly demand on ${esc(u.date)}, ${fmt(Math.min(...v))} to ${fmt(Math.max(...v))} gigawatts" class="ov2-chart">
<path d="M${v.map((x, i) => f1(X(i)) + ' ' + f1(Y(x))).join(' L')} L${f1(X(v.length - 1))} 70 L34 70 Z" fill="#5aa9e6" fill-opacity=".15"/><path class="ov2-draw" d="M${v.map((x, i) => f1(X(i)) + ' ' + f1(Y(x))).join(' L')}" fill="none" stroke="#9fd4ff" stroke-width="2"/>
<text x="0" y="${f1(Y(hi) + 4)}" class="ov2-ax">${fmt(hi)}</text><text x="0" y="${f1(Y(lo) + 4)}" class="ov2-ax">${fmt(lo)}</text><text x="${W - 10}" y="10" class="ov2-ax" text-anchor="end">total, GW by hour (UTC)</text>
<text x="34" y="88" class="ov2-ax">${esc(H[0][0].slice(11, 16))}</text><text x="${W - 10}" y="88" class="ov2-ax" text-anchor="end">${esc(H[H.length - 1][0].slice(11, 16))}</text>
${H.map((h, i) => `<rect x="${f1(X(i) - step / 2)}" y="8" width="${f1(step)}" height="62" fill="transparent"${tip(`<div class="ov2-tt">Hour ending ${esc(h[0].slice(11, 16))} UTC</div>${tipRows([['US demand', fmt(h[1] / 1000) + ' GW']])}`)}/>`).join('')}</svg>`;
    }
    return `<div class="ov2-hydro-head"><div><div class="ov2-v">${fmt(tot / 1e6, 2)}<span>TWh on ${esc(u.date)}</span></div><div class="ov2-s">${u.authorities.filter(a => a.demandMWh > 0).length} balancing authorities${u.dataStatus === 'preliminary_reported_values' ? ' · preliminary' : ''}</div></div></div>${curve}${bars}`;
  }
  function sources() {
    return ['Prices: Energy-Charts / Bundesnetzagentur SMARD (CC BY 4.0) and Nord Pool day-ahead via Hva koster strømmen',
      'Generation: Energy-Charts.info (Fraunhofer ISE), CC BY 4.0', ...(D.eg && D.eg.backup && Object.keys(D.eg.backup.countries || {}).length ? ['Generation, countries Energy-Charts is behind on: ENTSO-E Transparency Platform'] : []), (D.gas && D.gas.attribution) || 'ENTSOG TP https://transparency.entsog.eu/',
      'Wind and solar: Ember (CC BY 4.0), adapted by Nordl', 'Oil prices and US grid: U.S. Energy Information Administration (public domain)',
      (D.oil && D.oil.portwatch && D.oil.portwatch.attribution) || 'IMF PortWatch', (D.oil && D.oil.jodi && D.oil.jodi.attribution) || 'JODI Oil World Database'].join(' · ');
  }
})();
