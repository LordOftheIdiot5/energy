/* The large map area on top of every page: map, headline, sentence, figures, map buttons, layers, zoom, playback and the country card.
 * One file for all pages. A page brings only a definition; it copies no code from here. living-map.js draws, map-frame.css has the look.
 *
 *   <link rel="stylesheet" href="map-frame.css">  <div id="top"></div>
 *   <script src="living-map.js"></script><script src="map-frame.js"></script>
 *   const frame = NordlMapFrame.create(document.getElementById('top'), {
 *     label: 'Water power in Europe',                           // for screen readers
 *     views: { hydro: { name: 'Water power', layers: ['plants'], only: [2], at: [455, 300, 2.2],
 *       say: f => ({ title: '…', lead: '…', fresh: '…', figs: [['12', 'GW', 'in Norway']] }) } } });
 *   frame.update();                                             // whenever the page has new figures
 * tests/map-frame-example.html is a whole page made this way.
 *
 * A VIEW (one button; with one view there is no row of buttons):
 *   name      text on the button                       say(frame)   { title, lead, fresh, figs: [[number, unit, text, { spark: [], least: true }]] }, at most 4 figures
 *   layers    what is on from the start: 'plants', 'flows', 'pipes', 'centres', 'outages', or a name from extra
 *   only      [fuel numbers] of the plants shown       at           [x, y, zoom] in map units, or 'all' for the whole of Europe: where the map stands. On the globe [longitude, latitude, zoom]
 *   area      'europe' (as if left out) or 'world'     note         text or function: one line more under the colours
 *   scale     a name from NordlMapFrame.SCALES or { b: lower ends, c: colours, a: 'low end', z: 'high end', s: v => text on the map }; left out: no colours
 *             u: 'euro per MWh' (what the numbers on the map are), m: a sentence under the headline that explains the figure
 *   means     text or function: that sentence for this view, instead of the scale's          numbers   'flows': no numbers in the countries, one on every flow
 *   written(code) the text on the map for a country that is written in another way than the scale does it, or nothing
 *   parts(code)   [[lon, lat, figure], ...]: a country with several figures (price areas), each shown where it belongs when there is room
 *   value(code)   the figure a country is coloured by, or null (grey, never zero)          least(code)   true: "at least" this much
 *   choices   { label, now: () => key, items: [[key, name]], pick(key) }: a small second choice. more(): { label, now, items } or null, a third row under it, same pick
 * THE PAGE (each of these can also stand in a view, where it then counts):
 *   flows()       [{ from, to, mw }] now or for the hour shown; [] when there are no figures      flowNote(count)  what is said about them
 *   country(code) the card: { figs: [[number, unit, text]], mix: [[name, share, colour]], mixTitle, mixNote, notes: [text], in, out: [[name, MW]],
 *                 lists: [[title, [[name, text]]]], noFlows: text, now: false for an earlier hour, more: [[title, html]], html, foot: html at the end }. Everything can be left out; plants, data centres and outages come by themselves
 *   intro()       [title, html] that opens in the card when no country is chosen, or html          name(code)   the page's own country names
 *   extra         { key: { name, marks: frame => [{ at: [lon, lat], kind: 'dot' (a light) | 'spot' (plain) | 'ring' | 'arrow', size, deg, colour, text (a few letters beside it), html }], key: [[colour, text]], note } }
 *                 (frame.deep is true when the visitor has zoomed in, so a page can show more then) and { kind: 'line' | 'area', path: [[lon, lat], …], colour, width, html }; give the same objects each time, then the map need not work them out again
 *   time          { count, now(): hour number or null, text(), set(i or null), playing(), play(), note() } or NordlMapFrame.clock(…); left out: no playback
 *   lost()        html about files that could not be loaded           small: true   a lower map, for pages where the tool comes first
 *   codes()       the countries that can be chosen; left out: all of Europe
 *   on            { view(key), country(code) }: called when the visitor chooses. The page's own content can follow
 *   load(path, late), still(), start: 'key of the first view'
 * PLACES: one page can hold several places (world, Europe, a region) without new files:
 *   places        { label, items: NordlMapFrame.places('world', 'europe', 'china') }: a second row of buttons. A place can have everything a view can (say, layers,
 *                 only, at, value, scale, country, note …) and then counts before the view. part: a continent, codes: single countries that can be chosen
 *   address       'region': the place stands in the address, power-map.html?region=china, so old links work and can be shared. old: [other names for a place]
 *   place         the place to start with; on.place(key) is called when another is chosen; frame.place(key), frame.state().place
 *   The world is a globe: there at is [longitude, latitude, zoom]. It has plants, pipelines, data centres and the page's own dots, rings and arrows; no flows or outages
 * THE FRAME:  update() all again; update('hour') map, card and slider only; view(key, layers), country(code): choose from the page, without calling on.*;
 *             state(), layers (the file with plants, or null), wait ('…' until it is here, '–' when it could not be loaded), outages(), map
 *
 * Rules kept here for every page: missing is grey, never zero; flows without figures are not drawn, and that is said; capacity from the old plant list
 * is never called production; outages are never added up; credits stand by the layers they belong to. */
(function (g) {
  'use strict';
  const M = g.NordlLivingMap; if (!M) return;
  const n0 = v => Math.round(v).toLocaleString('en-GB'), esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const tie = t => String(t).replace(/(\d) (?=(?:%|[GMTk]Wh?)(?![\w]))/g, '$1\u00a0');   // a number and its unit stay on one line
  const money = v => { const r = Math.round(v); return (r < 0 ? '−€' : '€') + n0(Math.abs(r)); }, pct = v => Math.round(v) + ' %';
  const power = mw => Math.abs(mw) < 999.5 ? [String(Math.round(mw)), 'MW'] : [Math.abs(mw) >= 9950 ? n0(mw / 1000) : (Math.round(mw / 100) / 10).toLocaleString('en-GB'), 'GW'], watts = mw => power(mw).join(' ');
  const priceMeans = when => `Market price${when ? ' ' + when : ''}, euro per MWh. €100 per MWh is 10 cents per kWh. Without tax and grid fees.`, cents = v => (Math.round(v) / 10).toFixed(1).replace('-', '−');   // €/MWh as cents per kWh
  const GREEN = ['#1b3950', '#1f5768', '#23787a', '#2f9a86', '#46b890'];
  const SCALES = {
    ren: { b: [0, 20, 40, 60, 80], c: GREEN, a: '0 %', z: '100 % renewable', s: pct, u: 'renewable share of the power each country makes', m: 'Wind, water, sun and biomass as a share of the power each country makes.' },
    price: { b: [-1e9, 0, 40, 80, 130], c: ['#2f6fc4', '#40526a', '#7a5c4c', '#a3503a', '#b8382c'], a: 'Below €0', z: '€130 or more per MWh', s: money, u: 'euro per MWh', m: priceMeans('') },
    demand: { b: [0, 5, 10, 20, 40], c: ['#1a3550', '#1d4a78', '#24629f', '#2f7cc4', '#4796e0'], a: '0 GW', z: '40 GW or more', s: v => watts(v * 1000), u: 'power used, in gigawatts (GW)', m: 'How much power each country uses at one moment. 1 GW is 1,000 MW.' },   // figures in GW
    co2: { b: [0, 50, 150, 300, 500], c: ['#2f3558', '#553f72', '#7f4b75', '#a95b66', '#c9744f'], a: '0 g', z: '500 g or more per kWh', s: v => Math.round(v) + ' g', u: 'grams of CO₂ per kWh, our estimate', m: 'Grams of CO₂ for each kWh a country makes. Our estimate.' },
    share: { b: [0, 5, 15, 30, 50], c: GREEN, a: '0 %', z: '50 % or more', s: pct, u: 'share of the power each country makes' },
    barrels: { b: [0, 100, 500, 1000, 5000], c: ['#33305e', '#4c3f86', '#6a52ad', '#8a6bcb', '#a98be0'], a: '0', z: '5,000 or more thousand barrels a day', s: v => n0(v) + ' kb/d', u: 'thousand barrels a day (kb/d)' }
  };
  // where a price area's own figure stands: [longitude, latitude], about the middle of the area
  const AREAS = { NO1: [10.6, 60.7], NO2: [7.7, 58.9], NO3: [10.4, 63.1], NO4: [17.2, 68.0], NO5: [6.6, 61.0], SE1: [20.0, 66.6], SE2: [15.6, 63.6], SE3: [15.4, 59.7], SE4: [14.4, 56.6], DK1: [9.1, 56.1], DK2: [11.9, 55.5],
    'IT-North': [9.8, 45.4], 'IT-Centre-North': [11.4, 43.4], 'IT-Centre-South': [13.4, 41.9], 'IT-South': [16.0, 40.9], 'IT-Calabria': [16.4, 39.0], 'IT-Sicily': [14.2, 37.5], 'IT-Sardinia': [9.1, 40.1] };
  const LAYERS = { plants: 'Power plants', flows: 'Power flows', pipes: 'Gas pipelines', centres: 'Data centres', outages: 'Outages now' }, FROMFILE = ['plants', 'pipes', 'centres'];
  const BASE = 'data/living-map-v1.json', DETAIL = 'data/living-map-layers-v1.json', WORLD = 'data/living-map-world-v1.json', SHAPES = 'data/living-map-shapes-v1.json';
  const PLAY = '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M5 2l13 8-13 8z"/></svg>', PAUSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M4 2h4v16H4zM12 2h4v16h-4z"/></svg>';
  const REGION = (() => { try { const d = new Intl.DisplayNames(['en'], { type: 'region' }); return k => d.of(k); } catch (_) { return k => k; } })(), nameOf = k => ({ GB: 'Great Britain', XK: 'Kosovo', TR: 'Turkey', BA: 'Bosnia and Herzegovina' })[k] || REGION(k);
  let made = 0;
  const own = path => fetch(path).then(r => r.ok ? r.json() : null).catch(() => null);
  function spark(a) {
    const v = a.filter(x => x != null); if (v.length < 2) return ''; const lo = Math.min(...v), hi = Math.max(...v), r1 = x => Math.round(x * 10) / 10; let d = '', on = false;
    a.forEach((x, i) => { if (x == null) { on = false; return; } d += (on ? 'L' : 'M') + r1(i / (a.length - 1) * 100) + ' ' + r1(27 - (x - lo) / (hi - lo || 1) * 24); on = true; });
    return `<svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
  }
  const figure = ([n, unit, text, o = {}]) => `<div><div class="nl-m-num">${o.least ? '<small>at least</small> ' : ''}${esc(n)}${unit ? `<small>${esc(unit)}</small>` : ''}</div><span>${esc(text)}</span>${o.spark ? spark(o.spark) : ''}</div>`;
  // a clock for pages that have no playback of their own. count hours, text(i or null), changed(): redraw the page's own parts
  function clock(count, text, changed) {
    let at = null, timer = null; const stop = () => { clearInterval(timer); timer = null; };
    const T = { count, frame: null, now: () => at, text: () => text(at), playing: () => !!timer, set(i) { stop(); at = i; T.tell(); }, tell() { if (T.frame) T.frame.update('hour'); if (changed) changed(at); },
      play() { if (timer) { stop(); T.tell(); return; } at = 0; timer = setInterval(() => { if (at >= T.count - 1) { stop(); at = null; } else at++; T.tell(); }, 700); T.tell(); } };
    return T;
  }

  function create(el, page) {
    const id = 'nl-m-' + ++made, views = page.views, keys = Object.keys(views), extra = page.extra || {}, names = { ...LAYERS, ...Object.fromEntries(Object.entries(extra).map(([k, e]) => [k, e.name])) };
    const F = {}, OUT = { api: null, doc: undefined, asked: false }; let base = null, detailed = null, world = null, V = '', P = '', on = new Set(), only = null, sel = '', asked = false, listed = '', worldAsked = false;
    const load = page.load || own, still = page.still || (() => g.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches), called = page.name || nameOf;
    // what counts: the place, then the view, then the page
    const spots = page.places ? page.places.items : {}, kinds = Object.keys(spots), spot = () => spots[P] || {}, has = n => spot()[n] !== undefined ? spot()[n] : views[V][n] !== undefined ? views[V][n] : page[n], ask = (n, ...a) => { const f = has(n); return typeof f === 'function' ? f(...a, F) : f; };
    const eu = () => has('area') !== 'world', scale = () => { const s = has('scale'); return !s ? null : typeof s === 'string' ? SCALES[s] : typeof s === 'function' ? s() : s; }, codes = () => { const c = ask('codes'); if (c) return c; if (eu()) return Object.keys(base ? base.at : {}); const all = Object.keys(world ? world.land : {}), part = has('part'); return part ? all.filter(k => world.part[k] === part) : all; };
    el.classList.add('nl-map'); if (page.small) el.classList.add('nl-m-small'); el.setAttribute('role', 'region'); el.setAttribute('aria-label', page.label || 'Energy map');
    const NEXT = '<button type="button" class="nl-m-next" aria-label="Show more buttons"><svg viewBox="0 0 24 24" width="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M9 5l7 7-7 7"/></svg></button>';
    el.innerHTML = `<div class="nl-m-stage"><canvas class="nl-m-canvas" role="img"></canvas><div class="nl-m-shade"></div>
<div class="nl-m-say"><h1 class="nl-m-h1"></h1><p class="nl-m-lead"></p><p class="nl-m-means"></p><p class="nl-m-fresh"></p><div class="nl-m-figs"></div><div class="nl-m-lost"></div>
<div class="nl-m-play"><button type="button"></button><input id="${id}-hour" type="range" min="0" step="1" aria-label="Hour shown on the map"><output for="${id}-hour"></output><p class="nl-m-mark" role="status"></p></div><div class="nl-m-key"></div></div>
<div class="nl-m-views" role="group" aria-label="${esc(page.places ? page.places.label || 'Choose a place' : '')}" data-row="places"${kinds.length < 2 ? ' hidden' : ''}>${kinds.map(k => `<button type="button" data-place="${esc(k)}">${esc(spots[k].name)}</button>`).join('')}${NEXT}</div>
<div class="nl-m-views" role="group" data-row="views" aria-label="Choose a map"${keys.length < 2 ? ' hidden' : ''}>${keys.map(k => `<button type="button" data-map="${esc(k)}">${esc(views[k].name)}</button>`).join('')}${NEXT}</div>
<div class="nl-m-ctl"><details class="nl-m-ly"><summary>Layers</summary><div>${Object.entries(names).map(([k, t]) => `<label><input type="checkbox" value="${esc(k)}">${esc(t)}</label>`).join('')}</div></details>
<div class="nl-m-zoom"><button type="button" data-zoom="1.5" aria-label="Zoom in">+</button><button type="button" data-zoom=".6667" aria-label="Zoom out">−</button><button type="button" data-zoom="0" aria-label="Show the whole map"><svg viewBox="0 0 24 24" width="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button></div></div>
<div class="nl-m-card"><select aria-label="Choose a country"></select><div class="nl-m-cardin" aria-live="polite"></div></div></div><div class="nl-m-tip" hidden></div>`;
    const $ = q => el.querySelector(q), canvas = $('.nl-m-canvas'), tip = $('.nl-m-tip'), list = $('.nl-m-card select'), bar = $('[data-row=views]'), row = $('[data-row=places]'), slide = $('.nl-m-play input'), go = $('.nl-m-play button'), text = (q, t0) => { const e = $(q), t = tie(t0); if (e.textContent !== t) e.textContent = t; };
    const put = (e, html0, after) => { const html = tie(html0); if (e.dataset.is === html) return; e.dataset.is = html; e.innerHTML = html; if (after) after(); };

    el.nordlFrame = F; const map = F.map = M.create(canvas, { still, foot: () => { const b = canvas.getBoundingClientRect().bottom; return Math.max(0, ...[bar, row].map(r => r.getBoundingClientRect()).filter(r => r.height).map(r => b - r.top + 6)); }, deep: d => { F.deep = d; if (Object.keys(extra).some(k => on.has(k))) update('hour'); }, pick: k => choose(k && k !== sel ? k : ''),
      about: k => { const L = scale(), v = L ? ask('value', k) : null; return `<b>${esc(called(k))}</b>${!L ? 'Click for all its figures' : v == null ? 'No figure' : (ask('least', k) ? 'At least ' : '') + esc(L.s(v))}`; },
      tip: (html, x, y) => { tip.hidden = !html; if (html) { tip.innerHTML = html; tip.style.left = Math.max(8, Math.min(g.innerWidth - 262, x + 14)) + 'px'; tip.style.top = Math.max(8, Math.min(g.innerHeight - tip.offsetHeight - 8, y + 14)) + 'px'; } } });
    // a row wider than its room ends in an arrow, until its last button is reached
    const edges = () => [bar, row].forEach(r => { const all = r.querySelectorAll('button:not(.nl-m-next):not([hidden])'), end = all[all.length - 1]; r.classList.toggle('more', !!end && end.getBoundingClientRect().right > r.getBoundingClientRect().right + 24); });
    [bar, row].forEach(r => { r.addEventListener('scroll', edges, { passive: true }); r.querySelector('.nl-m-next').addEventListener('click', () => r.scrollBy({ left: r.clientWidth * .7, behavior: still() ? 'auto' : 'smooth' })); }); new ResizeObserver(edges).observe(bar); new ResizeObserver(edges).observe(row);
    list.addEventListener('change', () => choose(list.value));
    bar.addEventListener('click', e => { const b = e.target.closest('[data-map]'); if (!b) return; view(b.dataset.map); if (page.on && page.on.view) page.on.view(V); if (sel) map.focus(sel); });
    row.addEventListener('click', e => { const b = e.target.closest('[data-place]'); if (!b) return; place(b.dataset.place); address(true); if (page.on && page.on.place) page.on.place(P); if (page.on && page.on.country) page.on.country(sel); });
    $('.nl-m-ly').addEventListener('change', e => { on[e.target.checked ? 'add' : 'delete'](e.target.value); if (e.target.value === 'plants') only = null; update('hour'); });
    $('.nl-m-zoom').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (+b.dataset.zoom) map.zoom(+b.dataset.zoom); else choose(''); });
    $('.nl-m-key').addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (b) has('choices').pick(b.dataset.pick); });
    el.addEventListener('keydown', e => { const d = e.target.closest('.nl-m-ly[open]'); if (d && e.key === 'Escape') { d.open = false; d.querySelector('summary').focus(); } });
    slide.addEventListener('input', () => { const i = +slide.value, T = has('time'); T.set(i >= T.count - 1 ? null : i); }); go.addEventListener('click', () => has('time').play());

    /* ---------- the files: countries first; plants, pipelines and data centres when the page is ready, or first used by visitors who save data ---------- */
    load(BASE, d => { base = d; update(); }).then(d => { if (d) base = d; else F.lost = true; update(); if (!d) return; const save = g.navigator.connection && g.navigator.connection.saveData; if (!save && page.detail !== false) (g.requestIdleCallback || (f => setTimeout(f, 300)))(detail); });
    function detail() { if (asked) return; asked = true; const got = d => { if (d) detailed = d; else if (!detailed) F.failed = true; update(); }; load(DETAIL, got).then(got); }
    function askOutages(again) {
      if (OUT.asked && !again) return; if (!OUT.asked) setInterval(() => { if (!document.hidden) askOutages(true); }, 1200000); OUT.asked = true;
      const read = () => { OUT.api = g.NordlLargeOutages; return OUT.api.load(u => fetch(u, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null)); };
      const script = g.NordlLargeOutages ? Promise.resolve() : new Promise((yes, no) => { const s = document.createElement('script'); s.src = 'outages-large.js'; s.onload = yes; s.onerror = no; document.head.append(s); });
      script.then(read).catch(() => null).then(d => { OUT.doc = d || OUT.doc || null; update(); });
    }
    // { summary (null while loading), plants, borders }: counts only; one unit can have several messages, so nothing is added up
    F.outages = () => { const O = OUT.api, d = OUT.doc; if (d === undefined) return { summary: null, plants: [], borders: [] }; if (!O || !d) return { summary: { known: false, line: 'The file with outages could not be loaded.' }, plants: [], borders: [] };
      return { summary: O.summary(d), plants: O.usable(d) ? O.placed(d) : [], borders: O.usable(d) ? O.borders(d).filter(b => b.list.some(o => o.now)) : [] }; };
    function rings() {
      const O = OUT.api, date = o => o.end && o.kind !== 'closed or long-term' ? `, until ${O.when(o.end)}` : '', colour = k => O.COLORS[k] || O.COLORS.closed;
      return F.outages().plants.map(p => { const a = p.list.filter(o => o.now); return { at: p.at, kind: 'ring', colour: colour(p.kind), html: `<b>${esc(p.name)}</b>${a.slice(0, 3).map(o => esc(`${O.KINDS[o.kind]}${o.mwOut != null ? `, ${n0(o.mwOut)} MW out` : ''}${date(o)}`)).join('<br>')}${a.length > 3 ? '<br>and more units' : ''}` }; });
    }

    /* ---------- choosing ---------- */
    // page.address 'region': the place stands in the address (?region=china), so it can be shared, and the browser's back button works
    function address(write) {
      if (!page.address) return; const u = new URL(g.location.href); if (!write) { const k = (u.searchParams.get(page.address) || '').toLowerCase(); return kinds.find(q => q === k || (spots[q].old || []).includes(k)); }
      u.searchParams.set(page.address, P); if (u.href !== g.location.href) g.history.pushState(null, '', u);
    }
    function place(k) { if (!spots[k]) return; const was = eu(); P = k; sel = ''; settle(); if (was !== eu()) map.set({ area: eu() ? 'europe' : 'world' }); if (has('at')) map.home(has('at')); update(); }
    let shown = ''; function reveal() {   // on phones the rows of buttons are wider than the screen: the chosen ones are brought into it
      if (shown === V + ' ' + P) return; const soft = shown && !still(); shown = V + ' ' + P; [bar, row].forEach(r => { const b = r.querySelector('[aria-pressed=true]'); if (b) r.scrollTo({ left: b.offsetLeft - r.clientWidth / 2 + b.offsetWidth / 2, behavior: soft ? 'smooth' : 'auto' }); }); }
    function settle() { on = new Set(has('layers') || []); only = has('only') || null; }
    function view(k, layers) { if (!views[k]) return; const was = V ? eu() : null; V = k; if (layers) { on = new Set(layers); only = null; } else settle(); if (was !== eu()) { sel = ''; map.set({ area: eu() ? 'europe' : 'world' }); } if (has('at') && !layers) map.home(has('at')); if (!layers) update(); }
    function choose(k) { country(k); if (page.on && page.on.country) page.on.country(sel); }
    function country(k) { sel = k || ''; if (sel) { map.focus(sel); if (eu()) { detail(); askOutages(); } } else map.home(); update('hour'); }

    /* ---------- drawing it all again ---------- */
    function update(part) {
      if (!V) return; const E = eu(), T = has('time'), hour = T ? T.now() : null;
      if (!E && !worldAsked) { worldAsked = true; const got = d => { if (d) { world = d; F.lost = false; } else if (!world || world.bare) F.lost = true; update(); }; load(WORLD, got).then(got);
        const first = d => { if (d && !world) { world = { ...d, bare: true, plants: [], pipes: [], centres: [] }; update(); } }; load(SHAPES, first).then(first); }   // the small file: the countries stand there while the large one is on its way
      if (E && base && FROMFILE.some(k => on.has(k))) detail(); if (E && on.has('outages')) askOutages();
      if (part !== 'hour') { const s = ask('say') || {}; text('.nl-m-h1', s.title || ''); text('.nl-m-lead', s.lead || ''); text('.nl-m-fresh', s.fresh || ''); text('.nl-m-means', ask('means') || (scale() || {}).m || ''); put($('.nl-m-figs'), (s.figs || []).slice(0, 4).map(figure).join('')); put($('.nl-m-lost'), (page.lost ? page.lost() : '') + (F.lost ? '<p>The map could not be loaded.</p>' : '')); }
      const C = codes(), known = C.join(); if (known !== listed) { listed = known; list.innerHTML = `<option value="">Choose a country</option>` + C.map(k => [k, called(k)]).sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join(''); }
      const L = scale(), colours = {}, labels = {}; if (L) C.forEach(k => { const v = ask('value', k); if (v == null) return; let i = 0; L.b.forEach((b, j) => { if (v >= b) i = j; }); colours[k] = L.c[i]; labels[k] = ask('written', k) || (ask('least', k) ? '≥ ' : '') + L.s(v); });
      const parts = {}, bare = has('numbers') === 'flows' && on.has('flows'); if (L && E && !bare) C.forEach(k => { const a = labels[k] != null && ask('parts', k); if (a && a.length > 1) parts[k] = { all: 'average ' + labels[k], at: a.map(q => [q[0], q[1], L.s(q[2])]) }; });
      const flows = E && on.has('flows') ? (ask('flows') || []).filter(f => f.mw >= .5) : [], marks = [...(E && on.has('outages') && OUT.api ? rings() : []), ...Object.entries(extra).flatMap(([k, e]) => on.has(k) ? e.marks(F) || [] : [])];
      map.set({ base, world, layers: detailed, area: E ? 'europe' : 'world', selected: sel, colours: L ? colours : null, labels: bare ? {} : labels, parts, numbers: bare ? 'all' : '', known: new Set(C), show: on, only, flows: flows.map(f => ({ ...f, text: watts(f.mw) })), marks });
      canvas.setAttribute('aria-label', `${E ? 'Energy map of Europe' : 'Map of the world'}: ${views[V].name}${T && hour != null ? ', ' + T.text() : ''}. Use the country list to read the figures as text.`);
      bar.querySelectorAll('[data-map]').forEach(b => b.setAttribute('aria-pressed', b.dataset.map === V)); row.querySelectorAll('[data-place]').forEach(b => b.setAttribute('aria-pressed', b.dataset.place === P)); $('.nl-m-ly').querySelectorAll('input').forEach(i => { i.checked = on.has(i.value); i.closest('label').hidden = !E && ['flows', 'outages'].includes(i.value); }); el.dataset.area = E ? 'europe' : 'world';
      reveal(); key(L, flows, T && hour != null); time(T, E); if (list.value !== sel) list.value = sel; card(T);
    }
    function time(T, E) {
      $('.nl-m-play').hidden = !T || !E || T.count < 2; if (!T) return; T.frame = F; const i = T.now(), end = Math.max(0, T.count - 1), v = i == null ? end : i, s = T.text(), p = String(!!T.playing());
      slide.max = end; if (+slide.value !== v) slide.value = v; slide.setAttribute('aria-valuetext', s); text('.nl-m-play output', s); text('.nl-m-mark', T.note ? T.note() : '');
      if (go.dataset.on !== p) { go.dataset.on = p; go.innerHTML = p === 'true' ? PAUSE : PLAY; go.setAttribute('aria-label', p === 'true' ? 'Pause' : `Play ${T.count} hours`); }
    }
    function key(L, flows, past) {   // what the colours and marks mean, what is missing, and whose data it is
      const K = [], notes = [], E = eu(), dots = a => `<div>${a.map(([x, t]) => `<span><i style="--c:${x}"></i>${esc(t)}</span>`).join('')}</div>`, p = t => { if (t) notes.push(`<p>${esc(t)}</p>`); }, now = t => { if (t) K.push(`<p>${esc(t)}</p>`); }, Q = has('choices');
      [Q, Q && Q.more && Q.more()].forEach(q => { if (q) K.push(`<div class="nl-m-seg" role="group" aria-label="${esc(q.label || 'What the map shows')}">${q.items.map(([k, t]) => `<button type="button" data-pick="${esc(k)}" aria-pressed="${k === q.now()}">${esc(t)}</button>`).join('')}</div>`); });
      if (L) { K.push(`<div class="nl-m-ramp"><span>${esc(L.a)}</span><b>${L.c.map(x => `<i style="background:${x}"></i>`).join('')}</b><span>${esc(L.z)}</span><span><i style="--c:#5d6b7a"></i>Grey: no figure</span></div>`); p(ask('note')); } else p(ask('note'));
      { const bare = has('numbers') === 'flows', many = bare || !!sel, N = [L && L.u && E && !(bare && flows.length) ? `In the countries: ${L.u}.` : L && L.u && !E ? `Colours: ${L.u}.` : '', flows.length ? `On the lines: power between countries, in GW or MW.${many ? bare && !sel ? ' Zoom in to see them all.' : '' : ' Numbers on the largest flows only.'}` : ''].filter(Boolean); if (N.length) K.push(`<p class="nl-m-nums">${esc(N.join(' '))}</p>`); }
      if (!E && on.has('plants') && F.layers) p(`Plants of ${F.layers.sources.plants.smallest} MW or more, from the ${F.layers.sources.plants.year} list.${closed(F.layers) ? ` ${closed(F.layers)} In other countries some may have closed.` : ''}`);
      {
        if (on.has('plants') && F.layers) K.push(dots(F.layers.fuels.map((f, i) => [M.FUEL[i], f]).filter((q, i) => !only || only.includes(i))));
        if (E && on.has('flows')) { if (flows.length) p('Dots: power between countries, not the real route of a line.'); now(has('flowNote') ? ask('flowNote', flows.length) || '' : flows.length ? '' : past ? 'No flow figures for this hour, so no lines are drawn.' : 'We have no flow figures now, so no lines are drawn.'); }
        if (on.has('pipes')) p('Pipelines: Global Energy Monitor, simplified routes.'); if (on.has('centres')) p('Data centres: © OpenStreetMap contributors, not a full list.');
        if (E && on.has('outages') && OUT.api) K.push(dots(Object.entries(OUT.api.KINDS).map(([k, t]) => [OUT.api.COLORS[k] || OUT.api.COLORS.closed, t])));
        if (E && F.failed && FROMFILE.some(k => on.has(k))) now('Plants, pipelines and data centres could not be loaded.');
        Object.entries(extra).forEach(([k, e]) => { if (!on.has(k)) return; if (e.key) K.push(dots(e.key)); p(e.note); });
      }
      const box = $('.nl-m-key'), a = document.activeElement, had = a && box.contains(a) && a.dataset.pick, open = !!box.querySelector('details[open]'); if (notes.length) K.push(`<details><summary>About this map</summary><div>${notes.join('')}</div></details>`); put(box, K.join(''), () => { const d = box.querySelector('details'); if (d) d.open = open; const b = had && box.querySelector(`[data-pick="${had}"]`); if (b) b.focus(); });
    }

    /* ---------- the card of one country: what the page knows, joined with plants, data centres and outages ---------- */
    function card(T) {
      const box = $('.nl-m-cardin'), opened = [...box.querySelectorAll('details[open]')].map(d => d.dataset.t), show = html => put(box, html, () => box.querySelectorAll('details').forEach(d => { if (opened.includes(d.dataset.t)) d.open = true; }));
      const fold = a => a && a[1] ? `<details class="nl-m-more" data-t="${esc(a[0])}"><summary>${esc(a[0])}</summary>${a[1]}</details>` : '', part = (t, a) => a && a.length ? `<h2>${t}</h2><dl>${a.map(([n, mw]) => `<dt>${esc(n)}</dt><dd>${watts(mw)}</dd>`).join('')}</dl>` : '';
      const more = sel ? '' : ask('intro') || ''; if (!sel) return show(`<p>${eu() ? 'Tap the map or use the list to see how a country’s energy hangs together.' : 'Tap a country or use the list to see its figures.'}</p>${Array.isArray(more) ? fold(more) : more}`);
      const x = ask('country', sel) || {}, H = [], now = x.now !== false; if (x.html) H.push(x.html);
      if (x.figs && x.figs.length) H.push(`<div class="nl-m-trio">${x.figs.slice(0, 3).map(figure).join('')}</div>`);
      const mix = (x.mix || []).filter(q => q[1] > 0).sort((a, b) => b[1] - a[1]), all = mix.reduce((a, q) => a + q[1], 0), say = q => esc(q[0]) + ' ' + pct(q[1] / all * 100);
      if (all) H.push(`<h2>${esc(x.mixTitle || 'Produced')}</h2><div class="nl-m-mix" role="img" aria-label="${mix.map(say).join(', ')}">${mix.map(q => `<i style="flex:${Math.round(q[1] / all * 1000)};background:${q[2]}"></i>`).join('')}</div><p>${mix.slice(0, 3).map(say).join(', ')}.${x.mixNote ? ' ' + esc(x.mixNote) : ''}</p>`);
      (x.lists || []).forEach(([t, a]) => { if (a.length) H.push(`<h2>${esc(t)}</h2><dl>${a.map(([n, v]) => `<dt>${esc(n)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`); }); (x.notes || []).forEach(t => { if (t) H.push(`<p>${esc(t)}</p>`); }); H.push(part('Power coming in from', x.in) + part('Power going out to', x.out) || (String(x.noFlows || '').trim() ? `<h2>Across its borders</h2><p>${esc(x.noFlows)}</p>` : ''));
      if (now) H.push(stands(sel)); (x.more || []).forEach(a => H.push(fold(a))); if (x.foot) H.push(x.foot); show(H.join(''));
    }
    // US plants that have closed since the list was made are not in the file; the source is the US energy agency's own register
    const closed = L => { const q = L.sources.plants.closed; return q ? `${n0(q.plants)} US plants that the US energy agency (EIA) lists as closed are left out (${new Date(q.release + '-15').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}).` : ''; };
    function stands(k) {
      const N = F.layers, H = [], T = N && N.totals; if (!N) H.push(`<p>${F.wait === '–' ? 'Plants and data centres could not be loaded.' : 'Loading plants and data centres…'}</p>`);
      else { const P = N.plants.filter(q => q[5] === k), n = N.centres.filter(q => q[2] === k).length; const named = P.slice(-3).reverse().filter(q => q[4]); if (P.length || (T && T[k])) H.push(`<h2>Its power plants</h2><p>${T ? `${n0(T[k][0])} plants with ${watts(T[k][1])}` : watts(P.reduce((a, q) => a + q[2], 0))} capacity in the ${N.sources.plants.year} list.${named.length ? ` Largest: ${named.map(q => esc(q[4])).join(', ')}.` : ''}${k === 'US' && closed(N) ? ' ' + closed(N) : ''}</p>`);
        H.push(`<h2>Data centres</h2><p>${n ? n0(n) + ' mapped by OpenStreetMap volunteers.' : 'None mapped. That does not mean there are none.'}</p>`); }
      return H.join('') + (eu() ? '<h2>Out of service now</h2>' + outOf(k) : '');
    }
    function outOf(k) {
      const O = OUT.api; if (OUT.doc === undefined) return '<p>Loading the outages…</p>'; if (!O || !OUT.doc || !O.usable(OUT.doc)) return '<p>We don’t know right now.</p>';
      const a = O.covered(OUT.doc).find(q => q.code === k), n = F.outages().plants.filter(p => p.country === k).length, B = a ? a.borders.filter(b => b.list.some(o => o.now)).length : 0, unknown = !a || ['no source', 'not read'].includes(a.state), rest = a ? a.list.filter(o => o.now).length : 0;
      const say = [n ? `${n} large power plant${n === 1 ? '' : 's'} with a unit out.` : '', rest ? `${rest} more report${rest === 1 ? '' : 's'} about units we cannot place.` : '', B ? `A line or transformer out on ${B} border${B === 1 ? '' : 's'}.` : ''].filter(Boolean).join(' ');
      return `<p>${say || (unknown ? 'We have no source that could be read for this country.' : 'No outages reported' + (a.state === 'part' ? ' in the part that was read' : '') + '.')} Source: ENTSO-E.</p>`;
    }
    Object.defineProperty(F, 'layers', { get: () => eu() ? detailed : world && !world.bare ? world : null }); Object.defineProperty(F, 'wait', { get: () => (eu() ? F.failed : F.lost) ? '–' : '…' });
    Object.assign(F, { update, view, country, place: k => { place(k); address(true); }, element: el, state: () => ({ view: V, place: P, on: [...on], only, country: sel }) });
    P = address() || page.place || kinds[0] || ''; if (page.address) g.addEventListener('popstate', () => { const k = address() || kinds[0]; if (k !== P) { place(k); if (page.on && page.on.place) page.on.place(P); } }); view(page.start || keys[0]); return F;
  }
  /* The places every page shares, with the names today's addresses use: { items: NordlMapFrame.places('world', 'europe', 'china') }. A page can add to each */
  const PLACES = { world: { name: 'World', area: 'world', at: [12, 30, 1] }, europe: { name: 'Europe', area: 'europe' }, 'north-america': { name: 'North America', area: 'world', at: [-97, 40, 1.9], part: 'North America' }, 'south-america': { name: 'South America', area: 'world', at: [-60, -18, 1.6], part: 'South America' },
    asia: { name: 'Asia', area: 'world', at: [95, 28, 1.6], part: 'Asia' }, china: { name: 'China', area: 'world', at: [104, 34, 2.6], codes: ['CN'] } };
  const places = (...k) => Object.fromEntries((k.length ? k : Object.keys(PLACES)).map(q => [q, { ...PLACES[q] }]));
  // why a country has no hourly price: the reasons stand in prices-answer.js, for the pages that load it. '' when there is none
  const noPrice = k => (g.NordlPriceRules && g.NordlPriceRules.NONE && g.NordlPriceRules.NONE[k]) || '';
  g.NordlMapFrame = { create, noPrice, clock, places, SCALES, LAYERS, AREAS, priceMeans, cents, money, power, watts, nameOf };
})(window);
