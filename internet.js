/* Internet and mobile (internet.html): fibre and 5G by country, sea cables, masts. The first part works on the figures alone and is tested in node
 * (tests/test_internet_page.cjs); the second part draws. Missing is said in words and is never zero. There is no source for outages that we may use,
 * so the page says that and shows no map, number or zero for them. */
(function (g) {
  'use strict';
  const EU = 'EU', KINDS = { fibre: 'Fibre', '5g': '5G' }, ok = v => typeof v === 'number' && isFinite(v);
  // Zones of the countries in the file, for a first guess. Never sent anywhere
  const ZONES = { Vienna: 'AT', Brussels: 'BE', Sofia: 'BG', Zurich: 'CH', Nicosia: 'CY', Prague: 'CZ', Berlin: 'DE', Copenhagen: 'DK', Tallinn: 'EE', Madrid: 'ES', Helsinki: 'FI', Paris: 'FR', London: 'GB', Athens: 'GR', Zagreb: 'HR', Budapest: 'HU', Dublin: 'IE', Rome: 'IT', Vilnius: 'LT', Luxembourg: 'LU', Riga: 'LV', Malta: 'MT', Amsterdam: 'NL', Oslo: 'NO', Warsaw: 'PL', Lisbon: 'PT', Bucharest: 'RO', Stockholm: 'SE', Ljubljana: 'SI', Bratislava: 'SK' };
  const guess = zone => zone === 'Atlantic/Reykjavik' ? 'IS' : ZONES[String(zone).replace('Europe/', '').replace('Asia/', '')] || '';
  const THE = { NL: 'the ', GB: 'the ', EU: 'the ' };
  const one = v => (Math.round(v * 10) / 10).toLocaleString('en-GB'), pct = v => one(v) + '%', n0 = v => Math.round(v).toLocaleString('en-GB');
  const row = (doc, k) => doc && doc.rows.find(r => r.code === k) || null;
  const last = doc => doc.years[doc.years.length - 1];
  const series = (doc, k, tech, area) => { const r = row(doc, k), f = r && r.figures[tech]; return f && f[area] || doc.years.map(() => null); };
  // the figure for the newest year in the file; null when there is none for that year
  const figure = (doc, k, tech, area) => { const v = series(doc, k, tech, area)[doc.years.length - 1]; return ok(v) ? v : null; };

  // [title, sentence] for one country, or for the EU
  function headline(doc, k, name, tech, area) {
    const who = (THE[k] || '') + name, t = KINDS[tech], v = figure(doc, k, tech, area), rural = area === 'rural', other = tech === 'fibre' ? '5g' : 'fibre', all = figure(doc, k, tech, 'total'), out = figure(doc, k, tech, 'rural'), o = figure(doc, k, other, 'total'), y = last(doc);
    const title = v == null ? `Eurostat gives no ${rural ? 'rural ' : ''}${tech === 'fibre' ? 'fibre' : '5G'} figure for ${who}` : `${t} reaches ${pct(v)} of ${rural ? 'rural homes' : 'homes'} in ${who}`;
    const S = [rural ? all == null ? '' : `In the whole ${k === EU ? 'area' : 'country'} it is ${pct(all)}.` : out == null ? '' : `In rural areas it is ${pct(out)}.`, o == null ? '' : `${KINDS[other]} reaches ${pct(o)} of homes.`].filter(Boolean);
    return [title, (S.length || v != null ? [...S, `Figures for ${y}.`] : [`The file ends in ${y}.`]).join(' ')];
  }
  // "Norway went from 58.7% in 2018 to 91% in 2025."
  function change(doc, k, name, tech) {
    const v = series(doc, k, tech, 'total'), have = v.map((x, i) => [x, doc.years[i]]).filter(q => ok(q[0])), who = THE[k] ? 'The ' + name : name;
    if (!have.length) return `Eurostat gives no ${tech === 'fibre' ? 'fibre' : '5G'} figures for ${(THE[k] || '') + name}.`;
    const a = have[0], z = have[have.length - 1]; return a === z ? `${who} has one figure: ${pct(a[0])} in ${a[1]}.` : a[0] === z[0] ? `${who} had ${pct(a[0])} in both ${a[1]} and ${z[1]}.` : `${who} went from ${pct(a[0])} in ${a[1]} to ${pct(z[0])} in ${z[1]}.`;
  }
  // whole country minus rural areas, in percentage points; countries only, largest first. without: the countries with a figure missing
  function gaps(doc, tech) {
    const rows = [], without = [];
    doc.rows.forEach(r => { if (r.code === EU) return; const a = figure(doc, r.code, tech, 'total'), b = figure(doc, r.code, tech, 'rural'); if (a == null || b == null) without.push(r.name); else rows.push({ code: r.code, name: r.name, all: a, rural: b, gap: Math.round((a - b) * 10) / 10 }); });
    rows.sort((a, b) => b.gap - a.gap || a.name.localeCompare(b.name)); return { rows, without };
  }
  // place among the countries that have a figure; countries with the same figure share a place
  function place(doc, k, tech) {
    const v = figure(doc, k, tech, 'total'); if (v == null || k === EU) return null; const all = doc.rows.filter(r => r.code !== EU).map(r => figure(doc, r.code, tech, 'total')).filter(ok);
    return { place: 1 + all.filter(x => x > v).length, of: all.length };
  }
  const SORTS = { name: ['Name', null], fibre: ['Fibre, highest first', ['fibre', 'total']], fibreRural: ['Fibre in rural areas, highest first', ['fibre', 'rural']], five: ['5G, highest first', ['5g', 'total']], fiveRural: ['5G in rural areas, highest first', ['5g', 'rural']] };
  function sorted(doc, by, find) {
    const q = String(find || '').trim().toLowerCase(), s = (SORTS[by] || SORTS.name)[1], v = r => s ? figure(doc, r.code, ...s) : null;
    return doc.rows.filter(r => !q || r.name.toLowerCase().includes(q)).sort((a, b) => { const x = v(a), y = v(b); return (x == null) - (y == null) || (x == null ? 0 : y - x) || a.name.localeCompare(b.name); });
  }

  /* ---------- the map: squares and lines ---------- */
  const STEPS = [0, 1, 3, 10, 40], SHADES = ['#2a4a7a', '#3a6fb0', '#3fa0c8', '#6fd0c0', '#e6f29a'], WORDS = ['Under 1', '1 to 3', '3 to 10', '10 to 40', '40 or more'];
  const step = v => { let i = 0; STEPS.forEach((s, j) => { if (v >= s) i = j; }); return i; };
  const area = (south, size) => { const R = 6371.0088, d = Math.PI / 180; return R * R * size * d * (Math.sin((south + size) * d) - Math.sin(south * d)); };   // km2 of a square of so many degrees
  // the half-degree squares of the file joined to larger ones: [west, south, masts, masts per 1,000 km2 of the whole square]. Squares without masts are left out
  function squares(doc, size) {
    const sum = new Map(); doc.rows.forEach(r => { if (!(r[2] > 0)) return; const w = Math.floor(r[0] / size) * size, s = Math.floor(r[1] / size) * size, k = w + ',' + s, q = sum.get(k); if (q) q[2] += r[2]; else sum.set(k, [w, s, r[2]]); });
    return [...sum.values()].map(q => [...q, q[2] / area(q[1], size) * 1000]);
  }
  const inEurope = p => p[0] > -32 && p[0] < 62 && p[1] > 27 && p[1] < 82;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const cable = r => r.name || 'Cable without a name on the map';
  const cableSays = r => [`${n0(r.km)} km mapped`, r.from ? `first year ${r.from}` : '', r.disused ? 'no longer in use' : ''].filter(Boolean).join(', ');
  const cableMarks = (doc, europe) => doc.rows.filter(r => !europe || r.line.some(inEurope)).map(r => ({ kind: 'line', path: europe ? r.line.filter(p => p[0] > -100 && p[0] < 125 && p[1] > -20) : r.line, colour: r.disused ? '#93a3b5' : '#5fe3ff', width: 1.6, html: `<b>${esc(cable(r))}</b>${esc(cableSays(r))}` })).filter(m => m.path.length > 1);
  const mastMarks = (doc, europe) => { const z = europe ? .5 : 1; return squares(doc, z).filter(q => !europe || inEurope(q)).map(([w, s, n, d]) => ({ kind: 'area', path: [[w, s], [w + z, s], [w + z, s + z], [w, s + z]], colour: SHADES[step(d)], html: `<b>${d < 1 ? 'Under 1 mast' : `${one(d)} mast${one(d) === '1' ? '' : 's'}`} per 1,000 km²</b>${n0(n)} mapped in this square` })); };
  const cableRows = (doc, find) => { const q = String(find || '').trim().toLowerCase(); return doc.rows.filter(r => r.name && (!q || r.name.toLowerCase().includes(q))).sort((a, b) => a.name.localeCompare(b.name) || b.km - a.km); };

  /* ---------- Norway, place by place: Nkom's figures. Never in one list with Eurostat's ---------- */
  // key: [button, what the card says, of what, sentence]
  const NORWAY = {
    fibre: ['Fibre', 'Fibre', 'homes', v => `Fibre reaches ${v} of homes`],
    gigabit: ['1,000 Mbit/s', '1,000 Mbit/s or more', 'homes', v => `Fixed broadband of 1,000 Mbit/s or more reaches ${v} of homes`],
    home5g: ['5G', '5G', 'homes', v => `5G reaches ${v} of homes`],
    home5g100: ['Fast 5G', '5G, 100 Mbit/s or more', 'homes', v => `5G of 100 Mbit/s or more reaches ${v} of homes`],
    land5g: ['5G, land area', '5G', 'land', v => `5G covers ${v} of the land area`],
    land: ['4G or 5G, land area', '4G or 5G', 'land', v => `4G or 5G covers ${v} of the land area`]
  };
  // nearly all is not all, and nearly nothing is not nothing
  const share = v => !ok(v) ? 'No figure' : v < 100 && v >= 99.95 ? 'over 99.9%' : v > 0 && v < .05 ? 'under 0.1%' : pct(v);
  const fieldAt = (doc, f) => Object.keys(doc.fields).indexOf(f);
  // every place in the file: Norway, the counties, the municipalities. Two municipalities can have the same name, so the county is part of the key
  function places(doc) {
    const wide = (r, kind) => ({ key: r.name, name: r.name, kind, county: kind === 'county' ? r.name : '', all: r.all, rural: r.rural });
    return [wide(doc.norway, 'country'), ...doc.counties.map(r => wide(r, 'county')), ...doc.municipalities.map(r => ({ key: `${r[0]},${r[1]}`, name: r[0], kind: 'municipality', county: r[1], all: r.slice(2), rural: null }))];
  }
  const value = (doc, p, f, area) => { const v = (area === 'rural' ? p.rural || [] : p.all)[fieldAt(doc, f)]; return ok(v) ? v : null; };
  const counties = (doc, f) => places(doc).filter(p => p.kind === 'county' && value(doc, p, f) != null).sort((a, b) => value(doc, b, f) - value(doc, a, f) || a.name.localeCompare(b.name, 'nb'));
  function norwaySays(doc, f) { const C = counties(doc, f), v = value(doc, places(doc)[0], f), a = C[C.length - 1], z = C[0]; return v == null ? 'There is no figure for the whole country.' : `${NORWAY[f][3](share(v))} in Norway.${C.length > 1 ? ` By county it goes from ${share(value(doc, a, f))} in ${a.name} to ${share(value(doc, z, f))} in ${z.name}.` : ''}`; }
  function towns(doc, by, find) {
    const q = String(find || '').trim().toLowerCase(), v = p => NORWAY[by] ? value(doc, p, by) : null;
    return places(doc).filter(p => p.kind === 'municipality' && (!q || p.name.toLowerCase().includes(q) || p.county.toLowerCase().includes(q))).sort((a, b) => { const x = v(a), y = v(b); return (x == null) - (y == null) || (x == null ? 0 : y - x) || a.name.localeCompare(b.name, 'nb') || a.county.localeCompare(b.county, 'nb'); });
  }

  const pure = { NORWAY, share, places, value, counties, norwaySays, towns, EU, guess, pct, figure, headline, change, gaps, place, sorted, squares, area, step, cableMarks, mastMarks, cableRows, cableSays };
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }

  /* ================================================ drawing ================================================ */
  const N = g.NordlParts, F = g.NordlMapFrame, $ = id => document.getElementById(id), KEY = 'energy-internet-country', FILES = { doc: 'data/internet/broadband-coverage-v1.json', cables: 'data/internet/sea-cables-v1.json', masts: 'data/internet/mast-density-v1.json', norway: 'data/internet/norway-coverage-v1.json' };
  const OTHERS = ['AL', 'BA', 'BY', 'MD', 'ME', 'MK', 'RS', 'RU', 'TR', 'UA', 'XK'];   // on the map, not in the file
  const S = { k: EU, what: 'fibre', chart: 'fibre', gap: 'fibre', a: '', b: '', doc: undefined, cables: undefined, masts: undefined, norway: undefined, place: 'Norway', local: 'fibre', guess: '' }, drawn = {}, put = (id, html) => { const e = $(id); if (e.innerHTML !== html) e.innerHTML = html; };
  const named = k => (row(S.doc, k) || { name: k === EU ? 'European Union' : F.nameOf(k) }).name, short = k => k === EU ? 'EU' : named(k), codes = () => [...(S.doc ? S.doc.rows.map(r => r.code).filter(k => k !== EU) : []), ...OTHERS];
  const say = v => v == null ? 'No figure' : pct(v), WHAT = { fibre: ['fibre', 'total'], fibreRural: ['fibre', 'rural'], five: ['5g', 'total'], fiveRural: ['5g', 'rural'] };
  const again = '<button type="button" class="np-btn" data-load-again>Try again</button>';
  // data-cache.js asks again when the button is pressed, and hands the file over when it comes
  function need(q) { if (S[q] !== undefined) return S[q]; S[q] = null; const got = d => { if (d) { S[q] = d; S[q + 'Gone'] = false; } else if (!S[q]) S[q + 'Gone'] = true; all(); }; NordlData.load(FILES[q], got).then(got); return null; }
  const marks = (q, make) => frame => { const doc = need(q); if (!doc) return []; const e = frame.state().view === 'cover', id = q + e; return drawn[id] || (drawn[id] = make(doc, e)); };
  const lead = (q, words) => S[q] ? words(S[q]) : S[q + 'Gone'] ? 'The file could not be loaded.' : 'Loading the map.';

  const SCALE = { b: [0, 45, 60, 75, 90], c: F.SCALES.ren.c, a: 'Under 45%', z: '90% or more', s: pct, u: 'share of homes that can get it' };
  const frame = F.create($('top'), {
    label: 'Map of internet and mobile', name: named, detail: false, codes,
    start: ['cables', 'masts'].includes(new URLSearchParams(location.search).get('map')) ? new URLSearchParams(location.search).get('map') : 'cover',
    views: {
      cover: { name: 'Fibre and 5G', area: 'europe', scale: SCALE, layers: [], value: k => S.doc ? figure(S.doc, k, ...WHAT[S.what]) : null,
        choices: { label: 'What the colours show', now: () => S.what, items: [['fibre', 'Fibre'], ['fibreRural', 'Fibre, rural'], ['five', '5G'], ['fiveRural', '5G, rural']], pick: k => { S.what = k; frame.update(); } },
        note: () => S.doc ? `Share of homes that can get it, ${last(S.doc)}. Source: Eurostat.` : '',
        say: () => { if (!S.doc) return { title: 'Internet and mobile', lead: lead('doc', () => '') }; const [title, text] = headline(S.doc, S.k, short(S.k), ...WHAT[S.what]); return { title, lead: text }; } },
      cables: { name: 'Sea cables', area: 'world', at: [2, 46, 1.9], layers: ['cables'],
        say: () => S.cables ? { title: 'Sea cables, as far as volunteers have mapped them', lead: `This map is incomplete. It shows ${n0(S.cables.lines)} lines that volunteers have mapped. ${S.cables.notFound.length} of ${S.cables.lookedFor} well-known cables were not found.`, figs: [[n0(S.cables.lines), '', 'lines on the map'], [n0(S.cables.named), '', 'of them have a name']] } : { title: 'Sea cables', lead: lead('cables', () => '') } },
      masts: { name: 'Masts', area: 'world', at: [10, 48, 2.6], layers: ['masts'],
        say: () => S.masts ? { title: `${n0(S.masts.totals.towers)} masts on the map`, lead: 'Mapped masts per 1,000 km². More masts on the map can also mean more volunteers. It does not show coverage.' } : { title: 'Masts', lead: lead('masts', () => '') } }
    },
    extra: {
      cables: { name: 'Sea cables', marks: marks('cables', cableMarks), key: [['#5fe3ff', 'Cable'], ['#93a3b5', 'No longer in use']], note: 'Incomplete. Simplified lines, not exact positions. © OpenStreetMap contributors (ODbL).' },
      masts: { name: 'Masts', marks: marks('masts', mastMarks), key: [...SHADES.map((c, i) => [c, WORDS[i]]), ['#22303f', 'None mapped']], note: 'Masts per 1,000 km². No colour: none mapped, which does not mean none there. © OpenStreetMap contributors (ODbL).' }
    },
    country: k => { const D = S.doc, f = (t, a) => D ? figure(D, k, t, a) : null, cell = (v, text) => v == null ? ['–', '', text + ': no figure'] : [one(v), '%', text];
      return !D ? { now: false, notes: [lead('doc', () => '')] } : !row(D, k) ? { now: false, notes: [`Eurostat gives no figures for ${named(k)}.`] } : { now: false, figs: [cell(f('fibre', 'total'), 'Fibre'), cell(f('fibre', 'rural'), 'Fibre, rural'), cell(f('5g', 'total'), '5G')], notes: [`5G in rural areas: ${say(f('5g', 'rural')).replace('No', 'no')}. Share of homes that can get it, ${last(D)}.`] }; },
    on: { country: k => { if (k) choose(k, true); }, view: v => { const u = new URL(location.href); if (v === 'cover') u.searchParams.delete('map'); else u.searchParams.set('map', v); history.replaceState(null, '', u); if (v === 'cover' && S.k !== EU) frame.country(S.k); } },
    lost: () => ['doc', 'cables', 'masts', 'norway'].some(q => S[q + 'Gone']) ? `<p>Some figures could not be loaded. ${again}</p>` : ''
  });

  function country() {
    $('imNear').hidden = S.k !== 'NO'; const D = S.doc; if (!D) { put('imSay', S.docGone ? `The figures could not be loaded. ${again}` : 'Loading the figures.'); put('imFigs', ''); return; }
    const k = S.k, y = last(D), name = short(k), f = (t, a) => figure(D, k, t, a), P = place(D, k, 'fibre'); $('imTitle').textContent = `${name}: fibre and 5G`;
    const [title, text] = headline(D, k, name, 'fibre', 'total'); put('imSay', esc(`${title}. ${text}${P ? ` ${P.of - 1 ? `${P.place === 1 ? 'No country has' : `${P.place - 1} of ${P.of} countries ${P.place === 2 ? 'has' : 'have'}`} a higher share of homes with fibre.` : ''}` : ''}`));
    put('imFigs', [['Fibre', 'fibre', 'total'], ['Fibre in rural areas', 'fibre', 'rural'], ['5G', '5g', 'total'], ['5G in rural areas', '5g', 'rural']].map(([t, a, b]) => { const v = f(a, b); return `<div><b>${v == null ? '–' : pct(v)}</b><span>${t}</span><small>${v == null ? `No figure for ${y}.` : `of ${b === 'rural' ? 'rural ' : ''}homes can get it, ${y}`}</small></div>`; }).join(''));
  }
  const TWO = [['fibre', 'Fibre'], ['5g', '5G']], LINE = { mine: '#2b78d0', rural: '#d9822b', eu: '#8696a6' };
  function years() {
    const D = S.doc; N.choose($('imYearsPick'), 'Fibre or 5G', TWO, S.chart, k => { S.chart = k; years(); }); if (!D) return; const k = S.k, t = S.chart, name = short(k), a = series(D, k, t, 'total'), b = series(D, k, t, 'rural'), e = series(D, EU, t, 'total');
    $('imYearsTitle').textContent = `${KINDS[t]}, year by year`; put('imYearsSay', esc(change(D, k, name, t)));
    const L = [{ v: a, c: LINE.mine, name }, { v: b, c: LINE.rural, d: '8 6', name: `${name}, rural areas` }, ...(k === EU ? [] : [{ v: e, c: LINE.eu, d: '2 6', name: 'EU' }])].filter(s => s.v.some(ok));
    put('imYearsKey', L.map(s => `<span><i style="--c:${s.c}"></i>${esc(s.name)}</span>`).join('')); $('imYearsKey').hidden = !L.length;
    N.plot($('imYears'), { n: D.years.length, series: L, ticks: D.years.map((y, i) => [i, y]), label: `${KINDS[t]} in ${name}, percent of homes by year`, none: `Eurostat gives no ${KINDS[t]} figures for ${name}.`, start: D.years.length - 1, say: i => `<b>${D.years[i]}</b>: ${L.map(s => `${esc(s.name)} ${ok(s.v[i]) ? pct(s.v[i]) : 'no figure'}`).join(', ')}.` });
    put('imYearsSrc', `Percent of homes that can get ${t === 'fibre' ? 'fibre' : '5G'}. An empty place in a line means that there is no figure. Source: Eurostat (isoc_cbt).`);
  }
  function gapsPart() {
    const D = S.doc; N.choose($('imGapPick'), 'Fibre or 5G', TWO, S.gap, k => { S.gap = k; gapsPart(); }); if (!D) return; const G = gaps(D, S.gap), R = G.rows; if (!R.length) { put('imGapSay', 'There are no figures to compare.'); put('imGapLists', ''); put('imGapSrc', ''); return; }
    const top = R[0], ahead = R.filter(r => r.gap < 0), item = r => [r.name, r.gap, r.gap < 0 ? `${one(-r.gap)} points ahead` : `${one(r.gap)} points`, r.gap < 0 ? '#1a9a7a' : '#d9822b', `${pct(r.all)} in the whole country, ${pct(r.rural)} in rural areas`];
    put('imGapSay', esc(top.gap > 0 ? `The gap is largest in ${THE[top.code] || ''}${top.name}: ${one(top.gap)} percentage points between the whole country and rural areas.` : 'Rural areas are not behind in any country.'));
    const low = R.slice(8).slice(-8).reverse(), bars = N.rank([...R.slice(0, 8), ...low].map(item)).match(/<li>.*?<[/]li>/g), list = a => `<ol class="np-rank">${a.join('')}</ol>`;   // one scale for both lists
    put('imGapLists', `<div><h3>Largest gap</h3>${list(bars.slice(0, 8))}</div>${low.length ? `<div><h3>Smallest gap</h3>${list(bars.slice(8))}</div>` : ''}`);
    put('imGapSrc', esc(`${KINDS[S.gap]}, ${last(D)}. ${ahead.length ? `Green: rural areas are ahead of the country as a whole (${ahead.map(r => r.name).join(', ')}). ` : ''}${G.without.length ? `No figure: ${G.without.join(', ')}. ` : ''}The bars have the same scale in both lists. All countries are in the table below. Source: Eurostat (isoc_cbt).`));
  }
  function norway() {
    const D = need('norway'), F1 = S.local; N.choose($('imNoPick'), 'What the list shows', Object.entries(NORWAY).map(([k, v]) => [k, v[0]]), F1, k => { S.local = k; norway(); });
    if (!D) { put('imNoSay', S.norwayGone ? `The figures could not be loaded. ${again}` : 'Loading the figures.'); put('imNoFigs', ''); put('imNoList', ''); return; }
    const P = places(D), box = $('imNoPlace'); if (!box.options.length) {
      const opt = (p, words) => `<option value="${esc(p.key)}">${esc(words || p.name)}</option>`, asked = new URLSearchParams(location.search).get('place');
      box.innerHTML = opt(P[0], 'All of Norway') + P.filter(p => p.kind === 'county').map(c => `<optgroup label="${esc(c.name)}">${opt(c, `${c.name}, whole county`)}${towns(D, 'name', '').filter(p => p.county === c.name).map(p => opt(p)).join('')}</optgroup>`).join(''); if (P.some(p => p.key === asked)) S.place = asked; box.value = S.place;
    }
    const p = P.find(q => q.key === S.place) || P[0], where = p.kind === 'municipality' && p.name !== p.county ? `${p.name} in ${p.county}` : p.name;
    put('imNoSay', esc(p.kind === 'country' ? norwaySays(D, 'fibre') : `${NORWAY.fibre[3](share(value(D, p, 'fibre')))} in ${where}. In all of Norway it is ${share(value(D, P[0], 'fibre'))}.`));
    put('imNoFigs', Object.entries(NORWAY).map(([f, [, title, of]]) => { const v = value(D, p, f), r = value(D, p, f, 'rural'); return `<div><b>${v == null ? '–' : share(v)}</b><span>${title}</span><small>${v == null ? 'No figure.' : `of ${of === 'land' ? 'the land area' : 'homes'}, end of ${D.year}`}${r == null ? '' : `. Rural areas: ${share(r)}`}</small></div>`; }).join(''));
    const bars = N.rank(counties(D, F1).map(c => { const r = value(D, c, F1, 'rural'); return [c.name, value(D, c, F1), share(value(D, c, F1)), c.name === p.county ? '#d9822b' : '', r == null ? '' : `${share(r)} in rural areas`]; })).match(/<li>.*?<[/]li>/g), half = Math.ceil(bars.length / 2);      // one scale for both columns
    put('imNoList', [bars.slice(0, half), bars.slice(half)].map(a => `<ol class="np-rank" style="align-content:start">${a.join('')}</ol>`).join(''));
    put('imNoSub', esc(`${NORWAY[F1][1]} by county, share of ${NORWAY[F1][2] === 'land' ? 'the land area' : 'homes'}`));
    put('imNoSrc', `Source: <a href="${esc(D.source)}">Nkom</a>, coverage survey ${D.year}. ${p.county ? `Orange: ${esc(p.county)}. ` : ''}The share that can get the service, not how many have it. Nkom counts a little differently from Eurostat, so do not compare these figures with the ones above.`);
  }
  function townTable() {
    if (!$('imTowns').open) return; const D = need('norway'); if (!D) { put('imTownList', `<p>${S.norwayGone ? `The file could not be loaded. ${again}` : 'Loading the figures.'}</p>`); return; }
    const R = towns(D, $('imTownSort').value, $('imTownFind').value), K = Object.keys(NORWAY); put('imTownList', R.length ? N.table(`${n0(R.length)} municipalities, percent, end of ${D.year}`, ['Municipality', 'County', ...K.map(f => `${NORWAY[f][1]}, ${NORWAY[f][2]}`)], R.map(p => [esc(p.name), esc(p.county), ...K.map(f => share(value(D, p, f)))])) : '<p class="np-none">No municipality with that name.</p>');
    put('imTownSrc', `Source: <a href="${esc(D.source)}">Nkom</a>, coverage survey ${D.year}.`);
  }
  function compare() {
    const D = S.doc; if (!D) return; const cell = (k, t, a) => say(figure(D, k, t, a));
    put('imCompare', N.table(`Share of homes that can get it, ${last(D)}`, ['Service', esc(short(S.a)), esc(short(S.b))], [['Fibre', 'fibre', 'total'], ['Fibre, rural areas', 'fibre', 'rural'], ['5G', '5g', 'total'], ['5G, rural areas', '5g', 'rural'], ['Any fixed broadband', 'fixed', 'total'], ['Any fixed broadband, rural areas', 'fixed', 'rural']].map(([n, t, a]) => [n, cell(S.a, t, a), cell(S.b, t, a)])));
  }
  const COLUMNS = [['Fibre', 'fibre', 'total'], ['Fibre, rural', 'fibre', 'rural'], ['5G', '5g', 'total'], ['5G, rural', '5g', 'rural'], ['Any fixed', 'fixed', 'total'], ['Any fixed, rural', 'fixed', 'rural']];
  function table() { const D = S.doc; if (!D) return; const R = sorted(D, $('imSort').value, $('imFind').value); put('imAll', R.length ? N.table(`Percent of homes that can get it, ${last(D)}`, ['Country', ...COLUMNS.map(c => c[0])], R.map(r => [esc(r.name), ...COLUMNS.map(([, t, a]) => say(figure(D, r.code, t, a)))])) : '<p class="np-none">No country with that name.</p>'); }
  function cables() {
    if (!$('imCables').open) return; const D = need('cables'); if (!D) { put('imCableList', `<p>${S.cablesGone ? `The file could not be loaded. ${again}` : 'Loading the cables.'}</p>`); return; }
    const R = cableRows(D, $('imCableFind').value); put('imCableList', R.length ? N.table(`${n0(R.length)} lines with a name. One cable can be several lines`, ['Name', 'Mapped length', 'First year', 'In use'], R.map(r => [esc(r.name), n0(r.km) + ' km', r.from ? esc(r.from) : 'Not given', r.disused ? 'No longer' : 'Not marked as out of use'])) : '<p class="np-none">No cable with that name on the map. That does not mean that it does not exist.</p>');
  }
  function sources() {
    const D = S.doc, day = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); if (D) $('imDate').textContent = ` Eurostat updated the figures on ${day(D.updatedBySource)}, and we fetched them on ${day(D.retrieved)}.`;
    if (S.cables) { $('imFound').textContent = `Not found by name: ${S.cables.notFound.join(', ')}. Found: ${S.cables.found.join(', ')}. A cable can also be mapped without its name.`; $('imMapDate').textContent = ` Read on ${day(S.cables.retrieved)}.`; }
  }

  function choose(k, fromMap) {
    if (k !== EU && !codes().includes(k)) return; S.k = k; S.guess = ''; $('imCountry').value = k; try { localStorage.setItem(KEY, k); } catch { /* private window */ }
    const u = new URL(location.href); u.searchParams.set('country', k); history.replaceState(null, '', u); if (!fromMap) frame.country(k === EU ? '' : k); all();
  }
  let filled = false; function lists() {
    if (filled || !S.doc) return; filled = true; const html = codes().map(k => [k, named(k)]).sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('');
    ['imCountry', 'imA', 'imB'].forEach(id => { $(id).innerHTML = `<option value="EU">European Union</option>` + html; });
    const read = q => { try { return localStorage.getItem(q); } catch { return null; } }, known = k => k === EU || codes().includes(k), asked = (new URLSearchParams(location.search).get('country') || '').toUpperCase(), saved = read(KEY), here = guess(Intl.DateTimeFormat().resolvedOptions().timeZone);
    S.k = asked && known(asked) ? asked : saved && known(saved) ? saved : here || EU; if (S.k === here && asked !== here && saved !== here) S.guess = `We guessed ${THE[here] || ''}${named(here)} from your time zone. Change it here; the page remembers your choice.`;
    $('imCountry').value = S.k; S.a = S.k; S.b = S.k === EU ? 'NO' : EU; $('imA').value = S.a; $('imB').value = S.b; if (asked === S.k && S.k !== EU && frame.state().view === 'cover') frame.country(S.k);
  }
  function all() { lists(); if (frame) frame.update(); $('imGuess').textContent = S.guess; country(); years(); gapsPart(); norway(); compare(); table(); townTable(); cables(); sources(); }

  $('imCountry').addEventListener('change', e => choose(e.target.value)); $('imA').addEventListener('change', e => { S.a = e.target.value; compare(); }); $('imB').addEventListener('change', e => { S.b = e.target.value; compare(); });
  $('imSort').innerHTML = Object.entries(SORTS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join(''); $('imSort').addEventListener('change', table); $('imFind').addEventListener('input', table);
  $('imNoPlace').addEventListener('change', e => { S.place = e.target.value; const u = new URL(location.href); if (S.place === 'Norway') u.searchParams.delete('place'); else u.searchParams.set('place', S.place); history.replaceState(null, '', u); norway(); });
  $('imTownSort').innerHTML = [['name', 'Name'], ...Object.entries(NORWAY).map(([k, v]) => [k, `${v[1]}, share of ${v[2]}`])].map(([k, v]) => `<option value="${k}">${v}</option>`).join(''); $('imTownSort').addEventListener('change', townTable); $('imTownFind').addEventListener('input', townTable); $('imTowns').addEventListener('toggle', townTable);
  $('imCables').addEventListener('toggle', cables); $('imCableFind').addEventListener('input', cables); $('imSources').addEventListener('toggle', () => { if ($('imSources').open) need('cables'); });
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-save],[data-share]'); if (!b) return; const D = S.doc;
    if (b.dataset.share != null) { const u = new URL(location.href); u.searchParams.set('country', S.k); u.hash = ''; const done = t => { $('imShared').textContent = t; }; return navigator.clipboard ? navigator.clipboard.writeText(u.href).then(() => done('The link is copied.'), () => done(u.href)) : done(u.href); }
    if (b.dataset.save === 'all' && D) N.csv('nordl-fibre-and-5g.csv', ['country', 'code', 'year', 'service', 'area', 'percent_of_homes', 'source'], D.rows.flatMap(r => Object.keys(D.technologies).flatMap(t => ['total', 'rural'].flatMap(a => D.years.map((y, i) => [r.name, r.code, y, D.technologies[t], a === 'total' ? 'whole country' : 'rural areas', series(D, r.code, t, a)[i], 'Eurostat (isoc_cbt)'])))));
    if (b.dataset.save === 'norway' && S.norway) { const O = S.norway; N.csv('nordl-norway-coverage.csv', ['place', 'county', 'level', 'service', 'of', 'area', 'percent', 'year', 'source'], places(O).flatMap(p => Object.entries(NORWAY).flatMap(([f, [, title, of]]) => ['all', ...(p.rural && of === 'homes' ? ['rural'] : [])].map(a => [p.name, p.county, p.kind, title, of === 'land' ? 'land area' : 'homes', a === 'all' ? 'whole place' : 'rural areas', value(O, p, f, a), O.year, O.attribution])))); }
    if (b.dataset.save === 'cables' || b.dataset.save === 'masts') { const q = b.dataset.save, told = $(q === 'cables' ? 'imCableTold' : 'imMastTold'); told.textContent = 'Loading the file.'; const doc = await NordlData.load(FILES[q]); if (!doc) { told.textContent = 'The file could not be loaded. Try again.'; return; } told.textContent = '';
      if (q === 'cables') N.csv('nordl-sea-cables.csv', ['openstreetmap_id', 'name', 'mapped_km', 'first_year', 'marked_out_of_use', 'source', 'licence'], doc.rows.map(r => [r.osm, r.name, r.km, r.from, r.disused ? 'yes' : 'no', 'OpenStreetMap contributors', 'ODbL 1.0'])); else N.csv('nordl-masts-per-square.csv', ['west', 'south', 'square_degrees', 'masts_mapped', 'masts_per_1000_km2', 'source', 'licence'], doc.rows.filter(r => r[2] > 0).map(r => [r[0], r[1], doc.cellDegrees, r[2], r[5], 'OpenStreetMap contributors', 'ODbL 1.0'])); }
  });
  function unfold() { const e = location.hash.length > 1 && $(location.hash.slice(1)); if (e && e.matches('details')) { e.open = true; requestAnimationFrame(() => e.scrollIntoView({ behavior: 'instant' })); } }
  addEventListener('hashchange', unfold); need('doc'); all(); unfold();
})(typeof window === 'undefined' ? globalThis : window);
