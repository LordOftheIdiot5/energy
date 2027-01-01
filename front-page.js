/* Nordl Energy front page, new look (27 Dec 2026): what the large map shows here, and the order of what follows.
 * overview-v2.js reads the data, holds every rule (shares, ages, joined sources, missing countries) and draws the cards. It calls draw() here
 * for the page, and step() for each hour of the playback. This file makes no European totals or shares of its own.
 * The map area itself is map-frame.js, the same on every page; front-text.js has the sentences. */
(function (g) {
  'use strict';
  const X = g.OvInsights, W = g.NordlFrontText, M = g.NordlMapFrame, E = g.NordlMapExtras;
  if (!X || !W || !M || !E || /[?&]old=1(&|$)/.test(g.location.search)) return;   // overview-v2.js then draws the page as before
  // the World button: its choices, and the small second choice under two of them. Lights and lines have no colours by country
  const WORLD = [['plants', 'Power plants'], ['shares', 'Renewables'], ['pipes', 'Gas pipelines'], ['cables', 'Sea cables'], ['lines', 'Power lines'], ['oil', 'Oil']], UNDER = { shares: [['ws', 'Wind and sun'], ['wind', 'Wind'], ['solar', 'Sun']], oil: [['crude', 'Crude oil'], ['refining', 'Refining']] };
  const OIL = ['crude', 'refining'], OF = { price: 'prices', ren: 'ren', demand: 'demand', co2: 'co2', gas: 'gas' };
  const MIX = { wind: ['Wind', '#159a86'], nuclear: ['Nuclear power', '#b8408a'], hydro: ['Hydropower', '#2b78d0'], solar: ['Solar power', '#d99a12'], biomass: ['Biomass', '#5d8f3a'], gas: ['Gas', '#d0572f'], coal: ['Coal', '#6b5a4a'], other: ['Other sources', '#8696a6'] };
  const REPORT_MS = X.REPORT_HOURS * 3600e3, r1 = v => Math.round(v * 10) / 10, n0 = v => Math.round(v).toLocaleString('en-GB'), $ = (c, q) => c.root.querySelector(q);
  // layer: what overview-v2.js colours by. A view without a scale keeps its countries without colours
  const VIEWS = {
    overview: { name: 'Overview', layer: 'ren', layers: ['plants', 'flows'], at: 'all', fresh: true }, plants: { name: 'Plants', layer: 'ren', layers: ['plants'], at: 'all' },
    flows: { name: 'Flows', layer: 'price', scale: 'price', numbers: 'flows', layers: ['flows'], at: 'all', fresh: true }, prices: { name: 'Prices', layer: 'price', scale: 'price', layers: ['flows'], at: 'all', fresh: true },
    ren: { name: 'Renewables', layer: 'ren', scale: 'ren', layers: [], at: 'all', fresh: true }, demand: { name: 'Demand', layer: 'demand', scale: 'demand', layers: [], at: 'all', fresh: true }, co2: { name: 'CO₂', layer: 'co2', scale: 'co2', layers: [], at: 'all', fresh: true },
    gas: { name: 'Gas', layer: 'ren', layers: ['pipes', 'plants'], only: [4], at: 'all' }, centres: { name: 'Data centres', layer: 'ren', layers: ['centres', 'flows'], at: [270, 600, 2] },
    outages: { name: 'Outages', layer: 'ren', layers: ['outages'], at: 'all' }, internet: { name: 'Internet', layer: 'ren', layers: ['cables', 'masts'], at: 'all' }, world: { name: 'World', layer: 'ws', layers: ['plants'], area: 'world' }
  };
  const BESIDE = ['UA', 'TR', 'MD', 'BA', 'XK', 'MT', 'AL'];   // countries beside the ones with figures: their borders are drawn, so they can be chosen too
  const WHAT = { ws: 'Wind and sun as a share of the power each country makes, in the newest month we have.', wind: 'Wind as a share of the power each country makes, in the newest month we have.', solar: 'Sun as a share of the power each country makes, in the newest month we have.', crude: 'Crude oil produced, in thousand barrels a day (kb/d).', refining: 'Crude oil refined, in thousand barrels a day (kb/d).' };
  let last = null, frame = null, kind = 'plants', extras = null;

  /* ---------- the page: built once, then filled again at every change ---------- */
  const PAGE = `<section class="fp-map"></section>
<section class="fp-band"><div class="fp-in fp-why"><div><h2 class="fp-whyh"></h2><p class="fp-big"></p><p class="fp-src"></p></div><div class="fp-vs"></div></div></section>
<section class="fp-band fp-soft fp-brief" aria-labelledby="fp-today" hidden><div class="fp-in"></div></section>
<section class="fp-band fp-marks" hidden><div class="fp-in"><h2>Hours worth a look</h2><p class="fp-big">Choose one to see it on the map.</p><div class="fp-hours"></div></div></section>
<section class="fp-band fp-soft"><div class="fp-in fp-gasuse"></div></section>
<section class="fp-band"><div class="fp-in fp-cuts"><div><h2>Power cuts now in the UK, Finland and part of Norway</h2><div class="ov2-cuts" aria-live="polite"><p>Loading the power cuts…</p></div></div><div class="ov2-cutzoom"></div></div></section>
<section class="fp-band fp-soft"><div class="fp-in"><h2>Europe’s power and gas in detail</h2><div class="fp-cards"></div><p class="ov2-src fp-src"></p></div></section>
<div class="ov2-tip" role="status" hidden></div>`;

  function draw(c, facts) {
    const { root, st } = c; last = facts;
    if (!frame || !root.contains(frame.element)) { root.classList.add('fp'); root.innerHTML = PAGE; build(c); }
    if (st.view === 'europe' || st.ember) c.mapItems();   // the lists of highest and lowest are made from these
    follow(c); frame.update();
    if (st.view !== 'europe') return;   // the rest of the page is about Europe now and stays as it is
    why(c); brief(c); marks(c); gasUse(c);
    $(c, '.ov2-cutzoom').innerHTML = c.cutZoom(); if (st.cuts) $(c, '.ov2-cuts').innerHTML = c.cutLine();
    $(c, '.fp-cards').innerHTML = facts.cards(facts.T); $(c, '.ov2-src').innerHTML = c.sources();
  }
  const step = c => { if (frame) frame.update('hour'); };
  // a link in the briefing, a chosen hour or the playback can ask for a layer or an hour: the button that fits is then the chosen one
  function follow(c) {
    const { st } = c, at = frame.state();
    if (st.view === 'world') { if (at.view !== 'world') { if (st.layer !== 'ws') show(OIL.includes(st.layer) ? 'oil' : 'shares'); frame.view('world'); } }
    else {
      if (at.view === 'world' || VIEWS[at.view].layer !== st.layer) frame.view(OF[st.layer] || 'ren'); if (st.layer === 'gas') st.layer = 'ren';
      const now = frame.state(); if (st.hour != null && !VIEWS[now.view].scale) frame.view('ren', now.on.includes('flows') ? ['flows'] : []);   // an hour has colours, so a map without them gives way
    }
    if ((st.sel || '') !== frame.state().country) frame.country(st.sel);
  }
  // one of the choices of the World button. The lights and lines of the others go away
  let world = null; function show(k) { kind = k; world.layers = UNDER[k] ? [] : [k]; }
  function build(c) {
    const { root, st } = c, europe = () => st.view === 'europe', H = () => st.d.hours, price = () => VIEWS[frame.state().view].layer === 'price';
    const views = Object.fromEntries(Object.entries(VIEWS).map(([k, v]) => [k, { ...v, say: f => ({ ...said(c, k, f), fresh: v.fresh && last.fr ? last.fr.text : '' }), value: q => { const b = v.layer === 'price' && q === 'GB' && britain(c); return b ? b.eur : c.valueOf(q, v.layer); }, written: v.layer === 'price' ? q => { const b = q === 'GB' && britain(c); return b ? b.map : ''; } : null, least: q => v.layer === 'ren' && !!c.least(q), means: v.scale === 'price' ? () => (k === 'flows' ? 'The colours show the price. ' : '') + M.priceMeans(st.hour != null ? 'in the hour shown' : 'this hour') : null, parts: v.scale === 'price' ? q => zonesAt(c, q, st.hour != null ? H()[st.hour] : st.d.nowKey).filter(z => M.AREAS[z.zone]).map(z => [...M.AREAS[z.zone], z.eur]) : null,
      note: v.layer === 'price' ? () => 'Colour: the average of the country’s price zones.' + (britain(c) ? ' Great Britain: an index of short-term trades, not a day-ahead price.' : '') : '' }]));
    extras = E.create(c.load, () => { if (frame) frame.update(); }); world = views.world; show('plants'); const lit = () => !UNDER[kind];
    views.world.means = () => lit() ? '' : WHAT[st.layer] || '';
    Object.assign(views.world, { codes: null, scale: () => lit() ? null : M.SCALES[OIL.includes(st.layer) ? 'barrels' : 'share'], value: q => europe() ? null : c.valueOf(q), least: null, note: () => lit() ? (kind === 'pipes' ? 'Oil pipelines are not on this map: we have no list of them for the whole world.' : '') : OIL.includes(st.layer) ? 'Source: JODI Oil World Database.' : 'Source: Ember, CC BY 4.0.',
      choices: { label: 'What the world map shows', items: WORLD, now: () => kind, more: () => UNDER[kind] ? { label: kind === 'oil' ? 'Which part of the oil trade' : 'Which kind of power', items: UNDER[kind], now: () => st.layer } : null,
        pick: l => { const in1 = Object.keys(UNDER).find(k => UNDER[k].some(q => q[0] === l)); show(in1 || l); frame.view('world'); c.show('world', in1 ? l : UNDER[l] ? UNDER[l][0][0] : 'ws'); } } });
    const fibre = () => extras.doc('fibre');   // Eurostat's figures are for a year, so this map has no hours
    Object.assign(views.internet, { time: null, least: null, written: null, parts: null, scale: () => FIBRE, codes: () => { const d = fibre(); return d ? E.have(d).map(r => r.code) : Object.keys(st.geo.europe.anchors); }, value: k => { const d = fibre(); return d ? E.reach(d, k) : null; },
      note: () => 'Fibre: Eurostat, share of homes that can get it. We show no internet outages, because we have no source with clear terms.', means: () => 'Homes that can get fibre, as a share of all homes.', country: k => online(c, k), intro: () => ONLINE });
    const play = { get count() { return H().length; }, now: () => st.hour, playing: () => !!st.timer, set: i => c.hour(i), play: () => c.play(),
      text: () => st.hour != null ? c.wl(H()[st.hour]) + ' UTC' : (frame && price() && last.Z.length ? 'Prices: this hour.\nPower flows: latest figures' + (last.old ? ', around ' + last.old.at : '') : last.old ? 'Latest figures, around ' + last.old.at : 'Latest figures') + (st.timer ? '' : `.\nPress play for ${H().length} hours`),
      note() { if (st.timer) return ''; if (st.left && st.hour == null) return c.leftText(); const m = st.hour != null && (st.marks || []).find(x => x.i === st.hour); return m ? m.detail + '.' : europe() && frame && price() ? c.priceNote().replace(/<[^>]+>/g, '').replace(/&[^;]+;/g, ' ') : ''; } };
    frame = api.frame = M.create($(c, '.fp-map'), { label: 'Europe’s energy now', views, codes: () => Object.keys(st.geo.europe.anchors).concat(BESIDE.filter(k => !st.geo.europe.anchors[k])), name: c.nameOf, load: c.load, still: c.reduceMotion, lost: c.lostFiles, time: play,
      flows: () => links(c, st.hour).F, flowNote: n => { const most = links(c, st.hour).most; return n && n >= .9 * most ? '' : W.flows(n, most, st.hour != null).replace('Lines: power between countries. ', ''); },
      extra: extras.extra,
      intro: () => st.timer ? '' : !europe() && lit() ? largest(c) : !europe() && !st.ember ? '' : [europe() ? 'Highest and lowest' : 'Highest, lowest and the US grid', c.overviewPanel(last.T)], country: k => europe() ? country(c, k) : { html: c.sidePanel(last.T) },
      on: { view: k => { if (k === 'world') show('plants'), frame.view('world'); c.show(k === 'world' ? 'world' : 'europe', VIEWS[k].layer); }, country: k => { st.sel = k || null; frame.update('hour'); } } });
    root.addEventListener('click', e => { if (e.target.closest('.fp-hours [data-hour]')) frame.element.scrollIntoView({ behavior: c.reduceMotion() ? 'auto' : 'smooth', block: 'start' }); });
  }

  /* ---------- the Internet button, and the lights and lines of the World button ---------- */
  const FIBRE = { b: [0, 45, 60, 75, 90], c: M.SCALES.ren.c, a: 'Under 45 %', z: '90 % or more', s: v => Math.round(v) + ' %', u: 'share of homes that can get fibre' }, ONLINE = '<p><a href="internet.html">More about internet and mobile</a></p>';
  function online(c, k) {
    const d = extras.doc('fibre'), p = v => v == null ? ['–', '', ''] : [E.one(v), '%', '']; if (!d || E.reach(d, k) == null) return { now: false, notes: [d ? `Eurostat has no fibre figure for ${W.the(c.nameOf(k))}.` : extras.gone('fibre') ? 'The figures could not be loaded.' : 'Loading the figures.'], foot: ONLINE };
    const cell = (tech, where, text) => { const q = p(E.reach(d, k, tech, where)); q[2] = text; return q; };
    return { now: false, figs: [cell('fibre', 'total', 'homes with fibre'), cell('fibre', 'rural', 'fibre, rural homes'), cell('5g', 'total', 'homes with 5G')], notes: [`Share of homes that can get it, ${E.last(d)}. Source: Eurostat.`], foot: ONLINE };
  }
  const L0 = f => f && f.layers && f.layers.totals ? f.layers : null, wait = f => (f && f.wait === '–' ? 'The map file could not be loaded.' : 'Loading world data…');
  const listed = (c, f) => { const L = L0(f); return L ? E.plantsSay(L.totals, L.sources.plants.year, L.sources.plants.smallest, k => W.the(c.nameOf(k))) : null; };
  const largest = c => { const s = kind === 'plants' && listed(c, frame); return s ? ['The ten countries that can make most', `<dl>${s.rank.map(([n, v]) => `<dt>${c.esc(n)}</dt><dd>${v}</dd>`).join('')}</dl><p>Full power of all plants in the list, not what they make now.</p>`] : ''; };
  function lights(c, f) {
    if (kind === 'plants') return listed(c, f) || { title: 'The world’s power plants', lead: wait(f) };
    if (kind === 'pipes') return { title: 'Gas pipelines that cross the world', lead: L0(f) ? 'Pipelines that were reported as working when the list was made. They show the way of the gas, not how much goes through.' : wait(f), figs: L0(f) ? [[n0(L0(f).pipes.length), '', 'lines on this map']] : [] };
    const d = extras.doc(kind), title = kind === 'cables' ? 'Internet cables on the sea floor' : 'The largest power lines in the world'; if (!d) return { title, lead: extras.gone(kind) ? 'The map file could not be loaded.' : 'Loading world data…' };
    const s = kind === 'cables' ? E.cablesSay(d) : E.linesSay(d); return s.km ? { ...s, figs: [[n0(Math.round(s.km.reduce((a, b) => a + b, 0) / 1e4) * 1e4), 'km', 'of lines on this map']] } : s;
  }

  /* ---------- headline, short text, figures ---------- */
  function given(c) {
    const { st } = c, { T, S, Z, noEU, old, part, late, nz } = last, own = part || st.d.same;
    const now = part ? part.enough ? c.europeNow(part.codes) : null : T, H = S.filter(s => s.ren != null);
    return { n: T.n, of: T.of, late, ren: T.ren, groups: T.groups, old, lost: noEU, zones: Z, allZones: nz, line: now && now.ren != null && own.enough && H.length ? { n: own.n, whole: own.whole, hours: H, ren: now.ren, groups: now.groups } : null };
  }
  function said(c, V, f0) {   // { title, lead, figs } of the button chosen
    const { st } = c, { T, S, Z, nz, noEU } = last, L = f0.layers, wait = f0.wait, codes = Object.keys(st.geo.europe.anchors), year = L ? L.sources.plants.year : 2021;
    const rows = l => codes.map(k => ({ k, name: c.nameOf(k), v: c.valueOf(k, l), least: l === 'ren' && !!c.least(k) })).filter(r => r.v != null).sort((a, b) => b.v - a.v), ends = a => a.length > 4 ? a.slice(0, 2).concat(a.slice(-2)) : a;
    const fig = unit => r => [n0(r.v), unit, r.name, { least: r.least }], count = f => L ? n0(L.plants.filter(f).length) : wait;
    if (V === 'overview') { const f = given(c), gone = 'could not be loaded', avg = Z.length ? Z.reduce((a, z) => a + z.eur, 0) / Z.length : null, without = c.noUse(), use = noEU ? null : T.load;
      return { title: W.headline(f), lead: W.lead(f), figs: [[T.ren == null ? '–' : n0(T.ren), T.ren == null ? '' : '%', noEU ? gone : 'renewable', { spark: S.map(s => s.ren) }], [avg == null ? '–' : W.eur(avg), '', avg == null ? 'no prices for this hour' : `per MWh, average of ${Z.length} price zones`, { spark: S.map(s => s.price) }],
        [...(use == null ? ['–', ''] : M.power(use)), noEU ? gone : `used in ${T.nLoad} countries${without ? `, not known for ${without}` : ''}`, { spark: S.map(s => s.gw) }], [T.co2 == null ? '–' : n0(T.co2), T.co2 == null ? '' : 'g', noEU ? gone : 'CO₂ per kWh, our estimate', { spark: S.map(s => s.co2) }]] }; }
    if (V === 'plants') return { ...W.plants(year), figs: [[count(() => true), '', 'power plants'], [L ? n0(L.plants.reduce((a, p) => a + p[2], 0) / 1000) : wait, L ? 'GW' : '', `capacity in the ${year} list, not today’s production`], [count(p => p[3] === 0), '', 'wind farms'], [count(p => p[3] === 3), '', 'nuclear plants']] };
    if (V === 'flows') { const { F, most } = links(c, null), N = F.map(f => ({ ...f, from: c.nameOf(f.from), to: c.nameOf(f.to) })).sort((a, b) => b.mw - a.mw);
      return { ...W.moving(N, most), figs: N.slice(0, 3).map(f => [...M.power(f.mw), `${f.from} to ${f.to}`]).concat(N.length ? [[N.length, '', 'links with power moving']] : []) }; }
    if (V === 'prices') return { ...W.prices(Z, nz, !!britain(c)), figs: ends(Z).map(z => [W.eur(z.eur), '', `per MWh, ${z.name}`]) };
    if (V === 'ren') { const R = rows('ren'); return { ...W.renewables(R), figs: ends(R.filter((r, i) => i < 2 || !r.least)).map(fig('%')) }; }
    if (V === 'demand') { const R = rows('demand'); return { ...W.demand(R.map(r => ({ ...r, v: r.v * 1000 })), codes.length), figs: R.slice(0, 4).map(r => [...M.power(r.v * 1000), r.name]) }; }
    if (V === 'co2') { const R = rows('co2'); return { ...W.co2(R), figs: ends(R).reverse().map(fig('g')) }; }
    if (V === 'gas') { const s = st.gas && st.gas.supply, all = s ? s.lng + s.outside + s.storage + s.production : 0, day = s ? g.NordlGasUse.nice(s.d) : '';
      return { ...W.gas(year), figs: (all > 0 ? [[n0(s.outside / all * 100), '%', `of the supply by pipeline from outside, gas day ${day}`], [n0(s.lng / all * 100), '%', 'from LNG terminals, the same day']] : []).concat([[L ? n0(L.sources.pipes.pipelines) : wait, '', 'pipelines in operation on the map'], [count(p => p[3] === 4), '', `gas power plants in the ${year} list`]]) }; }
    if (V === 'centres') { const by = {}; if (L) L.centres.forEach(p => { by[p[2]] = (by[p[2]] || 0) + 1; }); return { ...W.centres(), figs: [[L ? n0(L.centres.length) : wait, '', 'data centres on this map']].concat(Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => [n, '', 'mapped in ' + W.the(c.nameOf(k))])) }; }
    if (V === 'outages') { const { summary: s, plants: P, borders: B } = f0.outages();
      return { ...W.outages(s), figs: s && s.known ? [[P.length, '', 'large power plants with a unit out'], [P.filter(p => p.kind === 'fault').length, '', 'of them with a fault'], ...(P.length ? [[...M.power(Math.max(...P.map(p => p.big))), 'the largest single report']] : []), [B.length, '', 'borders with a line or transformer out']] : [] }; }
    if (V === 'internet') { const d = extras.doc('fibre'); return d ? E.saysFibre(d, W.the) : { title: 'Fibre to homes in Europe', lead: extras.gone('fibre') ? 'The figures could not be loaded.' : 'Loading the figures…' }; }
    if (V === 'world' && !UNDER[kind]) return lights(c, f0);
    if (OIL.includes(st.layer)) { const n = (st.items || []).length; return { title: st.layer === 'crude' ? 'Where the world’s crude oil is produced' : 'Where the world’s crude oil is refined', lead: st.ember && n ? `The newest month each of ${n} countries has reported to JODI. Months differ from country to country.` : 'Loading world data…' }; }
    if (!st.ember || st.view !== 'world') return { title: 'Power from wind and sun, country by country', lead: 'Loading world data…' };
    const w = W.world(Object.values(st.ember), st.layer), at = k => { const e = st.ember[k]; return e && e[st.layer] != null ? [[n0(e[st.layer]), '%', `in ${W.the(e.name)}, ${W.month(e.period)}`]] : []; };
    return { title: w.title, lead: w.lead, figs: [...(w.rows.length > 2 ? [[w.rows.filter(r => r[st.layer] >= 30).length, `of ${w.rows.length}`, 'countries at 30 % or more']] : []), ...at('CN'), ...at('US'), ...at('IN')] };
  }

  /* ---------- flows, and what the card says about one country ---------- */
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
  // the price of each zone in a country at one hour, cheapest first
  function zonesAt(c, k, h) { const d = c.st.d; return Object.values(d.zinfo).filter(z => z.country === k && d.zh[z.zone] && d.zh[z.zone][h] != null).map(z => ({ zone: z.zone, name: z.name || z.zone, eur: d.zh[z.zone][h] })).sort((a, b) => a.eur - b.eur); }
  function zonesOf(c, k, h) { const d = c.st.d; return Object.values(d.zinfo).filter(z => z.country === k && d.zh[z.zone] && d.zh[z.zone][h] != null).map(z => d.zh[z.zone][h]).sort((a, b) => a - b); }
  // Great Britain has an index of short-term trades. It has the hour that runs now only, and is never in the lists, rankings or averages (gb-index.js)
  const britain = c => (c.st.hour == null && g.NordlBritain && c.st.en ? g.NordlBritain.mark(c.st.en, Date.now()) : null);
  // a country with figures missing: what we have, and what we do not have
  function known(c, k, { p, r, d, groups, F, h }) {
    const near = [...new Set(F.filter(f => f.from === k || f.to === k).map(f => c.nameOf(f.from === k ? f.to : f.from)))].sort(), when = h ? 'for this hour' : 'now', made = groups && Object.keys(groups).length;
    const no = [p == null && (k === 'GB' && britain(c) ? 'a day-ahead price' : 'the market price'), !made && 'what its power plants make', made && r == null && 'the renewable share', d == null && 'how much power it uses'].filter(Boolean); if (!no.length) return '';
    const yes = [p != null ? 'the market price' : k === 'GB' && britain(c) && 'an index of short-term trades', made && 'what its power plants make', d != null && 'how much power it uses', near.length && `the power across its border${near.length > 1 ? 's' : ''} with ${W.list(near)}`].filter(Boolean);
    return `${yes.length ? `We know ${W.list(yes)}.` : ''} Missing ${when}: ${W.list(no)}. Our sources have no figure${no.length > 1 ? 's' : ''} for that, so we show none.${p == null && M.noPrice(k) ? ` About the price: ${M.noPrice(k)}` : ''}`.trim();
  }
  function country(c, k) {
    const { st } = c, h = st.hour != null ? st.d.hours[st.hour] : null, F = links(c, st.hour).F, x = st.d.C[k], v = l => c.valueOf(k, l), gone = c.lostHere(k), p = v('price'), r = v('ren'), d = v('demand'), groups = h ? x && x.byHour[h] && x.byHour[h].groups : x && x.groups;
    const age = h ? '' : x && x.time && c.ageNote(x.time), Z = zonesOf(c, k, h || st.d.nowKey), way = (q, o) => F.filter(f => f[q] === k).sort((a, b) => b.mw - a.mw).map(f => [c.nameOf(f[o]), f.mw]);
    const B = k === 'GB' ? britain(c) : null; return { now: !h, figs: [B ? B.fig : [p == null ? '–' : W.eur(p), '', p == null ? 'price not known' : Z.length > 1 ? 'per MWh, average' : 'per MWh'], r == null ? ['–', '', gone ? 'could not be loaded' : 'mix not known'] : [(c.least(k) ? '≥ ' : '') + n0(r), '%', c.least(k) ? 'renewable, at least' : 'renewable'],
      d == null ? ['–', '', gone ? 'could not be loaded' : 'use not known'] : [...M.power(d * 1000), !h && x && x.loadKind === 'estimated' ? 'used, estimate' : 'used']],
    mix: Object.entries(groups || {}).map(([q, n]) => [MIX[q][0], n, MIX[q][1]]), mixTitle: h ? 'Produced in this hour' : 'Produced, latest figures', mixNote: age ? `Figures ${age}.` : '',
    lists: Z.length > 1 ? [['Price in each zone, per MWh', zonesAt(c, k, h || st.d.nowKey).map(z => [z.name, W.eur(z.eur)])]] : [],
    notes: [...(B ? B.notes : []), gone || c.lost('en') ? '' : known(c, k, { p, r, d, groups, F, h }), p == null ? '' : `${W.eur(p)} per MWh is ${M.cents(p)} cents per kWh, without tax and grid fees.`, c.isFirst(k) ? g.NordlGeneration.FIRST : '', Z.length > 1 ? `${Z.length} price zones, ${W.eur(Z[0])} to ${W.eur(Z[Z.length - 1])} per MWh.` : ''], in: way('to', 'from'), out: way('from', 'to'),
    noFlows: `We have no flow figures for this country ${h ? 'in this hour' : 'from the last 7 hours'}.`, more: st.timer ? [] : [['All its figures and sources', c.sidePanel(last.T)]] };
  }

  /* ---------- why, today, hours worth a look, gas use ---------- */
  const more = (title, html) => html ? `<details class="fp-more"><summary>${title}</summary>${html}</details>` : '';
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
  const api = { draw, step, frame: null }; g.NordlFront = api;
})(window);
