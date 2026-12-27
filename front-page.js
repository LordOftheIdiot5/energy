/* Nordl Energy front page, new look (27 Dec 2026): the full-width map with headline, figures and playback, and the order of what follows.
 * overview-v2.js reads the data, holds every rule (shares, ages, joined sources, missing countries) and draws the cards. It calls draw() here
 * for the top of the page, and step() for each hour of the playback. This file makes no totals or shares of its own.
 * Sentences come from front-text.js. Missing is grey, never zero; flows without a figure for the hour shown are not drawn, and that is said. */
(function (g) {
  'use strict';
  const X = g.OvInsights, W = g.NordlFrontText;
  if (!X || !W) return;   // overview-v2.js then draws the page as before
  const GREEN = ['#17324c', '#1d5a72', '#2b8d92', '#5fc2a5', '#c2f5d5'], OIL = ['#3f3560', '#654a9b', '#9067cf', '#bb92f2', '#e6d2ff'], GREY = '#2c3f54', PLAIN = '#24486b';
  const pct = v => Math.round(v) + ' %', kbd = v => Math.round(v).toLocaleString('en-GB') + ' kb/d';
  // b: lower end of each colour, c: colours, ink: steps that need dark text, a and z: the ends in words
  const LOOK = {
    ren: { t: 'Renewables', b: [0, 20, 40, 60, 80], c: GREEN, ink: [0, 0, 0, 1, 1], a: '0 %', z: '100 % renewable', s: pct, u: 'renewable' },
    price: { t: 'Price', b: [-1e9, 0, 40, 80, 130], c: ['#6fb0ff', '#fbe6cb', '#f7c08c', '#ee8c60', '#cc4a38'], ink: [1, 1, 1, 1, 0], a: 'Below €0', z: '€130 or more', s: W.eur, u: 'per MWh' },
    flows: { t: 'Flows' },
    demand: { t: 'Demand', b: [0, 5, 10, 20, 40], c: ['#1d3f66', '#2a63a0', '#4a8fd6', '#86bdf2', '#d3e9ff'], ink: [0, 0, 1, 1, 1], a: '0 GW', z: '40 GW or more', s: v => W.gw(v * 1000), u: 'used' },
    co2: { t: 'CO₂', b: [0, 50, 150, 300, 500], c: ['#3b3560', '#6a4a86', '#a5668f', '#db8f8c', '#ffd0a8'], ink: [0, 0, 0, 1, 1], a: '0 g', z: '500 g or more per kWh', s: v => Math.round(v) + ' g', u: 'CO₂ per kWh, our estimate' },
    ws: { t: 'Wind and sun', b: [0, 5, 15, 30, 50], c: GREEN, a: '0 %', z: '50 % or more', s: pct },
    wind: { t: 'Wind', b: [0, 5, 15, 30, 50], c: GREEN, a: '0 %', z: '50 % or more', s: pct },
    solar: { t: 'Sun', b: [0, 5, 15, 30, 50], c: GREEN, a: '0 %', z: '50 % or more', s: pct },
    crude: { t: 'Crude oil', b: [0, 100, 500, 1000, 5000], c: OIL, a: '0', z: '5,000 or more thousand barrels a day', s: kbd },
    refining: { t: 'Refining', b: [0, 100, 500, 1000, 5000], c: OIL, a: '0', z: '5,000 or more thousand barrels a day', s: kbd }
  };
  const EU = ['ren', 'price', 'flows', 'demand', 'co2'], WORLD = ['ws', 'wind', 'solar', 'crude', 'refining'], NAMED = ['NO', 'SE', 'FI', 'FR', 'ES', 'DE', 'PL', 'IT', 'GB', 'RO', 'PT', 'GR', 'IE'];
  const MIX = { wind: ['Wind', '--fp-wind'], nuclear: ['Nuclear power', '--fp-nuc'], hydro: ['Hydropower', '--fp-hyd'], solar: ['Solar power', '--fp-sun'], biomass: ['Biomass', '--fp-bio'], gas: ['Gas', '--fp-gas'], coal: ['Coal', '--fp-coal'], other: ['Other sources', '--fp-oth'] };
  const PLAY = '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M5 2l13 8-13 8z"/></svg>', PAUSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M4 2h4v16H4zM12 2h4v16h-4z"/></svg>';
  const NARROW = 1080, REPORT_MS = X.REPORT_HOURS * 3600e3;
  // the shapes in the file are pressed together for the old tilted map: here they get their true height back
  const TALL = { europe: 1 / .66, world: 1 / .78 }, BOX = { europe: ['-790 -130 1900 1050', '-6 -125 1006 1035'], world: ['-590 -70 1590 580', '20 0 960 480'] };
  const shapes = {}, r1 = v => Math.round(v * 10) / 10;
  const tall = (d, view) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => x + ' ' + r1(y * TALL[view]));
  const point = (p, view) => p && [p[0], p[1] * TALL[view]];
  const $ = (c, q) => c.root.querySelector(q), narrow = () => g.innerWidth <= NARROW;
  let last = null, hover = '';

  /* ---------- the page: built once, then filled again at every change ---------- */
  const PAGE = `<section class="fp-hero ov2-mapcard" aria-label="The power map"><div class="fp-stage">
<svg class="fp-map" role="img"></svg>
<div class="fp-say"><h1 class="fp-h1"></h1><p class="fp-lead"></p><p class="fp-fresh"></p><div class="fp-figs"></div><div class="fp-lost"></div>
<div class="fp-play"><button type="button" id="fp-go" data-play></button><input id="ov2-hour" type="range" min="0" step="1" aria-label="Hour shown on the map"><output for="ov2-hour"></output><p class="fp-mark" role="status"></p></div></div>
<div class="fp-tools"><div class="fp-seg fp-area" role="group" aria-label="Area">${[['europe', 'Europe'], ['world', 'World']].map(([v, n]) => `<button type="button" data-view="${v}">${n}</button>`).join('')}</div>
<div class="fp-seg fp-layers" role="group" aria-label="What the map shows"></div></div>
<div class="fp-key"></div>
<div class="fp-card"><select id="fp-land" aria-label="Choose a country"></select><div class="fp-cardin" aria-live="polite"></div></div>
</div></section>
<section class="fp-band"><div class="fp-in fp-why"><div><h2 class="fp-whyh"></h2><p class="fp-big"></p><p class="fp-src"></p></div><div class="fp-vs"></div></div></section>
<section class="fp-band fp-soft fp-brief" aria-labelledby="fp-today" hidden><div class="fp-in"></div></section>
<section class="fp-band fp-marks" hidden><div class="fp-in"><h2>Hours worth a look</h2><p class="fp-big">Choose one to see it on the map.</p><div class="fp-hours"></div></div></section>
<section class="fp-band fp-soft"><div class="fp-in fp-gasuse"></div></section>
<section class="fp-band"><div class="fp-in fp-cuts"><div><h2>Power cuts in the UK now</h2><div class="ov2-cuts" aria-live="polite"><p>Loading the power cuts…</p></div></div><div class="ov2-cutzoom"></div></div></section>
<section class="fp-band fp-soft"><div class="fp-in"><h2>Europe’s power and gas in detail</h2><div class="fp-cards"></div><p class="ov2-src fp-src"></p></div></section>
<div class="ov2-tip" role="status" hidden></div>`;

  function draw(c, facts) {
    const { root, st } = c; last = facts;
    if (st.view === 'europe' && !EU.includes(st.layer)) st.layer = 'ren';   // gas use has a place of its own further down
    if (!$(c, '.fp-hero')) { root.classList.add('fp'); root.innerHTML = PAGE; once(c); }
    if (st.view === 'europe' || st.ember) c.mapItems();   // the lists of highest and lowest are made from these
    base(c); words(c); step(c);
    if (st.view !== 'europe') return;   // the rest of the page is about Europe now and stays as it is
    why(c); brief(c); marks(c); gasUse(c);
    $(c, '.ov2-cutzoom').innerHTML = c.cutZoom(); if (st.cuts) $(c, '.ov2-cuts').innerHTML = c.cutLine();
    $(c, '.fp-cards').innerHTML = facts.cards(facts.T); $(c, '.ov2-src').innerHTML = c.sources();
  }
  function once(c) {
    const { root, st } = c, map = $(c, '.fp-map');
    const pick = k => { st.sel = k && k !== st.sel ? k : null; hover = ''; step(c); };
    map.addEventListener('click', e => pick(e.target.dataset && e.target.dataset.k));
    map.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') over(c, e.target.dataset && e.target.dataset.k || ''); });
    map.addEventListener('pointerleave', () => over(c, ''));
    $(c, '#fp-land').addEventListener('change', e => { st.sel = e.target.value || null; hover = ''; step(c); });
    root.addEventListener('click', e => { if (e.target.closest('.fp-hours [data-hour]')) $(c, '.fp-hero').scrollIntoView({ behavior: c.reduceMotion() ? 'auto' : 'smooth', block: 'start' }); });
    let was = narrow(); g.addEventListener('resize', () => { if (narrow() !== was) { was = narrow(); base(c); step(c); } });
  }
  function over(c, k) {
    if (k === hover || c.st.sel || c.st.timer) return; hover = k; card(c, k);
    c.root.querySelectorAll('.fp-fl g').forEach(e => e.classList.toggle('dim', !!k && c.st.view === 'europe' && e.dataset.a !== k && e.dataset.b !== k));
  }

  /* ---------- headline, short text, figures ---------- */
  function given(c) {
    const { st } = c, { T, S, Z, noEU, old, part, late, nz } = last, own = part || st.d.same;
    const now = part ? part.enough ? c.europeNow(part.codes) : null : T, H = S.filter(s => s.ren != null);
    return { n: T.n, of: T.of, late, ren: T.ren, groups: T.groups, old, lost: noEU, zones: Z, allZones: nz, line: now && now.ren != null && own.enough && H.length ? { n: own.n, whole: own.whole, hours: H, ren: now.ren, groups: now.groups } : null };
  }
  const spark = a => { const v = a.filter(x => x != null); if (v.length < 2) return '';
    const lo = Math.min(...v), hi = Math.max(...v); let d = '', on = false; a.forEach((x, i) => { if (x == null) { on = false; return; } d += (on ? 'L' : 'M') + r1(i / (a.length - 1) * 100) + ' ' + r1(27 - (x - lo) / (hi - lo || 1) * 24); on = true; });
    return `<svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`; };
  const figure = (n, unit, text, a) => `<div><div class="fp-num">${n}${unit ? `<small>${unit}</small>` : ''}</div><span>${text}</span>${a ? spark(a) : ''}</div>`;
  function words(c) {
    const { st, esc } = c, { T, S, Z, noEU, fr } = last, put = (q, t) => { const e = $(c, q); if (e.textContent !== t) e.textContent = t; };
    let title, lead, figs = '';
    $(c, '.fp-lost').innerHTML = c.lostFiles();
    if (st.view === 'europe') {
      const f = given(c), gone = 'could not be loaded'; title = W.headline(f); lead = W.lead(f);
      const avg = Z.length ? Z.reduce((a, z) => a + z.eur, 0) / Z.length : null, without = c.noUse();
      figs = figure(T.ren == null ? '–' : Math.round(T.ren), T.ren == null ? '' : '%', noEU ? gone : 'renewable', S.map(s => s.ren))
        + figure(avg == null ? '–' : W.eur(avg), '', avg == null ? 'no prices for this hour' : `per MWh, average of ${Z.length} price zones`, S.map(s => s.price))
        + figure(noEU || T.load == null ? '–' : W.gw(T.load).replace(' GW', ''), noEU || T.load == null ? '' : 'GW', noEU ? gone : `used in ${T.nLoad} countries${without ? `, not known for ${esc(without)}` : ''}`, S.map(s => s.gw))
        + figure(T.co2 == null ? '–' : Math.round(T.co2), T.co2 == null ? '' : 'g', noEU ? gone : 'CO₂ per kWh, our estimate', S.map(s => s.co2));
    } else if (st.layer === 'crude' || st.layer === 'refining') {
      const n = (st.items || []).length; title = st.layer === 'crude' ? 'Where the world’s crude oil is produced' : 'Where the world’s crude oil is refined';
      lead = st.ember && n ? `The newest month each of ${n} countries has reported to JODI. Months differ from country to country.` : 'Loading world data…';
    } else {
      const rows = Object.values(st.ember || {}); if (!st.ember) { title = 'Power from wind and sun, country by country'; lead = 'Loading world data…'; } else {
        const w = W.world(rows, st.layer), at = k => { const e = st.ember[k]; return e && e[st.layer] != null ? figure(Math.round(e[st.layer]), '%', `in ${esc(e.name)}, ${W.month(e.period)}`) : ''; };
        title = w.title; lead = w.lead; const over30 = w.rows.filter(r => r[st.layer] >= 30).length;
        figs = (w.rows.length > 2 ? figure(over30, `of ${w.rows.length}`, 'countries at 30 % or more') : '') + at('CN') + at('US') + at('IN'); }
    }
    put('.fp-h1', title); put('.fp-lead', lead); put('.fp-fresh', st.view === 'europe' && fr ? fr.text : ''); $(c, '.fp-figs').innerHTML = figs;
  }

  /* ---------- the map ---------- */
  function base(c) {
    const { st } = c, V = st.geo[st.view], map = $(c, '.fp-map'), eu = st.view === 'europe', at = BOX[st.view][narrow() ? 1 : 0];
    if (map.getAttribute('viewBox') !== at) { map.setAttribute('viewBox', at); map.setAttribute('preserveAspectRatio', narrow() ? 'xMidYMid meet' : 'xMinYMid meet'); }
    $(c, '.fp-hero').dataset.area = st.view; $(c, '.fp-play').hidden = !eu || st.d.hours.length < 2;
    if (map.dataset.area !== st.view) {
      const P = shapes[st.view] || (shapes[st.view] = Object.entries(V.countries).filter(([k]) => k !== 'AQ').map(([k, d]) => `<path class="fp-c" data-k="${k}" d="${tall(d, st.view)}"/>`).join(''));
      map.innerHTML = `<g class="fp-cs">${P}</g><g class="fp-fl"></g><g class="fp-lb"></g>`; map.dataset.area = st.view;
    }
    const L = eu ? EU : WORLD, box = $(c, '.fp-layers');
    if (box.dataset.area !== st.view) { box.dataset.area = st.view; box.innerHTML = L.map(l => `<button type="button" data-layer="${l}">${LOOK[l].t}</button>`).join('');
      const own = eu ? Object.keys(V.anchors) : Object.keys(V.countries).filter(k => k !== 'AQ');
      $(c, '#fp-land').innerHTML = `<option value="">${eu ? 'Europe' : 'The world'}</option>` + own.map(k => [k, c.nameOf(k)]).sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => `<option value="${k}">${c.esc(n)}</option>`).join(''); }
    box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.layer === st.layer)); $(c, '.fp-area').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === st.view));
  }
  const colour = (L, v) => { let i = 0; L.b.forEach((b, j) => { if (v >= b) i = j; }); return i; };
  // the time of a link: its own, or for a file without one the newest reading of the two countries
  function flowTime(eg, f) {
    if (f.at) return Date.parse(f.at);
    const t = [f.from, f.to].map(k => { const x = eg && eg.flows && eg.flows[k], other = k === f.from ? f.to : f.from; return x && x.latest && (x.neighbours || []).some(n => n.code === other) ? Date.parse(x.latest.timeUtc) : NaN; }).filter(isFinite);
    return t.length ? Math.max(...t) : NaN;
  }
  // the links of the hour shown; now: only those from the last 7 hours, so that days-old flows never stand beside today's figures
  function links(c) {
    const { d, hour, eg } = c.st; if (hour != null) return { F: d.flowsAt[d.hours[hour]] || [], most: Math.max(0, ...d.hours.map(h => (d.flowsAt[h] || []).length)) };
    const now = Date.now(); return { F: d.flows.filter(f => now - flowTime(eg, f) <= REPORT_MS || (!f.at && !isFinite(flowTime(eg, f)) && c.st.en && c.st.en.grid && now - Date.parse(c.st.en.grid.checkedAt) <= REPORT_MS)), most: d.flows.length };
  }
  function curves(c, F) {
    const V = c.st.geo.europe, end = k => point(V.anchors[k] || c.FLOW_ENDS[k], 'europe'), top = Math.max(1000, ...F.map(f => f.mw));
    return F.filter(f => f.mw >= .5).map(f => { const p = end(f.from), q = end(f.to); if (!p || !q) return null;
      const dx = q[0] - p[0], dy = q[1] - p[1], n = Math.hypot(dx, dy) || 1, t = Math.min(.27, 34 / n), P = [p[0] + dx * t, p[1] + dy * t], Q = [q[0] - dx * t, q[1] - dy * t], C = [p[0] + dx / 2 - dy * .17, p[1] + dy / 2 + dx * .17];
      return { ...f, w: 1.8 + 6 * Math.sqrt(f.mw / top), d: `M${P.map(r1)}Q${C.map(r1)} ${Q.map(r1)}`, q: Q, turn: Math.atan2(Q[1] - C[1], Q[0] - C[0]) * 180 / Math.PI, at: s => [0, 1].map(i => (1 - s) ** 2 * P[i] + 2 * s * (1 - s) * C[i] + s * s * Q[i]) }; }).filter(Boolean);
  }
  const mw = v => v >= 1000 ? W.gw(v) : Math.round(v) + ' MW';
  // one hour of the map, its card and its slider; the only part that is drawn again while the playback runs
  function step(c) {
    const { st, esc } = c, eu = st.view === 'europe', L = LOOK[st.layer], flows = st.layer === 'flows', V = st.geo[st.view], map = $(c, '.fp-map'), h = eu && st.hour != null ? st.d.hours[st.hour] : null, sel = st.sel || '';
    map.querySelectorAll('.fp-c').forEach(e => { const k = e.dataset.k, v = flows ? null : c.valueOf(k); e.style.fill = flows ? V.anchors[k] ? PLAIN : GREY : v == null ? GREY : L.c[colour(L, v)]; e.classList.toggle('on', k === sel); });
    const on = map.querySelector('.fp-c.on'); if (on) on.parentNode.append(on);
    const { F, most } = eu ? links(c) : { F: [], most: 0 }, A = curves(c, F), n = narrow(), size = n ? 30 : 21, mine = f => !sel || f.from === sel || f.to === sel;
    map.setAttribute('aria-label', `${eu ? 'Map of Europe' : 'Map of the world'}: ${L.t}${h ? ' at ' + c.wl(h) + ' UTC' : ''}. Choose a country in the list to read its figures.`);
    $(c, '.fp-fl').innerHTML = A.slice().sort((a, b) => a.mw - b.mw).map(f => { const w = r1(f.w * (flows || sel && mine(f) ? 1.3 : 1)), r = 6 + w * 1.15;
      return `<g data-a="${f.from}" data-b="${f.to}"${mine(f) ? '' : ' class="dim"'}><path class="a" d="${f.d}" stroke-width="${r1(w + 4)}"/><path class="b" d="${f.d}" stroke-width="${w}"/><path class="m" d="${f.d}" stroke-width="${r1(w * .62)}"/><path class="h" d="M${r1(r)} 0L${r1(-r * .7)} ${r1(-r * .8)}L${r1(-r * .7)} ${r1(r * .8)}Z" transform="translate(${f.q.map(r1)}) rotate(${r1(f.turn)})"/></g>`; }).join('');
    // figures on the map: the flows chosen, or the large countries; a figure that has no room is left out here and stands in the card
    let put = '';
    if (eu && (flows || sel)) { const taken = [], hw = n ? 56 : 41, hh = n ? 24 : 16;
      A.filter(f => sel ? mine(f) : f.mw >= (n ? 900 : 400)).sort((a, b) => b.mw - a.mw).forEach(f => { for (const t of [.5, .36, .64, .24, .76]) { const q = f.at(t); if (taken.some(r => Math.abs(r[0] - q[0]) < hw * 2 + 4 && Math.abs(r[1] - q[1]) < hh * 2 + 4)) continue; taken.push(q);
        put += `<g class="fp-gw" transform="translate(${q.map(Math.round)})"><rect x="${-hw}" y="${-hh}" width="${hw * 2}" height="${hh * 2}" rx="9"/><text y="${n ? 9 : 6}" style="font-size:${n ? 26 : 18}px">${mw(f.mw)}</text></g>`; break; } }); }
    if (eu && !flows && !put) put = NAMED.map(k => { const v = c.valueOf(k), p = point(V.anchors[k], 'europe'); if (v == null || !p) return ''; const i = colour(L, v);
      return `<text x="${p[0]}" y="${r1(p[1] + 7)}" style="font-size:${size}px;fill:${L.ink[i] ? '#071a2b' : '#fff'};stroke:${L.c[i]}">${esc((st.layer === 'ren' ? c.least(k, true) : '') + L.s(v)).replace(/ /g, '\u00a0')}</text>`; }).join('');
    $(c, '.fp-lb').innerHTML = put;
    const source = eu ? '' : st.layer === 'crude' || st.layer === 'refining' ? ' Source: JODI Oil World Database.' : ' Source: Ember, CC BY 4.0.';
    $(c, '.fp-key').innerHTML = (flows ? '' : `<div><span>${L.a}</span><i>${L.c.map(x => `<b style="background:${x}"></b>`).join('')}</i><span>${L.z}</span></div>`) + `<span>${flows ? '' : `Grey: no figure.${source} `}${eu ? W.flows(F.length, most, !!h) : ''}</span>${st.layer === 'price' ? `<span>Each country: the average of its zones.</span>` : ''}`;
    const slide = $(c, '#ov2-hour'), H = st.d.hours, end = Math.max(0, H.length - 1), i = st.hour == null ? end : st.hour, go = $(c, '#fp-go'), old = last.old;
    const at = h ? c.wl(h) + ' UTC' : (old ? 'Latest figures, around ' + old.at : 'Latest figures') + (c.st.timer ? '' : `. Press play for ${H.length} hours`);
    slide.max = end; if (+slide.value !== i) slide.value = i; slide.setAttribute('aria-valuetext', at); $(c, '.fp-play output').textContent = at;
    if (go.dataset.on !== String(!!st.timer)) { go.dataset.on = String(!!st.timer); go.innerHTML = st.timer ? PAUSE : PLAY; go.setAttribute('aria-label', st.timer ? 'Pause' : `Play the last ${H.length} hours`); }
    const m = !st.timer && st.hour != null && (st.marks || []).find(x => x.i === st.hour), gap = !st.timer && eu && st.layer === 'price' ? c.priceNote().replace(/<[^>]+>/g, '') : '';
    $(c, '.fp-mark').textContent = st.left && st.hour == null ? c.leftText() : m ? m.detail + '.' : gap.replace(/&[^;]+;/g, ' ');
    const land = $(c, '#fp-land'); if (land.value !== sel) land.value = sel;
    card(c, sel);
  }

  /* ---------- the card of one country ---------- */
  const rows = a => `<dl>${a.map(([t, v]) => `<dt>${t}</dt><dd>${v}</dd>`).join('')}</dl>`;
  const part = (title, a, c) => a.length ? `<h3>${title}</h3>${rows(a.slice(0, 4).map(([k, v]) => [c.esc(c.nameOf(k)), mw(v)]))}` : '';
  const more = (title, html) => html ? `<details class="fp-more"><summary>${title}</summary>${html}</details>` : '';
  function zonesOf(c, k, h) { const d = c.st.d; return Object.values(d.zinfo).filter(z => z.country === k && d.zh[z.zone] && d.zh[z.zone][h] != null).map(z => d.zh[z.zone][h]).sort((a, b) => a - b); }
  function card(c, k) {
    const { st, esc } = c, box = $(c, '.fp-cardin'), eu = st.view === 'europe', open = !!box.querySelector('.fp-more[open]'), put = html => { box.innerHTML = html; const d = open && box.querySelector('.fp-more'); if (d) d.open = true; };
    if (!eu) return put(k ? c.sidePanel(last.T) : '<p>Point at a country or tap it to see its figures.</p>' + (st.ember ? more('Highest, lowest and the US grid', c.overviewPanel(last.T)) : ''));
    const h = st.hour != null ? st.d.hours[st.hour] : null, { F } = links(c), flows = st.layer === 'flows', l = flows ? 'ren' : st.layer, L = LOOK[l];
    if (!k) { const total = F.reduce((a, f) => a + f.mw, 0);
      return put((F.length ? `<h3>Largest flows${h ? ' at ' + esc(c.wl(h)) + ' UTC' : ' now'}</h3>${rows(F.slice().sort((a, b) => b.mw - a.mw).slice(0, 4).map(f => [`${esc(c.nameOf(f.from))} to ${esc(c.nameOf(f.to))}`, mw(f.mw)]))}<p>${F.length} measured links carry ${W.gw(total)}.</p>` : `<p>${W.flows(0, 0, !!h)}</p>`)
        + '<p>Point at a country or tap it to see its own figures.</p>' + (flows || st.timer ? '' : more('Highest and lowest', c.overviewPanel(last.T)))); }
    if (!st.geo.europe.anchors[k]) return put(`<h3>${esc(c.nameOf(k))}</h3><p>We have no figures for this country on this map.</p>`);
    const v = c.valueOf(k, l), x = st.d.C[k], groups = h ? x && x.byHour[h] && x.byHour[h].groups : x && x.groups, G = Object.entries(groups || {}).filter(q => q[1] > 0).sort((a, b) => b[1] - a[1]), all = G.reduce((a, q) => a + q[1], 0), p = c.valueOf(k, 'price'), Z = zonesOf(c, k, h || st.d.nowKey);
    const out = [st.sel ? '' : `<h3>${esc(c.nameOf(k))}</h3>`, v == null ? `<div class="fp-num fp-none">${c.lostHere(k) ? 'Could not be loaded' : l === 'demand' && c.madeOf(k) ? 'Use not known' : 'No figure'}</div>` : `<div class="fp-num">${l === 'ren' && c.least(k) ? '<small>at least</small> ' : ''}${L.s(v)}<small>${L.u}${l === 'demand' && !h && x && x.loadKind === 'estimated' ? ', estimate' : ''}</small></div>`];
    if (all) out.push(`<div class="fp-mix" role="img" aria-label="${G.map(q => MIX[q[0]][0] + ' ' + pct(q[1] / all * 100)).join(', ')}">${G.map(q => `<i style="flex:${r1(q[1])};background:var(${MIX[q[0]][1]})"></i>`).join('')}</div><p>${G[0][0] === 'other' ? '' : `Most from ${MIX[G[0][0]][0].toLowerCase()}, ${pct(G[0][1] / all * 100)}.`}</p>`);
    const say = []; if (l !== 'price' && p != null) say.push(`Price ${W.eur(p)} per MWh.`); if (Z.length > 1) say.push(`${Z.length} price zones, ${W.eur(Z[0])} to ${W.eur(Z[Z.length - 1])}.`);
    const t = h ? '' : x && x.time && c.ageNote(x.time); if (t && l !== 'price') say.push('Figures ' + t + '.'); if (say.length) out.push(`<p>${esc(say.join(' '))}</p>`);
    if (c.isFirst(k)) out.push(`<p class="ov2-first">${g.NordlGeneration.FIRST}</p>`);
    const io = [part('Power coming in from', F.filter(f => f.to === k).sort((a, b) => b.mw - a.mw).map(f => [f.from, f.mw]), c), part('Power going out to', F.filter(f => f.from === k).sort((a, b) => b.mw - a.mw).map(f => [f.to, f.mw]), c)].join('');
    out.push(io || `<p>We have no flow figures for this country ${h ? 'in this hour' : 'now'}.</p>`);
    if (st.sel && !st.timer) out.push(more('All its figures and sources', c.sidePanel(last.T)));
    put(out.join(''));
  }

  /* ---------- why, today, hours worth a look, gas use ---------- */
  function why(c) {
    const f = given(c), t = last.why; $(c, '.fp-whyh').textContent = W.whyTitle(t); $(c, '.fp-why .fp-big').textContent = W.whyText(t, f);
    $(c, '.fp-why .fp-src').textContent = (f.line ? c.lineNote(c.st.d) + ' ' : '') + 'From Energy-Charts, ENTSO-E, Statnett, Energinet and Elexon.';
    $(c, '.fp-vs').innerHTML = W.bars(f).map(b => `<div><h3>${b.title}</h3>${[[f.old ? 'Latest' : 'Now', b.now, 'now'], [`Average, ${f.line.hours.length} hours`, b.avg, '']].map(r => `<div class="${r[2]}"><span>${r[0]}</span><i style="width:${r1(r[1] / b.full * 100)}%"></i><b>${b.text(r[1])}</b></div>`).join('')}</div>`).join('');
  }
  function brief(c) {
    const { esc, st } = c, b = st.brief, box = $(c, '.fp-brief'); box.hidden = !b; if (!b) return;
    const [lead, ...rest] = b.stories, day = new Date(b.date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }), at = b.generated && !isNaN(Date.parse(b.generated)) ? `, updated ${b.generated.slice(11, 16)} UTC` : '';
    const one = (s, big) => `<article${big ? ' class="lead"' : ''}>${c.briefSpark(s.spark)}<h3>${esc(s.title)}</h3><p>${esc(s.detail)}</p>${c.briefFix(s.correction)}${c.briefSrc(s)}${c.briefLink(s)}</article>`;
    box.firstElementChild.innerHTML = `<h2 id="fp-today">Today in energy</h2><p class="fp-day">${day}${at}. <a href="briefings.html">Past briefings</a></p><div class="fp-news">${one(lead, true)}<div class="fp-side">${rest.map(s => one(s)).join('')}</div></div>`;
  }
  function marks(c) {
    const { st, esc } = c, M = X.pickChips(st.marks || [], 6), box = $(c, '.fp-marks'); box.hidden = !M.length;
    $(c, '.fp-hours').innerHTML = M.map(m => `<button type="button" data-hour="${m.i}" aria-pressed="${st.hour === m.i}"><b>${esc(c.wl(m.h))} UTC</b><span>${esc(m.detail)}</span></button>`).join('');
  }
  // Gas use is a figure per day, so it is a list and not a layer with hours. Which countries and days count is decided in gas-use.js.
  function gasUse(c) {
    const { st, esc } = c, G = st.gas, box = $(c, '.fp-gasuse'), title = '<h2>Gas used in one day, by country</h2>';
    if (!G) { box.innerHTML = `${title}<p>${G === undefined ? 'Loading gas figures…' : 'These figures could not be loaded.'}</p>`; return; }
    const R = Object.values(G.C).filter(x => x.value != null).sort((a, b) => b.value - a.value), gwh = v => Math.round(v).toLocaleString('en-GB') + ' GWh', month = G.monthly.filter(k => st.geo.europe.countries[k]),
      top = Math.max(1, ...R.map(x => x.value), ...month.map(k => c.gasMonth(k).value));   // one scale for both lists
    const why = k => `<li><b>${esc(c.nameOf(k))}</b> ${esc(c.gasText(k))}</li>`, grey = G.grey.filter(k => st.geo.europe.countries[k]);
    box.innerHTML = `${title}<div class="fp-two"><div><h3>Newest complete day</h3><p>${R.length ? `${esc(g.NordlGasUse.range(G))}, the newest complete day for each country.` : 'No country has a complete gas day now.'}</p>
<div class="fp-bars">${R.map(x => `<div><span>${esc(x.name)}</span><i style="width:${r1(Math.max(.5, x.value / top * 100))}%"></i><b>${gwh(x.value)}</b></div>`).join('')}</div></div>
${month.length ? `<div><h3>Average per day over a recent month</h3><p>For countries without complete figures for each day.</p><div class="fp-bars fp-pale">${month.sort((a, b) => c.gasMonth(b).value - c.gasMonth(a).value).map(k => `<div><span>${esc(c.nameOf(k))}</span><i style="width:${r1(Math.max(.5, c.gasMonth(k).value / top * 100))}%"></i><b>${gwh(c.gasMonth(k).value)}</b></div>`).join('')}</div></div>` : ''}</div>
${more('Countries with little gas, or without a figure', `<ul>${G.little.concat(month, grey).map(why).join('')}</ul>`)}
<p class="fp-src">ENTSOG Transparency Platform, checked against Eurostat and UK government figures. Provisional.</p>`;
  }
  g.NordlFront = { draw, step };
})(window);
