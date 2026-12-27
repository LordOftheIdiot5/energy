/* Manufacturing (manufacturing.html): new and larger factories for grid equipment, orders and investments, and who makes what.
 * The figures are what the companies have said themselves (data/grid-manufacturing-projects-v1.json and data/grid-supply-v1.json). Different amounts and
 * currencies are never added up, a plan is never called production, and a place is the town or the state, never the factory.
 * The functions at the top draw nothing, so node can test them (tests/test_built_pages.cjs). */
(function (g) {
  'use strict';
  const node = typeof module === 'object' && module.exports;
  const STEPS = { announced: ['Announced', '#8fb8e8'], lease_signed: ['Building rented', '#c9a6ff'], groundbreaking_reported: ['Work on the ground has begun', '#ffd84d'], expansion_in_progress: ['Factory is being made larger', '#4fe3c1'] };
  const KINDS = { transformers: ['Transformers', '#4aa8ff'], cables: ['Cables', '#ff9a4d'], switchgear: ['Switchgear', '#ff6fc4'], steel: ['Steel for transformers', '#c3d5e8'] };
  const kind = r => (/transformer/i.test(r.equipment) ? 'transformers' : /cable/i.test(r.equipment) ? 'cables' : /switchgear/i.test(r.equipment) ? 'switchgear' : 'steel');
  // where the map sets the mark, and the words of the page: [longitude, latitude], what it is, what to know
  const WORDS = {
    'gallman-he': [[-90.39, 31.93], 'A new factory for power transformers', 'The company expects more than twice what its old plant can make. The work moves here from Crystal Springs, so the two are not added together.'],
    'south-boston-he': [[-78.9, 36.7], 'A larger factory for large power transformers', 'Building began in June 2026. The company has not said when it opens.'],
    'fort-worth-hps': [[-97.33, 32.76], 'A new factory for large and special transformers', 'Work starts in late 2027, with full speed early in 2028. The company gives what it can make as money, not as a number of transformers.'],
    'karlskrona-nkt': [[15.59, 56.16], 'A larger factory for sea cables', 'It should start to deliver in spring 2027, earlier than first planned. No length of cable is given.'],
    'cologne-nkt': [[6.96, 50.94], 'A larger factory for high-voltage cables', 'The new part should open during 2027. No length of cable is given.'],
    'utah-ls': [[-113.29, 37.86], 'A larger factory for switchgear', 'The goal is three times as much as before by 2030. The place is the county, not the factory.'],
    'butler-clf': [[-79.9, 40.86], 'More of the steel that transformers are made of', 'It should be finished early in 2028. 75 million dollars of the money comes from the US Department of Energy.'],
    'mississippi-enr': [[-89.7, 32.7], 'A new factory for switchgear', 'Building has begun. The company names only the state.']
  };
  const STATE = ['mississippi-enr', 'utah-ls'];   // shown as a ring: a state or a county, not a town
  const EVENTS = { announced_investment: 'Investment announced', completed_acquisition: 'Company bought', signed_contract: 'Contract signed', reported_period_end_backlog: 'Orders waiting', announced_facility_lease: 'Factory building rented', announced_capacity_project: 'Expansion announced' };
  const NEWS = {
    'Siemens Energy': ['1 billion dollars for several factories', 'It covers transformers, other grid equipment and gas turbines, not transformers alone.'], 'Hitachi Energy': ['528 million dollars for the factory in Mississippi', 'Announced, not finished.'],
    'GE Vernova / Prolec GE': ['5.275 billion dollars for the other half of Prolec GE', 'It bought a company. No new factory came of it.'], NKT: ['Over 2.2 billion euros for the cable Eastern Green Link 3', 'A signed contract. The money comes in as the work is done.'],
    'KONČAR': ['3.3 billion euros of orders waiting', 'For the whole group at the end of September 2026, also other things than transformers.'], 'Hammond Power Solutions': ['A factory building in Fort Worth', 'Rented. No amount is given.'], 'Cleveland-Cliffs': ['200 million dollars for more transformer steel', 'Up to 25 % more. A plan, not what is made today.']
  };
  const MAKERS = [['transformers', 'Transformers', 'They raise and lower the voltage.', 'how much the factories make, new orders, orders waiting, delivery times and profit'], ['switchgear', 'Converters and switchgear', 'They turn power on and off, and change it between alternating and direct current.', 'contracts for converter stations, how much switchgear without the gas SF6 they can make, and the need for power chips'], ['cables', 'Cables and lines', 'They carry the power.', 'signed contracts, room in the factories, free ships for laying cable, and orders without the effect of metal prices'], ['steel', 'Materials', 'Special steel and copper go into all of it.', 'how much transformer steel is made, and the price and import of copper. We are still looking at more producers'], ['centres', 'Power for data centres', 'Switches, backup power and power made on the spot.', 'switchgear, backup power and power made on the spot. Making the equipment is not the same as having a data centre as a customer']];
  const CUR = { USD: 'dollars', CAD: 'Canadian dollars', EUR: 'euros' };
  function amount([label, v, unit]) {   // the company's figure in words
    const m = /^(USD|CAD|EUR)m(_per_year)?$/.exec(unit); if (m) return `${v} million ${CUR[m[1]]}${m[2] ? ' a year' : ''}`; if (unit === 'multiple_lower_bound') return `over ${v} times as much as before`; if (unit === 'multiple') return `${v} times as much as before`; if (unit === 'percent_upper_bound') return `up to ${v} % more`; return null;
  }
  const what = l => (/invest/i.test(l) ? 'To be spent' : /conditional/i.test(l) ? 'Later, if all goes well' : 'Can make');
  function ready(t) {   // "2027-Q2" in words
    if (!t) return 'Not said'; const [y, q] = t.split('-'); return q ? `${{ Q1: 'Early', Q2: 'Spring', Q3: 'Autumn', Q4: 'Late', early: 'Early' }[q]} ${y}` : y; }
  const pick = (rows, k, land) => rows.filter(r => (!k || kind(r) === k) && (!land || r.country === land));
  const api = { STEPS, KINDS, WORDS, STATE, EVENTS, NEWS, MAKERS, kind, amount, what, ready, pick };
  if (node) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), N = g.NordlParts, F = g.NordlMapFrame, esc = N.esc, S = { d: undefined, s: undefined, kind: '', land: '', make: 'transformers' }, FILES = { d: 'data/grid-manufacturing-projects-v1.json', s: 'data/grid-supply-v1.json' };
  const put = (id, raw) => { const e = $(id), html = String(raw).replace(/([0-9]) (?=%)/g, '$1\u00a0'); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } }, link = (u, t) => `<a href="${esc(u)}">${esc(t)}</a>`, day = s => new Date(s + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
  const gone = w => `<p class="np-none">${w} could not be loaded. <button type="button" class="np-btn" data-again>Try again</button></p>`, rows = () => (S.d ? S.d.rows : []), lands = () => [...new Set(rows().map(r => r.country))];
  const card = r => { const w = WORDS[r.id]; return `<b>${esc(r.company)}</b>${esc(r.location)}. ${esc(w[1])}. ${STEPS[r.status][0]}. Ready: ${ready(r.target).toLowerCase()}.`; }, made = {};
  const marks = by => made[by] || (S.d ? (made[by] = rows().map(r => ({ at: WORDS[r.id][0], kind: STATE.includes(r.id) ? 'ring' : 'dot', size: 9, colour: by === 'step' ? STEPS[r.status][1] : KINDS[kind(r)][1], html: card(r) }))) : []);
  const figs = () => { const n = k => rows().filter(r => r.status === k).length; return S.d ? [[String(rows().length), '', 'projects'], [String(n('expansion_in_progress') + n('groundbreaking_reported')), '', 'being built now'], [String(rows().filter(r => r.country === 'US').length), '', 'of them in the United States']] : []; };
  const frame = F.create($('top'), {
    label: 'New factories for grid equipment', load: (p, late) => NordlData.load(p, late), start: 'step', codes: lands,
    places: { label: 'Choose a place', items: { 'north-america': { name: 'North America', area: 'world', at: [-94, 36, 2.1] }, europe: { name: 'Europe', area: 'europe', at: 'all' }, world: { name: 'World', area: 'world', at: [-40, 40, 1] } } }, place: 'north-america',
    extra: { step: { name: 'Factories', marks: () => marks('step'), key: Object.values(STEPS).map(q => [q[1], q[0]]), note: 'The mark is on the town. A ring is a whole state or county. Source: the companies.' }, kind: { name: 'Factories by what they make', marks: () => marks('kind'), key: Object.values(KINDS).map(q => [q[1], q[0]]), note: 'The mark is on the town. A ring is a whole state or county. Source: the companies.' } },
    views: {
      step: { name: 'How far they are', layers: ['step'], say: () => ({ title: 'New factories for the power grid', lead: S.d ? 'The grid needs transformers, cables and switches. These factories are to make more of them.' : S.d === null ? 'The list could not be loaded.' : 'Loading the list.', fresh: S.d ? `Read ${day(S.d.reviewed)}. Projects we have read about, not all there are.` : '', figs: figs() }) },
      make: { name: 'What they make', layers: ['kind'], say: () => ({ title: 'What the new factories will make', lead: S.d ? `${Object.entries(KINDS).map(([k, q]) => [q[0].toLowerCase(), rows().filter(r => kind(r) === k).length]).map(([n, v]) => `${v} for ${n}`).join(', ')}.`.replace(/^./, c => c.toUpperCase()) : S.d === null ? 'The list could not be loaded.' : 'Loading the list.', figs: figs() }) }
    },
    country: k => ({ figs: [[String(rows().filter(r => r.country === k).length), '', 'projects in our list']], lists: [['Projects', rows().filter(r => r.country === k).map(r => [`${r.company}, ${r.location}`, STEPS[r.status][0]])]], now: false, noFlows: ' ' }),
    on: { country: k => { if (k && lands().includes(k)) { S.land = k; list(); } } }, lost: () => (S.d === null ? '<p>The list of factories could not be loaded. <button type="button" class="np-btn" data-again>Try again</button></p>' : '')
  });

  function list() {
    if (!S.d) { put('mfSay', S.d === null ? gone('The list of factories') : 'Loading the list.'); if (S.d === null) put('mfList', ''); return; } const R = pick(rows(), S.kind, S.land); S.shown = R;
    N.choose($('mfKind'), 'What they make', [['', 'All'], ...Object.entries(KINDS).map(([k, q]) => [k, q[0]])], S.kind, k => { S.kind = k; list(); }); N.choose($('mfLand'), 'Country', [['', 'All countries'], ...lands().map(k => [k, F.nameOf(k)])], S.land, k => { S.land = k; list(); });
    const own = rows().filter(r => r.target).map(r => r.target.slice(0, 4)).sort(); put('mfSay', `We know of <b>${rows().length} projects</b>. The first should be ready in ${own[0]}, the last in ${own[own.length - 1]}.`);
    put('mfList', R.length ? R.map(r => { const w = WORDS[r.id]; return `<article><h3>${esc(r.company)}, ${esc(r.location)}</h3><p class="mf-step"><i style="--c:${STEPS[r.status][1]}"></i>${STEPS[r.status][0]}</p><p>${esc(w[1])}.</p><dl><div><dt>Ready</dt><dd>${ready(r.target)}</dd></div>${r.metrics.map(m => `<div><dt>${what(m[0])}</dt><dd>${esc(amount(m))}</dd></div>`).join('')}</dl><p>${esc(w[2])}</p><p class="nl-src">${link(r.source, 'The company’s own news')}, ${day(r.reported)}</p></article>`; }).join('') : '<p class="np-none">No project here makes that. Choose something else.</p>');
  }
  function events() {
    if (!S.s) { put('mfNews', S.s === null ? gone('The orders and investments') : 'Loading.'); if (S.s === null) { put('mfWho', ''); $('mfMake').replaceChildren(); } return; }
    put('mfNews', `<dl class="np-facts">${S.s.events.slice().sort((a, b) => b.date.localeCompare(a.date)).map(e => `<div><dt>${esc(e.company)}<small>${EVENTS[e.kind]}, ${day(e.date)}</small></dt><dd><b>${esc(NEWS[e.company][0])}</b><br>${esc(NEWS[e.company][1])}<small>${link(e.source, 'The company’s own news')}</small></dd></div>`).join('')}</dl>`);
    const i = Math.max(0, MAKERS.findIndex(m => m[0] === S.make)), M = MAKERS[i], w = S.s.watch[i], names = w.names.replace(/;.*/, '').split(', ');
    N.choose($('mfMake'), 'What is made', MAKERS.map(m => [m[0], m[1]]), S.make, k => { S.make = k; events(); }); put('mfWho', `<p class="np-big">${esc(M[2])}</p><ul class="mf-names">${names.map(n => `<li>${esc(n)}</li>`).join('')}</ul><p style="margin-top:20px"><b>What to follow:</b> ${esc(M[3])}.</p>`);
  }
  function load() { Object.keys(FILES).filter(k => !S[k]).forEach(k => { S[k] = undefined; NordlData.json(FILES[k]).then(v => { S[k] = v; }, () => { S[k] = null; }).then(() => { (k === 'd' ? list : events)(); frame.update(); if (S.d !== undefined && S.s !== undefined) { const e = location.hash.length > 1 && $(location.hash.slice(1)); if (e && !document.body.dataset.ready) e.scrollIntoView({ behavior: 'instant' }); document.body.dataset.ready = '1'; } }); }); }
  document.addEventListener('click', e => {
    if (e.target.closest('[data-again]')) { load(); frame.update(); return; }
    if (e.target.closest('[data-save=projects]') && S.d) N.csv('nordl-grid-factories.csv', ['company', 'place', 'country', 'makes', 'step', 'ready', 'figures', 'reported', 'source'], S.shown.map(r => [r.company, r.location, F.nameOf(r.country), KINDS[kind(r)][0], STEPS[r.status][0], r.target || 'not said', r.metrics.map(m => `${what(m[0])}: ${amount(m)}`).join('; '), r.reported, r.source]));
  });
  load(); list(); events();
})(typeof window === 'undefined' ? globalThis : window);
