/* The Weather and demand page, answer first: the temperature now and in the next two days at one place, colder or milder than the last
 * two, then what belongs to it (power use, who uses it, how much the forecast changed). Tables, radar and calculator stand folded below.
 * Data: the snapshot (event "energy:snapshot"), data/europe-grid-v1.json (use now) and data/weather-demand-v1.json (made by
 * scripts/weather_demand.py from the archives). We have no normal temperature, so nothing is called cold or mild for the season.
 * Missing data is said in words, never shown as zero. The functions at the top draw nothing, so node can test them. */
(function (g) {
  'use strict';
  const AREA = { NO1: 'Oslo', NO2: 'Kristiansand', NO3: 'Trondheim', NO4: 'Troms\u00f8', NO5: 'Bergen', SE1: 'Lule\u00e5', SE2: 'Sundsvall', SE3: 'Stockholm', SE4: 'Malm\u00f6' };
  const GROUP = { 0: 'All use', 4: 'Homes and cottages', 4.1: 'Homes', 4.2: 'Cottages', 2.2: 'Power-intensive industry', 3: 'Services', 2.3: 'Other industry', 2.1: 'Mining, oil and gas', 2.4: 'Energy, water and building', 1: 'Farming, forestry and fishing' };
  const ORDER = ['0', '4', '4.1', '4.2', '2.2', '3', '2.3', '2.1', '2.4', '1'], MONTH = 'January February March April May June July August September October November December'.split(' ');
  const num = v => typeof v === 'number' && isFinite(v), HOUR = 36e5, f1 = v => (Math.round(v * 10) / 10 || 0).toFixed(1).replace(/^-/, '\u2212');
  const month = p => `${MONTH[+p.slice(5) - 1]} ${p.slice(0, 4)}`;

  // The next two days against the last two at the same place: the middle between lowest and highest, and a whole degree to say anything.
  // recent: [[hour, temp]], the newest values. Too few hours, or a series that ends long before the forecast begins: no verdict.
  function shift(w, recent) {
    if (!w || !num(w.tempMin) || !num(w.tempMax) || w.hours !== 48) return null;
    const start = Date.parse(w.forecastStart), v = (recent || []).map(([h, t]) => [Date.parse(h.replace(/Z$/, ':00:00Z')), t]).filter(([h, t]) => num(t) && h < start && h >= start - 48 * HOUR);
    if (v.length < 40 || start - Math.max(...v.map(x => x[0])) > 4 * HOUR) return null;
    const lo = Math.min(...v.map(x => x[1])), hi = Math.max(...v.map(x => x[1])), by = (w.tempMin + w.tempMax) / 2 - (lo + hi) / 2;
    return { lo, hi, by, kind: Math.abs(by) < 1 ? 'same' : by < 0 ? 'colder' : 'milder' };
  }
  // The newest month of a group against the same month a year before, or null when either is missing
  function year(use, area, group) {
    const v = use && use.areas && use.areas[area] && use.areas[area][group]; if (!v) return null;
    let i = v.length - 1; while (i >= 0 && !num(v[i])) i--; if (i < 0) return null;
    const j = use.months.indexOf(`${+use.months[i].slice(0, 4) - 1}${use.months[i].slice(4)}`), was = j < 0 ? null : v[j]; if (!num(was) || !was) return null;
    return { month: use.months[i], now: v[i], was, pct: (v[i] / was - 1) * 100 };
  }
  function finding(y, who) {   // the plain sentence
    const p = Math.round(Math.abs(y.pct)), m = MONTH[+y.month.slice(5) - 1];
    return p < 1 ? `${who} used about as much power in ${m} as a year before` : `${who} used ${p} % ${y.pct > 0 ? 'more' : 'less'} power in ${m} than a year before`;
  }
  // The country's use in its newest whole hour against the mean of the 24 hours up to it
  function load(rows, now) {
    const v = (rows || []).filter(r => num(r.load)).map(r => ({ t: Date.parse(r.h + ':00:00Z'), mw: r.load })), last = v[v.length - 1]; if (!last || now - last.t > 24 * HOUR) return null;
    const day = v.filter(r => r.t > last.t - 24 * HOUR); return day.length < 12 ? null : { t: last.t, mw: last.mw, avg: day.reduce((a, r) => a + r.mw, 0) / day.length, n: day.length };
  }
  const api = { AREA, shift, year, finding, load };
  g.NordlWeatherRules = api;   // weather.html has its own page and uses only what is above
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), box = $('weather'), sel = $('waArea'); if (!box || !sel || !$('waAnswer')) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SUM = 'data/weather-demand-v1.json', EG = 'data/europe-grid-v1.json', KEY = 'energy-weather-area', S = { d: null, gone: false, sum: undefined, eg: undefined, area: 'NO1' };
  try { const k = localStorage.getItem(KEY); if (AREA[k]) S.area = k; } catch { /* private window: not remembered */ }
  const opts = c => Object.keys(AREA).filter(k => k.startsWith(c)).map(k => `<option value="${k}">${k} \u00b7 ${esc(AREA[k])}</option>`).join('');
  sel.innerHTML = `<optgroup label="Norway">${opts('NO')}</optgroup><optgroup label="Sweden">${opts('SE')}</optgroup>`; sel.value = S.area;
  const TZ = { timeZone: 'Europe/Oslo' }, clock = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...TZ }), day = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const gw = v => (v / 1000).toFixed(1) + ' GW', twh = v => (v >= 1000 ? (v / 1000).toFixed(2) + ' TWh' : Math.round(v) + ' GWh'), no = () => (S.area.startsWith('NO') ? S.area : 'NO');

  function get(k, path) { if (S[k] !== undefined) return; S[k] = false; const put = doc => { S[k] = doc; draw(); }; NordlData.load(path, put).then(put); }
  function answer() {
    const where = `<h2 id="waTitle">Weather now: ${esc(AREA[S.area])}, ${S.area}</h2>`, w = S.d && S.d.weather && S.d.weather[S.area];
    if (!S.d) return where + (S.gone ? '<p class="pa-miss"><b>The weather could not be loaded.</b> The figures exist, but did not reach this page.</p><button type="button" class="pa-again" data-wa-again>Try again</button>' : '<p class="sub">Loading the weather\u2026</p>');
    if (!w || !num(w.tempNow)) return where + '<p class="pa-miss"><b>We have no weather for this place now.</b></p>';
    const start = Date.parse(w.forecastStart), old = Math.floor((Date.now() - start) / HOUR), s = w.stale ? null : shift(w, S.sum && S.sum.recent && S.sum.recent[S.area]);
    const next = num(w.tempMin) && num(w.tempMax) ? `${f1(w.tempMin)} to ${f1(w.tempMax)} \u00b0C` : null;
    return `${where}<p class="pa-when">${clock(start)}, ${new Date(start).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...TZ })}${old >= 3 ? ` \u00b7 <b>${old} h old</b>` : ''}</p>
<p class="pa-big"><b>${f1(w.tempNow)}</b> <span>\u00b0C</span></p><p class="pa-kwh">${next ? `Next two days: <b>${next}</b>` : ''}${num(w.windNow) ? `${next ? ' \u00b7 ' : ''}wind <b>${f1(w.windNow)}</b> m/s${num(w.windMean) ? `, ${f1(w.windMean)} on average` : ''}` : ''}</p>
${s ? `<p class="pa-level wa-${s.kind}"><b>${{ colder: 'Colder than the last two days.', milder: 'Milder than the last two days.', same: 'About as the last two days.' }[s.kind]}</b> They went from ${f1(s.lo)} to ${f1(s.hi)} \u00b0C.</p>` : ''}
<p class="pa-small">A forecast from MET Norway, not a measurement, for one place and not the whole area. We have no normal temperature, so we do not say if this is cold for the season.</p>`;
  }
  function why() {
    const L = [], c = S.area.slice(0, 2), name = c === 'NO' ? 'Norway' : 'Sweden', sum = S.sum, U = load(S.eg && g.OvInsights ? OvInsights.hourRows(S.eg)[c] : null, Date.now());
    if (U) { const p = Math.round((U.mw / U.avg - 1) * 100); L.push([`Power use in ${name}`, `<b>${gw(U.mw)}</b> from ${clock(U.t)} to ${clock(U.t + HOUR)}, ${p ? `${Math.abs(p)} % ${p > 0 ? 'over' : 'under'}` : 'the same as'} the average of the last day (${gw(U.avg)}).`, 'Use follows the clock as well as the weather. Whole country.']); }
    else if (S.eg === null) L.push([`Power use in ${name}`, 'The figures could not be loaded.', '']);
    if (sum && sum.use) { const a = c === 'NO' && year(sum.use, S.area, '4') ? S.area : 'NO', y = year(sum.use, a, '4'), total = year(sum.use, a, '0');
      if (y) L.push([`Who uses the power in ${a === 'NO' ? 'Norway' : a}`, `${c === 'SE' ? 'We have no such figures for Sweden. These are Norway\u2019s: ' : ''}<b>${finding(y, 'Homes and cottages')}</b>, not corrected for temperature.${total ? ` All use: ${twh(total.now)}, against ${twh(total.was)}.` : ''}`, `${month(y.month)}: ${twh(y.now)}, against ${twh(y.was)}. The newest months may be revised. Source: Statistics Norway. All groups are in the table below.`]); }
    if (sum && sum.change && sum.change[S.area] && sum.change[S.area].cases >= 20) { const h = sum.change[S.area];
      L.push(['How much did the forecast change?', `The lowest and highest temperature given in the morning for the next two days ended within 2 degrees of the newest value in <b>${Math.round(h.near_pct)} %</b> of ${h.cases} cases. On average it moved ${f1(h.average)} degrees, at most ${f1(h.largest)}.`,
        `${esc(h.place)}, since ${day(Date.parse(h.days[0][0]))}. The newest value comes from the same forecast service and is not a measurement, so this does not tell how good the forecast was.`]); }
    if (S.sum === null) L.push(['Who uses the power, and how the forecast changed', 'These figures could not be loaded.', '']);
    return L.length ? `<h3>What belongs to it</h3><dl>${L.map(([k, t, n]) => `<div><dt>${k}</dt><dd>${t}${n ? `<small>${n}</small>` : ''}</dd></div>`).join('')}</dl>` : '';
  }
  const COL = ['var(--accent)', '#f2a541', '#7aa7ff', '#d784e0'];
  // Lines over equal steps. series: [[name, values]]; a missing value leaves a gap
  function lines(series, left, right, unit, label) {
    const top = Math.max(...series.flatMap(s => s[1].filter(num))) * 1.05, n = series[0][1].length, X = i => 46 + i * 544 / Math.max(1, n - 1), Y = v => 160 - v * 145 / top;
    const path = v => { let d = '', on = false; v.forEach((x, i) => { if (!num(x)) { on = false; return; } d += (on ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(x).toFixed(1); on = true; }); return d; };
    return `<svg viewBox="0 0 600 184" role="img" aria-label="${esc(label)}">${[0, .5, 1].map(q => `<line x1="46" x2="590" y1="${Y(top * q / 1.05).toFixed(1)}" y2="${Y(top * q / 1.05).toFixed(1)}" class="wa-grid"/><text x="40" y="${(Y(top * q / 1.05) + 4).toFixed(1)}" text-anchor="end">${(top * q / 1.05).toFixed(top < 20 ? 1 : 0)}</text>`).join('')}${series.map((s, i) => `<path d="${path(s[1])}" style="stroke:${COL[i % 4]}"/>`).join('')}<text x="46" y="180">${esc(left)}</text><text x="590" y="180" text-anchor="end">${esc(right)}</text></svg>
<p class="wa-key">${series.map((s, i) => `<span><i style="background:${COL[i % 4]}"></i>${esc(s[0])}</span>`).join('')}<span>${esc(unit)}</span></p>`;
  }
  const table = (caption, head, rows) => `<div class="wa-scroll" tabindex="0" role="region" aria-label="${esc(caption)}"><table><caption>${esc(caption)}</caption><thead><tr>${head.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr><th scope="row">${esc(r[0])}</th>${r.slice(1).map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const n1 = v => (num(v) ? f1(v) : '\u2013');
  const FOLD = {
    waUse(sum) {
      const u = sum.use, a = no(), A = u.areas[a]; if (!A) return ''; const groups = ORDER.filter(k => A[k]), where = a === 'NO' ? 'Norway' : a, twhs = k => A[k].map(v => (num(v) ? v / 1000 : null));
      return `<p class="sub">${S.area.startsWith('SE') ? 'We have no such figures for Sweden. These are Norway\u2019s. ' : ''}Not corrected for temperature. The newest months may be revised. \u2013 means not published.</p>` + lines(['4', '2.2', '3'].filter(k => A[k]).map(k => [GROUP[k], twhs(k)]), month(u.months[0]), month(u.months[u.months.length - 1]), 'TWh a month', `Power use by group in ${where}, by month`) +
        table(`${where}: newest month against the year before`, ['Group', 'Month', 'GWh', 'Year before', 'Change'], groups.map(k => { const y = year(u, a, k); return y ? [GROUP[k], month(y.month), n1(y.now), n1(y.was), `${y.pct > 0 ? '+' : ''}${f1(y.pct)} %`] : [GROUP[k], '\u2013', '\u2013', '\u2013', '\u2013']; })) +
        table(`${where}: every month since 2020, GWh`, ['Month', ...groups.map(k => GROUP[k])], u.months.map((m, i) => [month(m), ...groups.map(k => n1(A[k][i]))]).reverse()) + `<p class="sub">Source: ${esc(u.attribution)}, table 14092. <a href="${esc(u.license)}">CC BY 4.0</a>.</p>`;
    },
    waChange(sum) {
      const C = sum.change, h = C[S.area];
      return `<p class="sub">Each morning\u2019s forecast for the next 48 hours, against MET Norway\u2019s newest value for the same hours. The newest value comes from the same forecast service. It is not a measurement, so this shows how much a forecast moved, not how good it was.</p>` +
        table('All places', ['Place', 'Cases', 'Within 2 degrees', 'Average change', 'Largest'], Object.keys(AREA).filter(z => C[z] && C[z].cases).map(z => [`${AREA[z]}, ${z}`, C[z].cases, `${f1(C[z].near_pct)} %`, f1(C[z].average), f1(C[z].largest)])) +
        (h && h.days.length ? table(`${AREA[S.area]}, day by day, \u00b0C`, ['Given', 'Lowest given', 'Lowest, newest', 'Highest given', 'Highest, newest'], h.days.map(d => [d[0], ...d.slice(1).map(n1)]).reverse()) : '') + '<p class="sub">Source: MET Norway, CC BY 4.0.</p>';
    },
    waFinland(sum) {
      const F = sum.finland; if (!F || !F.days.length) return '<p>We have no figures for Finland now.</p>'; const names = ['Use', 'All production', 'Hydro', 'Wind'], D = F.days;
      return `<p class="sub">Daily averages in the days we have. A few weeks only, so nothing here is called high or low.</p>` + lines(names.map((n, i) => [n, D.map(d => (num(d[i + 1]) ? d[i + 1] / 1000 : null))]), day(Date.parse(D[0][0])), day(Date.parse(D[D.length - 1][0])), 'GW, average of the day', 'Power in Finland by day') +
        table('Finland, average of the day, MW', ['Day (UTC)', ...names], D.map(d => [d[0], ...d.slice(1).map(v => (num(v) ? String(v) : '\u2013'))]).reverse()) + `<p class="sub">Source: ${esc(F.attribution)}, <a href="${esc(F.license)}">CC BY 4.0</a>. <a href="#countries">Finland now</a></p>`;
    }
  };
  function put(e, html) {   // changed parts only, and the keyboard keeps its place
    if (e.dataset.was === html) return; const a = document.activeElement, i = e.contains(a) ? [...e.querySelectorAll('a,button')].indexOf(a) : -1;
    e.innerHTML = html; e.dataset.was = html; if (i >= 0) { const b = e.querySelectorAll('a,button')[i]; if (b) b.focus({ preventScroll: true }); }
  }
  function folds() { for (const id in FOLD) { const d = $(id); if (d.open) put(d.querySelector('div'), S.sum ? FOLD[id](S.sum) : S.sum === null ? '<p>These figures could not be loaded.</p>' : '<p>Loading\u2026</p>'); } }
  function draw() { if (box.hidden) return; get('sum', SUM); get('eg', EG); put($('waAnswer'), answer()); put($('waWhy'), why()); folds(); }
  // #demand is the calculator on this page: open it (portal.js goes there and holds the place while the parts above arrive)
  function arrive() { if (location.hash === '#demand') $('demandFold').open = true; }

  sel.addEventListener('change', () => { S.area = sel.value; try { localStorage.setItem(KEY, S.area); } catch { /* private window */ } draw(); });
  for (const id in FOLD) $(id).addEventListener('toggle', folds);
  document.addEventListener('click', e => { const t = e.target.closest ? e.target : null; if (!t) return; if (t.closest('[data-wa-again]') && g.refreshPublished) g.refreshPublished();
    const f = t.closest('[data-wa-open]'); if (f) { $(f.dataset.waOpen).open = true; setTimeout(() => $(f.dataset.waOpen).scrollIntoView({ behavior: 'instant' }), 60); }
    if (t.closest('[data-wa-atlas]')) setTimeout(() => document.querySelector('#energyMap [data-layer="weather"]')?.click(), 60); });
  addEventListener('energy:snapshot', e => { S.d = e.detail; S.gone = false; draw(); });
  addEventListener('energy:unavailable', () => { if (!S.d) { S.gone = true; draw(); } });
  addEventListener('nordl:load', () => draw());
  addEventListener('hashchange', () => requestAnimationFrame(() => { draw(); arrive(); }));
  if (typeof DATA !== 'undefined' && DATA) S.d = DATA;
  requestAnimationFrame(() => { draw(); arrive(); });
})(typeof window === 'undefined' ? globalThis : window);
