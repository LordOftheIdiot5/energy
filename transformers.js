/* Transformers (transformers.html): who sells large ones to the US and to EU countries, what they cost, how they work, new kinds, makers and rules.
 * Trade: data/grid-equipment-trade-v1.json. Prices: data/transformer-ppi-v1.json. Everything else: data/transformers-v1.json, each fact with its source.
 * Map: map-frame.js. Chart, bars and tables: page-parts.js. The functions at the top draw nothing, so node can test them.
 * Dollars and euros, a month and a year, are never added or compared. The line-loss example is worked out here, in line(). */
(function (g) {
  'use strict';
  const VOLTS = [22, 66, 132, 220, 420, 765], OHM = 0.06, LARGE = '850423';      // ohm per km for one thick line wire: the same wire at every voltage
  const EU = 'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' ');
  // three-phase line, power factor 1: current = P / (√3 V), lost share = P R / V²
  const line = (mw, kv, km) => { const amps = mw * 1e3 / (Math.sqrt(3) * kv), lost = mw * OHM * km / (kv * kv); return { amps, share: lost, mw: mw * lost, works: lost < 0.5 }; };
  // both price series start at 100 in the first month they share
  const rebase = series => { const first = series.map(s => s.observations[0].period).sort().pop(); return series.map(s => { const b = s.observations.find(o => o.period === first).value; return { label: s.label, source: s.source, points: s.observations.filter(o => o.period >= first && Number.isFinite(o.value)).map(o => ({ t: o.period.slice(0, 7), v: o.value / b * 100, early: !!o.preliminary })) }; }); };

  // The large transformers of one buyer, in one period. to: 'us', 'year' or 'month' (the EU countries together)
  // { cur, period, total, unknown, from: [{ k, v, share }], into: [{ k, v, share }], pairs: [[from, to, value]] }; into is ports for the US and countries for the EU
  function trade(file, to) {
    const G = file.groups.find(q => q.hs6 === LARGE), us = to === 'us', pairs = (us ? G.us : to === 'year' ? G.euYear : G.euMonth).filter(r => r[2] > 0), unknown = us ? 0 : (to === 'year' ? G.euYearNoCountry : G.euMonthNoCountry) || 0;
    const total = pairs.reduce((a, r) => a + r[2], unknown), sum = i => { const m = new Map(); pairs.forEach(r => m.set(r[i], (m.get(r[i]) || 0) + r[2])); return [...m].map(([k, v]) => ({ k, v, share: v / total })).sort((a, b) => b.v - a.v); };
    return { to, cur: us ? '$' : '€', period: us ? file.us.period : to === 'year' ? file.eu.year : file.eu.month, total, unknown, from: sum(0), into: sum(1), pairs };
  }
  const whole = v => Math.round(v).toLocaleString('en-GB');
  const cash = (v, cur) => { const m = v / 1e6; return m < .1 ? `under ${cur}0.1 million` : `${cur}${m < 99.95 ? (Math.round(m * 10) / 10).toLocaleString('en-GB') : whole(m)} million`; };
  const part = s => s < .01 ? 'under 1 %' : Math.round(s * 100) + ' %';
  const when = p => p.length === 4 ? p : new Date(p.slice(0, 7) + '-15T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const THE = ['NL', 'US', 'AE', 'PH'], join = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const the = (k, name) => (THE.includes(k) ? 'the ' : '') + name(k);
  // the sentences about the trade. name: code -> the country's name
  function words(T, name) {
    const who = T.to === 'us' ? 'the US' : 'EU countries', buy = `In ${when(T.period)} ${who} imported large transformers for ${cash(T.total, T.cur)}`;
    if (!T.from.length) return { lead: `No imports of large transformers to ${who} were reported for ${when(T.period)}.`, most: 'No figures for this period.' };
    const top = T.from.slice(0, 3), inside = T.from.filter(r => EU.includes(r.k)).reduce((a, r) => a + r.v, 0) / T.total;
    return { lead: `${buy}. The largest sellers were ${join(top.map(r => `${the(r.k, name)} (${part(r.share)})`))}.`, most: T.to === 'us' ? `${T.from.length} countries sold to the US in ${when(T.period)}. The three largest had ${part(top.reduce((a, r) => a + r.share, 0))} of the value.` : `In ${when(T.period)}, ${part(inside)} came from other EU countries, and ${part(1 - inside - T.unknown / T.total)} from outside the EU.`, inside };
  }
  // what one country sells and buys: { us, year, month: value sold or null; buys: { year: [...], total } or null }
  function one(file, k) {
    const s = to => { const r = trade(file, to).from.find(q => q.k === k); return r ? r.v : null; }, Y = trade(file, 'year'), b = Y.pairs.filter(r => r[1] === k).map(r => ({ k: r[0], v: r[2] })).sort((a, c) => c.v - a.v), U = trade(file, 'us');
    return { us: s('us'), year: s('year'), month: s('month'), customers: Y.pairs.filter(r => r[0] === k).map(r => ({ k: r[1], v: r[2] })).sort((a, c) => c.v - a.v), buys: k === 'US' ? { cur: '$', period: U.period, total: U.total, from: U.from } : b.length ? { cur: '€', period: Y.period, total: b.reduce((a, r) => a + r.v, 0), from: b } : null };
  }
  const port = s => { const [t, st] = String(s).replace('SNADUSKY', 'SANDUSKY').split(', ');   // the source has this slip
    return t.toLowerCase().replace(/(^|[^a-z'])([a-z])/g, (m, a, b) => a + b.toUpperCase()) + (st ? ', ' + st : ''); };
  if (typeof module === 'object' && module.exports) { module.exports = { line, rebase, trade, words, one, cash, port, VOLTS, EU }; return; }

  /* ---------- the page ---------- */
  const N = g.NordlParts, F = g.NordlMapFrame, $ = i => document.getElementById(i), esc = N.esc, BLUE = '#2b78d0', RUST = '#d9772b';
  const link = (url, text) => url.startsWith('https://') ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text), put = (i, html) => { const e = $(i); if (e.innerHTML !== html) e.innerHTML = html; };
  const date = (d, o = { day: 'numeric', month: 'long', year: 'numeric' }) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' }), num = (v, d = 0) => v.toLocaleString('en-GB', { maximumFractionDigits: d, minimumFractionDigits: d });
  const none = what => `<p class="np-none tf-miss">${esc(what)} could not be loaded. Nothing is shown instead of a guess. Reload to try again.</p>`, name = k => F.nameOf(k), get = f => fetch('data/' + f).then(r => { if (!r.ok) throw Error(f + ' ' + r.status); return r.json(); });
  const S = { file: undefined, view: 'us', eu: 'year', k: '', price: null }, now = () => S.file && trade(S.file, S.view === 'us' ? 'us' : S.eu);

  // 1. the map and the trade
  const RAMP = ['#1a3550', '#1d4a78', '#24629f', '#2f7cc4', '#63aef0'], STEPS = { us: [0, 5, 20, 40, 60], year: [0, 10, 50, 100, 300], month: [0, 1, 5, 10, 40] }, GOLD = '#ffd36b';
  const scale = () => { const T = now(), to = S.view === 'us' ? 'us' : S.eu, b = STEPS[to], cur = to === 'us' ? '$' : '€'; return { b: b.map(v => v * 1e6), c: RAMP, a: 'Little', z: `${cur}${b[4]} million or more`, s: v => T ? cash(v, T.cur) : '' }; };
  function dots() {
    const T = now(); if (!T) return []; const big = T.into[0] ? T.into[0].v : 1;
    return T.into.map(r => { const p = T.to === 'us' ? S.file.ports[r.k] : S.file.countries[r.k]; if (!p || !p.at) return null; return { at: p.at, kind: 'dot', size: 3 + 8 * Math.sqrt(r.v / big), colour: GOLD, html: `<b>${esc(T.to === 'us' ? port(p.name) : name(r.k))}</b>${T.to === 'us' ? 'Took in' : 'Bought'} ${cash(r.v, T.cur)}, ${part(r.share)} of the total` }; }).filter(Boolean);
  }
  function say() {
    const T = now(), title = 'Where large transformers come from'; if (!T) return { title, lead: S.file === null ? 'The trade figures could not be loaded.' : 'Loading the trade figures.' };
    const w = words(T, name), a = T.from[0], b = T.into[0], big = v => [`${T.cur}${v / 1e6 >= 100 ? num(v / 1e6) : num(v / 1e6, 1)}`, 'million'];
    return { title, lead: w.lead, fresh: T.to === 'month' ? 'One month only, and the next can look different.' : T.to === 'us' ? 'One month only, and the next can look different. Turn the globe to see Asia and Europe.' : 'The whole year. The EU view can also show the newest month.',
      figs: !a ? [] : [[...big(T.total), `imported in ${when(T.period)}`], [String(T.from.length), '', 'countries they came from'], [part(a.share).replace(' %', ''), '%', `from ${the(a.k, name)}`], [part(b.share).replace(' %', ''), '%', T.to === 'us' ? `came in through ${port((S.file.ports[b.k] || { name: 'one port' }).name)}` : `was bought by ${the(b.k, name)}`]] };
  }
  function card(k) {
    if (!S.file) return { now: false }; const o = one(S.file, k), f = S.file, figs = [], add = (v, cur, t) => { if (v != null) { const m = v / 1e6; figs.push([m < .1 ? `under ${cur}0.1` : cur + num(m, m < 100 ? 1 : 0), 'm', t]); } };
    add(o.us, '$', `sold to the US, ${when(f.us.period)}`); add(o.year, '€', `sold to EU countries, ${f.eu.year}`); if (o.buys) add(o.buys.total, o.buys.cur, `bought from abroad, ${when(o.buys.period)}`);
    return { now: false, figs, html: figs.length ? '' : '<p>No sales to the US or EU countries were reported for these periods.</p>', notes: [o.buys ? `It buys most from ${join(o.buys.from.slice(0, 3).map(r => the(r.k, name)))}.` : '', o.customers.length ? `In the EU, ${join(o.customers.slice(0, 3).map(r => the(r.k, name)))} bought most from it in ${f.eu.year}.` : ''], more: [['What this counts', '<p>Oil-filled transformers over 10,000 kVA. Import values, large units only.</p>']] };
  }
  const base = { layers: ['into'], area: 'world', scale, value: k => { const T = now(), r = T && T.from.find(q => q.k === k); return r ? r.v : null; }, say };
  // The largest seller and the US are on two sides of the globe: open on the seller, then turn once, slowly, to the US. Any touch of the map stops it.
  const HOME = [-88, 26, 1], asked = new URLSearchParams(location.search), calm = matchMedia('(prefers-reduced-motion: reduce)').matches || asked.get('to') === 'eu' || asked.has('country');
  const US = { ...base, name: 'To the United States', at: calm ? HOME : [128, 30, 1], note: 'Colour: how much the US bought from the country. A grey country has no reported sale in the period.' };
  let turning = 0; const stop = () => { US.at = HOME; if (turning) { cancelAnimationFrame(turning); turning = 0; $('top').dataset.turn = 'stopped'; } };
  function turn() {
    if (calm || S.view !== 'us' || S.k || US.at === HOME) return; const T = now(), a = T && T.from[0] && S.file.countries[T.from[0].k]; if (!a || !a.at) { US.at = HOME; frame.map.home(HOME); return; }
    US.at = HOME; const from = [a.at[0], Math.max(-30, Math.min(30, a.at[1]))], d = ((HOME[0] - from[0]) % 360 + 540) % 360 - 180, WAIT = 1600, LONG = 7000; let t0 = 0; frame.map.look([...from, 1]); $('top').dataset.turn = 'turning';
    const step = t => { t0 = t0 || t; const u = Math.min(1, Math.max(0, (t - t0 - WAIT) / LONG)), e = u * u * (3 - 2 * u); if (u) frame.map.look([from[0] + d * e, from[1] + (HOME[1] - from[1]) * e, 1]); if (u < 1) { turning = requestAnimationFrame(step); return; } turning = 0; frame.map.home(HOME); $('top').dataset.turn = 'done'; };
    turning = requestAnimationFrame(step); ['pointerdown', 'wheel', 'touchstart', 'keydown'].forEach(n => $('top').addEventListener(n, stop, { once: true, passive: true }));
  }
  const frame = F.create($('top'), { label: 'Where large transformers come from', detail: false, start: 'us', name, country: card,
    codes: () => S.file ? [...new Set(['us', 'year', 'month'].flatMap(t => { const T = trade(S.file, t); return [...T.from.map(r => r.k), ...(t === 'us' ? ['US'] : T.into.map(r => r.k))]; }))] : [],
    views: { us: US,
      eu: { ...base, name: 'To EU countries', at: [14, 42, 1.1], note: () => `Colour: how much EU countries bought from the country in ${S.eu === 'year' ? 'the year' : 'the month'}. A grey country has no reported sale in the period.`, choices: { label: 'Period', now: () => S.eu, items: [['year', 'Whole year'], ['month', 'Newest month']], pick: k => { S.eu = k; all(); } } } },
    extra: { into: { name: 'Where they arrive', marks: dots, key: [[GOLD, 'Where they arrive: US ports, or the EU countries that bought them. Larger dot, more value']] } },
    lost: () => S.file === null ? '<p>The trade figures could not be loaded.</p>' : '',
    on: { view: v => { stop(); S.view = v; sync(); }, country: k => { stop(); S.k = k; sync(); } } });

  function sync() {   // the address, and the content under the map
    const u = new URL(location.href); u.searchParams.set('to', S.view); if (S.k) u.searchParams.set('country', S.k); else u.searchParams.delete('country'); history.replaceState(null, '', u); from();
  }
  function from() {
    const T = now(); N.choose($('tfTo'), 'Who buys', [['us', 'To the United States'], ['eu', 'To EU countries']], S.view, v => { stop(); S.view = v; frame.view(v); if (S.k) frame.country(S.k); sync(); });
    $('tfPeriod').hidden = S.view === 'us'; N.choose($('tfPeriod'), 'Period', [['year', 'Whole year'], ['month', 'Newest month']], S.eu, v => { S.eu = v; all(); });
    if (!T) { put('tfFromSay', S.file === null ? '' : 'Loading the trade figures.'); put('tfFrom', S.file === null ? none('The trade figures') : ''); put('tfInto', ''); put('tfAll', ''); $('tfOne').hidden = true; return; }
    const w = words(T, name), us = T.to === 'us', row = (n, r, c) => [n, r.v, `${cash(r.v, T.cur)}, ${part(r.share)}`, c], rest = T.into.slice(8).reduce((a, r) => a + r.v, 0), at = r => port((S.file.ports[r.k] || { name: 'Port ' + r.k }).name), src = us ? S.file.us : S.file.eu;
    $('tfFromTitle').textContent = us ? 'Who sells to the US' : 'Who sells to EU countries'; put('tfFromSay', esc(w.most));
    put('tfFrom', `<h3>They came from</h3>${T.from.length ? N.rank(T.from.slice(0, 8).map(r => row(name(r.k), r, BLUE))) : ''}`); put('tfInto', `<h3>${us ? 'They came in through' : 'They were bought by'}</h3>${N.rank(T.into.slice(0, 8).map(r => row(us ? at(r) : name(r.k), r, RUST)))}<p class="nl-src">${rest ? `The other ${T.into.length - 8} ${us ? 'ports' : 'countries'} together: ${cash(rest, T.cur)}.` : ''}</p>`);
    put('tfFromSource', `Oil-filled transformers over 10,000 kVA, ${esc(when(T.period))}. Value, not the number of units and not orders. ${us ? 'Ports also include airports and border crossings. The country is where the unit was made.' : 'For trade inside the EU, the country is the one that sent the goods; it may not have made them.'} Source: ${us ? link('https://www.census.gov/foreign-trade/', 'US Census Bureau') : link('https://ec.europa.eu/eurostat/', 'Eurostat')}${us ? '' : `, updated ${date(src.updated.slice(0, 10))}`}.`);
    put('tfAll', N.table(`${T.from.length} countries, ${when(T.period)}, ${us ? 'US dollars' : 'euros'}`, ['Country', 'Value', 'Share', us ? 'Largest port' : 'Largest buyer'], T.from.map(r => { const b = T.pairs.filter(q => q[0] === r.k).sort((x, y) => y[2] - x[2])[0]; return [esc(name(r.k)), T.cur + whole(r.v), part(r.share), esc(us ? at({ k: b[1] }) : name(b[1]))]; })) + (T.unknown ? `<p class="nl-src">${cash(T.unknown, T.cur)} more has no country in the source.</p>` : ''));
    const O = S.k && one(S.file, S.k), box = $('tfOne'); box.hidden = !S.k; if (!S.k) return; const c = [];
    if (O.us != null) c.push(`sold large transformers to the US for ${cash(O.us, '$')} in ${when(S.file.us.period)}`); if (O.year != null) c.push(`sold to EU countries for ${cash(O.year, '€')} in ${S.file.eu.year}`); if (O.buys) c.push(`bought from abroad for ${cash(O.buys.total, O.buys.cur)} in ${when(O.buys.period)}, most from ${the(O.buys.from[0].k, name)}`);
    put('tfOne', `<b>${esc(name(S.k))}</b> ${c.length ? esc(join(c)) + '.' : 'has no reported sales to the US or EU countries for these periods.'}`);
  }
  function all() { frame.update(); from(); }

  // 2. try it
  function example() {
    const kv = VOLTS[+$('tfVolt').value], mw = +$('tfPower').value, km = +$('tfFar').value, r = line(mw, kv, km), pct = r.share * 100;
    $('tfVoltOut').textContent = `${kv} kV`; $('tfPowerOut').textContent = `${mw} MW`; $('tfFarOut').textContent = `${km} km`; $('tfLineLabel').textContent = `${kv} kV`;
    for (const [i, t] of [['tfVolt', `${kv} kilovolts`], ['tfPower', `${mw} megawatts`], ['tfFar', `${km} kilometres`]]) $(i).setAttribute('aria-valuetext', t);
    document.querySelector('#tfPicture .tf-heat').style.opacity = Math.min(0.9, pct / 30);
    put('tfAnswer', r.works ? `<b>${num(pct, pct < 10 ? 1 : 0)} %</b> of the power is lost on the way: ${num(r.mw, r.mw < 10 ? 1 : 0)} of ${mw} MW.` : '<b>This does not work.</b> The line would lose half the power or more. Raise the voltage.');
    $('tfWhy').textContent = `Current in the wires: ${num(r.amps)} amps. Twice the voltage means half the current, and a quarter of the loss.`;
  }

  // 3. prices: one axis, both start at 100
  function prices(file) {
    const R = rebase(file.series), s = [R.find(q => q.label.startsWith('Power and distribution')), R.find(q => q.label.includes('manufacturing'))], names = ['Power and distribution transformers', 'All transformer making'], colours = [BLUE, RUST];
    const months = [...new Set(s.flatMap(q => q.points.map(p => p.t)))].sort(), at = s.map(q => new Map(q.points.map(p => [p.t, p]))), last = s.map(q => q.points[q.points.length - 1]), up = last[0].v - 100, m = t => date(t + '-15', { month: 'long', year: 'numeric' });
    put('tfPriceSay', `US prices have <b>${up >= 95 && up <= 105 ? 'about doubled' : up >= 0 ? `risen ${num(up)} %` : `fallen ${num(-up)} %`}</b> from ${m(months[0])} to ${m(last[0].t)}.`); put('tfKey', names.map((n, i) => `<span><i style="--c:${colours[i]}"></i>${n}: ${num(last[i].v)}</span>`).join(''));
    const read = (t, i) => { const p = at[i].get(t); return p ? num(p.v, 1) + (p.early ? ' (early figure)' : '') : 'no figure'; };
    N.plot($('tfChart'), { n: months.length, series: s.map((q, i) => ({ v: months.map(t => (at[i].get(t) || {}).v ?? null), c: colours[i], d: i ? '9 6' : '' })), ticks: months.map((t, i) => [i, t.slice(0, 4)]).filter((q, i) => months[i].endsWith('-01')), label: `Transformer prices in the US by month, ${m(months[0])} is 100`, say: i => `<b>${m(months[i])}</b>: ${names.map((n, j) => `${n} ${read(months[i], j)}`).join('. ')}.` });
    put('tfPriceRows', N.table(`Price index, ${m(months[0])} is 100`, ['Month', ...names], months.slice().reverse().map(t => [m(t), read(t, 0), read(t, 1)])));
    put('tfPriceSource', `What US makers were paid, as an index: ${m(months[0])} is 100. Not a price in dollars and not adjusted for inflation. The newest months can change. Source: US Bureau of Labor Statistics, ${s.map(q => link(q.source, q.source.split('/').pop())).join(' and ')}.`); S.price = { months, at, names };
  }

  // 4. the facts, each with its source
  function facts(d) {
    put('tfFacts', d.facts.map(f => `<div><b>${esc(f.value)}</b><span>${esc(f.label)}, ${esc(f.period)}</span><small>${esc(f.kind)}. ${esc(f.note)} Source: ${link(f.url, f.source)}.</small></div>`).join(''));
    put('tfPlaces', d.places.map(p => `<li><h3>${esc(p.name)}</h3><p>${esc(p.what)}</p><p class="tf-volt"><span class="nl-sr">Voltage: </span>${esc(p.from)} <span aria-hidden="true">→</span><span class="nl-sr">to</span> ${esc(p.to)}</p></li>`).join(''));
    put('tfTech', [...d.technologies].sort((a, b) => b.stage - a.stage).map(t => `<article data-tech="${esc(t.id)}"><h3>${esc(t.name)}</h3><p class="tf-step"><i aria-hidden="true">${d.stages.map((s, i) => `<u${i <= t.stage ? ' class="on"' : ''}></u>`).join('')}</i>Step ${t.stage + 1} of ${d.stages.length}: ${esc(d.stages[t.stage].toLowerCase())}</p><p>${esc(t.what)}</p><p><b>Why it matters.</b> ${esc(t.why)}</p><p><b>What holds it back.</b> ${esc(t.but)}</p><p class="nl-src">${t.asOf ? date(t.asOf + '-15', { month: 'long', year: 'numeric' }) + '. ' : ''}Source: ${[t, ...(t.more || [])].map(s => link(s.url, s.source)).join(', ')}.</p></article>`).join(''));
    put('tfMakers', d.makers.map(m => `<div><dt>${esc(m.name)}</dt><dd>${esc(m.news)}<small>${link(m.url, 'Company news')}, ${date(m.date)}</small></dd></div>`).join('')); put('tfRules', d.rules.map(r => `<div><dt>${esc(r.where)}</dt><dd>${esc(r.what)}<small>Source: ${link(r.url, r.source)}</small></dd></div>`).join(''));
    put('tfNotice', `${esc(d.notice)} Read ${date(d.reviewed)}.`);
  }

  ['tfVolt', 'tfPower', 'tfFar'].forEach(i => $(i).addEventListener('input', example)); example();
  { const q = new URLSearchParams(location.search), k = (q.get('country') || '').toUpperCase(); if (q.get('to') === 'eu') { S.view = 'eu'; frame.view('eu'); } S.ask = k; } from();
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-save]'); if (!b) return;
    if (b.dataset.save === 'trade' && S.file) { const T = now(), us = T.to === 'us'; N.csv(`nordl-large-transformers-${us ? 'us' : 'eu'}-${T.period}.csv`, ['from', us ? 'us_port' : 'to', us ? 'value_usd' : 'value_eur', 'period', 'source'], T.pairs.map(r => [name(r[0]), us ? port((S.file.ports[r[1]] || { name: r[1] }).name) : name(r[1]), r[2], T.period, us ? 'US Census Bureau' : 'Eurostat'])); }
    if (b.dataset.save === 'price' && S.price) N.csv('nordl-transformer-prices.csv', ['month', ...S.price.names.map(n => n + ', first month = 100'), 'source'], S.price.months.map(t => [t, ...S.price.at.map(m => m.has(t) ? Math.round(m.get(t).v * 10) / 10 : null), 'US Bureau of Labor Statistics']));
  });
  // an address with #new and so on: the parts above grow while the files load, so go there once more, unless the visitor has moved on
  let moved = false; ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(t => addEventListener(t, () => { moved = true; }, { once: true, passive: true }));
  const files = [get('grid-equipment-trade-v1.json').then(d => { trade(d, 'us'); S.file = d; }).catch(() => { S.file = null; }).then(() => { const c = S.ask; if (S.file && c && one(S.file, c) && S.file.countries[c]) { S.k = c; frame.update(); frame.country(c); } all(); turn(); }),
    get('transformer-ppi-v1.json').then(prices).catch(() => { put('tfPriceSay', ''); put('tfChart', none('The price figures')); put('tfPriceRows', none('The price figures')); }), get('transformers-v1.json').then(facts).catch(() => { put('tfFacts', none('The facts')); put('tfTech', none('The list of new kinds')); ['tfPlaces', 'tfMakers', 'tfRules'].forEach(i => put(i, '')); })];
  Promise.all(files).then(() => { const e = location.hash.length > 1 && $(location.hash.slice(1)); if (e && !moved) e.scrollIntoView({ behavior: 'instant' }); document.body.dataset.ready = '1'; });
})(typeof window === 'undefined' ? globalThis : window);
