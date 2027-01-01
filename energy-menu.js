/* The top menu of every page. Its links stand as plain HTML in each page (scripts/energy_menu_html.cjs writes them from the list below), so they work without
   this script. The script adds: open on hover, Escape and closing outside, the Menu button on small screens, the mark on the page you are on, and the search
   over pages, countries and power plants, and the button for light or dark colours. Nothing is loaded for the search before the visitor types; the long list of power plants only when it is asked for.
   Change the menu here, raise ?v= in the pages, and run: node scripts/energy_menu_html.cjs */
(function () {
  'use strict';
  // [title, what it says, address] and, for an entry that joins several pages, those pages: the search still finds each of them, and the entry is marked on
  // all of them. When a joined page is ready, give the entry its address here (one place) and point the old ones to it.
  // true at the end: the joined pages are also shown, right under the entry.
  const MENU = [
    ['Maps', [['Map', 'World, regions, plants and lines', 'energy-map.html?region=world', [['Classic atlas', 'Flows and hydro on one map', 'index.html?old=1#energyMap'], ['World', 'Power map of the world', 'energy-map.html?region=world'],
      ['Europe', 'Power map of Europe', 'energy-map.html?region=europe'], ['North America', 'Plants and capacity', 'energy-map.html?region=north-america'], ['South America', 'Plants and capacity', 'energy-map.html?region=south-america'],
      ['Asia', 'Plants and capacity', 'energy-map.html?region=asia'], ['China', 'Plants and capacity', 'energy-map.html?region=china']]],
      ['Infrastructure atlas', 'Build your own map: lines, plants, pipelines, dams', 'map.html', [['Simulated map', 'Plan your own grid on an empty map. Not real figures', 'map.html?map=simulated']], true],
      ['Internet and mobile', 'Fibre, 5G, sea cables and masts', 'internet.html'], ['Attacks and security', 'What has happened, and official warnings', 'security.html']]],
    ['Power', [['Power prices', 'Every zone, hour by hour', 'power-prices.html'], ['Generation and flows', 'What runs and where it goes', 'power-flows.html'], ['US electricity grid', 'Demand and mix by region', 'us-grid.html'],
      ['Solar and wind', 'Every country, month by month', 'wind-solar.html'], ['Hydro reservoirs', 'How full they are', 'hydro.html'], ['Weather and demand', 'Wind, cold and use', 'weather.html'],
      ['Power plants', 'Look up a plant', 'power-plants.html'], ['Countries', 'One page of figures each', 'countries.html'], ['Demand scenarios', 'Try different assumptions', 'demand-scenarios.html']]],
    ['Fuels', [['Oil', 'Flows and reserves', 'oil.html'], ['Gas storage', 'How full Europe is', 'gas.html'], 
      ['Fuel and pump prices', 'Gas, coal, carbon, petrol and diesel', 'fuel-prices.html', [['Fuels, carbon and currency', 'Prices that drive power', 'fuel-prices.html#fuels'], ['Pump prices', 'Petrol and diesel', 'fuel-prices.html#pump']]]]],
    ['What’s being built', [['Outlook', 'Where the grid is growing', 'outlook.html'], ['Planned projects', 'Announced and approved', 'planned-projects.html'], ['Near me', 'What is coming close to you', 'near.html'],
      ['Data centres', 'Where, and how much power', 'data-centres.html'], ['Transformers', 'Orders, factories and waits', 'transformers.html'], ['Manufacturing', 'Who makes the equipment', 'manufacturing.html'],
      ['Grid supply chains', 'Demand for equipment', 'grid-supply-chains.html'], ['Materials and trade', 'Copper, steel and more', 'materials-trade.html']]],
    ['Companies and tools', [['Company economics', 'Energy costs and earnings', 'company-economics.html'], ['Calculators', 'Home, car, solar and heating', 'calculators.html'], 
      ['History and charts', 'Look back, or make your own chart', 'history.html', [['Historical data', 'Look back in time', 'history.html'], ['Chart laboratory', 'Make your own chart', 'history.html#chartLab']]], ['Research assistant', 'Ask about the data', 'research-assistant.html'], 
      ['Data and sources', 'Download it, and see where it comes from', 'data.html', [['Datasets and API', 'Download the figures', 'data.html#datasets'], ['Sources', 'Where it all comes from', 'data.html#sources']]], ['Methods', 'How we work things out', 'guide.html']]]];
  const MARK = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 10 51 21 51 43 32 54 13 43 13 21Z M32 10V54 M13 21 51 43" fill="none" stroke="#28bce6" stroke-width="2.7" stroke-linejoin="round"/><path d="M4 48C19 44 31 31 51 18 56 15 59 14 62 14 43 29 32 46 4 48Z" fill="#4ce2b5" stroke="#0a1826" stroke-width="4"/><g fill="#e9f2ff"><circle cx="32" cy="10" r="3.5"/><circle cx="13" cy="21" r="3.5"/><circle cx="51" cy="21" r="3.5"/><circle cx="13" cy="43" r="3.5"/><circle cx="51" cy="43" r="3.5"/><circle cx="32" cy="54" r="3.5"/></g></svg>';
  const DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>';
  // a part of the front page is "#prices" there and "index.html#prices" everywhere else
  const address = (to, page) => to[0] === '#' && page !== 'index.html' ? 'index.html' + to : to;
  const html = page => `<header class="nl-top"><div class="nl-bar">
<a class="nl-logo" href="index.html">${MARK}Nordl Energy</a>
<div class="nl-menu" id="nlMenu"><nav class="nl-heads" aria-label="Main">
${MENU.map(([name, list]) => `<details name="nl-menu"><summary>${name}${DOWN}</summary><div class="nl-panel"><ul>
${list.map(([title, says, to, joined, open]) => `<li><a href="${address(to, page)}"><b>${title}</b><span>${says}</span></a>${open ? joined.map(j => `<a class="nl-sub" href="${address(j[2], page)}"><b>${j[0]}</b><span>${j[1]}</span></a>`).join('') : ''}</li>`).join('\n')}
</ul></div></details>`).join('\n')}
</nav><div class="nl-find"></div></div>
<button type="button" class="nl-mode" aria-label="Light or dark colours"><svg class="nl-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3 7 7M17 17l1.7 1.7M18.7 5.3 17 7M7 17l-1.7 1.7"/></svg><svg class="nl-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.2A8.3 8.3 0 0 1 9.8 4 8.3 8.3 0 1 0 20 14.2Z"/></svg></button>
<a class="nl-burger" href="#nlMenu">Menu</a>
</div></header>`;
  // Light or dark. Without a choice the pages follow the device; a press is kept in this browser only. This line stands first in every page's head
  // (written by scripts/energy_menu_html.cjs), so that the right colours are there before anything is drawn.
  const FIRST = `<script>try{const t=localStorage.getItem('nl-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}</script>`;
  if (typeof module === 'object' && module.exports) { module.exports = { MENU, html, FIRST }; return; }

  const top = document.querySelector('.nl-top'); if (!top) return;
  const nav = top.querySelector('.nl-heads'), heads = [...nav.querySelectorAll('details')], small = matchMedia('(max-width: 1080px)');
  const el = (tag, set, ...inside) => { const e = Object.assign(document.createElement(tag), set || {}); e.append(...inside); return e; };

  // ---- light or dark
  const root = document.documentElement, device = matchMedia('(prefers-color-scheme: dark)'), mode = top.querySelector('.nl-mode');
  const colours = () => root.dataset.theme || (device.matches ? 'dark' : 'light');
  const setMode = () => { if (mode) { const to = colours() === 'dark' ? 'light' : 'dark'; mode.dataset.to = to; mode.setAttribute('aria-label', `Use ${to} colours`); mode.title = `Use ${to} colours`; } dispatchEvent(new Event('nl-theme')); };
  const take = t => { if (t !== 'light' && t !== 'dark') return; root.dataset.theme = t; if (document.body.dataset.theme) document.body.dataset.theme = t; setMode(); };
  const kept = () => { try { return localStorage.getItem('nl-theme'); } catch { return null; } };
  if (mode) mode.onclick = () => { const to = colours() === 'dark' ? 'light' : 'dark'; take(to); try { localStorage.setItem('nl-theme', to); } catch { /* private window */ } };
  setMode(); device.addEventListener('change', setMode); addEventListener('storage', e => { if (e.key === 'nl-theme') take(e.newValue); }); addEventListener('pageshow', e => { if (e.persisted) take(kept()); });

  // ---- the headings: hover and click with a mouse, click and keys everywhere
  let pinned = null, timer = 0;
  const open = () => heads.find(d => d.open), show = one => heads.forEach(d => { d.open = d === one; });
  const burger = el('button', { type: 'button', className: 'nl-burger', textContent: 'Menu' }); burger.setAttribute('aria-controls', 'nlMenu'); burger.setAttribute('aria-expanded', 'false');
  top.querySelector('.nl-burger').replaceWith(burger); top.classList.add('nl-ready');
  const unfold = on => { top.classList.toggle('nl-open', on); burger.setAttribute('aria-expanded', String(on)); };
  const shut = () => { clearTimeout(timer); pinned = null; show(null); unfold(false); hide(); };
  burger.onclick = () => { const on = !top.classList.contains('nl-open'); shut(); unfold(on); };
  heads.forEach(d => {
    d.removeAttribute('name');
    const mouse = e => e.pointerType === 'mouse' && !small.matches;
    d.addEventListener('pointerenter', e => { if (!mouse(e)) return; clearTimeout(timer); timer = setTimeout(() => { if (open() !== d) { pinned = null; show(d); } }, open() ? 60 : 110); });
    d.addEventListener('pointerleave', e => { if (!mouse(e)) return; clearTimeout(timer); if (pinned !== d) timer = setTimeout(() => { if (open() !== pinned) show(pinned); }, 220); });
    // the first click on a heading that the mouse has opened keeps it open; the next one closes it
    d.querySelector('summary').addEventListener('click', e => { e.preventDefault(); clearTimeout(timer); if (d.open && (pinned === d || small.matches)) { pinned = null; show(null); } else { pinned = d; show(d); } });
  });
  nav.addEventListener('focusout', e => { if (!small.matches && e.relatedTarget && !nav.contains(e.relatedTarget)) { pinned = null; show(null); } });
  addEventListener('keydown', e => {
    if (e.key !== 'Escape') return; const d = open(), found = !hits.hidden, wide = top.classList.contains('nl-open'); if (!d && !found && !wide) return;
    e.stopImmediatePropagation();      // this Escape was for the menu, not for the page under it
    if (found && find.contains(document.activeElement)) { box.focus(); hide(); return; }
    const inside = top.contains(document.activeElement); shut(); if (inside || d) (small.matches ? burger : d ? d.querySelector('summary') : burger).focus();
  }, true);
  document.addEventListener('pointerdown', e => { if (!top.contains(e.target)) shut(); else if (!find.contains(e.target)) hide(); });
  top.addEventListener('click', e => { if (e.target.closest('a[href]')) shut(); });
  small.addEventListener('change', shut);

  // ---- the page you are on
  const links = [...nav.querySelectorAll('a:not(.nl-sub)')], file = p => p.slice(p.lastIndexOf('/') + 1) || 'index.html';
  const places = MENU.flatMap(([, list]) => list.map(([, , to, joins]) => [to, ...(joins || []).map(j => j[2])]));      // in the order of the links
  function here() {
    const page = file(location.pathname), at = hash => links.find((a, i) => places[i].some(to => { const [f, h] = to.split('#'); return (f.split('?')[0] || 'index.html') === page && (hash ? '#' + h === location.hash : h === undefined); }));
    const on = (location.hash && at(true)) || at(false);
    links.forEach(a => { if (a === on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    heads.forEach(d => d.classList.toggle('nl-here', !!on && d.contains(on)));
  }
  addEventListener('hashchange', here); here();

  // ---- search: pages at once, countries from the file of the power maps, power plants from the map's own list
  const find = top.querySelector('.nl-find'), box = el('input', { type: 'search', placeholder: 'Find page or country', autocomplete: 'off' }), hits = el('ul', { hidden: true }), said = el('p', { className: 'nl-sr' });
  box.setAttribute('aria-label', 'Find a page, a country or a power plant'); said.setAttribute('role', 'status'); find.append(box, hits, said);
  const hide = () => { hits.hidden = true; };
  const PAGES = MENU.flatMap(([group, list]) => list.flatMap(([title, says, to, joins]) => [[title, says, to, group], ...(joins || []).map(j => [...j, title])])).map(([title, says, to, sub]) => ({ title, sub, words: (title + ' ' + says).toLowerCase(), href: address(to, file(location.pathname)) }));
  const MAPS = { Europe: 'europe', Asia: 'asia', 'North America': 'north-america', 'South America': 'south-america', Africa: 'africa', Oceania: 'oceania' };
  let lands = null, plants = null, wanted = false, turn = 0;
  const json = async u => { const r = await fetch(u); if (!r.ok) throw Error(u + ' ' + r.status); return r.json(); };
  const countries = () => lands || (lands = json('data/region-power-v1.json').then(d => Object.entries(d.countries).map(([code, c]) => ({ title: c.name, sub: 'Country, on the map', words: c.name.toLowerCase(), code: code.toLowerCase(),
    href: `energy-map.html?region=${MAPS[c.continent] || 'world'}&country=${code}` }))).catch(() => { lands = null; return null; }));
  // the map's reader looks the plants up in the background, so that a list of this size never holds the page up
  function plantsFor(q) {
    if (!plants) plants = json('data/world-map/tiles-v1.json').then(d => {
      const url = d.files['plants-search-v1.json'].url, reader = new Worker('world-map-data.js?v=2'), waits = new Map(); let n = 0;
      reader.onmessage = e => { const done = waits.get(e.data.n); waits.delete(e.data.n); if (done) done(e.data.answer); };
      reader.onerror = () => { plants = null; waits.forEach(done => done({ lost: true })); waits.clear(); };
      return words => new Promise(done => { waits.set(++n, done); reader.postMessage({ n, ask: 'find', q: words, url, ids: [] }); });
    }).catch(() => { plants = null; return null; });
    return plants.then(look => look ? look(q) : { lost: true });
  }
  const row = (what, sub) => { what.className = 'nl-hit'; what.append(el('small', { textContent: sub })); return el('li', null, what); };
  const link = h => row(el('a', { href: h.href, textContent: h.title }), h.sub), tell = text => el('li', { className: 'nl-none', textContent: text });
  const best = (list, q, n) => list.filter(x => x.words.includes(q) || x.code === q).sort((a, b) => b.words.startsWith(q) - a.words.startsWith(q)).slice(0, n);
  let typing = 0;
  async function search() {
    clearTimeout(typing);      // a press right after typing: the search that still waits would only draw the list once more
    const q = box.value.trim().toLowerCase(), mine = ++turn; if (!q) { hits.replaceChildren(); hide(); return; }
    const late = () => mine !== turn, draw = (land, plant) => {
      const at = hits.contains(document.activeElement), rows = [...best(land || [], q, 5), ...best(PAGES, q, 6)].map(link);
      if (land === null) rows.push(tell('The list of countries did not load. Type again to try once more.'));
      if (q.length > 2) {
        if (!wanted) { const more = el('button', { type: 'button', textContent: 'Search power plants too' }); more.onclick = () => { wanted = true; box.focus(); search(); }; rows.push(row(more, 'Loads the full list of plants')); }
        else if (!plant) rows.push(tell('Looking through the power plants…'));
        else if (plant.lost) rows.push(tell('The list of power plants did not load. Type again to try once more.'));
        else rows.push(...plant.plants.map(p => link({ title: p[1], sub: [p[3] && p[3][0].toUpperCase() + p[3].slice(1), p[5] > 0 ? Math.round(p[5]).toLocaleString('en-GB') + ' MW' : '', p[2]].filter(Boolean).join(', '), href: `map.html?layers=grid,plants#map=11/${p[7]}/${p[6]}` })));
      }
      const n = rows.filter(r => r.querySelector('a')).length; if (!n) rows.unshift(tell('Nothing found'));
      hits.replaceChildren(...rows); hits.hidden = false; said.textContent = n === 1 ? '1 result' : n + ' results'; if (at) box.focus();
    };
    draw([], null); if (q.length < 2) return;
    const land = await countries(); if (late()) return; draw(land, null);
    if (q.length > 2 && wanted) { const plant = await plantsFor(q); if (!late()) draw(land, plant); }
  }
  box.addEventListener('input', () => { clearTimeout(typing); turn++; typing = setTimeout(search, 120); });
  box.addEventListener('focus', () => { if (box.value.trim() && hits.firstChild) hits.hidden = false; });
  find.addEventListener('focusout', e => { if (e.relatedTarget && !find.contains(e.relatedTarget)) hide(); });
  find.addEventListener('keydown', e => {
    const list = [...hits.querySelectorAll('a, button')], i = list.indexOf(document.activeElement);
    if (e.key === 'Enter' && document.activeElement === box) { e.preventDefault(); const first = hits.querySelector('a'); if (first && !hits.hidden) first.click(); return; }
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || hits.hidden || !list.length) return;
    e.preventDefault(); (e.key === 'ArrowDown' ? list[Math.min(i + 1, list.length - 1)] : i > 0 ? list[i - 1] : box).focus();
  });
})();
