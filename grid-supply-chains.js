/* Grid supply chains (grid-supply-chains.html): how much new equipment and how many new lines the plans ask for, why it takes time, and the way from metal to grid.
 * The figures are what grid companies and authorities have published (data/grid-supply-v1.json). They cover different places, years and things, so they are never
 * added up to one number for what is missing. The functions at the top draw nothing, so node can test them (tests/test_built_pages.cjs). */
(function (g) {
  'use strict';
  const node = typeof module === 'object' && module.exports;
  // every row of the file: the place it belongs to, a short name, the figure in words ({v} the figure, {u} its upper end, {b} the figure to compare with, {c} its upper end, {d} the difference), what to know
  const WORDS = {
    'eu-transformers': ['europe', 'Power transformers', '{v} new', 'Planned by the companies that run the large grids. They have {b} today. The figure is a plan, not a count of what is missing.'],
    'eu-hvdc': ['europe', 'Converter stations', '{v} new', 'They change power between alternating and direct current. There are {b} today.'],
    'eu-cables': ['europe', 'Direct-current cables', 'about {v} km', 'Under the ground and under the sea, together.'],
    'eu-gis': ['europe', 'Switchgear without the gas SF6', '{v} new units', 'SF6 warms the climate far more than CO2, so it is being replaced.'],
    'eu-htls': ['europe', 'Lines that carry more power', 'over {v} km', 'A kind of overhead line that stands more heat. Cables are counted apart.'],
    'eu-statcom': ['europe', 'Equipment that keeps the voltage steady', '{v} % more', 'Large units only (STATCOM above 150 MVA). The number of units is not given.'],
    'us-lead': ['usa', 'Waiting time for small transformers', '{v} to {u} months', 'Measured in 2023. In 2019 it was {b} to {c} months. This is not today’s waiting time.'],
    'world-price': ['world', 'Price of large transformers', 'about {v} % higher', 'From 2019 to 2024, with inflation taken out. Not a price you can buy at today.'],
    'world-invest': ['world', 'Money for power grids', 'about {v} billion dollars a year', 'What is needed in 2030, worked out from the International Energy Agency’s words. About {b} billion a year is spent now.'],
    'us-miso-investment': ['usa', 'A plan for the Midwest', '{v} billion dollars', '24 projects, approved in December 2024. An estimate of the cost, not signed orders.'],
    'us-miso-lines': ['usa', 'New large lines in the Midwest', '{v} miles ({k} km)', 'Approved in December 2024. One part of the country, not all of it.'],
    'india-grid-length': ['india', 'The large grid', '{v} km of lines', 'The goal for 2032. It was {b} km in June 2026, so {d} km are to be added. Two lines on the same masts count twice.'],
    'india-transform-capacity': ['india', 'What the transformers can carry', '{v} GVA', 'The goal for 2032. It was {b} GVA in June 2026. The number of transformers is not given.'],
    'india-peak': ['india', 'The highest use of power', '{v} GW', 'Expected in 2032. Not measured.'],
    'au-lines': ['australia', 'New large lines', 'about {v} km', 'By 2050, in the plan’s main scenario. There are about {b} km today. Only the east and south of the country.'],
    'ca-on-lines': ['ontario', 'New large lines', 'over {v} km', 'Planned or being prepared. Ontario only, not all of Canada.'],
    'ca-on-demand': ['ontario', 'Use of power', '{v} % more', 'Expected by 2050.'],
    'ca-on-dc': ['ontario', 'Data centres’ share of the power', '{v} %', 'Expected in 2050. Not measured.'],
    'no-plan-2026': ['norway', 'Statnett’s plan from 2026', 'rising to about {v}–{u} billion kroner a year', 'For the large grid and digital systems, in 2026 to 2035. The amount rises step by step. A plan, not signed orders.'],
    'no-investment': ['norway', 'Statnett’s plan from 2025', '{v} to {u} billion kroner over ten years', 'The older plan, for 2025 to 2034. One is an amount a year that grows, the other a sum for ten years, so they cannot be compared directly.']
  };
  // Statnett's system plan 2026, pages 4 and 50, and its news of 10 December 2026: newer than the file, read by us on 27 December 2026. The same as in outlook.js
  const NEWER = { id: 'no-plan-2026', value: 20, upper: 30, unit: 'NOK bn a year', period: '2026–2035', source: 'statnett2026', published: '2026-12-10', news: 'https://www.statnett.no/om-statnett/nyheter-og-pressemeldinger/nyhetsarkiv-2026/systemutviklingsplanen-2026-statnett-oker-tempoet/' }, NEWER_AT = 'https://www.statnett.no/globalassets/for-aktorer-i-kraftsystemet/planer-og-analyser/sup-2026/systemutviklingsplan-2026.pdf';
  const withNewer = d => ({ ...d, sources: { ...d.sources, statnett2026: NEWER_AT }, indicators: d.indicators.flatMap(r => (r.id === 'no-investment' ? [NEWER, r] : [r])) });
  const PLACES = { europe: ['Europe', [12, 49.5]], usa: ['United States', [-93, 42.5]], india: ['India', [79, 22.5]], australia: ['Australia', [147, -31]], ontario: ['Ontario, Canada', [-86, 50.5]], norway: ['Norway', [9.5, 61.5]], world: ['The whole world', null] };
  const LAND = { US: 'usa', IN: 'india', AU: 'australia', CA: 'ontario', NO: 'norway' };
  // the marks of the two views: place, row, colour
  const LINES = ['india-grid-length', 'eu-htls', 'us-miso-lines', 'au-lines', 'ca-on-lines'], MONEY = ['no-plan-2026', 'us-miso-investment'];
  const STEPS = [
    ['Metal', 'Special steel and copper', 'The core of a transformer is made of thin steel that lets magnetism through easily. Copper carries the power. In October 2026 the US Department of Energy named both as things there is too little of.', 'materials-trade'],
    ['Equipment', 'Transformers, switches, cables', 'Large transformers are built one by one for the place they will stand. New factories are on the way, but they take years to build too.', 'manufacturing'],
    ['Transport', 'By ship, rail and road', 'A large transformer can weigh hundreds of tonnes. Much of the equipment is sold from one country to another.', 'trade'],
    ['The grid', 'Lines and stations', 'The grid company puts it all together. It needs permits, builders and time when the power can be turned off.', 'grid']
  ];
  const n0 = v => (v % 1 ? String(v) : Math.round(v).toLocaleString('en-GB'));
  function words(r) {   // one row of the file in plain words
    const w = WORDS[r.id], fill = t => t.replace('{v}', n0(r.value)).replace('{k}', n0(Math.round(r.value * 1.609344 / 10) * 10)).replace('{u}', n0(r.upper)).replace('{b}', n0(r.baseline)).replace('{c}', n0(r.baselineUpper)).replace('{d}', n0(r.value - r.baseline));
    return { place: w[0], name: w[1], value: fill(w[2]), note: fill(w[3]) };
  }
  const times = (v, b) => (v / b >= 2 ? `about ${(v / b).toFixed(0)} times as many as today` : `about ${Math.round(v / b * 100)} % of what stands there today`);
  const api = { WORDS, withNewer, PLACES, LAND, LINES, MONEY, STEPS, words, times };
  if (node) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), N = g.NordlParts, F = g.NordlMapFrame, esc = N.esc, FILE = 'data/grid-supply-v1.json', S = { d: undefined, place: 'europe' };
  const put = (id, raw) => { const e = $(id), html = String(raw).replace(/([0-9]) (?=(?:%|km|GW|GVA)(?![A-Za-z0-9]))/g, '$1\u00a0'); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } }, link = (u, t) => `<a href="${esc(u)}">${esc(t)}</a>`, day = s => new Date(s + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
  const gone = '<p class="np-none">The figures could not be loaded. <button type="button" class="np-btn" data-again>Try again</button></p>', row = id => S.d.indicators.find(r => r.id === id), at = p => (S.d ? S.d.indicators.filter(r => WORDS[r.id] && WORDS[r.id][0] === p) : []), wait = () => (S.d === null ? 'The figures could not be loaded.' : 'Loading the figures.');
  const HERE = { europe: 'Europe', usa: 'US Midwest', india: 'India', australia: 'Australia', ontario: 'Ontario', norway: 'Norway' };   // beside the mark
  const SHORT = { 'india-grid-length': r => `+${n0(r.value - r.baseline)} km`, 'eu-htls': r => `over ${n0(r.value)} km`, 'us-miso-lines': r => `${n0(Math.round(r.value * 1.609344 / 10) * 10)} km`, 'au-lines': r => `+${n0(r.value)} km`, 'ca-on-lines': r => `over ${n0(r.value)} km`, 'no-plan-2026': r => `up to ${r.value}–${r.upper} bn kroner a year`, 'us-miso-investment': r => `${r.value} bn dollars` }, made = {};
  const marks = (k, ids, colour) => made[k] || (S.d ? (made[k] = ids.map(id => { const r = row(id), w = words(r), P = PLACES[w.place]; return { at: P[1], kind: 'dot', size: 11, colour, text: `${HERE[w.place]}, ${SHORT[id](r)}`, html: `<b>${P[0]}: ${esc(w.name.toLowerCase())}</b>${esc(w.value)}. ${esc(w.note)}` }; })) : []);
  const NOTE = 'One mark for each plan, not a place where something is built. The plans cover different years, so the figures are not added up.';
  const frame = F.create($('top'), {
    label: 'Plans for larger power grids', load: (p, late) => NordlData.load(p, late), start: 'lines', codes: () => Object.keys(LAND), places: { label: 'Choose a place', items: F.places('world', 'europe', 'north-america', 'asia') },
    extra: { lines: { name: 'New lines', marks: () => marks('lines', LINES, '#4fe3c1'), key: [['#4fe3c1', 'New or better lines in the plan']], note: NOTE }, money: { name: 'Money', marks: () => marks('money', MONEY, '#ffd84d'), key: [['#ffd84d', 'What the plan is thought to cost']], note: NOTE } },
    views: {
      lines: { name: 'New lines', layers: ['lines'], say: () => ({ title: 'The world needs more power lines', lead: S.d ? 'More people use more power, and new wind and solar plants must be joined to the grid. These are plans for new lines, not lines that are built.' : wait(), fresh: S.d ? `Read ${day(S.d.reviewed)}. Plans we have read, not all there are.` : '', figs: S.d ? [[n0(row('eu-transformers').value), '', 'new large transformers planned in Europe'], [n0(row('eu-hvdc').value), '', 'new converter stations planned in Europe']] : [] }) },
      money: { name: 'Money', layers: ['money'], say: () => ({ title: 'What larger grids cost', lead: S.d ? `The world spends about ${n0(row('world-invest').baseline)} billion dollars a year on power grids. In 2030 it needs to be about ${n0(row('world-invest').value)} billion.` : wait(), fresh: S.d ? 'An estimate, worked out from the International Energy Agency’s words.' : '', figs: S.d ? [[n0(row('world-invest').baseline), 'bn dollars', 'a year now'], [n0(row('world-invest').value), 'bn dollars', 'needed in 2030']] : [] }) }
    },
    country: k => ({ figs: [], lists: LAND[k] ? [[`The plan: ${PLACES[LAND[k]][0]}`, at(LAND[k]).map(r => { const w = words(r); return [w.name, w.value]; })]] : [], now: false, noFlows: ' ' }),
    on: { country: k => { if (LAND[k]) { S.place = LAND[k]; places(); } } }, lost: () => (S.d === null ? '<p>The figures could not be loaded. <button type="button" class="np-btn" data-again>Try again</button></p>' : '')
  });

  const facts = R => `<dl class="np-facts">${R.map(r => { const w = words(r); return `<div><dt>${esc(w.name)}</dt><dd><b>${esc(w.value)}</b><br>${esc(w.note)}<small>${link(S.d.sources[r.source], 'Source')}${r.published ? `, ${day(r.published)}` : ''}${r.news ? `, and ${link(r.news, 'the news')}. Both in Norwegian` : ''}</small></dd></div>`; }).join('')}</dl>`;
  function europe() {   // planned beside what stands there today
    if (!S.d) { put('gsEuSay', S.d === null ? gone : 'Loading the figures.'); put('gsEuBars', ''); return; } const T = row('eu-transformers'), H = row('eu-hvdc');
    put('gsEuSay', `The companies that run Europe’s large grids plan <b>${n0(T.value)} new transformers</b> and <b>${n0(H.value)} new converter stations</b> from 2026 to 2035. For most kinds of equipment, the busiest years are to be 2028 to 2032.`);
    put('gsEuBars', [['Large transformers', T], ['Converter stations', H]].map(([n, r]) => `<div><h3>${n}</h3>${N.rank([['Today', r.baseline, n0(r.baseline), '#5b7fd0'], ['New by 2035', r.value, n0(r.value), '#1a9a7a']])}<p>The plan is ${times(r.value, r.baseline)}.</p></div>`).join(''));
  }
  function time() {
    if (!S.d) { put('gsTimeSay', S.d === null ? gone : 'Loading the figures.'); put('gsTime', ''); return; } const L = row('us-lead'), P = row('world-price'), I = row('world-invest');
    put('gsTimeSay', `In 2019 a power company in the United States waited ${L.baseline} to ${L.baselineUpper} months for a small transformer. In 2023 it waited <b>${L.value} to ${L.upper} months</b>.`);
    put('gsTime', [[`${L.value}–${L.upper} months`, 'waiting time in 2023', `It was ${L.baseline}–${L.baselineUpper} months in 2019. In October 2026 the US Department of Energy still wrote of waits of several years for some equipment.`], [`about ${P.value} %`, 'higher price', 'Large transformers in the world, 2019 to 2024, with inflation taken out.'], [`${I.baseline} to ${I.value} billion`, 'dollars a year', 'What the world spends on grids now, and about what it needs in 2030.']].map(([v, t, n]) => `<div><b>${esc(v)}</b><span>${esc(t)}</span><small>${esc(n)}</small></div>`).join(''));
    put('gsTimeSrc', `Sources: ${link(S.d.sources.doe, 'US Department of Energy, waiting times')}, ${link(S.d.sources.doe2026, 'October 2026')}, ${link(S.d.sources.iea, 'International Energy Agency, prices')}, ${link(S.d.sources.iea2026, 'spending')}.`);
  }
  function places() {
    if (!S.d) { put('gsPlaces', S.d === null ? gone : 'Loading the figures.'); $('gsPlace').replaceChildren(); return; }
    N.choose($('gsPlace'), 'Place', Object.entries(PLACES).map(([k, p]) => [k, p[0]]), S.place, k => { S.place = k; places(); }); put('gsPlaces', facts(at(S.place)));
  }
  const LINK = { 'materials-trade': ['materials-trade.html', 'Materials and trade'], manufacturing: ['manufacturing.html', 'New factories'], trade: ['transformers.html', 'Who sells transformers to whom'], grid: ['grid-supply.html', 'Projects for new lines'] };
  put('gsSteps', STEPS.map(s => `<li><b>${s[0]}</b><h3>${s[1]}</h3><p>${s[2]}</p><p>${link(...LINK[s[3]])}</p></li>`).join(''));
  function draw() { europe(); time(); places(); frame.update(); }
  function load() { S.d = undefined; draw(); NordlData.json(FILE).then(v => { S.d = withNewer(v); }, () => { S.d = null; }).then(() => { draw(); const e = location.hash.length > 1 && $(location.hash.slice(1)); if (e && !document.body.dataset.ready) e.scrollIntoView({ behavior: 'instant' }); document.body.dataset.ready = '1'; }); }
  document.addEventListener('click', e => {
    if (e.target.closest('[data-again]')) { load(); return; }
    if (e.target.closest('[data-save=needs]') && S.d) N.csv('nordl-grid-needs.csv', ['place', 'what', 'figure', 'to', 'unit', 'today or before', 'to', 'unit', 'years', 'note', 'source'], S.d.indicators.filter(r => WORDS[r.id]).map(r => { const w = words(r); return [PLACES[w.place][0], w.name, r.value, r.upper || '', r.unit, r.baseline || '', r.baselineUpper || '', r.baselineUnit || '', r.period, w.note, S.d.sources[r.source]]; }));
  });
  load();
})(typeof window === 'undefined' ? globalThis : window);
