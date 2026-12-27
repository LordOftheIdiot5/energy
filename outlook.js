/* Outlook (outlook.html): what grid companies and authorities say about the years ahead, put in order of time and compared with what stands today.
 * Figures: data/grid-supply-v1.json, and Statnett's newer plan of December 2026 (NEW below). We make no forecast of our own. The shares of today are
 * worked out from two published figures and say so. Different things are never added together. The equipment by kind has its own page.
 * The functions at the top draw nothing, so node can test them (tests/test_outlook_page.cjs). */
(function (g) {
  'use strict';
  const n0 = v => (v % 1 ? String(v) : Math.round(v).toLocaleString('en-GB'));
  // Statnett's Systemutviklingsplan 2026, pages 4 and 50, and its news of 10 December 2026. Read by us on 27 December 2026.
  const NEW = { yearly: [20, 30], years: '2026 to 2035', km: 300, kmBy: 2032, published: '2026-12-10', plan: 'https://www.statnett.no/globalassets/for-aktorer-i-kraftsystemet/planer-og-analyser/sup-2026/systemutviklingsplan-2026.pdf', news: 'https://www.statnett.no/om-statnett/nyheter-og-pressemeldinger/nyhetsarkiv-2026/systemutviklingsplanen-2026-statnett-oker-tempoet/' };
  // id: [place, what, figure, what kind of figure it is, more]. {v} the figure, {u} its upper end, {b} today, {c} upper end then
  const WORDS = {
    'eu-transformers': ['Europe', 'Large transformers', '{v} new by 2035', 'Plan', '{b} stand there today.'],
    'eu-hvdc': ['Europe', 'Stations between alternating and direct current', '{v} new by 2035', 'Plan', '{b} stand there today.'],
    'eu-cables': ['Europe', 'Direct-current cables', 'about {v} km by 2035', 'Plan', 'Under the ground and under the sea together.'],
    'eu-gis': ['Europe', 'Switchgear without the climate gas SF6', '{v} units by 2035', 'Plan', 'Some of it replaces old equipment.'],
    'eu-htls': ['Europe', 'Overhead lines that carry more power', 'over {v} km by 2035', 'Plan', 'Counted apart from cables.'],
    'eu-statcom': ['Europe', 'Large units that keep the voltage steady', '{v} % more by 2035', 'Estimate', 'The number of units is not given.'],
    'us-lead': ['United States', 'Waiting time for small transformers', '{v} to {u} months in 2023', 'Measured then', 'It was {b} to {c} months in 2019. This is not today’s waiting time.'],
    'world-price': ['World', 'Price of large transformers', 'about {v} % higher in 2024 than in 2019', 'Measured then', 'Inflation is taken out. Not a price of today.'],
    'world-invest': ['World', 'Money for power grids', 'about {v} billion dollars a year in 2030', 'Estimate of the need', 'About {b} billion a year is spent now.'],
    'us-miso-investment': ['United States, Midwest', 'New large lines and stations', '{v} billion dollars', 'Approved in December 2024', '24 projects. An estimate of the cost, not signed orders.'],
    'us-miso-lines': ['United States, Midwest', 'New large lines', '{v} miles', 'Approved in December 2024', 'One part of the country.'],
    'india-grid-length': ['India', 'Lines in the large grid', '{v} km in 2032', 'Goal', '{b} km in June 2026. Two lines on the same masts count twice.'],
    'india-transform-capacity': ['India', 'What the transformers can carry', '{v} GVA in 2032', 'Goal', '{b} GVA in June 2026.'],
    'india-peak': ['India', 'The highest use of power', '{v} GW in 2032', 'Estimate', 'Not measured.'],
    'au-lines': ['Australia, east and south', 'New large lines', 'about {v} km by 2050', 'Plan, main scenario', 'There are about {b} km today.'],
    'ca-on-lines': ['Canada, Ontario', 'New large lines', 'over {v} km', 'Planned or being prepared', 'One province.'],
    'ca-on-demand': ['Canada, Ontario', 'Use of power', '{v} % more by 2050', 'Estimate', 'One province.'],
    'ca-on-dc': ['Canada, Ontario', 'Data centres’ share of the power', '{v} % in 2050', 'Estimate', 'One province.'],
    'no-investment': ['Norway', 'Statnett’s plan from 2025', '{v} to {u} billion kroner over ten years', 'Older plan', 'For 2025 to 2034. Statnett has a newer plan.']
  };
  function words(r) {
    const w = WORDS[r.id]; if (!w) return null; const fill = t => t.replace('{v}', n0(r.value)).replace('{u}', n0(r.upper)).replace('{b}', n0(r.baseline)).replace('{c}', n0(r.baselineUpper));
    return { place: w[0], what: w[1], value: fill(w[2]), kind: w[3], more: fill(w[4]) };
  }
  // how much is added for each 100 that stand today. The Indian figures are the goal itself, the others are what is added
  const ADDED = { 'eu-hvdc': r => r.value, 'india-transform-capacity': r => r.value - r.baseline, 'eu-transformers': r => r.value, 'india-grid-length': r => r.value - r.baseline, 'au-lines': r => r.value };
  const share = r => (ADDED[r.id] && r.baseline > 0 ? Math.round(ADDED[r.id](r) / r.baseline * 100) : null);
  const api = { WORDS, NEW, words, share, ADDED };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  const $ = id => document.getElementById(id), P = g.NordlParts, esc = P.esc, S = { d: undefined, row: {} };
  const src = (r, t) => `<a href="${esc(S.d.sources[r.source])}" target="_blank" rel="noopener">${esc(t || 'Source')}</a>`, says = id => { const r = S.row[id]; return r ? words(r) : null; };
  const LAND = { NO: 'Norway', IN: 'India', US: 'United States, Midwest', AU: 'Australia, east and south', CA: 'Canada, Ontario' };
  const day = s => new Date(s.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  function say() {
    const title = 'The grid in the years ahead'; if (!S.d) return { title, lead: S.d === null ? 'The figures could not be loaded.' : 'Loading the plans.' };
    const s = id => share(S.row[id]);
    return { title, lead: 'Every plan we have read asks for more grid than there is today. In Europe the busiest years are 2028 to 2032.', fresh: `Published plans, read by us on ${day(S.d.reviewed)}. Norway’s is from December 2026.`,
      figs: [['+' + s('eu-transformers'), '%', 'large transformers in Europe by 2035'], ['+' + s('india-grid-length'), '%', 'lines in India’s large grid by 2032'], ['+' + s('au-lines'), '%', 'large lines in Australia by 2050'], [String(NEW.km), 'km', `of line a year in Norway from ${NEW.kmBy}`]] };
  }
  function card(k) {
    const place = LAND[k]; if (!S.d || !place) return { now: false }; const rows = S.d.indicators.filter(r => WORDS[r.id] && WORDS[r.id][0] === place && r.id !== 'no-investment').map(r => { const w = words(r); return [w.what, w.value]; });
    if (k === 'NO') rows.push(['Lines built each year', `about ${NEW.km} km from ${NEW.kmBy}`], ['Money each year', `rising to about ${NEW.yearly.join('–')} billion kroner`]);
    return { now: false, lists: [[place === 'Norway' ? 'What Statnett plans' : place + ': what is planned or expected', rows]], notes: ['Plans, goals and estimates. Nothing here is measured.'] };
  }
  const frame = NordlMapFrame.create($('top'), { label: 'Plans for the grid', detail: false, codes: () => Object.keys(LAND), intro: () => '<p>Five countries have figures of their own here. Europe’s joint plan is in the text below the map.</p>', country: card, lost: () => (S.d === null ? '<p>The figures could not be loaded.</p>' : ''),
    views: { plans: { name: 'Plans', area: 'world', at: [55, 28, .9], layers: [], say, value: k => (S.d && LAND[k] ? 1 : null), written: k => LAND[k].split(',')[0], scale: { b: [0], c: ['#2f7cc4'], a: 'Has figures of its own here', z: '', s: () => '' }, note: 'Grey: we have read no plan for that country alone. It does not mean that there is none.' } } });

  const YEARS = [
    ['Now to 2032', () => `<b>Norway builds faster.</b> Statnett wants to step up to about ${NEW.km} km of line a year by ${NEW.kmBy}. <a href="${NEW.news}" target="_blank" rel="noopener">Statnett</a>`],
    ['2028 to 2032', () => `<b>Europe’s busiest years.</b> Most kinds of new equipment are planned to be put in place then. ${src(S.row['eu-transformers'], 'ENTSO-E')}`],
    ['2030', () => `<b>More money for grids.</b> The world needs ${says('world-invest').value.replace(' in 2030', '')}, worked out from the International Energy Agency’s words. ${says('world-invest').more} ${src(S.row['world-invest'], 'IEA')}`],
    ['2032', () => `<b>India’s goal.</b> ${n0(S.row['india-grid-length'].value)} km of lines, for a highest use of power of ${n0(S.row['india-peak'].value)} GW. ${src(S.row['india-peak'], 'India’s Ministry of Power')}`],
    ['2035', () => `<b>Europe’s plan is done, if it holds.</b> ${n0(S.row['eu-transformers'].value)} new large transformers and ${n0(S.row['eu-hvdc'].value)} new stations for direct current. ${src(S.row['eu-hvdc'], 'ENTSO-E')}`],
    ['2050', () => `<b>The long view.</b> Ontario in Canada expects to use ${n0(S.row['ca-on-demand'].value)} % more power, and data centres to take ${n0(S.row['ca-on-dc'].value)} % of it. Australia’s main scenario has ${says('au-lines').value.replace(' by 2050', '')} of new large lines. ${src(S.row['ca-on-demand'], 'IESO')}, ${src(S.row['au-lines'], 'AEMO')}`]];
  function draw() {
    frame.update(); if (!S.d) { if (S.d === null) for (const id of ['ouYears', 'ouShare', 'ouSlow', 'ouAll']) $(id).innerHTML = '<p class="np-none">The figures could not be loaded. <button type="button" class="np-btn" data-again>Try again</button></p>'; return; }
    $('ouYears').innerHTML = `<dl class="np-facts">${YEARS.map(([y, f]) => `<div><dt>${y}</dt><dd>${f()}</dd></div>`).join('')}</dl>`;
    const rows = Object.keys(ADDED).map(id => S.row[id]).filter(Boolean).map(r => [r, share(r)]).sort((a, b) => b[1] - a[1]);
    $('ouShare').innerHTML = P.rank(rows.map(([r, s]) => { const w = words(r); return [`${w.place}: ${w.what.charAt(0).toLowerCase() + w.what.slice(1)}`, s, `${s} more for each 100 today`, 'var(--nl-acc)', `${w.value}. ${w.more}`]; }));
    const L = says('us-lead'), C = says('world-price'); $('ouSlow').innerHTML = `<dl class="np-facts">
<div><dt>Waiting time</dt><dd>${L.what} in the United States: <b>${L.value}</b>.<small>${L.more} ${src(S.row['us-lead'])}</small></dd></div>
<div><dt>Price</dt><dd>${C.what} in the world: <b>${C.value}</b>.<small>${C.more} ${src(S.row['world-price'])}</small></dd></div>
<div><dt>Metal and factories</dt><dd>The US Department of Energy wrote on 26 October 2026 that waiting times of several years remain. It names special steel, copper and factory space.<small><a href="${esc(S.d.sources.doe2026)}" target="_blank" rel="noopener">Source</a>. <a href="grid-supply.html#manufacturing-projects">New factories on the way</a></small></dd></div></dl>`;
    $('ouAll').innerHTML = P.table('Every figure, with its source', ['Place', 'What', 'Figure', 'Kind of figure', 'More', 'Source'], S.d.indicators.map(r => [r, words(r) || { place: r.region, what: r.equipment, value: `${n0(r.value)} ${r.unit}`, kind: r.period, more: r.note }]).map(([r, w]) => [esc(w.place), esc(w.what), esc(w.value), esc(w.kind), esc(w.more), src(r)]).concat([['Norway', 'Statnett’s plan from 2026', `rising to about ${NEW.yearly.join('–')} billion kroner a year`, 'Plan', `For ${NEW.years}. Large grid and digital systems.`, `<a href="${NEW.plan}" target="_blank" rel="noopener">Source</a>`]]));
  }
  function load() { g.NordlData.json('data/grid-supply-v1.json').then(d => { S.d = d && Array.isArray(d.indicators) ? d : null; if (S.d) for (const r of d.indicators) S.row[r.id] = r; }).catch(() => { S.d = null; }).then(() => { draw(); document.body.dataset.ready = '1'; }); }
  document.addEventListener('click', e => { if (e.target.closest('[data-again]')) load();
    if (e.target.closest('#ouSave') && S.d) P.csv('nordl-grid-outlook.csv', ['place', 'what', 'figure', 'kind', 'more', 'source'], S.d.indicators.map(r => { const w = words(r) || {}; return [w.place || r.region, w.what || r.equipment, w.value || r.value + ' ' + r.unit, w.kind || r.period, w.more || r.note, S.d.sources[r.source]]; }).concat([['Norway', 'Statnett’s plan from 2026', `rising to about ${NEW.yearly.join('–')} billion kroner a year`, 'Plan', `For ${NEW.years}`, NEW.plan]])); });
  if (location.hash === '#demand') $('demand').querySelector('details').open = true;
  load();
})(typeof window === 'object' ? window : globalThis);
