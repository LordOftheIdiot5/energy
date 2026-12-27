/* Data centres (data-centres.html): where they are, how much power they use, the power plants of the same country, and every mapped site.
 * Sites: OpenStreetMap (data/world-map/data-centres-v1.json). Power use: published figures only (data/data-centre-power-v1.json); most countries have none, and
 * that is said. Power plants: region-power-v1. We never work out the use of one site or of a country without a published figure.
 * The functions at the top draw nothing, so node can test them (tests/test_data_centres_page.cjs). */
(function (g) {
  'use strict';
  const node = typeof module === 'object' && module.exports, num = v => typeof v === 'number' && isFinite(v);
  const TWO = Object.fromEntries('AFGAF ALBAL DZADZ ASMAS AGOAO ATGAG ARGAR ARMAM ABWAW AUSAU AUTAT AZEAZ BHSBS BHRBH BGDBD BRBBB BLRBY BELBE BLZBZ BENBJ BMUBM BTNBT BOLBO BIHBA BWABW BRABR VGBVG BRNBN BGRBG BFABF BDIBI KHMKH CMRCM CANCA CPVCV CYMKY CAFCF TCDTD CHLCL CHNCN COLCO COMKM COGCG CODCD COKCK CRICR CIVCI HRVHR CUBCU CUWCW CYPCY CZECZ DNKDK DJIDJ DMADM DOMDO ECUEC EGYEG SLVSV GNQGQ ERIER ESTEE SWZSZ ETHET FLKFK FROFO FJIFJ FINFI FRAFR GUFGF PYFPF GABGA GMBGM GEOGE DEUDE GHAGH GIBGI GRCGR GRLGL GRDGD GLPGP GUMGU GTMGT GINGN GNBGW GUYGY HTIHT HNDHN HKGHK HUNHU ISLIS INDIN IDNID IRNIR IRQIQ IRLIE ISRIL ITAIT JAMJM JPNJP JORJO KAZKZ KENKE KIRKI PRKKP KORKR XKXXK KWTKW KGZKG LAOLA LVALV LBNLB LSOLS LBRLR LBYLY LTULT LUXLU MACMO MDGMG MWIMW MYSMY MDVMV MLIML MLTMT MHLMH MTQMQ MRTMR MUSMU MEXMX FSMFM MDAMD MNGMN MNEME MSRMS MARMA MOZMZ MMRMM NAMNA NRUNR NPLNP NLDNL NCLNC NZLNZ NICNI NERNE NGANG NIUNU MKDMK MNPMP NORNO OMNOM PAKPK PLWPW PSEPS PANPA PNGPG PRYPY PERPE PHLPH POLPL PRTPT PRIPR QATQA REURE ROURO RUSRU RWARW SHNSH KNAKN LCALC SPMPM VCTVC WSMWS STPST SAUSA SENSN SRBRS SYCSC SLESL SGPSG SVKSK SVNSI SLBSB SOMSO ZAFZA SSDSS ESPES LKALK SDNSD SURSR SWESE CHECH SYRSY TWNTW TJKTJ TZATZ THATH TLSTL TGOTG TONTO TTOTT TUNTN TURTR TKMTM TCATC TUVTV UGAUG UKRUA AREAE GBRGB USAUS URYUY UZBUZ VUTVU VENVE VNMVN VIRVI ESHEH YEMYE ZMBZM ZWEZW'.split(' ').map(s => [s.slice(3), s.slice(0, 3)]));   // two letters (the sites and the map) to three (the plants)
  const the = s => (/^(United|Netherlands|Philippines|Czech Republic|Bahamas|Maldives|Isle of|Cayman|Dominican|Faroe)/.test(s) ? 'the ' + s : s);
  // the newest published share of one country: measured by its own statistics office before an estimate
  function share(P, k) {
    if (!P) return null; const m = P.measured.find(q => q.k === k); if (m) { const r = m.rows[m.rows.length - 1]; return { v: r[1] / r[2] * 100, year: r[0], twh: r[1] / 1000, measured: true, source: m.source, url: m.url }; }
    const e = P.shares.find(q => q.k === k); if (!e) return null; const r = e.rows[e.rows.length - 1]; return { v: r[1], year: r[0], twh: null, measured: false, source: P.shareSource.name, url: P.shareSource.url };
  }
  // what the plants of one country can make, largest fuel first
  function mix(R, k) { const c = R && R.countries[TWO[k]]; if (!c) return null; const a = Object.entries(c.gw).filter(q => q[1] > 0).sort((x, y) => y[1] - x[1]), all = a.reduce((t, q) => t + q[1], 0); return all ? { all, plants: c.plants, fuels: a.map(([f, v]) => [f, v, v / all * 100]) } : null; }
  // sites with a name or an operator first, then by the area that is mapped
  function find(d, code, words) {
    const q = String(words || '').trim().toLowerCase(), has = s => String(s || '').toLowerCase().includes(q);
    return d.rows.filter(r => (!code || r[4] === code) && (!q || has(r[2]) || has(r[3]))).sort((a, b) => (b[2] || b[3] ? 1 : 0) - (a[2] || a[3] ? 1 : 0) || (b[5] || 0) - (a[5] || 0));
  }
  const api = { TWO, share, mix, find, the };
  if (node) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), N = g.NordlParts, F = g.NordlMapFrame, esc = N.esc, S = { k: 'US', d: undefined, p: undefined, r: undefined, all: false }, FILES = { d: 'data/world-map/data-centres-v1.json', p: 'data/data-centre-power-v1.json', r: 'data/region-power-v1.json' };
  const FUEL = { coal: ['Coal', '#7a5a49'], gas: ['Gas', '#c9743a'], oil: ['Oil', '#a33d3d'], nuclear: ['Nuclear', '#b8408a'], hydro: ['Water', '#2b78d0'], wind: ['Wind', '#159a86'], solar: ['Sun', '#d99a12'], bioenergy: ['Biomass and waste', '#6f9440'], geothermal: ['Heat from the ground', '#8a63b5'] };
  const n0 = v => Math.round(v).toLocaleString('en-GB'), pc = v => (v < .1 ? 'under 0.1' : v.toFixed(v < 10 ? 1 : 0)) + ' %', gw = v => (v < .1 ? n0(v * 1000) + ' MW' : (v >= 10 ? n0(v) : v.toFixed(1)) + ' GW'), area = v => (v >= 1e5 ? (v / 1e6).toFixed(1) + ' km²' : n0(v) + ' m²'), link = (u, t) => `<a href="${esc(u)}">${esc(t)}</a>`;
  const put = (id, raw) => { const e = $(id), html = String(raw).replace(/([0-9]) (?=(?:%|[GMTk]Wh?)(?![A-Za-z0-9]))/g, '$1\u00a0'); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } };
  const day = s => new Date(s.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
  const lands = () => (S.d ? S.d.countries.filter(c => c[0] !== '??') : []), sites = k => { const c = lands().find(q => q[0] === k); return c ? c[2] : 0; }, name = k => { const c = lands().find(q => q[0] === k); return c ? c[1] : F.nameOf(k); };
  const gone = what => `<p class="np-none">${what} could not be loaded. <button type="button" class="np-btn" data-again>Try again</button></p>`;

  const known = () => (S.p ? [...S.p.measured, ...S.p.shares].map(q => q.k).filter(k => k && k.length === 2) : []);
  const SCALE = { b: [0, 1, 3, 5, 15], c: ['#1f5768', '#23787a', '#2f9a86', '#d99a12', '#e0704a'], a: '0 %', z: '15 % or more of the country’s power', s: v => pc(v), u: 'data centres’ share of the power each country uses' };
  const count = () => (S.d ? [[n0(S.d.sites), '', 'sites on the map'], [n0(lands().length), '', 'countries and areas']] : []);
  const w = () => (S.p ? S.p.world : null);
  const frame = F.create($('top'), {
    label: 'Data centres in the world', load: (p, late) => NordlData.load(p, late), start: 'sites', codes: () => lands().map(c => c[0]), name: k => name(k),
    places: { label: 'Choose a place', items: F.places('world', 'europe', 'north-america', 'asia') },
    views: {
      sites: { name: 'All sites', layers: ['centres'], say: () => ({ title: 'Data centres around the world', lead: S.d ? `Each light is a building or a campus full of computers that run day and night. ${lands()[0][1] === 'United States' ? 'The United States' : esc(lands()[0][1])} has the most on the map: ${n0(lands()[0][2])}.` : S.d === null ? 'The list could not be loaded.' : 'Loading the list.', fresh: S.d ? `Mapped by volunteers, collected ${day(S.d.retrieved)}. Not a full list.` : '', figs: [...count(), ...(w() ? [[n0(w().twh), 'TWh', `used in ${w().year}, estimate`]] : [])] }) },
      power: { name: 'Share of the power', scale: SCALE, layers: [], value: k => { const s = share(S.p, k); return s ? s.v : null; }, means: 'How much of all the power used in the country goes to data centres. Grey: we have no published figure.',
        say: () => { const i = share(S.p, 'IE'), u = share(S.p, 'US'); return { title: i ? `Data centres use ${Math.round(i.v)} % of the power in Ireland` : 'How much of the power they use', lead: i && u ? `In the United States it is about ${Math.round(u.v)} %, and in the whole world about ${w().share.toFixed(1)} %. Few countries publish a figure.` : S.p === null ? 'The figures could not be loaded.' : 'Loading the figures.', figs: i ? [[String(Math.round(i.v)), '%', `Ireland, ${i.year}, measured`], [u.v.toFixed(1), '%', `United States, ${u.year}, estimate`]] : [] }; } },
      plants: { name: 'Beside power plants', layers: ['centres', 'plants'], say: () => ({ title: 'Data centres and power plants', lead: 'White lights are data centres. The colours are power plants. A plant close by does not mean that it serves the data centre: the grid mixes all power.', figs: count() }) }
    },
    country: k => { const s = share(S.p, k), m = mix(S.r, k), n = sites(k); return { figs: [...(n ? [[n0(n), '', 'sites on the map']] : []), ...(s ? [[s.v.toFixed(s.v < 10 ? 1 : 0), '%', `of its power, ${s.year}, ${s.measured ? 'measured' : 'estimate'}`]] : [])], notes: s ? [] : ['We have no published figure for how much power they use here.'], mixTitle: 'What its power plants can make', mix: m ? m.fuels.map(([f, v]) => [FUEL[f][0], v, FUEL[f][1]]) : [], now: false, noFlows: ' ' }; },
    on: { country: k => { if (k && sites(k)) choose(k); } },
    lost: () => { const a = [['d', 'the list of data centres'], ['p', 'the power use'], ['r', 'the power plants']].filter(q => S[q[0]] === null); return a.length ? `<p>Not loaded: ${a.map(q => q[1]).join(', ')}. <button type="button" class="np-btn" data-again>Try again</button></p>` : ''; }
  });

  function use() {   // the whole world, and Ireland year by year
    const P = S.p; if (!P) { put('dcUseSay', P === null ? gone('The figures for power use') : 'Loading the figures.'); return; } const W = P.world, I = P.measured[0], a = I.rows[0], z = I.rows[I.rows.length - 1];
    put('dcUseSay', `All data centres in the world used about <b>${n0(W.twh)} TWh</b> in ${W.year}. That is ${W.share.toFixed(1)} % of all power. The International Energy Agency expects about ${n0(W.nextTwh)} TWh in ${W.nextYear}.`);
    put('dcUseFigs', [[n0(W.twh) + ' TWh', `used in ${W.year}`, 'Estimate for the whole world. 1 TWh is a billion kWh.'], ['about ' + n0(W.nextTwh) + ' TWh', `expected in ${W.nextYear}`, `A projection, not a fact. About ${W.nextShare} % of all power that year.`], [pc(share(P, 'US').v), 'of the power in the United States', `Estimate for ${share(P, 'US').year}. It was ${pc(P.shares.find(q => q.k === 'US').rows[0][1])} in ${P.shares.find(q => q.k === 'US').rows[0][0]}.`], [pc(z[1] / z[2] * 100), 'of the power in Ireland', `Measured in ${z[0]}. It was ${pc(a[1] / a[2] * 100)} in ${a[0]}.`]].map(([v, t, n]) => `<div><b>${esc(v)}</b><span>${esc(t)}</span><small>${esc(n)}</small></div>`).join(''));
    put('dcShares', N.rank([[I.name + ', measured', z[1] / z[2] * 100, pc(z[1] / z[2] * 100), '#d9822b'], ...P.shares.map(q => { const r = q.rows[q.rows.length - 1]; return [q.name, r[1], pc(r[1]), q.k === 'world' ? '#1a9a7a' : '']; }).sort((x, y) => y[1] - x[1])]));
    put('dcShareSrc', `Share of all power used, ${P.shares[0].rows.slice(-1)[0][0]}. Estimates: ${link(P.shareSource.url, P.shareSource.name)}, CC BY 4.0. Ireland: ${link(I.url, I.source)}, CC BY 4.0, metered. The two are not worked out in the same way.`);
    N.plot($('dcChart'), { n: I.rows.length, series: [{ v: I.rows.map(r => r[1] / 1000), c: '#d9822b', bars: true }], ticks: I.rows.map((r, i) => [i, r[0]]), start: I.rows.length - 1, label: 'Power used by data centres in Ireland by year, TWh', say: i => { const r = I.rows[i]; return `<b>${r[0]}</b>: ${(r[1] / 1000).toFixed(2)} TWh, ${pc(r[1] / r[2] * 100)} of all metered power in Ireland.`; } });
    put('dcTable', N.table('Ireland, metered power by year, GWh', ['Year', 'Data centres', 'All users', 'Share'], I.rows.slice().reverse().map(r => [r[0], n0(r[1]), n0(r[2]), pc(r[1] / r[2] * 100)])) + N.table('Share of all power used, estimates', ['Place', ...P.shares[0].rows.map(r => r[0])], P.shares.map(q => [esc(q.name), ...q.rows.map(r => pc(r[1]))])));
  }
  function place() {   // one country: its sites, the published share, and what its plants can make
    const sel = $('dcPick'), L = lands().slice().sort((a, b) => a[1].localeCompare(b[1])); if (S.d && !sel.options.length) sel.innerHTML = L.map(c => `<option value="${esc(c[0])}">${esc(c[1])}</option>`).join(''); if (sel.value !== S.k) sel.value = S.k;
    if (!S.d || S.r === undefined || S.p === undefined) { put('dcPlaceSay', S.d === null ? gone('The list of data centres') : 'Loading the figures.'); return; }
    const s = share(S.p, S.k), m = mix(S.r, S.k), n = sites(S.k), who = the(name(S.k)); $('dcPlaceTitle').textContent = `The power in ${who}`;
    put('dcPlaceSay', (s ? `Data centres use <b>${s.measured ? '' : 'about '}${pc(s.v)}</b> of the power in ${esc(who)}${s.measured ? '' : '. This is an estimate'} (${s.year}).` : S.p === null ? 'The figures for power use could not be loaded.' : `We have <b>no published figure</b> for how much power data centres use in ${esc(who)}, so we show none.`) + (m ? ` Most of what the power plants there can make is ${FUEL[m.fuels[0][0]][0].toLowerCase()}.` : ''));
    put('dcPlaceFigs', [[n0(n), n === 1 ? 'site on the map' : 'sites on the map', `${pc(n / S.d.sites * 100)} of all we have in the world.`], [s ? pc(s.v) : '–', 'of the power used', s ? `${s.measured ? 'Measured' : 'Estimate'}, ${s.year}.` : 'No published figure.'], [m ? gw(m.all) : '–', 'power plants can make', m ? `${n0(m.plants)} plants at full power.` : 'No figure.']].map(([v, t, x]) => `<div><b>${esc(v)}</b><span>${esc(t)}</span><small>${esc(x)}</small></div>`).join(''));
    put('dcMix', m ? `<h3>What the power plants can make</h3>${N.rank(m.fuels.map(([f, v, q]) => [FUEL[f][0], v, `${gw(v)}, ${pc(q)}`, FUEL[f][1]]))}` : S.r === null ? gone('The list of power plants') : '<p class="np-none">We have no list of power plants here.</p>');
    const ops = {}; S.d.rows.forEach(r => { if (r[4] === S.k && r[3]) ops[r[3]] = (ops[r[3]] || 0) + 1; }); const O = Object.entries(ops).sort((a, b) => b[1] - a[1]).slice(0, 8);
    put('dcOps', `<h3>Who runs them</h3>${O.length ? N.rank(O.map(([q, v]) => [q, v, `${n0(v)} ${v === 1 ? 'site' : 'sites'}`, '#5b7fd0'])) : '<p class="np-none">No operator is mapped here.</p>'}`);
  }
  function world() {
    if (!S.d) { put('dcWorldSay', S.d === null ? gone('The list of data centres') : 'Loading the list.'); if (S.d === null) put('dcList', '<p class="np-none">No list to search in.</p>'); return; } const d = S.d, L = lands(), who = d.rows.filter(r => r[3]).length;
    put('dcWorldSay', `The map has <b>${n0(d.sites)} sites</b> in ${n0(L.length)} countries and areas. We know who runs ${Math.round(who / d.sites * 100)} % of them.`);
    put('dcLands', `<h3>Countries with most sites</h3>${N.rank(L.slice(0, 12).map(c => [c[1], c[2], n0(c[2])]))}`); put('dcFirms', `<h3>Companies with most sites</h3>${N.rank(d.operators.slice(0, 12).map(c => [c[0], c[1], n0(c[1]), '#5b7fd0']))}`);
    const sel = $('dcCountry'); if (sel.options.length < 2) sel.innerHTML = '<option value="">All countries</option>' + d.countries.map(c => `<option value="${esc(c[0])}">${esc(c[0] === '??' ? 'Country not known' : c[1])} (${n0(c[2])})</option>`).join(''); list();
  }
  function list() {
    const R = S.found = find(S.d, $('dcCountry').value, $('dcFind').value), top = S.all ? R.slice(0, 500) : R.slice(0, 20);
    put('dcList', R.length ? N.table(`${n0(R.length)} ${R.length === 1 ? 'site' : 'sites'}${top.length < R.length ? `, the first ${n0(top.length)} shown` : ''}`, ['Site', 'Company', 'Country', 'Mapped area'], top.map(r => [`<a href="map.html?show=dc#map=14/${r[1]}/${r[0]}">${esc(r[2] || 'No name on the map')}</a>`, esc(r[3] || 'Not known'), esc(r[4] === '??' ? 'Not known' : name(r[4])), r[5] ? area(r[5]) : 'Not known'])) : '<p class="np-none">No site has that name here.</p>');
    $('dcMore').hidden = S.all || R.length <= 20;
  }
  function choose(k) { S.k = k; const u = new URL(location.href); u.searchParams.set('country', k); history.replaceState(null, '', u); place(); }
  const PART = { d: [place, world], p: [use, place], r: [place] };
  function load() { Object.keys(FILES).filter(k => !S[k]).forEach(k => { S[k] = undefined; NordlData.json(FILES[k]).then(v => { S[k] = v; }, () => { S[k] = null; }).then(() => { if (k === 'd' && S.d && !sites(S.k)) S.k = 'US'; PART[k].forEach(f => f()); frame.update(); if (k === 'd' && S.d && asked === S.k) frame.country(S.k); if (['d', 'p', 'r'].every(q => S[q] !== undefined)) document.body.dataset.ready = '1'; }); }); }
  $('dcPick').onchange = e => { frame.country(e.target.value); choose(e.target.value); }; $('dcCountry').onchange = () => { S.all = false; list(); }; $('dcFind').oninput = () => { if (S.d) { S.all = false; list(); } }; $('dcMore').onclick = () => { S.all = true; list(); };
  document.addEventListener('click', e => {
    if (e.target.closest('[data-again]')) { load(); frame.update(); return; } const b = e.target.closest('[data-save]'); if (!b) return;
    if (b.dataset.save === 'sites' && S.d) N.csv('nordl-data-centres.csv', ['site', 'company', 'country', 'mapped_area_m2', 'latitude', 'longitude', 'source'], (S.found || S.d.rows).map(r => [r[2], r[3], r[4] === '??' ? '' : name(r[4]), r[5], r[1], r[0], '© OpenStreetMap contributors (ODbL)']));
    if (b.dataset.save === 'use' && S.p) N.csv('nordl-data-centre-power.csv', ['place', 'year', 'share_of_power_percent', 'gwh', 'kind', 'source'], [...S.p.measured.flatMap(q => q.rows.map(r => [q.name, r[0], Math.round(r[1] / r[2] * 1000) / 10, r[1], 'measured', q.source])), ...S.p.shares.flatMap(q => q.rows.map(r => [q.name, r[0], Math.round(r[1] * 100) / 100, null, 'estimate', S.p.shareSource.name]))]);
  });
  const asked = (new URLSearchParams(location.search).get('country') || '').toUpperCase(); if (TWO[asked]) S.k = asked;   // ?country=NO
  load(); use(); place(); world();
})(typeof window === 'undefined' ? globalThis : window);
