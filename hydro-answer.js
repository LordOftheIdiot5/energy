/* The Hydro page, answer first: how full the reservoirs are, against NVE's normal and against the same week in every earlier year,
 * then what belongs to it (snow, rain, use). The charts, scenarios and tables stand folded below.
 * Data: data/hydro-v1.json (NVE, five price areas), data/hydro-normal-v1.json (NVE's normal, and NVE's figures for the whole country),
 * data/archive/snow-water (NVE, five points), data/europe-grid-v1.json (generation and use) and the snapshot (weather forecast).
 * The verdict is made by place(): never written by hand. Missing data is said in words. The functions at the top draw nothing. */
(function (g) {
  'use strict';
  const AREA = { NO: ['Norway', 'the whole country'], NO1: ['NO1', 'Oslo & the south-east'], NO2: ['NO2', 'Kristiansand & the south'], NO3: ['NO3', 'Trondheim & the middle'],
    NO4: ['NO4', 'Troms\u00f8 & the north'], NO5: ['NO5', 'Bergen & the west'] };
  const num = v => typeof v === 'number' && isFinite(v), f1 = v => (Math.round(v * 10) / 10 || 0).toFixed(1).replace(/^-/, '\u2212'), DAY = 864e5;
  const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const and = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : null; };
  const monday = (y, w) => { const d = new Date(Date.UTC(y, 0, 4)); return d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY + (w - 1) * 7 * DAY; };
  const sunday = (y, w) => monday(y, w) + 6 * DAY;

  // This year's figure among the same week of every year. rows: [{ year, v }]. The three lowest and the three
  // highest are "unusually" low or high, the rest is "within the usual range"; "normal" is only NVE's middle value.
  // ref: the years to name (for the lowest: the lowest before it). In the outer quarters the place itself is said too.
  function place(rows, year) {
    const me = rows.find(r => r.year === year), old = rows.filter(r => r.year < year); if (!me || old.length < 10) return null;
    const lower = old.filter(r => r.v < me.v), higher = old.filter(r => r.v > me.v), n = old.length + 1, quarter = Math.floor(n / 4);
    const same = v => old.filter(r => f1(r.v) === f1(v)).map(r => r.year).sort((a, b) => a - b), pick = (list, best) => { const v = best(...list.map(r => r.v)); return { v, years: same(v) }; };
    const newest = list => { const r = list.slice().sort((a, b) => b.year - a.year)[0]; return { v: r.v, years: [r.year] }; };
    const kind = !lower.length && higher.length ? 'lowest' : !higher.length && lower.length ? 'highest' : lower.length < 3 && lower.length < higher.length ? 'low' : higher.length < 3 && higher.length < lower.length ? 'high' : 'range';
    const side = kind !== 'range' ? kind : lower.length < quarter && lower.length < higher.length ? 'low' : higher.length < quarter && higher.length < lower.length ? 'high' : 'middle';
    return { kind, side, n, lower: lower.length, higher: higher.length, from: Math.min(...rows.map(r => r.year)),
      ref: kind === 'lowest' ? pick(old, Math.min) : kind === 'highest' ? pick(old, Math.max) : side === 'low' ? newest(lower) : side === 'high' ? newest(higher) : null };
  }
  function placeText(p, week) {
    if (!p) return ['', 'Too few earlier years to compare with.'];
    const y = p.n + ' years', r = p.ref && `${f1(p.ref.v)} % in ${and(p.ref.years)}`;
    const low = `The ${nth(p.lower + 1)} lowest of ${y} for week ${week}. Last lower: ${r}.`, high = `The ${nth(p.higher + 1)} highest of ${y} for week ${week}. Last higher: ${r}.`;
    return { lowest: [`Lowest of ${y}`, `Never this low in week ${week} since ${p.from}. The lowest before was ${r}.`],
      highest: [`Highest of ${y}`, `Never this high in week ${week} since ${p.from}. The highest before was ${r}.`],
      low: ['Unusually low', low],
      high: ['Unusually high', high],
      range: ['Within the usual range', p.side === 'low' ? low : p.side === 'high' ? high : `${p.lower} of ${p.n - 1} earlier years were lower in week ${week}, ${p.higher} were higher.`] }[p.kind];
  }
  // One area: the newest week, NVE's normal for that week, its place among the years, and how the week's change compares
  function area(code, hist, norm) {
    const all = (code === 'NO' ? (norm && norm.norway) || [] : ((hist && hist.rows) || []).filter(r => r.zone === code)).filter(r => num(r.fill_pct));
    if (!all.length) return null;
    const last = all.reduce((a, b) => (monday(b.year, b.week) > monday(a.year, a.week) ? b : a)), at = {}; all.forEach(r => { at[monday(r.year, r.week)] = r.fill_pct; });
    const N = ((norm && norm.rows) || []).find(r => r.zone === code && r.week === last.week), change = (y, w) => { const t = monday(y, w); return num(at[t]) && num(at[t - 7 * DAY]) ? at[t] - at[t - 7 * DAY] : null; };
    const span = norm && norm.median_years, past = []; for (let y = last.year - 20; y < last.year; y++) { const c = change(y, last.week); if (num(c)) past.push(c); }
    return { code, year: last.year, week: last.week, fill: last.fill_pct, twh: num(last.stored_twh) ? last.stored_twh : null, normal: N ? N.median_pct : null, min: N ? N.min_pct : null, max: N ? N.max_pct : null, span: span || null,
      place: place(all.filter(r => r.week === last.week).map(r => ({ year: r.year, v: r.fill_pct })), last.year), change: change(last.year, last.week), usual: past.length >= 15 ? median(past) : null, usualYears: past.length };
  }
  // The snow archive: each point's first and newest day. Depth of water in the snow, in millimetres.
  function snow(docs) {
    const by = {}; (docs || []).forEach(d => ((d && d.rows) || []).forEach(r => { if (num(r.value_mm) && r.value_mm >= 0 && /^\d{4}-\d\d-\d\d$/.test(r.date)) (by[r.id] = by[r.id] || {})[r.date] = r.value_mm; }));
    return Object.keys(by).map(id => { const days = Object.keys(by[id]).sort(); return { id, days: days.map(d => [d, by[id][d]]), first: days[0], last: days[days.length - 1], now: by[id][days[days.length - 1]], then: by[id][days[0]] }; }).sort((a, b) => b.now - a.now);
  }
  // Norway's last 24 whole hours: hydro power made, all power made, power used (MW, averages over the same hours)
  function use(rows, now) {
    const whole = (rows || []).filter(r => !r.gap.length && num(r.load) && num(r.mix.hydro)).map(r => ({ t: Date.parse(r.h + ':00:00Z'), hydro: r.mix.hydro, made: Object.values(r.mix).reduce((a, v) => a + Math.max(0, v), 0), used: r.load }));
    const last = whole[whole.length - 1]; if (!last || now - last.t > 24 * 36e5) return null;
    const w = whole.filter(r => r.t > last.t - 24 * 36e5), avg = k => w.reduce((a, r) => a + r[k], 0) / w.length; return w.length < 12 ? null : { n: w.length, end: last.t + 36e5, hydro: avg('hydro'), made: avg('made'), used: avg('used') };
  }
  const api = { AREA, place, placeText, area, snow, use, monday, median };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), box = $('hydroNow'); if (!box) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const HIST = 'data/hydro-v1.json', NORM = 'data/hydro-normal-v1.json', EG = 'data/europe-grid-v1.json', sel = $('haArea'), KEY = 'energy-hydro-area', NVE = 'https://www.nve.no/energi/analyser-og-statistikk/magasinstatistikk/';
  const S = { d: null, hist: undefined, norm: undefined, eg: undefined, snow: undefined, area: 'NO' };
  try { const k = localStorage.getItem(KEY); if (AREA[k]) S.area = k; } catch { /* private window: not remembered */ }
  sel.innerHTML = Object.keys(AREA).map(k => `<option value="${k}">${k === 'NO' ? 'All of Norway' : esc(AREA[k].join(' \u00b7 '))}</option>`).join(''); sel.value = S.area;
  const day = (t, o) => new Date(t).toLocaleDateString('en-GB', Object.assign({ day: 'numeric', month: 'long', timeZone: 'UTC' }, o));
  const gw = v => (v / 1000).toFixed(1) + ' GW', open = () => !box.hidden;

  function load() {
    const get = (k, path) => { if (S[k] !== undefined) return; S[k] = false; const put = doc => { S[k] = doc; draw(); }; NordlData.load(path, put).then(put); };
    get('hist', HIST); get('norm', NORM); get('eg', EG);
    if (S.snow === undefined) { S.snow = false;
      const m = new Date().toISOString().slice(0, 7), n = +m.slice(0, 4) * 12 + +m.slice(5) - 1, name = i => `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`;
      NordlData.load('data/archive/index-v1.json').then(ix => {
        const months = ((ix && ix.partitions) || []).filter(p => p.kind === 'snow-water').map(p => p.path).sort().filter(p => p >= `archive/snow-water/${name(n - 7)}.json`), part = [];
        if (!months.length) { S.snow = null; draw(); return; }
        // shown when every month has answered: a missing month must not look like the start of the series
        const show = () => { S.snow = part.filter(Boolean); S.snowGone = months.length - S.snow.length; draw(); };
        Promise.all(months.map((p, i) => NordlData.load('data/' + p, doc => { part[i] = doc; show(); }).then(doc => { part[i] = part[i] || doc; }))).then(show);
      });
    }
  }
  function gauge(A) {   // the span of all years, NVE's normal and now, on one line
    if (A.normal == null) return ''; const lo = Math.min(A.min, A.fill), hi = Math.max(A.max, A.fill);
    return `<svg class="ha-gauge" viewBox="0 0 300 58" role="img" aria-label="Now ${f1(A.fill)} per cent. Normal ${f1(A.normal)}. In this week NVE\u2019s lowest is ${f1(A.min)} and highest ${f1(A.max)}."><rect x="0" y="24" width="300" height="10" rx="5" class="ha-all"/>
<rect x="${(lo * 3).toFixed(1)}" y="24" width="${((hi - lo) * 3).toFixed(1)}" height="10" class="ha-span"/><line x1="${(A.normal * 3).toFixed(1)}" x2="${(A.normal * 3).toFixed(1)}" y1="18" y2="40" class="ha-norm"/><circle cx="${(A.fill * 3).toFixed(1)}" cy="29" r="8" class="ha-dot"/>
<text x="${Math.min(262, Math.max(38, A.fill * 3)).toFixed(1)}" y="13" text-anchor="middle" class="ha-now">now ${f1(A.fill)}</text><text x="${Math.min(255, Math.max(45, A.normal * 3)).toFixed(1)}" y="54" text-anchor="middle">normal ${f1(A.normal)}</text><text x="0" y="54">0 %</text><text x="300" y="54" text-anchor="end">100 %</text></svg>`;
  }
  function answer(A) {
    const name = S.area === 'NO' ? 'Norway' : AREA[S.area].join(', '), where = `<h2 id="haTitle">Water in the reservoirs: ${esc(name)}</h2>`, need = S.area === 'NO' ? [S.norm, NORM] : [S.hist, HIST];
    if (!A) return where + (need[0] === null || NordlData.lost(need[1]) ? '<p class="pa-miss"><b>The reservoir figures could not be loaded.</b> They exist, but did not reach this page.</p><button type="button" class="pa-again" data-load-again>Try again</button>' : '<p class="sub">Loading the reservoir figures\u2026</p>');
    const [title, text] = placeText(A.place, A.week), k = A.place ? A.place.kind : 'range', dev = A.normal == null ? null : A.fill - A.normal, old = Math.floor((Date.now() - sunday(A.year, A.week)) / DAY);
    const others = S.area !== 'NO' || !S.hist ? [] : Object.keys(AREA).slice(1).map(c => area(c, S.hist, S.norm)).filter(x => x && x.place && x.year === A.year && x.week === A.week && /est$/.test(x.place.kind));
    const move = A.change == null ? '' : `${Math.abs(A.change) < .05 ? 'Unchanged' : (A.change < 0 ? 'Down ' : 'Up ') + f1(Math.abs(A.change)) + ' points'} in a week${A.usual == null ? '' : `; the middle change in week ${A.week} over the last ${A.usualYears} years is ${A.usual < 0 ? 'down' : 'up'} ${f1(Math.abs(A.usual))}`}.`;
    return `${where}<p class="pa-when">Week ${A.week}, to ${day(sunday(A.year, A.week), { weekday: 'long' })}${old > 16 ? ` \u00b7 <b>${old} days old</b>` : ''}</p>
<p class="pa-big"><b>${f1(A.fill)}</b> <span>% full</span></p><p class="pa-kwh">${dev == null ? 'NVE\u2019s normal is not loaded.' : `<b>${f1(Math.abs(dev))} points ${dev < 0 ? 'below' : 'above'}</b> the normal ${f1(A.normal)} %`}${A.twh == null ? '' : ` \u00b7 ${f1(A.twh)} TWh stored`}</p>
<p class="pa-level ha-${k}"><b>${title}.</b> ${text}</p>${others.map(x => `<p class="pa-level ha-${x.place.kind}"><b>${x.code}: ${placeText(x.place, x.week)[0].toLowerCase()}.</b> ${f1(x.fill)} % full; before that ${f1(x.place.ref.v)} % in ${and(x.place.ref.years)}.</p>`).join('')}
${gauge(A)}<p class="pa-small">${move} Normal is <a href="${NVE}" rel="noopener noreferrer">NVE</a>\u2019s own: the median for the week${A.span ? `, ${A.span[0]}\u2013${A.span[1]}` : ''}. The wide bar is NVE\u2019s lowest and highest for the week.</p>`;
  }
  function why() {
    const L = [], W = S.d && S.d.weather, zones = S.area === 'NO' ? Object.keys(AREA).slice(1) : [S.area], now = Date.now();
    const P = snow(S.snow || []);
    if (P.length) { const late = P.map(p => p.last).sort().pop();
      L.push(['Water lying as snow', `${P.map(p => `${esc(p.id === 'Sjusjoen' ? 'Sjusj\u00f8en' : p.id)} <b>${p.now < 10 ? f1(p.now) : Math.round(p.now)} mm</b> (${p.then < 10 ? f1(p.then) : Math.round(p.then)})`).join(', ')}.`,
        `${day(Date.parse(late))}; in brackets ${day(Date.parse(P.map(p => p.first).sort()[0]))}${S.snowGone ? '. A month of the series could not be loaded' : ', when our series begins'}. Five points in Norway, not whole areas, and too short a series to call it much or little. Source: NVE, seNorge.${now - Date.parse(late) > 5 * DAY ? ' The newest day is late.' : ''}`]);
    } else if (S.snow === null || (S.snow && !S.snow.length)) L.push(['Water lying as snow', 'The snow figures could not be loaded.', '']);
    const rain = zones.map(z => [z, W && W[z]]).filter(x => x[1] && num(x[1].precipMm) && !x[1].stale);
    if (rain.length) { const hours = Math.min(...rain.map(x => x[1].precipCoverageHours || 0));
      L.push(['Rain and snow in the forecast', rain.map(([z, w]) => `${z} (${esc(w.place || 'one point')}) <b>${f1(w.precipMm)} mm</b>${num(w.coldPrecipMm) && w.coldPrecipMm >= .05 ? `, ${f1(w.coldPrecipMm)} of it below freezing` : ''}`).join('; ') + '.',
        `${hours >= 24 ? `The next ${Math.round(hours / 24)} days or so, ` : ''}at one place per area, not the whole catchment. Source: MET Norway.`]); }
    const U = use(S.eg && g.OvInsights ? OvInsights.hourRows(S.eg).NO : null, now);
    if (U) { const net = U.made - U.used; L.push(['Power made and used in Norway', `Hydro power made <b>${gw(U.hydro)}</b>. The country used <b>${gw(U.used)}</b> and made ${gw(Math.abs(net))} ${net < 0 ? 'less' : 'more'} than it used.`,
      `Averages over ${U.n} hours up to ${new Date(U.end).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Oslo' })}, whole country.`]); }
    else if (S.eg === null) L.push(['Power made and used in Norway', 'The generation figures could not be loaded.', '']);
    return L.length ? `<h3>What we can see behind it</h3><p class="pa-small">Figures that belong to the water level. They do not prove what moved it.</p><dl>${L.map(([k, t, n]) => `<div><dt>${k}</dt><dd>${t}${n ? `<small>${n}</small>` : ''}</dd></div>`).join('')}</dl>` : '';
  }
  function areas() {   // each area's place, next to its bar in the list "Area by area"
    for (const e of document.querySelectorAll('[data-ha-place]')) { const A = S.hist ? area(e.dataset.haPlace, S.hist, S.norm) : null, t = A && A.place ? placeText(A.place, A.week) : null; e.textContent = t ? `${t[0]}. ${t[1]}` : ''; }
  }
  function snowTable() {
    const t = $('haSnow'); if (!t || !$('haSnowFold').open) return; const P = snow(S.snow || []); if (!P.length) { t.textContent = 'The snow figures are not here.'; return; }
    const days = [...new Set(P.flatMap(p => p.days.map(d => d[0])))].sort(), v = P.map(p => Object.fromEntries(p.days)), top = Math.max(1, ...P.flatMap(p => p.days.map(d => d[1]))), X = i => 34 + i * 556 / Math.max(1, days.length - 1), Y = m => 150 - m * 130 / top, col = ['var(--accent)', '#f2a541', '#7aa7ff', '#d784e0', '#9aa7b4'];
    const line = m => { let d = '', on = false; days.forEach((k, i) => { if (!num(m[k])) { on = false; return; } d += (on ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(m[k]).toFixed(1); on = true; }); return d; }, name = p => esc(p.id === 'Sjusjoen' ? 'Sjusj\u00f8en' : p.id);
    t.innerHTML = `<svg viewBox="0 0 600 172" role="img" aria-label="Water in the snow at five points, millimetres, ${days[0]} to ${days[days.length - 1]}">${[0, top / 2, top].map(m => `<line x1="34" x2="590" y1="${Y(m)}" y2="${Y(m)}" class="ha-grid"/><text x="28" y="${Y(m) + 4}" text-anchor="end">${Math.round(m)}</text>`).join('')}${P.map((p, i) => `<path d="${line(v[i])}" style="stroke:${col[i % 5]}"/>`).join('')}<text x="34" y="168">${day(Date.parse(days[0]))}</text><text x="590" y="168" text-anchor="end">${day(Date.parse(days[days.length - 1]))}</text></svg>
<p class="ha-key">${P.map((p, i) => `<span><i style="background:${col[i % 5]}"></i>${name(p)}</span>`).join('')}</p><div class="ha-scroll" tabindex="0" role="region" aria-label="Snow figures by day"><table><caption>Water in the snow, millimetres. Source: NVE, seNorge (NLOD).</caption><thead><tr><th scope="col">Day</th>${P.map(p => `<th scope="col">${name(p)}</th>`).join('')}</tr></thead><tbody>${days.slice().reverse().map(d => `<tr><td>${d}</td>${v.map(m => `<td>${num(m[d]) ? f1(m[d]) : '\u2013'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function put(id, html) {   // changed parts only, and the keyboard keeps its place
    const e = $(id); if (e.dataset.was === html) return; const a = document.activeElement, i = e.contains(a) ? [...e.querySelectorAll('a,button')].indexOf(a) : -1;
    e.innerHTML = html; e.dataset.was = html; if (i >= 0) { const b = e.querySelectorAll('a,button')[i]; if (b) b.focus({ preventScroll: true }); }
  }
  function draw() { if (!open()) return; load(); put('haAnswer', answer(area(S.area, S.hist, S.norm))); put('haWhy', why()); areas(); snowTable(); }
  // The history is folded on this page and open on its own address
  function folds() { if (location.hash === '#history') $('historyFold').open = true; }

  sel.addEventListener('change', () => { S.area = sel.value; try { localStorage.setItem(KEY, S.area); } catch { /* private window */ } draw(); });
  $('haSnowFold').addEventListener('toggle', snowTable);
  addEventListener('energy:snapshot', e => { S.d = e.detail; draw(); });
  addEventListener('nordl:load', () => draw());
  addEventListener('hashchange', () => { folds(); requestAnimationFrame(draw); });
  if (typeof DATA !== 'undefined' && DATA) S.d = DATA;
  folds(); requestAnimationFrame(draw);
})(typeof window === 'undefined' ? globalThis : window);
