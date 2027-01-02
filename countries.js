/* Countries (countries.html): one page of figures for each European country. The rules are not here: generation-now.js says which figure is the newest,
 * grid-answer.js what may be concluded about one country, prices-answer.js which price counts, outages-large.js what was reported.
 * Map: map-frame.js. Charts and lists: page-parts.js. The functions at the top draw nothing, so node can test them. Missing is said, never zero. */
(function (g) {
  'use strict';
  const node = typeof module === 'object' && module.exports, RULE = node ? require('./generation-now.js') : g.NordlGeneration, GRID = node ? require('./grid-answer.js') : g.NordlGrid, PRICE = node ? require('./prices-answer.js') : g.NordlPriceRules;
  const HOUR = 3600e3, LIMIT = 7 * HOUR, num = v => typeof v === 'number' && isFinite(v), avg = a => a.reduce((s, v) => s + v, 0) / a.length;
  // Middle values for a plant's whole life, g CO2e per kWh (IPCC AR5 WG3 Annex III): the same as overview-v2.js, compared in tests/test_countries.cjs
  const EF = { nuclear: 12, hydro: 24, windOnshore: 11, windOffshore: 12, wind: 11, solar: 45, gas: 490, coal: 820, oil: 650, biomass: 230, other: 300, thermal: 600 };
  const ISO = { AT: 'AUT', BE: 'BEL', BA: 'BIH', BG: 'BGR', HR: 'HRV', CZ: 'CZE', DK: 'DNK', EE: 'EST', FI: 'FIN', FR: 'FRA', DE: 'DEU', GB: 'GBR', GR: 'GRC', HU: 'HUN', IE: 'IRL', IT: 'ITA', LV: 'LVA', LT: 'LTU', LU: 'LUX', ME: 'MNE', NL: 'NLD', MK: 'MKD', NO: 'NOR', PL: 'POL', PT: 'PRT', RO: 'ROU', RS: 'SRB', SK: 'SVK', SI: 'SVN', ES: 'ESP', SE: 'SWE', CH: 'CHE' };
  function co2(mix) { let made = 0, all = 0; Object.entries(mix || {}).forEach(([f, v]) => { if (!(v > 0)) return; made += v; all += v * (EF[f] != null ? EF[f] : 300); }); return made ? all / made : null; }
  const zones = k => Object.keys(PRICE.Z).filter(z => PRICE.Z[z][1] === k);
  // The price areas of a country in the hour that runs at t, joined to one simple average: { mean, lo, hi, n, of } or null
  function priceAt(H, t) { const v = Object.values(H).map(a => a.find(h => h.t <= t && t < h.t + HOUR)).filter(Boolean).map(h => h.eur); return v.length ? { mean: avg(v), lo: Math.min(...v), hi: Math.max(...v), n: v.length, of: Object.keys(H).length } : null; }
  const priceHours = (d, k) => Object.fromEntries(zones(k).map(z => [z, PRICE.hoursOf(d, z)]));
  // the last 24 hours up to now, one row an hour; what was not reported stays null
  function day(k, d, rows, now) {
    const H = d ? priceHours(d, k) : {}, at = Math.floor(now / HOUR) * HOUR, by = Object.fromEntries((rows || []).map(r => [Date.parse(r.h + ':00:00Z'), r]));
    return Array.from({ length: 24 }, (_, i) => { const t = at - (23 - i) * HOUR, r = by[t], full = r && !r.gap.length, s = full && RULE.share(r.mix), p = priceAt(H, t); return { t, price: p ? p.mean : null, use: r && num(r.load) ? r.load / 1000 : null, ren: s && num(s.ren) ? s.ren : null, co2: full ? co2(r.mix) : null, part: !!p && p.n < p.of }; });
  }
  // one row a country for the map and the table; a figure from more than 7 hours ago is not there
  function all(en, eg, gb, now) {
    const R = RULE.newest(eg || null, en || null, gb || null, now), out = {};
    Object.keys(GRID.C).forEach(k => { const r = R[k], ok = r && now - Date.parse(r.time) <= LIMIT, p = en && k !== 'GB' ? priceAt(priceHours(en, k), now) : null; out[k] = { price: p ? p.mean : null, p, ren: ok && num(r.ren) ? r.ren : null, least: !!(ok && r.atLeast), co2: ok ? co2(r.mix) : null, use: ok && num(r.loadMw) && r.loadMw > 0 ? r.loadMw / 1000 : null, about: !!(ok && r.loadKind === 'estimated'), first: !!(ok && r.first), time: ok ? r.time : null }; });
    return out;
  }
  function plants(L, k) { const a = (L && L.plants || []).filter(p => p[5] === k), by = {}; a.forEach(p => { by[p[3]] = (by[p[3]] || 0) + p[2]; }); return { n: a.length, mw: a.reduce((s, p) => s + p[2], 0), kinds: Object.entries(by).filter(q => q[1] > 0).sort((x, y) => y[1] - x[1]).map(([f, mw]) => [+f, mw]), top: a.slice().sort((x, y) => y[2] - x[2]).slice(0, 10) }; }
  function years(E, k) { const c = E && E.yearly && E.yearly.geographies.find(q => q.code === ISO[k]); return c ? c.rows.map(r => ({ y: r.period, wind: r.wind && num(r.wind.share) ? r.wind.share : null, sun: r.solar && num(r.solar.share) ? r.solar.share : null })).filter(r => r.wind != null || r.sun != null).sort((a, b) => (a.y < b.y ? -1 : 1)).slice(-15) : []; }
  const api = { EF, ISO, co2, zones, priceAt, day, all, plants, years };
  if (node) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), N = g.NordlParts, F = g.NordlMapFrame, O = g.NordlLargeOutages, UK = g.NordlBritain, esc = N.esc, gw = GRID.gw, C = GRID.C, name = k => (C[k] ? C[k][0] : F.nameOf(k)), the = k => (k === 'NL' ? 'the ' : '') + name(k), cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const FUEL = { hydro: ['Water', '#2b78d0'], wind: ['Wind', '#159a86'], solar: ['Sun', '#d99a12'], nuclear: ['Nuclear', '#b8408a'], gas: ['Gas', '#c9743a'], coal: ['Coal', '#7a5a49'], oil: ['Oil', '#a33d3d'], biomass: ['Biomass and waste', '#6f9440'], thermal: ['Heat plants, fuel not known', '#a07a5c'], other: ['Other sources', '#71859a'] }, KINDS = ['wind', 'solar', 'hydro', 'nuclear', 'gas', 'coal', 'oil', 'biomass', 'other'];
  const EN = 'data/energy.json', EG = 'data/europe-grid-v1.json', GB = 'data/gb-fuel-mix-v1.json', KEY = 'energy-grid-country', S = { k: 'NO', view: 'price', sort: 'ren', A: {} };
  const n0 = v => Math.round(v).toLocaleString('en-GB'), minus = v => String(v).replace('-', '−'), eur = v => (Math.round(v) < 0 ? '−' : '') + '€' + Math.abs(Math.round(v)), n1 = v => minus((Math.round(v * 10) / 10 || 0).toFixed(1));
  const put = (id, raw) => { const e = $(id), html = String(raw).replace(/([0-9]) (?=(?:%|[GMTk]Wh?)(?![A-Za-z0-9]))/g, '$1\u00a0'); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } }, words = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
  const tz = () => 'Europe/' + C[S.k][1], say = (t, o, z = tz()) => new Date(t).toLocaleString('en-GB', { timeZone: z, ...o }), clock = (t, z) => say(t, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, z), date = (t, z) => say(t, { day: 'numeric', month: 'short' }, z), stamp = x => `${date(x.t)}, ${clock(x.t)}${x.end > x.t ? '–' + clock(x.end) : ''}`, iso = t => new Date(t).toISOString();
  const wait = () => [S.en, S.eg].includes(undefined), pictureOf = k => GRID.picture(S.en && S.en.grid ? S.en : { grid: {} }, S.eg || null, S.gb || null, k, Date.now());

  const MAP = { price: ['Price', 'price', 'The price this hour'], ren: ['Renewable', 'ren', 'Renewable share now'], use: ['Use', 'demand', 'Power used now'], co2: ['CO₂', 'co2', 'CO₂ from the power made now'] };
  const frame = F.create($('top'), {
    label: 'European countries', load: (p, late) => NordlData.load(p, late), codes: () => Object.keys(C), start: 'price',
    views: Object.fromEntries(Object.entries(MAP).map(([v, [title, scale, head]]) => [v, { name: title, scale, layers: [], at: [430, 500, 1], value: k => (S.A[k] ? S.A[k][v] : null), least: k => v === 'ren' && !!(S.A[k] && S.A[k].least), say: () => mapSay(v, head),
      ...(v === 'price' ? { value: k => { if (k === 'GB') { const b = UK.mark(S.en, Date.now()); return b ? b.eur : null; } return S.A[k] ? S.A[k].price : null; }, written: k => { const b = k === 'GB' && UK.mark(S.en, Date.now()); return b ? b.map : undefined; }, note: 'Countries with several price areas: a simple average. Great Britain is an index, not a price set the day before.' } : {}) }])),
    country: k => { const P = pictureOf(k), m = P.make, a = S.A[k] || {}, uk = k === 'GB' && UK.mark(S.en, Date.now()), nb = (P.b && P.b.nb) || []; return { figs: [...(uk ? [uk.fig] : a.price == null ? [] : [[eur(a.price), '', 'per MWh this hour']]), ...(m ? [[...F.power(m.made), 'made']] : []), ...(a.use == null ? [] : [[...F.power(a.use * 1000), a.about ? 'used, estimated' : 'used']]), ...(a.co2 == null ? [] : [[n0(a.co2), 'g', 'CO₂ per kWh, estimate']])], mix: m ? m.mix.map(x => [FUEL[x.g][0], x.mw, FUEL[x.g][1]]) : [], in: nb.filter(x => x.mw > 0).map(x => [name(x.k), x.mw]), out: nb.filter(x => x.mw < 0).map(x => [name(x.k), -x.mw]), noFlows: 'We have no border figures now.', notes: [m ? '' : 'Production is missing: we have no figure from the last 7 hours.', ...(uk ? uk.notes : [])].filter(Boolean) }; },
    on: { country: k => { if (k) choose(k, true); } }, lost: () => (S.eg === null || S.en === null ? '<p>Some figures could not be loaded. <button type="button" class="np-btn" data-load-again>Try again</button></p>' : '')
  });
  const TELL = { price: eur, ren: v => Math.round(v) + ' %', use: v => gw(v * 1000), co2: v => n0(v) + ' g' };
  function mapSay(v, head) {
    const a = Object.entries(S.A).filter(q => q[1][v] != null && !(v !== 'price' && q[1].first)).sort((x, y) => y[1][v] - x[1][v]); if (!a.length) return { title: head, lead: wait() ? 'Loading the newest figures.' : 'We have no figures from the last hours.' };
    const [hi, lo] = [a[0], a[a.length - 1]]; return { title: head, lead: `${cap(the(hi[0]))} is highest with ${TELL[v](hi[1][v])}, ${the(lo[0])} lowest with ${TELL[v](lo[1][v])}. Choose a country to see all its figures.`, figs: [[a.length, '', 'countries with a figure'], [Object.keys(C).length - a.length, '', 'without, or left out here']] };
  }

  /* ---------- one country ---------- */
  function now() {
    const k = S.k, P = pictureOf(k), m = P.make, a = S.A[k] || {}, b = P.b, uk = k === 'GB' && S.en ? UK.now(S.en, Date.now()) : null; words('coTitle', `${name(k)} now`); $('coFlows').href = 'power-flows.html?country=' + k;
    if (wait() && !m && a.price == null) { put('coSay', 'Loading the newest figures.'); put('coFigs', ''); return; }
    put('coSay', a.ren == null ? 'We have no production figures from the last 7 hours for this country.' : `${a.least ? 'At least ' : ''}<b>${Math.round(a.ren)} %</b> of the power it makes is renewable.${a.first ? ' ' + RULE.FIRST : ''}`);
    const p = a.p, net = P.net, gone = b && b.gone || [];
    put('coFigs', [uk ? [`£${n1(uk.gbp)}`, 'per MWh, index', `Not a price set the day before.${uk.eur == null ? '' : ` That is ${eur(uk.eur)}.`} ${clock(uk.t, 'Europe/London')} British time.`] : [p ? eur(p.mean) : '–', 'per MWh this hour', !p ? esc(g.NordlMapFrame.noPrice(k)) || 'No price for this hour in our sources.' : p.of > 1 ? `Average of ${p.n === p.of ? p.of : `${p.n} of ${p.of}`} price areas, from ${eur(p.lo)} to ${eur(p.hi)}.` : 'Set the day before.'],
      [a.use == null ? '–' : (a.about ? 'About ' : '') + gw(a.use * 1000), 'used', a.use == null ? 'No figure from the last 7 hours.' : `Everyone in the country together. ${date(a.time)}, ${clock(a.time)}.`], [a.co2 == null ? '–' : n0(a.co2) + ' g', 'CO₂ per kWh made', a.co2 == null ? 'Not known without production figures.' : 'Our estimate from the fuels in use.'],
      [net == null ? '–' : (P.kind === 'estimated' ? 'About ' : '') + gw(net), net == null ? 'in or out in all' : net > 0 ? 'taken in, all borders together' : 'sent out, all borders together', net != null ? (P.kind === 'estimated' ? `Estimated, give or take ${gw(P.give)}.` : `Measured. ${stamp(b)}.`) : gone.length ? `No figure for ${gone.map(the).join(', ')}, so there is no total.` : 'Not known.']].map(([v, t, n]) => `<div><b>${esc(v)}</b><span>${esc(t)}</span><small>${esc(n)}</small></div>`).join(''));
    put('coMix', m ? N.rank(m.mix.map(x => [FUEL[x.g][0], x.mw, `${gw(x.mw)}, ${x.share < 1 ? 'under 1' : Math.round(x.share)} %`, FUEL[x.g][1]])) : '<p class="np-none">Nothing from the last 7 hours.</p>');
    put('coBorders', b && b.nb.length ? N.rank(b.nb.map(x => [name(x.k), x.mw, `${x.mw > 0 ? 'in' : 'out'} ${gw(x.mw)}`, x.mw > 0 ? '#1a9a7a' : '#d9822b'])) + (gone.length ? `<p class="nl-src">No figure for ${esc(gone.map(the).join(', '))}.</p>` : '') + (b.unsure.length ? `<p class="nl-src">Direction not sure: ${esc(b.unsure.map(x => the(x.k)).join(', '))}.</p>` : '') : '<p class="np-none">We have no recent border figures.</p>');
    put('coMakeSrc', [m && `Made: ${stamp(m)}, <a href="${esc(m.url)}">${esc(m.src)}</a>.`, b && `Borders: ${stamp(b)}, <a href="${esc(b.url)}">${esc(b.src)}</a>.`, (m || b) && 'Local time.', k === 'GB' && 'Small solar and wind plants are not in the figure. Contains BMRS data © Elexon Limited copyright and database right.'].filter(Boolean).join(' '));
  }
  const VIEW = { price: ['Price', 'euro per MWh', v => `€${n1(v)} per MWh`], use: ['Use', 'GW', v => gw(v * 1000)], ren: ['Renewable', '% of the power made', v => Math.round(v) + ' %'], co2: ['CO₂', 'grams per kWh made, our estimate', v => n0(v) + ' g'] };
  function hours() {
    const k = S.k, rows = S.rows = day(k, S.en, S.eg && g.OvInsights ? OvInsights.hourRows(S.eg)[k] : null, Date.now()), [word, unit, tell] = VIEW[S.view], v = rows.map(r => r[S.view]); words('coHoursTitle', `The last 24 hours in ${the(k)}`);
    N.choose($('coPick'), 'What to show', Object.entries(VIEW).map(([q, x]) => [q, x[0]]), S.view, q => { S.view = q; hours(); });
    N.plot($('coChart'), { n: 24, series: [{ v, c: '#2b78d0', neg: '#0f8a5f', bars: S.view === 'price', w: 3 }], ticks: rows.map((r, i) => [i, clock(r.t)]).filter((q, i) => i % 3 === 0), label: `${word} in ${name(k)}, hour by hour`, none: wait() ? 'Loading the hours.' : k === 'GB' && S.view === 'price' ? 'Great Britain has an index, not a price set the day before. See it on the page Power prices.' : `We have no hourly figures for ${the(k)} here.`, say: i => `<b>${date(rows[i].t)}, ${clock(rows[i].t)}–${clock(rows[i].t + HOUR)}</b>: ${v[i] == null ? 'no figure' : tell(v[i])}${S.view === 'price' && rows[i].part ? ', not all price areas' : ''}.` });
    words('coHoursSrc', `${cap(unit)}, local time. An empty place means that we have no complete figure for that hour.${S.view === 'price' && zones(k).length > 1 ? ' A simple average of the price areas.' : ''}`);
  }
  function areas() {
    const k = S.k, Z = zones(k), W = (S.en && S.en.weather) || {}, t = Date.now(), rows = S.en ? Z.map(z => { const V = PRICE.view(S.en, z, t), a = V.today; return [z, V, a.length >= 20 ? avg(a.map(h => h.eur)) : null]; }) : [], have = rows.filter(r => r[1].hour || r[2] != null);
    put('coAreasSay', S.en === undefined ? 'Loading the prices.' : k === 'GB' ? esc(UK.say(S.en, t)) : have.length ? '' : `We have no prices for ${esc(the(k))} today.`); $('coAreasSay').hidden = !$('coAreasSay').textContent;
    put('coPrices', have.length ? N.table('Prices set the day before', ['Area', 'This hour, €/MWh', 'Average today, €/MWh', 'This hour, local money per kWh', 'Source'], rows.map(([z, V, mean]) => [`${esc(PRICE.Z[z][0])} (${esc(z)})`, V.hour ? n1(V.hour.eur) : 'no figure', mean == null ? 'no figure' : n1(mean), V.hour && num(V.hour.local) ? `${V.hour.local.toFixed(2)} ${esc(V.hour.cur)}` : 'not given', V.hour ? esc(V.hour.src) : ''])) : '');
    const w = Z.filter(z => W[z]); put('coWeather', w.length ? `<h3 class="np-sub">Weather</h3>${N.table('One place in each area, MET Norway', ['Place', 'Now, °C', 'Wind, m/s', 'Next 48 hours, °C', 'Heating demand, degree-hours'], w.map(z => { const q = W[z], f = v => (num(v) ? n1(v) : 'no figure'); return [`${esc(q.place)} (${z})`, f(q.tempNow), f(q.windNow), num(q.tempMin) && num(q.tempMax) ? `${n1(q.tempMin)} to ${n1(q.tempMax)}` : 'no figure', num(q.heatingDegreeHours) ? n0(q.heatingDegreeHours) : 'no figure']; }))}<p class="nl-src">Value for ${date(W[w[0]].windValidAt || W[w[0]].forecastStart)}, ${clock(W[w[0]].windValidAt || W[w[0]].forecastStart)}. MET Norway, CC BY 4.0.</p>` : '');
  }
  function built() {
    const L = frame.layers, k = S.k; if (!L) { put('coPlantsSay', L === null && frame.wait === '–' ? 'The plant list could not be loaded.' : 'Loading the plant list.'); return; }
    const p = plants(L, k), a = S.A[k] || {}; put('coPlantsSay', p.n ? `The list from 2021 holds ${n0(p.n)} plants with ${gw(p.mw)} in all.${a.use != null ? ` The country uses ${gw(a.use * 1000)} now.` : ''}${k === 'US' && L.sources.plants.closed ? ` ${n0(L.sources.plants.closed.plants)} more have closed since and are left out.` : ''}` : 'We have no plants on the list for this country.');
    put('coPlants', p.n ? `<div><h3>By kind</h3>${N.rank(p.kinds.map(([f, mw]) => [FUEL[KINDS[f]][0], mw, gw(mw), FUEL[KINDS[f]][1]]))}</div><div><h3>The largest plants</h3>${N.rank(p.top.map(q => [q[4], q[2], n0(q[2]) + ' MW', FUEL[KINDS[q[3]]][1], FUEL[KINDS[q[3]]][0]]))}</div>` : '');
  }
  function outages() {
    const d = S.out, t = Date.now(); if (d === undefined) return; if (!O || !O.usable(d, t)) { put('coOutSay', 'We don’t know right now. The reports are missing or too old.'); put('coOut', ''); put('coOutSrc', ''); return; }
    const k = S.k, a = O.rows(d, t).filter(o => o.now && o.what === 'plant' && o.country === k).sort((x, y) => (y.mwOut || 0) - (x.mwOut || 0)), cover = d.coverage.plants, lines = O.rows(d, t).filter(o => o.now && o.what === 'line' && String(o.zone).split('>').some(z => z.replace(/[0-9]+$/, '') === k));
    put('coOutSay', a.length ? `${a.length} ${a.length === 1 ? 'report of a unit' : 'reports of units'} out of use now.` : 'No plant outage is reported for this country in our figures. That can also mean that nobody has reported one to our source.');
    const why = o => ({ fault: 'Fault', planned: 'Planned' }[o.kind] || 'Closed or long-term'), back = o => (o.kind === 'closed or long-term' ? 'Not given' : o.end ? say(o.end, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not given');
    put('coOut', (a.length ? N.table('Largest first. One unit can have several reports, so they are not added up.', ['Unit', 'Out', 'Fuel', 'Reason', 'Back'], a.map(o => [esc(o.name || 'Name not given'), o.mwOut == null ? 'Not given' : n0(o.mwOut) + ' MW', esc(o.fuel || 'Not given'), why(o), back(o)])) : '') + (lines.length ? N.table('Lines between countries', ['Line', 'Border', 'Reason', 'Back'], lines.map(o => [esc(o.name || 'Name not given'), esc(String(o.zone).split('>').join(' to ')), why(o), back(o)])) : ''));
    put('coOutSrc', `${esc(O.credit ? String(O.credit(d)).replace(/<[^>]*>/g, '') : 'Source: ENTSO-E Transparency Platform')} Reports collected ${date(d.generatedAt)}, ${clock(d.generatedAt)}.${cover ? '' : ''}`);
  }
  function growth() {
    if (S.ember === undefined) return; const y = years(S.ember, S.k), l = y[y.length - 1], sum = r => (r.wind || 0) + (r.sun || 0); put('coYearsSay', !S.ember ? 'The yearly figures could not be loaded.' : l ? `${n1(sum(l))} % of the power made in ${l.y} came from wind and sun${y.length > 10 ? `, ${n1(sum(y[y.length - 11]))} % in ${y[y.length - 11].y}` : ''}.` : 'We have no yearly figures for this country.');
    N.plot($('coYearsChart'), { n: y.length, series: [{ v: y.map(r => r.wind), c: '#1a9a7a', w: 3 }, { v: y.map(r => r.sun), c: '#d99a12', w: 3 }], ticks: y.map((r, i) => [i, r.y]).filter((q, i) => i % 2 === 0), label: `Wind and sun as a share of the power made in ${name(S.k)}, by year`, say: i => `<b>${y[i].y}</b>: wind ${y[i].wind == null ? 'no figure' : n1(y[i].wind) + ' %'}, sun ${y[i].sun == null ? 'no figure' : n1(y[i].sun) + ' %'}.` });
  }
  const SORT = { name: 'Name', price: 'Price', ren: 'Renewable', co2: 'CO₂', use: 'Use' };
  function table() {
    N.choose($('coSort'), 'Sort by', Object.entries(SORT), S.sort, q => { S.sort = q; table(); }); const q = S.sort, down = q === 'ren' || q === 'use' ? -1 : 1, a = Object.entries(S.A).sort((x, y) => (q === 'name' ? 0 : x[1][q] == null ? (y[1][q] == null ? 0 : 1) : y[1][q] == null ? -1 : (x[1][q] - y[1][q]) * down) || name(x[0]).localeCompare(name(y[0])));
    put('coAll', N.table(q === 'name' ? 'By name' : `${SORT[q]}, ${down < 0 ? 'highest' : 'lowest'} first`, ['Country', 'Price', 'Renewable', 'CO₂', 'Use'], a.map(([k, r]) => [`<a href="?country=${k}" data-to="${k}"${k === S.k ? ' aria-current="true"' : ''}>${esc(name(k))}</a>`, r.price == null ? (k === 'GB' ? 'index only' : 'no figure') : eur(r.price), r.ren == null ? 'no figure' : `${r.least ? '≥ ' : ''}${Math.round(r.ren)} %`, r.co2 == null ? 'no figure' : n0(r.co2) + ' g', r.use == null ? 'no figure' : (r.about ? 'about ' : '') + r.use.toFixed(1)])));
  }

  /* ---------- official figures, loaded when opened ---------- */
  async function ssb() {
    if (!$('ssbCountryPanel').open) return; const id = $('coSsbTable').value, sel = $('coSsbRow');
    if (!S.ssb || S.ssb.table !== id) { words('coSsbSrc', 'Loading.'); let d = null; try { d = await NordlData.json(`data/ssb-${id}-v1.json`); } catch { /* said below */ } if ($('coSsbTable').value !== id) return; if (!d) { S.ssb = null; sel.replaceChildren(); $('coSsb').replaceChildren(); words('coSsbSrc', 'These figures could not be loaded.'); return; } S.ssb = d; const L = new Map(); d.rows.forEach(r => { if (num(r.value) && !L.has(r.id)) L.set(r.id, [r.name, ...Object.values(r.labels || {})].join(', ')); }); sel.innerHTML = [...L].map(([i, t]) => `<option value="${esc(i)}">${esc(t)}</option>`).join(''); }
    const d = S.ssb, r = d.rows.filter(q => q.id === sel.value).sort((a, b) => (a.period < b.period ? -1 : 1)), v = r.map(q => (num(q.value) ? q.value : null)), when = p => (/M/.test(p) ? say(`${p.slice(0, 4)}-${p.slice(5)}-15`, { month: 'long', year: 'numeric' }, 'UTC') : p), big = Math.max(...v.map(q => Math.abs(q || 0))) >= 1e5, unit = r[0] ? r[0].unit : '', step = Math.ceil(r.length / 8); S.ssbRows = r;
    N.plot($('coSsb'), { n: r.length, series: [{ v: v.map(q => (q == null ? null : big ? q / 1000 : q)), c: '#2b78d0', w: 2.4 }], ticks: r.map((q, i) => [i, q.period.replace('M', '-')]).filter((q, i) => i % step === 0), label: sel.selectedOptions[0] ? sel.selectedOptions[0].textContent : 'Statistics Norway', say: i => `<b>${esc(when(r[i].period))}</b>: ${v[i] == null ? 'no figure' : `${n0(v[i])} ${esc(unit)}`}.` });
    put('coSsbSrc', `${big ? 'Thousand ' : ''}${esc(unit)}. <a href="${esc(d.source_page || 'https://www.ssb.no/en/statbank')}">Statistics Norway (SSB), table ${esc(d.table)}</a>, CC BY 4.0. Updated by the source ${date(d.source_updated || d.generated)}.`);
  }
  async function denmark(z) {
    if (!$('energinetCountryPanel').open) return; if (S.dk === undefined) { S.dk = null; words('coDkSay', 'Loading.'); try { S.dk = await NordlData.json('data/energinet-v1.json'); } catch { /* said below */ } } if (!S.dk) return words('coDkSay', 'These figures could not be loaded.');
    z = z || 'DK1'; N.choose($('coDkPick'), 'Price area', [['DK1', 'West Denmark (DK1)'], ['DK2', 'East Denmark (DK2)']], z, denmark); const r = S.dk.rows.filter(q => q.id === z).sort((a, b) => (a.time < b.time ? 1 : -1))[0]; if (!r) { put('coDk', ''); return words('coDkSay', 'No records for this area.'); }
    words('coDkSay', `${date(r.time, 'Europe/Copenhagen')}, ${clock(r.time, 'Europe/Copenhagen')}–${clock(r.endTime, 'Europe/Copenhagen')} Danish time. ${r.version || ''}.${Date.now() - Date.parse(r.endTime) > 3 * HOUR ? ' This is the newest we have, but it is late.' : ''}`);
    put('coDk', N.table('As the source gives it', ['Field', 'Value', 'Unit', 'Direction'], Object.keys(r).filter(q => !['id', 'time', 'endTime', 'timeDK', 'version'].includes(q)).map(q => [esc(q), r[q] == null ? 'not given' : esc(minus(r[q])), esc((S.dk.units || {})[q] || 'not given'), esc((S.dk.exchangeDirections || {})[q] || '')])));
  }
  async function finland() {
    if (!$('fingridCountryPanel').open || S.fi) return; S.fi = 1; put('coFi', '<p>Loading.</p>'); let d = null; try { d = await NordlData.json('data/fingrid-v1.json'); } catch { S.fi = 0; } if (!d) return put('coFi', '<p class="np-none">These figures could not be loaded.</p>');
    const L = {}; (d.rows || []).forEach(r => { if (!L[r.id] || L[r.id].time < r.time) L[r.id] = r; }); const a = L[192], b = L[193], same = a && b && a.time === b.time && num(a.value) && num(b.value);
    put('coFi', N.table('The newest of each', ['Figure', 'Value', 'Time, Finland'], Object.values(L).map(r => [esc(r.name), `${minus(n0(r.value))} ${esc(r.unit || 'MW')}`, `${date(r.time, 'Europe/Helsinki')}, ${clock(r.time, 'Europe/Helsinki')}${Date.now() - Date.parse(r.time) > 3 * HOUR ? ', late' : ''}`])) + (same ? `<p>Made minus used at the same time: ${minus(n0(a.value - b.value))} MW.</p>` : ''));
  }

  /* ---------- together ---------- */
  function choose(k, fromMap) { if (!C[k]) return; S.k = k; put('coGuess', ''); $('countrySelect').value = k; try { localStorage.setItem(KEY, k); } catch { /* private window */ } const u = new URL(location.href); u.searchParams.set('country', k); history.replaceState(null, '', u); if (!fromMap) frame.country(k); one(); table(); }
  function one() { now(); hours(); areas(); built(); outages(); growth(); }
  function data() { S.A = all(S.en, S.eg, S.gb, Date.now()); frame.update(); one(); table(); }
  const sel = $('countrySelect'); sel.innerHTML = Object.keys(C).sort((a, b) => name(a).localeCompare(name(b))).map(k => `<option value="${k}">${esc(name(k))}</option>`).join('');
  { let saved = null; try { saved = localStorage.getItem(KEY); } catch { /* private window */ } const asked = (new URLSearchParams(location.search).get('country') || '').toUpperCase(), here = Object.keys(C).find(k => 'Europe/' + C[k][1] === Intl.DateTimeFormat().resolvedOptions().timeZone);
    S.k = C[asked] ? asked : C[saved] ? saved : here || 'NO'; if (!C[asked] && !C[saved]) put('coGuess', here ? `We guessed ${esc(the(here))} from your time zone. Change it here; the page remembers your choice.` : 'We do not know your country, so this is only an example. Choose yours here; the page remembers it.'); sel.value = S.k; if (C[asked]) frame.country(asked); }
  sel.addEventListener('change', () => choose(sel.value)); $('coSsbTable').addEventListener('change', ssb); $('coSsbRow').addEventListener('change', ssb);
  $('ssbCountryPanel').addEventListener('toggle', ssb); $('energinetCountryPanel').addEventListener('toggle', () => denmark()); $('fingridCountryPanel').addEventListener('toggle', finland);
  document.addEventListener('click', e => {
    const to = e.target.closest('[data-to]'); if (to) { e.preventDefault(); choose(to.dataset.to); $('countries').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); sel.focus({ preventScroll: true }); return; }
    const b = e.target.closest('[data-save],[data-share]'); if (!b) return;
    if (b.dataset.share != null) { const u = new URL(location.href); u.searchParams.set('country', S.k); u.hash = ''; const done = t => words('coShared', t); return navigator.clipboard ? navigator.clipboard.writeText(u.href).then(() => done('The link is copied.'), () => done(u.href)) : done(u.href); }
    if (b.dataset.save === 'hours') N.csv(`nordl-${S.k}-24-hours.csv`, ['hour_utc', 'price_eur_mwh_average_of_areas', 'use_gw', 'renewable_pct', 'co2_g_per_kwh_estimate'], S.rows.map(r => [iso(r.t), r.price, r.use, r.ren, r.co2]));
    if (b.dataset.save === 'all') N.csv('nordl-countries.csv', ['country', 'price_eur_mwh_average_of_areas', 'renewable_pct', 'renewable_is_at_least', 'co2_g_per_kwh_estimate', 'use_gw', 'use_is_estimate', 'time_utc'], Object.entries(S.A).map(([k, r]) => [name(k), r.price, r.ren, r.least, r.co2, r.use, r.about, r.time]));
    if (b.dataset.save === 'ssb' && S.ssbRows) N.csv(`ssb-${S.ssb.table}.csv`, ['period', 'name', 'value', 'unit', 'source', 'licence'], S.ssbRows.map(r => [r.period, $('coSsbRow').selectedOptions[0].textContent, r.value, r.unit, 'Statistics Norway (SSB)', 'CC BY 4.0']));
  });
  function unfold() { const e = location.hash.length > 1 && $(location.hash.slice(1)); if (e && e.matches('details')) { e.open = true; requestAnimationFrame(() => e.scrollIntoView({ behavior: 'instant' })); } }
  const get = q => NordlData.json(q); (O ? O.load(get) : Promise.resolve(null)).then(d => { S.out = d || null; outages(); }, () => { S.out = null; outages(); });
  new IntersectionObserver((e, o) => { if (!e.some(q => q.isIntersecting)) return; o.disconnect(); get('data/ember-renewables-v1.json').then(d => { S.ember = d; growth(); }, () => { S.ember = null; growth(); }); }, { rootMargin: '600px' }).observe($('coYears'));   // 1.3 MB: only for those who read that far
  [['en', EN], ['eg', EG], ['gb', GB]].forEach(([q, path]) => { const got = d => { if (d || !S[q]) S[q] = d || null; data(); }; NordlData.load(path, got).then(got); });
  addEventListener('hashchange', unfold); setInterval(() => { if (!document.hidden) data(); }, 60000); const early = setInterval(() => { if (frame.layers || frame.wait === '–') { clearInterval(early); built(); } }, 500); data(); unfold();
})(typeof window === 'undefined' ? globalThis : window);
