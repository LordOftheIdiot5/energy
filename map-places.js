/* The Map page (energy-map.html): one large map with a choice of place, and the figures of that place below it. It joins what stood on the world map,
 * the Europe map and the region maps (power-map.html). The place stands in the address, ?region=china, as on the old pages; ?country=NO opens a country.
 * Data: region-power-v1 (what the plants can make, by country), ember-renewables-v1 (wind and sun, yearly); for Europe the newest generation, prices and
 * flows; for North America the newest full day of the United States. The map brings its own files. Missing is grey and is said, never zero.
 * The functions at the top draw nothing, so node can test them. */
(function (g) {
  'use strict';
  const node = typeof module === 'object' && module.exports, RULE = node ? require('./generation-now.js') : g.NordlGeneration;
  const HOUR = 3600e3, LIMIT = 7 * HOUR, NOTE = 2 * HOUR, num = v => typeof v === 'number' && isFinite(v), sum = a => a.reduce((x, y) => x + y, 0);
  // three letters (capacity and yearly files) to two (the map and the live files)
  const TWO = Object.fromEntries(('AFGAF ALBAL DZADZ ASMAS AGOAO ATGAG ARGAR ARMAM ABWAW AUSAU AUTAT AZEAZ BHSBS BHRBH BGDBD BRBBB BLRBY BELBE BLZBZ BENBJ BMUBM BTNBT BOLBO BIHBA BWABW BRABR VGBVG BRNBN BGRBG BFABF BDIBI KHMKH CMRCM CANCA CPVCV CYMKY CAFCF TCDTD CHLCL CHNCN COLCO COMKM COGCG CODCD COKCK CRICR CIVCI HRVHR CUBCU CUWCW CYPCY CZECZ DNKDK DJIDJ DMADM DOMDO ECUEC EGYEG SLVSV GNQGQ ERIER ESTEE SWZSZ ETHET FLKFK FROFO FJIFJ FINFI FRAFR GUFGF PYFPF GABGA GMBGM GEOGE DEUDE GHAGH GIBGI GRCGR GRLGL GRDGD GLPGP GUMGU GTMGT GINGN GNBGW GUYGY HTIHT HNDHN HKGHK HUNHU ISLIS INDIN IDNID IRNIR IRQIQ IRLIE ISRIL ITAIT JAMJM JPNJP JORJO KAZKZ KENKE KIRKI PRKKP KORKR XKXXK KWTKW KGZKG LAOLA LVALV LBNLB LSOLS LBRLR LBYLY LTULT LUXLU MACMO MDGMG MWIMW MYSMY MDVMV MLIML MLTMT MHLMH MTQMQ MRTMR MUSMU MEXMX FSMFM MDAMD MNGMN MNEME MSRMS MARMA MOZMZ MMRMM NAMNA NRUNR NPLNP NLDNL NCLNC NZLNZ NICNI NERNE NGANG NIUNU MKDMK MNPMP NORNO OMNOM PAKPK PLWPW PSEPS PANPA PNGPG PRYPY PERPE PHLPH POLPL PRTPT PRIPR QATQA REURE ROURO RUSRU RWARW SHNSH KNAKN LCALC SPMPM VCTVC WSMWS STPST SAUSA SENSN SRBRS SYCSC SLESL SGPSG SVKSK SVNSI SLBSB SOMSO ZAFZA SSDSS ESPES LKALK SDNSD SURSR SWESE CHECH SYRSY TWNTW TJKTJ TZATZ THATH TLSTL TGOTG TONTO TTOTT TUNTN TURTR TKMTM TCATC TUVTV UGAUG UKRUA AREAE GBRGB USAUS URYUY UZBUZ VUTVU VENVE VNMVN VIRVI ESHEH YEMYE ZMBZM ZWEZW').split(' ').map(s => [s.slice(0, 3), s.slice(3)]));

  // wind and sun as a share of the year's power, newest year of each country; made: the whole year's power, worked out from the two
  function yearly(ember) {
    const out = {}; ((ember && ember.yearly && ember.yearly.geographies) || []).forEach(q => {
      const r = (q.rows || [])[(q.rows || []).length - 1]; if (!q.code || !r) return; const s = r.solar || {}, w = r.wind || {}; if (s.share == null && w.share == null) return;
      out[q.code] = { year: r.period, share: (s.share || 0) + (w.share || 0), twh: (s.twh || 0) + (w.twh || 0), made: s.share > 0 ? s.twh / s.share * 100 : w.share > 0 ? w.twh / w.share * 100 : null };
    }); return out;
  }
  // every country with what its plants can make, largest first
  function rows(rp, ember) {
    const Y = yearly(ember); return Object.entries((rp && rp.countries) || {}).map(([code, c]) => ({ code, k: TWO[code] || code, name: c.name === 'Türkiye' ? 'Turkey' : c.name, part: c.continent, gw: c.gw, total: sum(Object.values(c.gw)), plants: c.plants, year: Y[code] || null }))
      .sort((a, b) => b.total - a.total);
  }
  const inPlace = (R, p) => R.filter(r => (p.codes ? p.codes.includes(r.k) : p.part ? r.part === p.part : true));
  // the countries of one place together. The share is weighed by each country's power, and only counts countries that have it
  function together(R) {
    const gw = {}; R.forEach(r => Object.entries(r.gw).forEach(([f, v]) => { gw[f] = (gw[f] || 0) + v; })); const Y = R.filter(r => r.year && r.year.made), made = sum(Y.map(r => r.year.made)), years = [...new Set(Y.map(r => r.year.year))].sort();
    return { gw, total: sum(Object.values(gw)), plants: sum(R.map(r => r.plants)), n: R.length, share: made ? sum(Y.map(r => r.year.twh)) / made * 100 : null, shareOf: Y.length, years, fuels: Object.entries(gw).filter(q => q[1] > 0).sort((a, b) => b[1] - a[1]) };
  }
  // the day-ahead price of the hour that runs now: the plain average of a country's price areas, as on the Europe map
  function prices(en, now) { return Object.fromEntries(Object.entries(areas(en, now)).map(([k, a]) => [k, sum(a.map(q => q.eur)) / a.length])); }
  function areas(en, now) {   // { country: [{ z, eur }] }
    const by = {}, add = (k, eur, z) => (by[k] = by[k] || []).push({ z, eur }), at = (starts, vals, scale) => { const h = Math.floor(now / HOUR), a = (starts || []).map((t, j) => [Date.parse(t), vals && vals[j]]).filter(q => Math.floor(q[0] / HOUR) === h); return !a.length || !a.every(q => num(q[1])) ? null : sum(a.map(q => q[1])) / a.length * scale; };   // the whole hour: many areas have a price for every quarter
    ((en && en.europe) || []).forEach(z => { if (z.stale) return; const v = at(z.startsUtc, z.cents, 10); if (v != null) add(z.zone === 'DE-LU' ? 'DE' : z.country || z.zone.slice(0, 2), v, z.zone); });
    ((en && en.zones) || []).forEach(z => { const t = z.today; if (!t || z.stale) return; const v = at(t.hourStartsUtc, t.eur, 1000); if (v != null) add(z.country, v, z.zone); });
    return by;
  }
  // Europe's newest hours, not over seven hours old. first: a country's first figures, which are in no total
  function live(eg, en, gb, now) {
    const by = {}; Object.entries(RULE.newest(eg, en, gb, now)).forEach(([k, c]) => { if (c.genMw > 0 && now - Date.parse(c.time) <= LIMIT) by[k] = { made: c.genMw, used: c.loadMw, ren: c.ren, at: c.time, src: c.provider, least: !!c.atLeast, first: !!c.first }; });
    const all = Object.values(by).filter(c => !c.first && num(c.ren)), made = sum(all.map(c => c.made)), P = prices(en, now), pv = Object.values(P), F = Object.values(RULE.links(eg, LIMIT)).sort((a, b) => b.mw - a.mw), f = eg && eg.frequency && eg.frequency.latest;
    return { by, n: all.length, made, ren: made ? sum(all.map(c => c.made * c.ren)) / made : null, oldest: all.length ? Math.min(...all.map(c => Date.parse(c.at))) : null, prices: P, areas: areas(en, now), price: pv.length ? sum(pv) / pv.length : null, flows: F, hz: f && f.hz && now - Date.parse(f.timeUtc) <= HOUR ? f : null };
  }
  // the newest full day of the United States, as averages over the day
  function usDay(us) { const a = (us && us.authorities) || []; if (!a.length) return null; const d = sum(a.map(x => x.demandMWh || 0)), m = sum(a.map(x => x.generationMWh || 0)); return { date: us.date, n: a.length, used: d ? d / 24 : null, made: m ? m / 24 : null }; }
  const api = { TWO, yearly, rows, inPlace, together, prices, live, usDay };
  if (node) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), N = g.NordlParts, F = g.NordlMapFrame, esc = N.esc, n0 = v => Math.round(v).toLocaleString('en-GB'), dec = (v, d) => v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  const FUEL = { coal: ['Coal', '#7a5a49'], gas: ['Gas', '#c9743a'], oil: ['Oil', '#a33d3d'], nuclear: ['Nuclear', '#b8408a'], hydro: ['Water', '#2b78d0'], wind: ['Wind', '#159a86'], solar: ['Sun', '#d99a12'], bioenergy: ['Biomass and waste', '#6f9440'], geothermal: ['Heat from the ground', '#8a63b5'] };
  const spots = Object.assign(F.places('world', 'europe', 'north-america', 'south-america', 'asia', 'china'), { africa: { name: 'Africa', area: 'world', at: [18, 2, 1.7], part: 'Africa' }, oceania: { name: 'Oceania', area: 'world', at: [140, -24, 1.9], part: 'Oceania' } }); spots.europe.part = 'Europe';
  // the detailed map opens at the same place: zoom/latitude/longitude
  const CLOSE = { world: '1.6/25/12', europe: '3.4/54/12', 'north-america': '2.8/42/-98', 'south-america': '2.6/-20/-60', asia: '2.6/30/95', china: '3.4/35/104', africa: '2.7/3/19', oceania: '3/-25/140' };
  const FILES = { rp: 'data/region-power-v1.json', em: 'data/ember-renewables-v1.json', eg: 'data/europe-grid-v1.json', en: 'data/energy.json', gb: 'data/gb-fuel-mix-v1.json', us: 'data/us-grid-v1.json', large: 'data/europe-large-plants-v1.json' };
  const WORDS = { rp: 'what the power plants can make', em: 'the yearly share of wind and sun', eg: 'generation and flows in Europe', en: 'power prices', gb: 'generation in Great Britain', us: 'the United States', large: 'the newer list of large plants' };
  const S = { d: {}, asked: {}, R: [], place: 'world', k: '', L: null, U: null }, here = () => spots[S.place] || spots.world, europe = () => S.place === 'europe', list = () => inPlace(S.R, here()), land = p => (p === spots.world ? 'the world' : p.name);
  const tie = s => String(s).replace(/([0-9]) (?=(?:%|[GMTk]Wh?)(?![A-Za-z0-9]))/g, '$1\u00a0'), put = (id, raw) => { const e = $(id), html = tie(raw); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } };
  const big = v => (v >= 10 ? n0(v) : dec(v, v >= 1 ? 1 : 2)) + ' GW', share = v => (v > 0 && v < 1 ? 'under 1' : n0(v)) + ' %', name = k => { const r = S.R.find(q => q.k === k); return r ? r.name : F.nameOf(k); }, price = v => dec(v, 0).replace('-', '−').replace(/^−0$/, '0');
  const utc = t => new Date(t).toLocaleString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) + ' UTC', day = s => new Date(s + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
  const release = () => new Date(S.d.rp.release + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const lost = k => S.d[k] === null, old = t => Date.now() - t > NOTE, ago = t => `${Math.round((Date.now() - t) / HOUR)} hours ago`;
  const years = T => (T.years.length ? T.years[0] === T.years[T.years.length - 1] ? T.years[0] : `${T.years[0]} to ${T.years[T.years.length - 1]}, the newest year of each country` : '');

  /* ---------- the map ---------- */
  const CAP = { b: [0, 5, 25, 100, 500], c: ['#1a3550', '#1d4a78', '#24629f', '#2f7cc4', '#58a6ec'], a: 'Under 5 GW', z: '500 GW or more', u: 'gigawatts (GW) at full power', s: v => (v >= 10 ? n0(v) : dec(v, 1)) + ' GW' };
  const lead = () => { const T = together(list()), f = T.fuels[0]; return !T.total ? '' : `Its power plants can make ${big(T.total)} together, most from ${FUEL[f[0]][0].toLowerCase()} (${share(f[1] / T.total * 100)}).`.replace('Its', here() === spots.world ? 'The world’s' : 'Its'); };
  const figs = () => { const T = together(list()); return !T.total ? [] : [[...big(T.total).split(' '), 'what the plants can make'], [n0(T.plants), '', 'power plants'], ...(T.share == null ? [] : [[n0(T.share), '%', 'of the power from wind and sun, ' + years(T)]]), ...(here().codes ? [] : [[n0(T.n), '', 'countries and areas']])]; };
  const count = (f, what) => { const L = f.layers, p = here(); if (!L) return null; return what === 'centres' ? L.centres.filter(q => (p.codes ? p.codes.includes(q[2]) : p.part && p.area === 'world' ? L.part[q[2]] === p.part : true)).length : null; };
  const wait = () => (lost('rp') ? 'The figures for this place could not be loaded.' : 'Loading the figures.'), at = p => (p === spots.world ? 'around the world' : 'in ' + p.name);
  const newest = () => { const L = S.L; return !L || !L.n ? '' : `${L.n} countries, ${old(L.oldest) ? `the oldest from ${utc(L.oldest)}` : 'from the last two hours'}.`; };
  const britain = () => (S.d.en && g.NordlBritain ? g.NordlBritain.mark(S.d.en, Date.now()) : null);   // Great Britain's index of short-term trades: never in the lists or averages
  const views = {
    plants: { name: 'Power plants', layers: ['plants'], say: f => ({ title: `Power plants ${at(here())}`, lead: lead() || wait(), fresh: S.d.rp ? `Plants in operation, ${release()}. The lights show an older list, from 2021.` : '', figs: figs() }) },
    capacity: { name: 'What plants can make', scale: CAP, value: k => { const r = S.R.find(q => q.k === k); return r ? r.total : null; }, note: 'What the plants can make at full power, not what they make now. Source: Global Energy Monitor, CC BY 4.0.',
      say: () => { const a = list(); return { title: a.length > 1 ? `${a[0].name} can make the most power ${at(here())}` : `What the plants ${at(here())} can make`, lead: a.length > 1 ? `${big(a[0].total)}, then ${a[1].name} with ${big(a[1].total)}${a[2] ? ` and ${a[2].name} with ${big(a[2].total)}` : ''}.` : lead() || wait(), figs: figs() }; } },
    clean: { name: 'Renewables', scale: () => F.SCALES[europe() ? 'ren' : 'share'], means: () => (europe() ? F.SCALES.ren.m : 'Wind and sun as a share of the power each country makes in a year.'), value: k => { if (europe()) { const c = S.L && S.L.by[k]; return c && num(c.ren) ? c.ren : null; } const r = S.R.find(q => q.k === k); return r && r.year ? r.year.share : null; }, least: k => europe() && !!(S.L && S.L.by[k] && S.L.by[k].least),
      note: () => (europe() ? 'Water, wind, sun and biomass in each country’s newest hour.' : 'Wind and sun only, as a share of a whole year. Source: Ember, CC BY 4.0.'),
      say: () => { if (europe()) { const L = S.L; return { title: 'Renewable power in Europe', lead: L && L.n ? `${share(L.ren)} of the power is renewable in the newest hours we have.` : 'We have no figures from the last 7 hours.', fresh: newest(), figs: L && L.n ? [[n0(L.ren), '%', 'renewable'], [n0(L.made / 1000), 'GW', 'made']] : [] }; }
        const a = list().filter(r => r.year && r.year.made > 10).sort((x, y) => y.year.share - x.year.share), T = together(list()); return { title: a.length > 1 ? `${a[0].name} has the most wind and sun ${at(here())}` : `Wind and sun ${at(here())}`, lead: a.length > 1 ? `${share(a[0].year.share)} of its power, then ${a[1].name} with ${share(a[1].year.share)}. Only countries that make over 10 TWh a year are compared here.` : T.share != null ? `${share(T.share)} of the power in ${years(T)}.` : wait(), figs: figs() }; } },
    flows: { name: 'Power flows', numbers: 'flows', means: 'Power that moves between countries, in gigawatts (GW) or megawatts (MW). 1 GW is 1,000 MW.', layers: ['flows'], scale: 'ren', value: k => views.clean.value(k), note: 'Colour: the renewable share of what each country makes.', say: () => { const q = S.L && S.L.flows[0]; return { title: q ? `${name(q.from)} to ${name(q.to)} is the busiest border` : 'Power between countries', lead: q ? `${big(q.mw / 1000)} goes that way in the newest hour we have.` : 'We have no border figures from the last 7 hours.', fresh: q ? `Hour from ${utc(q.at)}.` : '', figs: [] }; } },
    prices: { name: 'Prices', scale: 'price', value: k => { const b = k === 'GB' && britain(), v = S.L && S.L.prices[k]; return b ? b.eur : v == null ? null : v; }, written: k => { const b = k === 'GB' && britain(); return b ? b.map : ''; }, means: F.priceMeans('this hour'), parts: k => ((S.L && S.L.areas[k]) || []).filter(q => F.AREAS[q.z]).map(q => [...F.AREAS[q.z], q.eur]), note: 'EUR per MWh this hour, set the day before. Each country: the average of its price areas.',
      say: () => { const P = Object.entries((S.L && S.L.prices) || {}).sort((a, b) => a[1] - b[1]); return !P.length ? { title: 'Power prices in Europe', lead: 'We have no prices for this hour.', figs: [] } : { title: `Power is cheapest in ${name(P[0][0])} this hour`, lead: `${price(P[0][1])} EUR/MWh there, and ${price(P[P.length - 1][1])} in ${name(P[P.length - 1][0])}, the most expensive.`, figs: [[price(S.L.price), 'EUR', `per MWh, average of ${P.length} countries`]] }; } },
    gas: { name: 'Gas', layers: ['pipes', 'plants'], only: [4], say: f => { const a = list().filter(r => r.gw.gas).sort((x, y) => y.gw.gas - x.gw.gas), T = together(list()), v = T.gw.gas; return { title: `Gas pipelines and gas power ${at(here())}`, lead: v ? `Gas plants can make ${big(v)}, ${share(v / T.total * 100)} of all plants.${a.length > 1 ? ` ${a[0].name} has most.` : ''}` : wait(), figs: v ? [[...big(v).split(' '), 'gas plants'], [n0(v / T.total * 100), '%', 'of what all plants can make']] : [] }; } },
    centres: { name: 'Data centres', layers: ['centres'], say: f => { const n = count(f, 'centres'); return { title: `Data centres ${at(here())}`, lead: 'Mapped by OpenStreetMap volunteers. The list is not complete.', figs: n == null ? [] : [[n0(n), '', 'data centres on this map']] }; } },
    outages: { name: 'Outages', layers: ['outages'], say: f => { const s = f.outages ? f.outages().summary : null; return { title: 'Large power outages in Europe now', lead: s ? s.line || 'Units reported out of service at large plants, and lines on borders.' : 'Loading the reports.', figs: [] }; } }
  };
  const ONLY_EUROPE = ['flows', 'prices', 'outages'];
  function country(k) {
    const r = S.R.find(q => q.k === k), c = europe() && S.L ? S.L.by[k] : null, P = europe() && S.L ? S.L.prices[k] : null; if (!r) return { notes: [lost('rp') ? 'The figures could not be loaded.' : 'We have no figures for what its plants can make.'] };
    const notes = []; if (c) notes.push(`${old(Date.parse(c.at)) ? 'In its newest hour' : 'Now'} it makes ${big(c.made / 1000)}${num(c.ren) ? `, ${c.least ? 'at least ' : ''}${share(c.ren)} renewable` : ''}. Hour from ${utc(c.at)}. Source: ${c.src}.`); if (P != null) notes.push(`Market price this hour: ${price(P)} EUR/MWh${S.L.areas[k].length > 1 ? `, the average of its ${S.L.areas[k].length} price areas` : ''}. That is ${F.cents(P)} cents per kWh, without tax and grid fees.`); if (k === 'GB' && europe() && britain()) notes.push(...britain().notes); else if (P == null && europe() && F.noPrice(k)) notes.push('No hourly price here. ' + F.noPrice(k));
    const f = europe() && S.L ? S.L.flows : []; return { figs: [[...big(r.total).split(' '), 'can make'], [n0(r.plants), '', 'plants'], ...(r.year ? [[r.year.share < 1 && r.year.share > 0 ? '<1' : n0(r.year.share), '%', `wind and sun, ${r.year.year}`]] : [])], mixTitle: 'What its plants can make', mix: Object.entries(r.gw).map(([q, v]) => [FUEL[q][0], v, FUEL[q][1]]), mixNote: `Plants in operation, ${release()}.`, notes,
      in: f.filter(q => q.to === k).map(q => [name(q.from), q.mw]), out: f.filter(q => q.from === k).map(q => [name(q.to), q.mw]) };
  }
  const missing = () => { const a = ['rp', 'em', ...(europe() ? ['eg', 'en', 'gb'] : []), ...(S.place === 'north-america' ? ['us'] : [])].filter(lost); return a.length ? `<p>Not loaded: ${a.map(k => WORDS[k]).join(', ')}. <button type="button" class="np-btn" data-load-again>Try again</button></p>` : ''; };
  const larges = () => ((S.d.large && S.d.large.rows) || []).filter(r => num(r[5]) && num(r[6]));   // id, name, country, group, MW, longitude, latitude
  const kind = s => { const q = String(s || '').toLowerCase(); return FUEL[{ 'oil/gas': 'gas', hydropower: 'hydro' }[q] || q] || ['Other', '#8696a6']; };
  const frame = F.create($('top'), { label: 'Energy map', address: 'region', places: { label: 'Choose a place', items: spots }, views, country, lost: missing, name: k => name(k),
    flows: () => (europe() && S.L ? S.L.flows.map(f => ({ from: f.from, to: f.to, mw: f.mw })) : []),
    extra: { large: { name: 'Large plants, newer list (Europe)', marks: () => { ask('large'); return europe() ? larges().map(r => ({ at: [r[5], r[6]], kind: 'dot', size: 3 + Math.sqrt(r[4]) / 12, colour: kind(r[3])[1], html: `<b>${esc(r[1])}</b>${esc(kind(r[3])[0])}, ${n0(r[4])} MW` })) : []; }, note: 'Large plants in Europe of 250 MW or more: Global Energy Monitor, 2026, CC BY 4.0.' } },
    on: { place: k => { S.place = k; S.k = ''; follow(); }, country: k => { S.k = k || ''; draw(); }, view: () => draw() } });
  function follow() {   // three maps have figures for Europe only: their buttons go away elsewhere
    ask('rp', 'em', ...(europe() ? ['eg', 'en', 'gb'] : []), ...(S.place === 'north-america' ? ['us'] : []));
    ONLY_EUROPE.forEach(k => { const b = frame.element.querySelector(`[data-map=${k}]`); if (b) b.hidden = !europe(); }); if (!europe() && ONLY_EUROPE.includes(frame.state().view)) frame.view('plants'); draw(); frame.update();
  }

  /* ---------- below the map ---------- */
  function draw() {
    const p = here(), R = list(), r = S.k ? S.R.find(q => q.k === S.k) : null, T = together(r ? [r] : R), who = r ? r.name : p === spots.world ? 'The world' : p.name, sel = $('emCountry'), sig = S.place + R.length;
    if (sel.dataset.sig !== sig) { sel.dataset.sig = sig; sel.innerHTML = `<option value="">${esc(p === spots.world ? 'All countries' : 'All of ' + p.name)}</option>` + R.slice().sort((a, b) => a.name.localeCompare(b.name)).map(q => `<option value="${q.k}">${esc(q.name)}</option>`).join(''); } if (sel.value !== S.k) sel.value = r ? S.k : '';
    $('emPlace').textContent = p.name; $('emTitle').textContent = `${who}: what the power plants can make`;
    if (!T.total) { put('emSay', wait()); put('emFigs', ''); put('emLists', ''); }
    else {
      const [a, b] = T.fuels, rest = R.length > 1 ? R.slice(0, 10) : [];
      put('emSay', `${n0(T.plants)} plants can make <b>${big(T.total)}</b> at full power. Most is ${FUEL[a[0]][0].toLowerCase()} (${share(a[1] / T.total * 100)})${b ? `, then ${FUEL[b[0]][0].toLowerCase()} (${share(b[1] / T.total * 100)})` : ''}. This is not what they make now.`);
      const W = sum(S.R.map(q => q.total)); put('emFigs', [[big(T.total), 'Can make', `Plants in operation, ${release()}.`], [n0(T.plants), 'Power plants', 'Units at one place count as one plant.'], [T.share == null ? '–' : share(T.share), 'Wind and sun', T.share == null ? (lost('em') ? 'The yearly file could not be loaded.' : 'No figure.') : `Share of the power made in ${years(T)}${r || T.shareOf === T.n ? '' : `. ${T.shareOf} of ${T.n} countries have a figure`}.`],
        r || p !== spots.world ? [share(T.total / W * 100), 'Of the whole world', 'Of what all plants can make.'] : [n0(T.n), 'Countries and areas', 'With at least one plant in the list.']].map(q => `<div><b>${q[0]}</b><span>${q[1]}</span><small>${q[2]}</small></div>`).join(''));
      put('emLists', `<div><h3>By fuel</h3>${N.rank(T.fuels.map(([f, v]) => [FUEL[f][0], v, `${big(v)}, ${share(v / T.total * 100)}`, FUEL[f][1]]))}</div>` + (rest.length ? `<div><h3>Largest ${esc(p === spots.world ? 'in the world' : 'in ' + p.name)}</h3>${N.rank(rest.map(q => [q.name, q.total, big(q.total), q.k === S.k ? '#d9822b' : '']))}</div>` : ''));
    }
    now(); us(); every(); close(); put('emLost', missing().replace('<p>', '<p class="np-note">'));
  }
  function now() {
    $('emNow').hidden = !europe(); if (!europe()) return; const L = S.L; if (!L) { put('emNowSay', lost('eg') ? 'The newest figures could not be loaded.' : 'Loading the newest figures.'); put('emNowFigs', ''); return; }
    const q = L.flows[0], F1 = Object.entries(L.by).filter(c => c[1].first).map(c => name(c[0]));
    put('emNowSay', L.n ? `The ${L.n} countries with figures make <b>${big(L.made / 1000)}</b>, and ${share(L.ren)} of it is renewable.${old(L.oldest) ? ` The oldest figure is from ${utc(L.oldest)}, ${ago(L.oldest)}.` : ''}${F1.length ? ` Not in the total: ${esc(F1.join(', '))}. ${RULE.FIRST}` : ''}` : 'We have no generation figures from the last 7 hours.');
    put('emNowFigs', [[L.price == null ? '–' : price(L.price) + ' EUR', 'Per MWh this hour', L.price == null ? 'No prices for this hour.' : `Average of ${Object.keys(L.prices).length} countries, set the day before.`], [q ? big(q.mw / 1000) : '–', 'Busiest border', q ? `${esc(name(q.from))} to ${esc(name(q.to))}, hour from ${utc(q.at)}.` : 'No figures from the last 7 hours.'],
      [L.hz ? dec(L.hz.hz, 3) + ' Hz' : '–', 'Grid frequency', L.hz ? `The mainland of Europe, ${utc(L.hz.timeUtc)}. It should be close to 50.` : 'No figure from the last hour.'], [String(L.n), 'Countries with figures', 'Not over 7 hours old.']].map(x => `<div><b>${x[0]}</b><span>${x[1]}</span><small>${x[2]}</small></div>`).join(''));
    const by = {}; Object.entries(L.by).forEach(([k, c]) => (by[c.src] = by[c.src] || []).push(name(k))); put('emNowSrc', `Sources: ${Object.entries(by).sort((a, b) => b[1].length - a[1].length).map(([s, a]) => `${esc(s)} (${esc(a.sort().join(', '))})`).join('; ') || 'none now'}. Great Britain: large plants only. Contains BMRS data © Elexon Limited copyright and database right.`);
  }
  function us() {
    const on = S.place === 'north-america' && (!S.k || S.k === 'US'); $('emUs').hidden = !on; if (!on) return; const U = S.U;
    put('emUsSay', !U ? (lost('us') ? 'The figures could not be loaded.' : 'Loading the figures.') : `On ${day(U.date)} the country used <b>${U.used ? big(U.used / 1000) : 'an unknown amount'}</b> on average and made ${U.made ? big(U.made / 1000) : 'an unknown amount'}. These are early figures from ${U.n} grid operators, and can change.`);
  }
  function every() {
    const q = $('emFind').value.trim().toLowerCase(), a = list().filter(r => !q || r.name.toLowerCase().includes(q)), E = europe(), L = S.L, dash = '<span title="No figure">–</span>'; S.shown = a;
    put('emAll', a.length ? N.table(`${a.length} ${a.length === 1 ? 'country' : 'countries and areas'}, largest first`, ['Country', 'Can make, GW', 'Plants', 'Most from', 'Wind and sun', ...(E ? ['Renewable now', 'EUR/MWh now'] : [])], a.map(r => { const f = Object.entries(r.gw).sort((x, y) => y[1] - x[1])[0], c = L && L.by[r.k], P = L && L.prices[r.k];
      return [`<button type="button" class="em-pick" data-pick-country="${r.k}">${esc(r.name)}</button>`, dec(r.total, r.total < 10 ? 2 : 0), n0(r.plants), f && f[1] > 0 ? FUEL[f[0]][0] : dash, r.year ? `${share(r.year.share)} (${r.year.year})` : dash, ...(E ? [c && num(c.ren) ? (c.least ? 'at least ' : '') + share(c.ren) + (old(Date.parse(c.at)) ? `, ${ago(Date.parse(c.at))}` : '') : dash, P == null ? dash : price(P)] : [])]; })) : `<p class="np-none">${S.R.length ? 'No country has that name here.' : wait()}</p>`);
  }
  function close() {
    const e = (href, t, s) => `<div><dt><a href="${href}">${t}</a></dt><dd>${s}</dd></div>`;
    put('emClose', [e('map.html#map=' + CLOSE[S.place], 'The infrastructure map' + (S.place === 'world' ? '' : ', opened at ' + esc(here().name)), 'Power lines, substations, dams, pipelines and sea cables, down to one plant. You can also build your own there.'),
      ...(europe() ? [e('power-flows.html', 'Generation and flows', 'Every border hour by hour, and what each country makes its power from.'), e('index.html#prices', 'Power prices', 'Hour by hour for each price area.')] : []), ...(S.place === 'north-america' ? [e('us-grid.html', 'The US grid', 'Each grid operator, hour by hour.')] : []),
      e('index.html?old=1#energyMap', 'The older energy atlas', 'Filters by project, owner and source, wind arrows and terrain.')].join(''));
    put('emMiss', europe() ? 'Not here: newest figures for countries outside the European exchange of figures, and small solar and wind plants in Great Britain.' : `Not here for ${esc(land(here()))}: what is made hour by hour, power prices, flows between countries and grid frequency. We have no source for them that covers the whole place.`);
  }

  /* ---------- files, and what the visitor does ---------- */
  function build() { const { rp, em, eg, en, gb, us: u } = S.d; S.R = rows(rp, em); S.L = eg || en || gb ? live(eg, en, gb, Date.now()) : null; S.U = usDay(u); draw(); frame.update(); if (S.want && S.R.length) { const k = S.want; S.want = ''; if (inPlace(S.R, here()).some(r => r.k === k)) { frame.country(k); S.k = k; draw(); } } }
  let due = 0; const soon = () => { if (!due) due = requestAnimationFrame(() => { due = 0; build(); }); };
  function ask(...keys) { keys.forEach(k => { if (S.asked[k]) return; S.asked[k] = true; const got = d => { if (d) S.d[k] = d; else if (!S.d[k]) S.d[k] = null; soon(); }; g.NordlData.load(FILES[k], got).then(got); }); }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-save],[data-share],[data-pick-country]'); if (!b) return;
    if (b.dataset.pickCountry) { const k = b.dataset.pickCountry; S.k = k; frame.country(k); draw(); return $('emTitle').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }
    if (b.dataset.share != null) { const u = new URL(location.href); u.searchParams.set('region', S.place); if (S.k) u.searchParams.set('country', S.k); else u.searchParams.delete('country'); u.hash = ''; const done = t => { $('emShared').textContent = t; }; return navigator.clipboard ? navigator.clipboard.writeText(u.href).then(() => done('The link is copied.'), () => done(u.href)) : done(u.href); }
    const f = Object.keys(FUEL); N.csv(`nordl-power-plants-${S.place}.csv`, ['Country', 'Code', 'Can make GW', 'Plants', ...f.map(q => FUEL[q][0] + ' GW'), 'Wind and sun %', 'Year', 'Source'], (S.shown || []).map(r => [r.name, r.code, +r.total.toFixed(3), r.plants, ...f.map(q => r.gw[q] || 0), r.year ? +r.year.share.toFixed(1) : '', r.year ? +r.year.year : '', 'Global Energy Monitor ' + S.d.rp.release + ', CC BY 4.0; Ember, CC BY 4.0']));
  });
  $('emCountry').addEventListener('change', e => { S.k = e.target.value; frame.country(S.k); draw(); }); $('emFind').addEventListener('input', every);
  S.place = frame.state().place || 'world'; { const c = (new URLSearchParams(location.search).get('country') || '').toUpperCase(); S.want = TWO[c] || c; } follow();
  setInterval(() => { if (document.hidden || !europe()) return; ['eg', 'en', 'gb'].forEach(k => { fetch(FILES[k], { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).then(d => { if (d) { S.d[k] = d; soon(); } }, () => {}); }); }, 600000);
  g.NordlEnergyMap = { api, frame, rows: () => S.R, state: () => ({ place: S.place, country: S.k }) };
})(typeof window === 'undefined' ? globalThis : window);
