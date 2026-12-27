/* Materials and trade (materials-trade.html): who sells grid equipment to the US and to EU countries, how it arrives, what it costs, and who asks for offers in Europe.
 * Trade: data/grid-equipment-trade-v1.json. By ship and by air: data/equipment-port-imports-v1.json. Prices: data/transformer-ppi-v1.json. Notices: data/grid-procurement-v1.json.
 * Dollars and euros, a month and a year, are never added or compared. A line joins two places; it is not the route.
 * The functions at the top draw nothing, so node can test them (tests/test_built_pages.cjs). */
(function (g) {
  'use strict';
  const node = typeof module === 'object' && module.exports;
  const GROUPS = {   // short name, what it is
    '850423': ['Large transformers', 'Filled with oil, over 10 MVA. They stand at power plants and in the large grid.'], '850422': ['Middle-sized transformers', 'Filled with oil, 0.65 to 10 MVA. They stand in the local grid.'], '850421': ['Street transformers', 'Filled with oil, up to 0.65 MVA. One serves a street or a few houses.'],
    '850434': ['Large, without oil', 'Over 500 kVA. Often used inside buildings and factories.'], '850433': ['Middle-sized, without oil', '16 to 500 kVA.'], '850432': ['Small, without oil', '1 to 16 kVA.'], '850431': ['Very small', 'Up to 1 kVA. Most sit inside other equipment.'], '850440': ['Converters and chargers', 'All kinds, from phone chargers to large units for the grid. Most of it is not for the grid.']
  };
  const BUYERS = { us: 'United States', year: 'EU countries, whole year', month: 'EU countries, newest month' };
  const EU = 'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' ');
  const KINDS = { '31170000': 'Transformers', '31171000': 'Transformers filled with oil', '31172000': 'Voltage transformers', '31173000': 'Transformers for measuring', '31174000': 'Power supply transformers', '31213200': 'Transformers for the local grid', '31151000': 'Converters', '31214000': 'Switchgear', '31321300': 'High-voltage cable', '31321500': 'Sea cable' };
  const LANDS = { AUT: 'Austria', BEL: 'Belgium', BGR: 'Bulgaria', CHE: 'Switzerland', CYP: 'Cyprus', CZE: 'Czechia', DEU: 'Germany', DNK: 'Denmark', ESP: 'Spain', EST: 'Estonia', FIN: 'Finland', FRA: 'France', GBR: 'United Kingdom', GRC: 'Greece', HRV: 'Croatia', HUN: 'Hungary', IRL: 'Ireland', ISL: 'Iceland', ITA: 'Italy', LIE: 'Liechtenstein', LTU: 'Lithuania', LUX: 'Luxembourg', LVA: 'Latvia', MKD: 'North Macedonia', MLT: 'Malta', NLD: 'Netherlands', NOR: 'Norway', POL: 'Poland', PRT: 'Portugal', ROU: 'Romania', SRB: 'Serbia', SVK: 'Slovakia', SVN: 'Slovenia', SWE: 'Sweden', TUR: 'Turkey', UKR: 'Ukraine' };
  const STAGE = { 'cn-standard': 'Asks for offers', 'can-standard': 'Result' };
  // one group and one buyer: { cur, period, total, unknown, from: [[k, value]], into: [[k, value]], pairs }
  function trade(file, hs, to) {
    const G = file.groups.find(q => q.hs6 === hs), us = to === 'us', pairs = (us ? G.us : to === 'year' ? G.euYear : G.euMonth).filter(r => r[2] > 0), unknown = us ? 0 : (to === 'year' ? G.euYearNoCountry : G.euMonthNoCountry) || 0;
    const sum = i => { const m = new Map(); pairs.forEach(r => m.set(r[i], (m.get(r[i]) || 0) + r[2])); return [...m].sort((a, b) => b[1] - a[1]); };
    return { to, cur: us ? '$' : '€', period: us ? file.us.period : to === 'year' ? file.eu.year : file.eu.month, total: pairs.reduce((a, r) => a + r[2], unknown), unknown, from: sum(0), into: sum(1), pairs };
  }
  const whole = v => Math.round(v).toLocaleString('en-GB');
  const cash = (v, cur) => { const m = v / 1e6; return m < .1 ? `under ${cur}0.1 million` : m >= 9995 ? `${cur}${(m / 1e3).toFixed(1)} billion` : `${cur}${m < 99.95 ? (Math.round(m * 10) / 10).toLocaleString('en-GB') : whole(m)} million`; };
  const part = s => (s < .01 ? 'under 1 %' : Math.round(s * 100) + ' %');
  const when = p => (p.length === 4 ? p : new Date(p.slice(0, 7) + '-15T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }));
  // the shortest way over the globe between two places, as points
  function arc(a, b, n = 28) {
    const R = Math.PI / 180, v = p => [Math.cos(p[1] * R) * Math.cos(p[0] * R), Math.cos(p[1] * R) * Math.sin(p[0] * R), Math.sin(p[1] * R)], A = v(a), B = v(b), w = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]))); if (w < 1e-6) return [a, b];
    return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, p = Math.sin((1 - t) * w) / Math.sin(w), q = Math.sin(t * w) / Math.sin(w), c = A.map((x, j) => p * x + q * B[j]); return [Math.atan2(c[1], c[0]) / R, Math.atan2(c[2], Math.hypot(c[0], c[1])) / R]; });
  }
  // how the goods of one group came to the US: { total, ship, air, land } ; land is what is left: road, rail and other
  function ways(doc, hs) { const c = doc.categories.find(q => q.hs6 === hs); return c && c.reportedPortValueUSD > 0 ? { total: c.reportedPortValueUSD, ship: c.vesselValueUSD, air: c.airValueUSD, land: Math.max(0, c.reportedPortValueUSD - c.vesselValueUSD - c.airValueUSD) } : null; }
  const port = s => { const [t, st] = String(s).replace('SNADUSKY', 'SANDUSKY').split(', '); return t.toLowerCase().replace(/(^|[^a-z'])([a-z])/g, (m, a, b) => a + b.toUpperCase()) + (st ? ', ' + st : ''); };
  // both price series start at 100 in the first month they share
  function prices(doc) {
    const pick = [doc.series.find(s => /^Power and distribution/.test(s.label)), doc.series.find(s => /manufacturing/.test(s.label))], first = pick.map(s => s.observations[0].period).sort().pop(), months = [...new Set(pick.flatMap(s => s.observations.map(o => o.period)))].filter(p => p >= first).sort();
    return { months: months.map(m => m.slice(0, 7)), early: pick[0].observations.filter(o => o.preliminary).map(o => o.period.slice(0, 7)), series: pick.map(s => { const at = new Map(s.observations.map(o => [o.period, o.value])), b = at.get(first); return { yoy: s.yearOverYearPct, source: s.source, v: months.map(m => (at.has(m) ? at.get(m) / b * 100 : null)) }; }) };
  }
  const notices = (rows, f) => rows.filter(r => (!f.stage || r.noticeType === f.stage) && (!f.kind || r.matchedCpv.includes(f.kind)) && (!f.land || r.buyerCountries.includes(f.land)));
  const api = { GROUPS, BUYERS, EU, KINDS, LANDS, STAGE, trade, cash, part, when, arc, ways, port, prices, notices };
  if (node) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), N = g.NordlParts, F = g.NordlMapFrame, esc = N.esc, S = { hs: '850423', to: 'us', eu: 'year', stage: '', kind: '', land: '', show: 10 };
  const FILES = { t: 'data/grid-equipment-trade-v1.json', w: 'data/equipment-port-imports-v1.json', p: 'data/transformer-ppi-v1.json', n: 'data/grid-procurement-v1.json' }, WHAT = { t: 'The trade figures', w: 'The figures for ships and planes', p: 'The prices', n: 'The notices' };
  const put = (id, raw) => { const e = $(id), html = String(raw).replace(/([0-9]) (?=(?:%|million|billion|MVA|kVA)(?![A-Za-z0-9]))/g, '$1\u00a0'); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } }, link = (u, t) => `<a href="${esc(u)}">${esc(t)}</a>`, day = s => new Date(s.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
  const gone = k => (S[k] === null ? `<p class="np-none">${WHAT[k]} could not be loaded. <button type="button" class="np-btn" data-again>Try again</button></p>` : 'Loading.'), name = k => F.nameOf(k), THE = ['NL', 'US', 'AE', 'PH', 'GB'], the = k => (THE.includes(k) ? 'the ' : '') + name(k), join = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  const what = () => GROUPS[S.hs][0], sort = () => what().toLowerCase(), who = () => (S.to === 'us' ? 'the United States' : 'EU countries');
  let kept = {}; const now = () => { if (!S.t) return null; const k = S.hs + S.to; return kept[k] || (kept[k] = trade(S.t, S.hs, S.to)); };
  const place = (T, k) => (T.to === 'us' ? S.t.ports[k] : S.t.countries[k]), into = (T, k) => (T.to === 'us' ? port((place(T, k) || { name: 'Port ' + k }).name) : name(k));
  const LINE = '#ffd36b', RAMP = ['#1a3550', '#1d4a78', '#24629f', '#2f7cc4', '#63aef0'], drawn = {};
  function marks() {   // the largest 40 sales as lines, and a dot where the goods arrive
    const T = now(); if (!T) return []; const key = S.hs + S.to; if (drawn[key]) return drawn[key]; const top = T.pairs.slice().sort((a, b) => b[2] - a[2]).slice(0, 40), big = top.length ? top[0][2] : 1, most = T.into.length ? T.into[0][1] : 1;
    return (drawn[key] = [...top.map(([a, b, v]) => { const p = S.t.countries[a], q = place(T, b); return p && p.at && q && q.at ? { kind: 'line', path: arc(p.at, q.at), colour: LINE, width: Math.round((1 + 4 * Math.sqrt(v / big)) * 2) / 2, html: `<b>${esc(name(a))} to ${esc(into(T, b))}</b>${esc(what())}: ${cash(v, T.cur)}, ${when(T.period)}` } : null; }).filter(Boolean),
      ...T.into.slice(0, 60).map(([k, v]) => { const q = place(T, k); return q && q.at ? { kind: 'dot', at: q.at, size: 3 + 6 * Math.sqrt(v / most), colour: '#fff1c9', html: `<b>${esc(into(T, k))}</b>${T.to === 'us' ? 'Took in' : 'Bought'} ${cash(v, T.cur)}, ${part(v / T.total)} of the total` } : null; }).filter(Boolean)]);
  }
  const scale = () => { const T = now(), m = T && T.from.length ? T.from[0][1] : 1e6; return { b: [0, m * .03, m * .12, m * .35, m * .7], c: RAMP, a: 'Little', z: T ? `${cash(m * .7, T.cur)} or more` : 'Much', s: v => (T ? cash(v, T.cur) : '') }; };
  function say() {
    const T = now(), title = `Who sells ${sort()} to ${S.to === 'us' ? 'the US' : 'Europe'}`; if (!T) return { title: 'Who sells grid equipment to whom', lead: S.t === null ? 'The trade figures could not be loaded.' : 'Loading the trade figures.' }; if (!T.from.length) return { title, lead: `No sales were reported for ${when(T.period)}.` };
    return { title, lead: `In ${when(T.period)} ${who()} bought for ${cash(T.total, T.cur)}. Most came from ${join(T.from.slice(0, 3).map(r => `${the(r[0])} (${part(r[1] / T.total)})`))}.`, fresh: T.to === 'year' ? 'The whole year.' : 'One month only, and the next can look different.', figs: [[cash(T.total, T.cur).split(' ')[0], cash(T.total, T.cur).split(' ')[1], 'bought from abroad'], [String(T.from.length), '', 'countries sold it']] };
  }
  const view = { layers: ['trade'], area: 'world', scale, value: k => { const T = now(), r = T && T.from.find(q => q[0] === k); return r ? r[1] : null; }, say, note: 'Colour: how much the buyer bought from the country. A grey country has no reported sale in the period. A line joins two places; it is not the route.', choices: { label: 'What is sold', now: () => S.hs, items: Object.entries(GROUPS).map(([k, q]) => [k, q[0]]), pick: k => { S.hs = k; all(); } } };
  const frame = F.create($('top'), {
    label: 'Who sells grid equipment to whom', detail: false, load: (p, late) => NordlData.load(p, late), start: 'us', codes: () => { const T = now(); return T ? [...new Set([...T.from.map(r => r[0]), ...(T.to === 'us' ? ['US'] : T.into.map(r => r[0]))])] : []; },
    views: { us: { ...view, name: 'To the United States', at: [-88, 30, 1] }, eu: { ...view, name: 'To EU countries', at: [30, 40, 1] } },
    extra: { trade: { name: 'The trade', marks, key: [[LINE, 'From seller to buyer. Thicker line, more value. The 40 largest']] } },
    country: k => { const T = now(); if (!T) return { now: false }; const r = T.from.find(q => q[0] === k), sold = T.pairs.filter(q => q[0] === k).sort((a, b) => b[2] - a[2]).slice(0, 5), got = T.to === 'us' ? (k === 'US' ? T.from : []) : T.pairs.filter(q => q[1] === k).map(q => [q[0], q[2]]).sort((a, b) => b[1] - a[1]);
      return { now: false, figs: r ? [[cash(r[1], T.cur).replace(/ (million|billion)$/, ''), /billion$/.test(cash(r[1], T.cur)) ? 'billion' : 'million', `of ${sort()} sold to ${who()}, ${when(T.period)}`]] : [], lists: [...(sold.length ? [[T.to === 'us' ? 'Where it arrived' : 'Who bought it', sold.map(q => [into(T, q[1]), cash(q[2], T.cur)])]] : []), ...(got.length ? [['Bought from', got.slice(0, 5).map(q => [name(q[0]), cash(q[1], T.cur)])]] : [])], notes: r || got.length ? [] : [`No sale of ${sort()} is reported.`] }; },
    on: { view: v => { const to = v === 'us' ? 'us' : S.eu; if (to !== S.to) { S.to = to; sell(); frame.update(); } } }, lost: () => (S.t === null ? '<p>The trade figures could not be loaded. <button type="button" class="np-btn" data-again>Try again</button></p>' : '')
  });

  function sell() {   // the largest sellers, and where the goods arrive
    N.choose($('mtGroup'), 'What is sold', Object.entries(GROUPS).map(([k, q]) => [k, q[0]]), S.hs, k => { S.hs = k; all(); });
    N.choose($('mtTo'), 'Buyer', Object.entries(BUYERS), S.to, k => { S.to = k; if (k !== 'us') S.eu = k; const v = k === 'us' ? 'us' : 'eu'; if (frame.state().view !== v) frame.view(v); all(); });
    const T = now(); if (!T) { put('mtSay', gone('t')); ['mtFrom', 'mtInto', 'mtWays', 'mtSrc'].forEach(i => put(i, '')); return; } put('mtWhat', esc(GROUPS[S.hs][1])); const R = (a, f) => N.rank(a.slice(0, 10).map(([k, v]) => [f(k), v, `${cash(v, T.cur)}, ${part(v / T.total)}`]));
    put('mtSay', T.from.length ? `In ${when(T.period)}, <b>${T.from.length} countries</b> sold ${sort()} to ${who()} for <b>${cash(T.total, T.cur)}</b>.${T.unknown / T.total >= .01 ? ` For ${part(T.unknown / T.total)} of it the country is not given.` : ''}` : `No sales were reported for ${when(T.period)}.`);
    put('mtFrom', `<h3>Largest sellers</h3>${T.from.length ? R(T.from, name) : '<p class="np-none">No figures.</p>'}`); put('mtInto', `<h3>${T.to === 'us' ? 'Largest ports, airports and border stations' : 'Largest buyers'}</h3>${T.into.length ? R(T.into, k => into(T, k)) : '<p class="np-none">No figures.</p>'}`);
    const W = S.w && T.to === 'us' ? ways(S.w, S.hs) : null; put('mtWays', T.to !== 'us' ? '' : W ? `<h3>How it came to the US</h3>${N.rank([['By ship', W.ship, `${cash(W.ship, '$')}, ${part(W.ship / W.total)}`, '#2b78d0'], ['By road, rail and other', W.land, `${cash(W.land, '$')}, ${part(W.land / W.total)}`, '#6f9440'], ['By air', W.air, `${cash(W.air, '$')}, ${part(W.air / W.total)}`, '#d9772b']])}<p class="nl-src">${when(S.w.period)}. Road, rail and other is what is left when ships and planes are taken away.</p>` : gone('w'));
    const Q = T.to === 'us' ? S.t.us : S.t.eu; put('mtSrc', `Source: ${link(Q.source, Q.sourceName)}, ${when(T.period)}. Value in ${T.cur === '$' ? 'dollars' : 'euros'}, not a number of transformers. ${T.to === 'us' ? 'The country is where the goods were made.' : 'Goods sent from one EU country to another are counted from the country that sent them.'}`);
  }
  function price() {
    if (!S.p) { put('mtPriceSay', gone('p')); $('mtChart').replaceChildren(); put('mtPriceTable', ''); return; } const P = prices(S.p), z = P.months.length - 1, names = ['Power and distribution transformers', 'All transformer making'], m = t => when(t), v = (s, i) => (s.v[i] == null ? 'no figure' : s.v[i].toFixed(0));
    put('mtPriceSay', `What cost 100 dollars from the factory in ${m(P.months[0])} cost about <b>${v(P.series[0], z)} dollars</b> in ${m(P.months[z])}. Over the last year the price rose by <b>${P.series[0].yoy.toFixed(1)} %</b>.`);
    N.plot($('mtChart'), { n: P.months.length, series: P.series.map((s, i) => ({ v: s.v, c: ['#2b78d0', '#d9772b'][i], d: i ? '9 6' : '' })), ticks: P.months.map((t, i) => [i, t.slice(0, 4)]).filter((q, i) => P.months[i].endsWith('-01')), start: z, label: `Transformer prices in the US by month, ${m(P.months[0])} is 100`, say: i => `<b>${m(P.months[i])}</b>: ${names.map((n, j) => `${n} ${v(P.series[j], i)}`).join('. ')}.${P.early.includes(P.months[i]) ? ' Early figures, they can change.' : ''}` });
    put('mtPriceTable', N.table(`Price in the US, ${m(P.months[0])} is 100`, ['Month', ...names], P.months.map((t, i) => [m(t) + (P.early.includes(t) ? ', early' : ''), ...P.series.map(s => (s.v[i] == null ? 'no figure' : s.v[i].toFixed(1)))]).reverse())); put('mtPriceSrc', `Blue: ${names[0].toLowerCase()}. Orange, broken line: ${names[1].toLowerCase()}. Inflation is not taken out. Source: US Bureau of Labor Statistics, through FRED: ${link(P.series[0].source, 'first')} and ${link(P.series[1].source, 'second')}.`);
  }
  function ted() {
    if (!S.n) { put('mtTedSay', gone('n')); put('mtTed', ''); $('mtMore').hidden = true; return; } const D = S.n, R = notices(D.rows, S).sort((a, b) => b.publicationDate.localeCompare(a.publicationDate)), n = k => D.rows.filter(r => r.noticeType === k).length; S.rows = R;
    put('mtTedSay', `From ${day(D.windowStart)} to ${day(D.windowEnd)}, public buyers in Europe put out <b>${D.rows.length} notices</b> about grid equipment. ${n('cn-standard')} ask for offers, and ${n('can-standard')} give the result.`);
    const opts = (id, first, list, v) => { const e = $(id); if (!e.options.length) e.innerHTML = [['', first], ...list].map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join(''); e.value = v; };
    opts('mtStage', 'All notices', Object.entries(STAGE), S.stage); opts('mtKind', 'All equipment', Object.keys(D.codes).map(k => [k, KINDS[k] || D.codes[k]]), S.kind); opts('mtLand', 'All countries', [...new Set(D.rows.flatMap(r => r.buyerCountries))].map(k => [k, LANDS[k] || k]).sort((a, b) => a[1].localeCompare(b[1])), S.land);
    put('mtTed', R.length ? `<p class="mt-n" role="status">${R.length === D.rows.length ? 'All' : R.length} ${R.length === 1 ? 'notice' : 'notices'}${R.length === D.rows.length ? '' : ' fit'}</p><ul class="mt-ted">${R.slice(0, S.show).map(r => `<li><b>${esc(r.matchedCpv.map(k => KINDS[k] || D.codes[k]).join(', '))}</b><span>${esc(r.buyerCountries.map(k => LANDS[k] || k).join(', ') || 'Country not given')}</span><span>${STAGE[r.noticeType]}, ${day(r.publicationDate)}</span>${link(r.source, 'Notice ' + r.publicationNumber)}</li>`).join('')}</ul>` : '<p class="np-none">No notice fits. Choose something else.</p>'); $('mtMore').hidden = R.length <= S.show;
  }
  function all() { sell(); frame.update(); }
  function load() {
    Object.keys(FILES).filter(k => !S[k]).forEach(k => { S[k] = undefined; NordlData.json(FILES[k]).then(v => { S[k] = v; }, () => { S[k] = null; }).then(() => { ({ t: all, w: sell, p: price, n: ted })[k]();
      if (Object.keys(FILES).every(q => S[q] !== undefined) && !document.body.dataset.ready) { const e = location.hash.length > 1 && $(location.hash.slice(1)); if (e) e.scrollIntoView({ behavior: 'instant' }); document.body.dataset.ready = '1'; } }); });
    sell(); price(); ted();
  }
  [['mtStage', 'stage'], ['mtKind', 'kind'], ['mtLand', 'land']].forEach(([id, k]) => $(id).addEventListener('change', e => { S[k] = e.target.value; S.show = 10; ted(); })); $('mtMore').addEventListener('click', () => { S.show += 20; ted(); });
  document.addEventListener('click', e => {
    if (e.target.closest('[data-again]')) { load(); frame.update(); return; } const T = now();
    if (e.target.closest('[data-save=trade]') && T) N.csv(`nordl-trade-${S.hs}-${S.to}.csv`, ['what', 'from', 'to', `value in ${T.cur === '$' ? 'dollars' : 'euros'}`, 'period'], T.pairs.slice().sort((a, b) => b[2] - a[2]).map(r => [what(), name(r[0]), into(T, r[1]), r[2], T.period]));
    if (e.target.closest('[data-save=notices]') && S.rows) N.csv('nordl-grid-notices.csv', ['date', 'stage', 'equipment', 'country', 'number', 'link'], S.rows.map(r => [r.publicationDate, STAGE[r.noticeType], r.matchedCpv.map(k => KINDS[k] || k).join('; '), r.buyerCountries.map(k => LANDS[k] || k).join('; '), r.publicationNumber, r.source]));
  });
  load();
})(typeof window === 'undefined' ? globalThis : window);
