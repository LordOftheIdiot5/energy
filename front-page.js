/* Nordl Energy front page, new look (27 Dec 2026): the living map with headline, figures, buttons and playback, and the order of what follows.
 * overview-v2.js reads the data, holds every rule (shares, ages, joined sources, missing countries) and draws the cards. It calls draw() here
 * for the page, and step() for each hour of the playback. This file makes no European totals or shares of its own.
 * living-map.js only draws; front-text.js has the sentences; outages-large.js has the rules for outages and is asked for when they are first shown.
 * Missing is grey, never zero; flows without a figure for the hour shown are not drawn, and that is said. */
(function (g) {
  'use strict';
  const X = g.OvInsights, W = g.NordlFrontText, M = g.NordlLivingMap;
  if (!X || !W || !M) return;   // overview-v2.js then draws the page as before
  const GREEN = ['#1b3950', '#1f5768', '#23787a', '#2f9a86', '#46b890'], OIL = ['#33305e', '#4c3f86', '#6a52ad', '#8a6bcb', '#a98be0'];
  const pct = v => Math.round(v) + ' %', n0 = v => Math.round(v).toLocaleString('en-GB');
  // b: lower end of each colour, c: colours, a and z: the ends in words, s: a figure on the map
  const SHARE = { b: [0, 5, 15, 30, 50], c: GREEN, a: '0 %', z: '50 % or more', s: pct }, BARRELS = { b: [0, 100, 500, 1000, 5000], c: OIL, a: '0', z: '5,000 or more thousand barrels a day', s: v => n0(v) + ' kb/d' };
  const LOOK = {
    ren: { b: [0, 20, 40, 60, 80], c: GREEN, a: '0 %', z: '100 % renewable', s: pct },
    price: { b: [-1e9, 0, 40, 80, 130], c: ['#2f6fc4', '#40526a', '#7a5c4c', '#a3503a', '#b8382c'], a: 'Below €0', z: '€130 or more', s: W.eur },
    demand: { b: [0, 5, 10, 20, 40], c: ['#1a3550', '#1d4a78', '#24629f', '#2f7cc4', '#4796e0'], a: '0 GW', z: '40 GW or more', s: v => W.gw(v * 1000) },
    co2: { b: [0, 50, 150, 300, 500], c: ['#2f3558', '#553f72', '#7f4b75', '#a95b66', '#c9744f'], a: '0 g', z: '500 g or more per kWh', s: v => Math.round(v) + ' g' },
    ws: { t: 'Wind and sun', ...SHARE }, wind: { t: 'Wind', ...SHARE }, solar: { t: 'Sun', ...SHARE }, crude: { t: 'Crude oil', ...BARRELS }, refining: { t: 'Refining', ...BARRELS }
  };
  /* The buttons. layer: what overview-v2.js colours by; plain: the countries have no colours; on: what lies on top; at: where the map stands */
  const VIEWS = {
    overview: { t: 'Overview', layer: 'ren', plain: true, on: ['plants', 'flows'], at: [430, 500, 1] }, plants: { t: 'Plants', layer: 'ren', plain: true, on: ['plants'], at: [350, 590, 1.4] },
    flows: { t: 'Flows', layer: 'price', on: ['flows'], at: [400, 560, 1.2] }, prices: { t: 'Prices', layer: 'price', on: ['flows'], at: [440, 540, 1.15] }, ren: { t: 'Renewables', layer: 'ren', on: [], at: [430, 500, 1] },
    demand: { t: 'Demand', layer: 'demand', on: [], at: [430, 500, 1] }, co2: { t: 'CO₂', layer: 'co2', on: [], at: [430, 500, 1] }, gas: { t: 'Gas', layer: 'ren', plain: true, on: ['pipes', 'plants'], fuel: 4, at: [400, 600, 1.3] },
    centres: { t: 'Data centres', layer: 'ren', plain: true, on: ['centres', 'flows'], at: [270, 600, 2] }, outages: { t: 'Outages', layer: 'ren', plain: true, on: ['outages'], at: [400, 560, 1.25] }, world: { t: 'World', layer: 'ws', on: [], at: [500, 215, 1] }
  };
  const ON = { plants: 'Power plants', flows: 'Power flows', pipes: 'Gas pipelines', centres: 'Data centres', outages: 'Outages now' }, WORLD = ['ws', 'wind', 'solar', 'crude', 'refining'], OF = { price: 'prices', ren: 'ren', demand: 'demand', co2: 'co2', gas: 'gas' };
  const MIX = { wind: ['Wind', '--fp-wind'], nuclear: ['Nuclear power', '--fp-nuc'], hydro: ['Hydropower', '--fp-hyd'], solar: ['Solar power', '--fp-sun'], biomass: ['Biomass', '--fp-bio'], gas: ['Gas', '--fp-gas'], coal: ['Coal', '--fp-coal'], other: ['Other sources', '--fp-oth'] };
  const PLAY = '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M5 2l13 8-13 8z"/></svg>', PAUSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M4 2h4v16H4zM12 2h4v16h-4z"/></svg>';
  const BASE = 'data/living-map-v1.json', LAYERS = 'data/living-map-layers-v1.json', REPORT_MS = X.REPORT_HOURS * 3600e3, r1 = v => Math.round(v * 10) / 10;
  const $ = (c, q) => c.root.querySelector(q), FILE = {}, OUT = { api: null, doc: undefined, asked: false };   // FILE: the map's own files as they arrive
  let last = null, map = null, V = 'overview', on = new Set(VIEWS.overview.on), fuel = null, world = null, asked = false, askLayers = () => {};

  /* ---------- the page: built once, then filled again at every change ---------- */
  const PAGE = `<section class="fp-hero ov2-mapcard" aria-label="Europe’s energy now"><div class="fp-stage">
<canvas class="fp-map" role="img"></canvas><div class="fp-shade"></div>
<div class="fp-say"><h1 class="fp-h1"></h1><p class="fp-lead"></p><p class="fp-fresh"></p><div class="fp-figs"></div><div class="fp-lost"></div>
<div class="fp-play"><button type="button" id="fp-go" data-play></button><input id="ov2-hour" type="range" min="0" step="1" aria-label="Hour shown on the map"><output for="ov2-hour"></output><p class="fp-mark" role="status"></p></div></div>
<div class="fp-views" role="group" aria-label="Choose a map">${Object.entries(VIEWS).map(([k, v]) => `<button type="button" data-map="${k}">${v.t}</button>`).join('')}</div>
<div class="fp-ctl"><div class="fp-key"></div><details class="fp-ly"><summary>Layers</summary><div>${Object.entries(ON).map(([k, t]) => `<label><input type="checkbox" value="${k}">${t}</label>`).join('')}</div></details>
<div class="fp-zoom"><button type="button" data-zoom="1.5" aria-label="Zoom in">+</button><button type="button" data-zoom=".6667" aria-label="Zoom out">−</button><button type="button" data-zoom="0" aria-label="Show the whole map"><svg viewBox="0 0 24 24" width="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button></div></div>
<div class="fp-card"><select id="fp-land" aria-label="Choose a country"></select><div class="fp-cardin" aria-live="polite"></div></div>
</div><div class="fp-tip" hidden></div></section>
<section class="fp-band"><div class="fp-in fp-why"><div><h2 class="fp-whyh"></h2><p class="fp-big"></p><p class="fp-src"></p></div><div class="fp-vs"></div></div></section>
<section class="fp-band fp-soft fp-brief" aria-labelledby="fp-today" hidden><div class="fp-in"></div></section>
<section class="fp-band fp-marks" hidden><div class="fp-in"><h2>Hours worth a look</h2><p class="fp-big">Choose one to see it on the map.</p><div class="fp-hours"></div></div></section>
<section class="fp-band fp-soft"><div class="fp-in fp-gasuse"></div></section>
<section class="fp-band"><div class="fp-in fp-cuts"><div><h2>Power cuts in the UK now</h2><div class="ov2-cuts" aria-live="polite"><p>Loading the power cuts…</p></div></div><div class="ov2-cutzoom"></div></div></section>
<section class="fp-band fp-soft"><div class="fp-in"><h2>Europe’s power and gas in detail</h2><div class="fp-cards"></div><p class="ov2-src fp-src"></p></div></section>
<div class="ov2-tip" role="status" hidden></div>`;

  function draw(c, facts) {
    const { root, st } = c; last = facts; follow(c);
    if (!$(c, '.fp-hero')) { root.classList.add('fp'); root.innerHTML = PAGE; once(c); }
    if (st.view === 'europe' || st.ember) c.mapItems();   // the lists of highest and lowest are made from these
    base(c); words(c); step(c);
    if (st.view !== 'europe') return;   // the rest of the page is about Europe now and stays as it is
    why(c); brief(c); marks(c); gasUse(c);
    $(c, '.ov2-cutzoom').innerHTML = c.cutZoom(); if (st.cuts) $(c, '.ov2-cuts').innerHTML = c.cutLine();
    $(c, '.fp-cards').innerHTML = facts.cards(facts.T); $(c, '.ov2-src').innerHTML = c.sources();
  }
  function choose(k) { V = k; on = new Set(VIEWS[k].on); fuel = VIEWS[k].fuel == null ? null : VIEWS[k].fuel; if (map) map.home(VIEWS[k].at); }
  // a link in the briefing, a chosen hour or the playback can ask for a layer or an hour: the button that fits is then the chosen one
  function follow(c) {
    const { st } = c; if (st.view === 'world') { if (V !== 'world') choose('world'); return; }
    if (V === 'world' || VIEWS[V].layer !== st.layer) choose(OF[st.layer] || 'ren'); if (st.layer === 'gas') st.layer = 'ren';
    if (st.hour != null && VIEWS[V].plain) { const lines = on.has('flows'); V = 'ren'; fuel = null; on = new Set(lines ? ['flows'] : []); }
  }
  function once(c) {
    const { root, st } = c, tip = $(c, '.fp-tip');
    map = M.create($(c, '.fp-map'), { still: () => c.reduceMotion(), pick: k => pick(c, k && k !== st.sel ? k : ''),
      about: k => `<b>${c.esc(c.nameOf(k))}</b>${VIEWS[V].plain ? 'Click for all its figures' : c.valueOf(k) == null ? 'No figure' : LOOK[st.layer].s(c.valueOf(k))}`,
      tip: (html, x, y) => { tip.hidden = !html; if (html) { tip.innerHTML = html; tip.style.left = Math.max(8, Math.min(g.innerWidth - 262, x + 14)) + 'px'; tip.style.top = Math.max(8, Math.min(g.innerHeight - tip.offsetHeight - 8, y + 14)) + 'px'; } } });
    api.map = map; map.home(VIEWS[V].at);
    $(c, '#fp-land').addEventListener('change', e => pick(c, e.target.value));
    $(c, '.fp-views').addEventListener('click', e => { const b = e.target.closest('[data-map]'); if (!b) return; choose(b.dataset.map); c.show(V === 'world' ? 'world' : 'europe', VIEWS[V].layer); if (st.sel) { map.focus(st.sel); } const bar = $(c, '.fp-views'); bar.scrollTo({ left: b.offsetLeft - bar.clientWidth / 2 + b.offsetWidth / 2, behavior: c.reduceMotion() ? 'auto' : 'smooth' }); });
    $(c, '.fp-ly').addEventListener('change', e => { on[e.target.checked ? 'add' : 'delete'](e.target.value); fuel = null; step(c); });
    $(c, '.fp-zoom').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (+b.dataset.zoom) map.zoom(+b.dataset.zoom); else pick(c, ''); });
    root.addEventListener('click', e => { if (e.target.closest('.fp-hours [data-hour]')) $(c, '.fp-hero').scrollIntoView({ behavior: c.reduceMotion() ? 'auto' : 'smooth', block: 'start' }); });
    root.addEventListener('keydown', e => { const d = e.target.closest('.fp-ly[open]'); if (d && e.key === 'Escape') { d.open = false; d.querySelector('summary').focus(); } });
    // first the countries, prices and flows; plants, pipelines and data centres when the page is ready (or first used, for visitors who save data)
    const got = (k, path) => c.load(path, d => { FILE[k] = d; step(c); words(c); }).then(d => { if (d) FILE[k] = d; else FILE[k + 'Lost'] = true; step(c); words(c); });
    askLayers = () => { if (asked) return; asked = true; got('layers', LAYERS); };
    got('base', BASE).then(() => { const save = g.navigator.connection && g.navigator.connection.saveData; if (!save) (g.requestIdleCallback || (f => setTimeout(f, 300)))(() => askLayers()); });
    setInterval(() => { if (OUT.asked && !document.hidden) askOutages(c, true); }, 1200000);
  }
  function askOutages(c, again) {
    if (OUT.asked && !again) return; OUT.asked = true;
    const read = () => { OUT.api = g.NordlLargeOutages; return OUT.api.load(u => fetch(u, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null)); };
    const script = g.NordlLargeOutages ? Promise.resolve() : new Promise((yes, no) => { const s = document.createElement('script'); s.src = 'outages-large.js'; s.onload = yes; s.onerror = no; document.head.append(s); });
    script.then(read).catch(() => null).then(d => { OUT.doc = d || OUT.doc || null; step(c); words(c); });
  }
  function pick(c, k) { c.st.sel = k || null; if (k) { map.focus(k); if (c.st.view === 'europe') { askLayers(); askOutages(c); } } else map.home(); step(c); }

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
  const outNow = () => OUT.api && OUT.doc && OUT.api.usable(OUT.doc) ? OUT.api.placed(OUT.doc) : [], borderNow = () => OUT.api && OUT.doc ? OUT.api.borders(OUT.doc).filter(b => b.list.some(o => o.now)) : [];
  const size = v => { const [n, u] = mw(v).split(' '); return [n, u]; };
  function said(c) {   // { title, lead, figs } of the button chosen
    const { st, esc } = c, { T, S, Z, nz, noEU } = last, L = FILE.layers, wait = FILE.layersLost ? '–' : '…', codes = Object.keys(st.geo.europe.anchors), year = L ? L.sources.plants.year : 2021;
    const rows = l => codes.map(k => ({ k, name: c.nameOf(k), v: c.valueOf(k, l), least: l === 'ren' && !!c.least(k) })).filter(r => r.v != null).sort((a, b) => b.v - a.v), ends = a => a.length > 4 ? a.slice(0, 2).concat(a.slice(-2)) : a;
    const fig = (unit, f) => r => figure((r.least ? '<small>at least</small> ' : '') + f(r.v), unit, esc(r.name)), count = f => L ? n0(L.plants.filter(f).length) : wait;
    if (V === 'overview') { const f = given(c), gone = 'could not be loaded', avg = Z.length ? Z.reduce((a, z) => a + z.eur, 0) / Z.length : null, without = c.noUse();
      return { title: W.headline(f), lead: W.lead(f), figs: figure(T.ren == null ? '–' : Math.round(T.ren), T.ren == null ? '' : '%', noEU ? gone : 'renewable', S.map(s => s.ren)) + figure(avg == null ? '–' : W.eur(avg), '', avg == null ? 'no prices for this hour' : `per MWh, average of ${Z.length} price zones`, S.map(s => s.price))
        + figure(noEU || T.load == null ? '–' : W.gw(T.load).replace(' GW', ''), noEU || T.load == null ? '' : 'GW', noEU ? gone : `used in ${T.nLoad} countries${without ? `, not known for ${esc(without)}` : ''}`, S.map(s => s.gw)) + figure(T.co2 == null ? '–' : Math.round(T.co2), T.co2 == null ? '' : 'g', noEU ? gone : 'CO₂ per kWh, our estimate', S.map(s => s.co2)) }; }
    if (V === 'plants') return { ...W.plants(year), figs: figure(count(() => true), '', 'power plants') + figure(L ? n0(L.plants.reduce((a, p) => a + p[2], 0) / 1000) : wait, L ? 'GW' : '', `capacity in the ${year} list, not today’s production`) + figure(count(p => p[3] === 0), '', 'wind farms') + figure(count(p => p[3] === 3), '', 'nuclear plants') };
    if (V === 'flows') { const { F, most } = links(c, null), N = F.map(f => ({ ...f, from: c.nameOf(f.from), to: c.nameOf(f.to) })).sort((a, b) => b.mw - a.mw);
      return { ...W.moving(N, most), figs: N.slice(0, 3).map(f => figure(...size(f.mw), esc(`${f.from} to ${f.to}`))).join('') + (N.length ? figure(N.length, '', 'links with power moving') : '') }; }
    if (V === 'prices') return { ...W.prices(Z, nz), figs: ends(Z).map(z => figure(W.eur(z.eur), '', esc(z.name))).join('') };
    if (V === 'ren') { const R = rows('ren'); return { ...W.renewables(R), figs: ends(R.filter((r, i) => i < 2 || !r.least)).map(fig('%', Math.round)).join('') }; }
    if (V === 'demand') { const R = rows('demand'); return { ...W.demand(R.map(r => ({ ...r, v: r.v * 1000 })), codes.length), figs: R.slice(0, 4).map(r => figure(...size(r.v * 1000), esc(r.name))).join('') }; }
    if (V === 'co2') { const R = rows('co2'); return { ...W.co2(R), figs: ends(R).reverse().map(fig('g', Math.round)).join('') }; }
    if (V === 'gas') { const s = st.gas && st.gas.supply, all = s ? s.lng + s.outside + s.storage + s.production : 0, day = s ? g.NordlGasUse.nice(s.d) : '';
      return { ...W.gas(year), figs: (all > 0 ? figure(Math.round(s.outside / all * 100), '%', `of the supply by pipeline from outside, gas day ${day}`) + figure(Math.round(s.lng / all * 100), '%', 'from LNG terminals, the same day') : '') + figure(L ? n0(L.sources.pipes.pipelines) : wait, '', 'pipelines in operation on the map') + figure(count(p => p[3] === 4), '', `gas power plants in the ${year} list`) }; }
    if (V === 'centres') { const by = {}; if (L) L.centres.forEach(p => { by[p[2]] = (by[p[2]] || 0) + 1; }); return { ...W.centres(), figs: figure(L ? n0(L.centres.length) : wait, '', 'data centres on this map') + Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => figure(n, '', 'mapped in ' + esc(W.the(c.nameOf(k))))).join('') }; }
    if (V === 'outages') { const s = OUT.doc === undefined ? null : OUT.api && OUT.doc ? OUT.api.summary(OUT.doc) : { known: false, line: 'The file with outages could not be loaded.' }, P = outNow();
      return { ...W.outages(s), figs: s && s.known ? figure(P.length, '', 'large power plants with a unit out') + figure(P.filter(p => p.kind === 'fault').length, '', 'of them with a fault') + (P.length ? figure(...size(Math.max(...P.map(p => p.big))), 'the largest single report') : '') + figure(borderNow().length, '', 'borders with a line or transformer out') : '' }; }
    if (st.layer === 'crude' || st.layer === 'refining') { const n = (st.items || []).length; return { title: st.layer === 'crude' ? 'Where the world’s crude oil is produced' : 'Where the world’s crude oil is refined', lead: st.ember && n ? `The newest month each of ${n} countries has reported to JODI. Months differ from country to country.` : 'Loading world data…', figs: '' }; }
    if (!st.ember) return { title: 'Power from wind and sun, country by country', lead: 'Loading world data…', figs: '' };
    const w = W.world(Object.values(st.ember), st.layer), at = k => { const e = st.ember[k]; return e && e[st.layer] != null ? figure(Math.round(e[st.layer]), '%', `in ${esc(W.the(e.name))}, ${W.month(e.period)}`) : ''; };
    return { title: w.title, lead: w.lead, figs: (w.rows.length > 2 ? figure(w.rows.filter(r => r[st.layer] >= 30).length, `of ${w.rows.length}`, 'countries at 30 % or more') : '') + at('CN') + at('US') + at('IN') };
  }
  function words(c) {
    const s = said(c), put = (q, t) => { const e = $(c, q); if (e.textContent !== t) e.textContent = t; }, fr = last.fr;
    $(c, '.fp-lost').innerHTML = c.lostFiles(); put('.fp-h1', s.title); put('.fp-lead', s.lead); put('.fp-fresh', c.st.view === 'europe' && !['plants', 'gas', 'centres', 'outages'].includes(V) && fr ? fr.text : ''); $(c, '.fp-figs').innerHTML = s.figs;
  }

  /* ---------- the map ---------- */
  function base(c) {
    const { st } = c, eu = st.view === 'europe', hero = $(c, '.fp-hero'); $(c, '.fp-play').hidden = !eu || st.d.hours.length < 2; $(c, '.fp-ly').hidden = !eu;
    c.root.querySelectorAll('[data-map]').forEach(b => b.setAttribute('aria-pressed', b.dataset.map === V));
    // the shapes of the world in this file are pressed together for the old tilted map: here they get their true height back
    if (!eu && !world) world = Object.fromEntries(Object.entries(st.geo.world.countries).filter(([k]) => k !== 'AQ').map(([k, d]) => [k, d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => x + ' ' + r1(y / .78))]));
    if (hero.dataset.area === st.view) return; hero.dataset.area = st.view;
    $(c, '#fp-land').innerHTML = `<option value="">${eu ? 'Choose a country' : 'The world'}</option>` + Object.keys(eu ? st.geo.europe.anchors : world).map(k => [k, c.nameOf(k)]).sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => `<option value="${k}">${c.esc(n)}</option>`).join('');
  }
  const colour = (L, v) => { let i = 0; L.b.forEach((b, j) => { if (v >= b) i = j; }); return L.c[i]; };
  // the time of a link: its own, or for a file without one the newest reading of the two countries
  function flowTime(eg, f) {
    if (f.at) return Date.parse(f.at);
    const t = [f.from, f.to].map(k => { const x = eg && eg.flows && eg.flows[k], other = k === f.from ? f.to : f.from; return x && x.latest && (x.neighbours || []).some(n => n.code === other) ? Date.parse(x.latest.timeUtc) : NaN; }).filter(isFinite);
    return t.length ? Math.max(...t) : NaN;
  }
  // the links of an hour; now (null): only those from the last 7 hours, so that days-old flows never stand beside today's figures
  function links(c, hour) {
    const { d, eg, en } = c.st, real = a => a.filter(f => f.mw >= .5); if (hour != null) return { F: real(d.flowsAt[d.hours[hour]] || []), most: Math.max(0, ...d.hours.map(h => (d.flowsAt[h] || []).length)) };
    const now = Date.now(); return { F: real(d.flows.filter(f => { const t = flowTime(eg, f); return isFinite(t) ? now - t <= REPORT_MS : !f.at && en && en.grid && now - Date.parse(en.grid.checkedAt) <= REPORT_MS; })), most: d.flows.length };
  }
  const mw = v => v >= 1000 ? W.gw(v) : Math.round(v) + ' MW';
  function key(c, F, most, h) {   // what the colours and marks mean, and what is missing
    const { st } = c, eu = st.view === 'europe', L = LOOK[st.layer], K = [], dots = a => `<div>${a.map(([x, t]) => `<span><i style="--c:${x}"></i>${t}</span>`).join('')}</div>`;
    if (!eu) K.push(`<div class="fp-seg" role="group" aria-label="What the world map shows">${WORLD.map(l => `<button type="button" data-layer="${l}" aria-pressed="${l === st.layer}">${LOOK[l].t}</button>`).join('')}</div>`);
    if (!VIEWS[V].plain) K.push(`<div class="fp-ramp"><span>${L.a}</span><b>${L.c.map(x => `<i style="background:${x}"></i>`).join('')}</b><span>${L.z}</span></div><p>Grey: no figure.${eu ? '' : st.layer === 'crude' || st.layer === 'refining' ? ' Source: JODI Oil World Database.' : ' Source: Ember, CC BY 4.0.'}${st.layer === 'price' ? ' Each country: the average of its zones.' : ''}</p>`);
    if (!eu) return K.join('');
    if (on.has('plants') && FILE.layers) K.push(dots(FILE.layers.fuels.map((f, i) => [M.FUEL[i], f]).filter((q, i) => fuel == null || fuel === i)));
    if (on.has('flows')) K.push(`<p>${F.length ? 'Dots: power between countries, not the real route of a line. ' : ''}${F.length && F.length >= .9 * most ? '' : W.flows(F.length, most, !!h).replace('Lines: power between countries. ', '')}</p>`);
    if (on.has('pipes')) K.push('<p>Pipelines: Global Energy Monitor, simplified routes.</p>'); if (on.has('centres')) K.push('<p>Data centres: © OpenStreetMap contributors, not a full list.</p>');
    if (on.has('outages') && OUT.api) K.push(dots(Object.entries(OUT.api.KINDS).map(([k, t]) => [ring(k), t])));
    if (FILE.layersLost && ['plants', 'pipes', 'centres'].some(k => on.has(k))) K.push('<p>Plants, pipelines and data centres could not be loaded.</p>');
    return K.join('');
  }
  const ring = k => OUT.api.COLORS[k] || OUT.api.COLORS.closed;   // the colours have the short name of "closed or long-term"
  function rings(c) {
    const { esc } = c, O = OUT.api, date = o => o.end && o.kind !== 'closed or long-term' ? `, until ${O.when(o.end)}` : '';
    return outNow().map(p => { const a = p.list.filter(o => o.now); return { at: p.at, colour: ring(p.kind), html: `<b>${esc(p.name)}</b>${a.slice(0, 3).map(o => esc(`${O.KINDS[o.kind]}${o.mwOut != null ? `, ${n0(o.mwOut)} MW out` : ''}${date(o)}`)).join('<br>')}${a.length > 3 ? '<br>and more units' : ''}` }; });
  }
  // one hour of the map, its card and its slider; the only part that is drawn again while the playback runs
  function step(c) {
    const { st } = c; if (!map || !st.geo) return; const eu = st.view === 'europe', plain = VIEWS[V].plain, L = LOOK[st.layer], h = eu && st.hour != null ? st.d.hours[st.hour] : null, sel = st.sel || '', codes = Object.keys(eu ? st.geo.europe.anchors : st.geo.world.countries), { F, most } = eu ? links(c, st.hour) : { F: [], most: 0 };
    if (eu && FILE.base && (on.has('plants') || on.has('pipes') || on.has('centres'))) askLayers(); if (eu && on.has('outages')) askOutages(c);
    const colours = {}, labels = {}; if (!plain) codes.forEach(k => { const v = c.valueOf(k); if (v == null) return; colours[k] = colour(L, v); labels[k] = (st.layer === 'ren' && c.least(k) ? '≥ ' : '') + L.s(v); });
    map.set({ base: FILE.base || null, world, layers: FILE.layers || null, area: st.view, selected: sel, colours: plain ? null : colours, labels, known: new Set(codes), show: on, fuel, flows: F.map(f => ({ from: f.from, to: f.to, mw: f.mw, text: mw(f.mw) })), outages: eu && on.has('outages') ? rings(c) : [] });
    $(c, '.fp-map').setAttribute('aria-label', `${eu ? 'Energy map of Europe' : 'Map of the world'}: ${VIEWS[V].t}${h ? ' at ' + c.wl(h) + ' UTC' : ''}. Use the country list to read the figures as text.`);
    $(c, '.fp-ly').querySelectorAll('input').forEach(i => { i.checked = on.has(i.value); });
    const box = $(c, '.fp-key'), html = key(c, F, most, h);
    if (box.dataset.is !== html) { const a = document.activeElement, f = a && box.contains(a) && a.dataset.layer; box.dataset.is = html; box.innerHTML = html; box.querySelectorAll('[data-layer]').forEach(b => { b.onclick = () => c.show('world', b.dataset.layer); }); if (f) box.querySelector(`[data-layer=${f}]`).focus(); }
    const slide = $(c, '#ov2-hour'), H = st.d.hours, end = Math.max(0, H.length - 1), i = st.hour == null ? end : st.hour, go = $(c, '#fp-go'), old = last.old;
    const at = h ? c.wl(h) + ' UTC' : (old ? 'Latest figures, around ' + old.at : 'Latest figures') + (st.timer ? '' : `. Press play for ${H.length} hours`);
    slide.max = end; if (+slide.value !== i) slide.value = i; slide.setAttribute('aria-valuetext', at); $(c, '.fp-play output').textContent = at;
    if (go.dataset.on !== String(!!st.timer)) { go.dataset.on = String(!!st.timer); go.innerHTML = st.timer ? PAUSE : PLAY; go.setAttribute('aria-label', st.timer ? 'Pause' : `Play the last ${H.length} hours`); }
    const m = !st.timer && st.hour != null && (st.marks || []).find(x => x.i === st.hour), gap = !st.timer && eu && st.layer === 'price' ? c.priceNote().replace(/<[^>]+>/g, '') : '';
    $(c, '.fp-mark').textContent = st.left && st.hour == null ? c.leftText() : m ? m.detail + '.' : gap.replace(/&[^;]+;/g, ' ');
    const land = $(c, '#fp-land'); if (land.value !== sel) land.value = sel; card(c, sel);
  }

  /* ---------- the card of one country: everything we know about it, joined ---------- */
  const part = (title, a, c) => a.length ? `<h3>${title}</h3><dl>${a.slice(0, 4).map(([k, v]) => `<dt>${c.esc(c.nameOf(k))}</dt><dd>${mw(v)}</dd>`).join('')}</dl>` : '';
  const more = (title, html) => html ? `<details class="fp-more"><summary>${title}</summary>${html}</details>` : '';
  function zonesOf(c, k, h) { const d = c.st.d; return Object.values(d.zinfo).filter(z => z.country === k && d.zh[z.zone] && d.zh[z.zone][h] != null).map(z => d.zh[z.zone][h]).sort((a, b) => a - b); }
  const trio = a => `<div class="fp-trio">${a.map(([n, t]) => `<div><div class="fp-num">${n}</div><span>${t}</span></div>`).join('')}</div>`;
  function card(c, k) {
    const { st, esc } = c, box = $(c, '.fp-cardin'), eu = st.view === 'europe', open = !!box.querySelector('.fp-more[open]'), put = html => { if (box.dataset.is === html) return; box.dataset.is = html; box.innerHTML = html; const d = open && box.querySelector('.fp-more'); if (d) d.open = true; };
    if (!k) return put(eu ? '<p>Tap the map or use the list to see how a country’s energy hangs together.</p>' + (st.timer ? '' : more('Highest and lowest', c.overviewPanel(last.T))) : '<p>Tap a country or use the list to see its figures.</p>' + (st.ember ? more('Highest, lowest and the US grid', c.overviewPanel(last.T)) : ''));
    if (!eu) return put(c.sidePanel(last.T));
    const h = st.hour != null ? st.d.hours[st.hour] : null, F = links(c, st.hour).F, x = st.d.C[k], v = l => c.valueOf(k, l), gone = c.lostHere(k), p = v('price'), r = v('ren'), d = v('demand'), groups = h ? x && x.byHour[h] && x.byHour[h].groups : x && x.groups;
    const out = [trio([[p == null ? '–' : W.eur(p), p == null ? 'price not known' : 'per MWh'], [r == null ? '–' : `${c.least(k) ? '≥ ' : ''}${Math.round(r)}<small>%</small>`, r == null ? gone ? 'could not be loaded' : 'mix not known' : c.least(k) ? 'renewable, at least' : 'renewable'],
      [d == null ? '–' : `${size(d * 1000)[0]}<small>${size(d * 1000)[1]}</small>`, d == null ? gone ? 'could not be loaded' : 'use not known' : !h && x && x.loadKind === 'estimated' ? 'used, estimate' : 'used']])];
    const mix = Object.entries(groups || {}).filter(q => q[1] > 0).sort((a, b) => b[1] - a[1]), all = mix.reduce((a, q) => a + q[1], 0), age = h ? '' : x && x.time && c.ageNote(x.time);
    if (all) out.push(`<h3>${h ? 'Produced in this hour' : 'Produced, latest figures'}</h3><div class="fp-mix" role="img" aria-label="${mix.map(q => MIX[q[0]][0] + ' ' + pct(q[1] / all * 100)).join(', ')}">${mix.map(q => `<i style="flex:${r1(q[1])};background:var(${MIX[q[0]][1]})"></i>`).join('')}</div><p>${mix.slice(0, 3).map(q => MIX[q[0]][0] + ' ' + pct(q[1] / all * 100)).join(', ')}.${age ? ` Figures ${esc(age)}.` : ''}</p>`);
    if (c.isFirst(k)) out.push(`<p class="ov2-first">${g.NordlGeneration.FIRST}</p>`); const Z = zonesOf(c, k, h || st.d.nowKey); if (Z.length > 1) out.push(`<p>${Z.length} price zones, ${W.eur(Z[0])} to ${W.eur(Z[Z.length - 1])} per MWh.</p>`);
    const way = (q, o) => F.filter(f => f[q] === k).sort((a, b) => b.mw - a.mw).map(f => [f[o], f.mw]); out.push(part('Power coming in from', way('to', 'from'), c) + part('Power going out to', way('from', 'to'), c) || `<h3>Across its borders</h3><p>We have no flow figures for this country ${h ? 'in this hour' : 'from the last 7 hours'}.</p>`);
    if (!h) { const N = FILE.layers;
      if (N) { const P = N.plants.filter(q => q[5] === k), sum = P.reduce((a, q) => a + q[2], 0), n = N.centres.filter(q => q[2] === k).length; if (P.length) out.push(`<h3>Its power plants</h3><p>${W.gw(sum)} capacity in the ${N.sources.plants.year} list. Largest: ${P.slice(-3).reverse().map(q => esc(q[4])).join(', ')}.</p>`); out.push(`<h3>Data centres</h3><p>${n ? n0(n) + ' mapped by OpenStreetMap volunteers.' : 'None mapped. That does not mean there are none.'}</p>`); }
      else out.push(`<p>${FILE.layersLost ? 'Plants and data centres could not be loaded.' : 'Loading plants and data centres…'}</p>`);
      out.push('<h3>Out of service now</h3>' + outOf(c, k)); }
    if (!st.timer) out.push(more('All its figures and sources', c.sidePanel(last.T))); put(out.join(''));
  }
  function outOf(c, k) {
    const O = OUT.api; if (OUT.doc === undefined) return '<p>Loading the outages…</p>'; if (!O || !OUT.doc || !O.usable(OUT.doc)) return '<p>We don’t know right now.</p>';
    const a = O.covered(OUT.doc).find(q => q.code === k), n = outNow().filter(p => p.country === k).length, B = a ? a.borders.filter(b => b.list.some(o => o.now)).length : 0, unknown = !a || ['no source', 'not read'].includes(a.state), rest = a ? a.list.filter(o => o.now).length : 0;
    const say = [n ? `${n} large power plant${n === 1 ? '' : 's'} with a unit out.` : '', rest ? `${rest} more report${rest === 1 ? '' : 's'} about units we cannot place.` : '', B ? `A line or transformer out on ${B} border${B === 1 ? '' : 's'}.` : ''].filter(Boolean).join(' ');
    return `<p>${say || (unknown ? 'We have no source that could be read for this country.' : 'No outages reported' + (a.state === 'part' ? ' in the part that was read' : '') + '.')} Source: ENTSO-E.</p>`;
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
  const api = { draw, step, map: null, state: () => ({ view: V, on: [...on], fuel }) }; g.NordlFront = api;
})(window);
