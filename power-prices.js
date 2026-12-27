/* Power prices (power-prices.html): the price this hour in every price area, the hours still to come, what else is happening, and the last weeks.
 * Which figure counts, and what may be called cheap or dear, is decided in prices-answer.js. Map: map-frame.js. Charts and lists: page-parts.js.
 * The functions at the top draw nothing, so node can test them. A missing price is said in words and is an empty place, never zero.
 * "Still to come" means hours that have not begun: the hour that runs now is never among the cheapest three. */
(function (g) {
  'use strict';
  const node = typeof module === 'object' && module.exports, R = node ? require('./prices-answer.js') : g.NordlPriceRules, Z = R.Z;
  const HOUR = 3600e3, num = v => typeof v === 'number' && isFinite(v), mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null), landOf = z => Z[z][1];
  // The n hours in a row, none of them begun, with the lowest (sign 1) or highest (sign -1) average: { t, end, eur } or null. The first one when two are equal
  function run(hours, now, n, sign) {
    const a = hours.filter(h => h.t >= now); let best = null;
    for (let i = 0; i + n <= a.length; i++) {
      const s = a.slice(i, i + n); if (s.some((h, j) => h.t !== s[0].t + j * HOUR)) continue;
      const eur = mean(s.map(h => h.eur)); if (!best || (best.eur - eur) * sign > 1e-9) best = { t: s[0].t, end: s[0].t + n * HOUR, eur };
    }
    return best;
  }
  // Every price area with a price in the hour that begins at t, cheapest first. H: { area: its hours }
  const areasAt = (H, t) => Object.keys(H).map(z => ({ z, h: H[z].find(x => x.t === t) })).filter(x => x.h).map(x => ({ z: x.z, eur: x.h.eur, src: x.h.src })).sort((a, b) => a.eur - b.eur || (a.z < b.z ? -1 : 1));
  // One country in that hour: the average of the areas that have a price, how many of them do, and the lowest and highest
  function countryAt(H, k, t) {
    const of = Object.keys(Z).filter(z => landOf(z) === (k === 'LU' ? 'DE' : k)), have = areasAt(Object.fromEntries(of.filter(z => H[z]).map(z => [z, H[z]])), t);
    return have.length ? { eur: mean(have.map(x => x.eur)), n: have.length, of: of.length, areas: have } : null;
  }
  // The archive: whole hours of one area, oldest first. A quarter-hour that is missing makes the hour missing
  function kept(rows, zone) {
    const by = new Map();
    rows.filter(r => r.zone === zone && r.unit === 'EUR/MWh').forEach(r => { const step = r.interval_seconds * 1000, need = HOUR / step, a = Date.parse(r.start_utc);
      const hours = {}; r.prices.forEach((v, i) => { if (!num(v)) return; const t = a + i * step, h = Math.floor(t / HOUR) * HOUR; (hours[h] = hours[h] || []).push(v); });
      Object.entries(hours).forEach(([h, v]) => { if (v.length === need) by.set(+h, { t: +h, eur: mean(v), src: r.attribution, url: r.source, licence: r.license }); }); });
    return [...by.values()].sort((a, b) => a.t - b.t);
  }
  // Day by day in the area's own time, every day between the first and the last: { day, cells: [24 prices or null], avg, lo, hi, n }. A day has an average only when all its hours are known
  function days(hours, tz) {
    const by = {}; hours.forEach(h => { (by[R.dayOf(h.t, tz)] = by[R.dayOf(h.t, tz)] || []).push(h); }); const keys = Object.keys(by).sort(); if (!keys.length) return [];
    const out = []; for (let t = Date.parse(keys[0] + 'T12:00:00Z'); t <= Date.parse(keys[keys.length - 1] + 'T12:00:00Z'); t += 24 * HOUR) {
      const day = new Date(t).toISOString().slice(0, 10), a = by[day] || [], cells = Array.from({ length: 24 }, (_, i) => mean(a.filter(h => +R.clock(h.t, tz).slice(0, 2) === i).map(h => h.eur)));
      const v = a.map(h => h.eur), whole = v.length >= lengthOf(day, tz); out.push({ day, cells, n: v.length, avg: whole ? mean(v) : null, lo: whole ? Math.min(...v) : null, hi: whole ? Math.max(...v) : null });
    } return out;
  }
  // 24 hours, or 23 or 25 on the two days when the clocks change
  function lengthOf(day, tz) { let n = 0; for (let t = Date.parse(day + 'T00:00:00Z') - 14 * HOUR; t < Date.parse(day + 'T00:00:00Z') + 38 * HOUR; t += HOUR) if (R.dayOf(t, tz) === day) n++; return n; }
  // What it costs to use so many kWh at a price in EUR/MWh
  const cost = (kwh, eur) => kwh / 1000 * eur;
  const api = { run, areasAt, countryAt, kept, days, lengthOf, cost };
  if (node) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), N = g.NordlParts, F = g.NordlMapFrame, RULE = g.NordlGeneration, esc = N.esc, EN = 'data/energy.json', EG = 'data/europe-grid-v1.json', KEY = 'energy-price-zone', CET = 'Europe/Oslo';
  const LAND = { NO: 'Norway', SE: 'Sweden', DK: 'Denmark', IT: 'Italy', DE: 'Germany', IE: 'Ireland', GB: 'Great Britain', LU: 'Luxembourg' }, land = k => LAND[k] || F.nameOf(k), of = k => Object.keys(Z).filter(z => landOf(z) === k), coded = z => /^[A-Z]{2}[0-9]$/.test(z);
  const full = z => (coded(z) ? `${Z[z][0]} (${z})` : Z[z][0]), minus = s => String(s).replace(/^-/, '−').replace(/^−(0(?:[.]0+)?)$/, '$1'), n1 = v => minus(v.toFixed(Math.abs(v) < 100 ? 1 : 0)), n2 = v => minus(v.toFixed(2)), eur = v => minus((v < 0 ? '-€' : '€') + Math.abs(v).toFixed(Math.abs(v) < 100 ? 1 : 0)), hoursAgo = ms => (ms < 48 * HOUR ? Math.floor(ms / HOUR) + ' hours ago' : Math.floor(ms / 24 / HOUR) + ' days ago'), money = v => minus((v < 0 ? '-€' : '€') + Math.abs(v).toFixed(2));
  const C = { base: '#2f7cc4', low: '#0f8a5f', past: '#8fa6ba', before: '#a8641a' }, HB = [-1e9, 0, 50, 100, 200, 300], HC = ['#2f6fc4', '#f3dcc3', '#efbf92', '#e0935a', '#b85f2c', '#74300f'], HT = ['Below 0', '0 to 50', '50 to 100', '100 to 200', '200 to 300', '300 or more'], shade = v => HC[HB.filter(b => v >= b).length - 1];
  const S = { en: undefined, eg: undefined, H: {}, zone: 'NO1', guess: '', day: 'today', hours: [], links: [], arch: undefined, rows: [], model: undefined };
  const put = (id, raw) => { const e = $(id), html = String(raw); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } }, clock = R.clock, tzOf = z => Z[z][2];
  const span = (a, b, tz) => clock(a, tz) + '–' + clock(b, tz), to = (a, b, tz) => clock(a, tz) + ' to ' + clock(b, tz), date = (t, tz, o) => new Date(t).toLocaleDateString('en-GB', { timeZone: tz, day: 'numeric', month: 'long', ...o }), dayName = (day, o) => date(Date.parse(day + 'T12:00:00Z'), 'UTC', o);
  const word = (t, tz, now) => { const d = R.dayOf(t, tz), a = R.dayOf(now, tz); return d === a ? 'today' : d === R.dayOf(Date.parse(a + 'T12:00:00Z') + 24 * HOUR, 'UTC') ? 'tomorrow' : 'on ' + dayName(d); };
  const start = () => Math.floor(Date.now() / HOUR) * HOUR, link = (url, text) => (/^https:[/][/]/.test(url || '') ? `<a href="${esc(url)}" rel="noopener noreferrer">${esc(text)}</a>` : esc(text));

  /* ---------- the map ---------- */
  const T = F.clock(1, i => (i == null ? 'This hour' : `${date(S.hours[i], CET, { month: 'short' })}, ${span(S.hours[i], S.hours[i] + HOUR, CET)} CET`), null), shown = () => { const i = T.now(); return i == null ? start() : S.hours[i]; };
  const today = z => { const V = S.H[z] ? R.dayOf(Date.now(), tzOf(z)) : '', a = (S.H[z] || []).filter(h => R.dayOf(h.t, tzOf(z)) === V); return a.length >= 20 ? { lo: Math.min(...a.map(h => h.eur)), hi: Math.max(...a.map(h => h.eur)), avg: mean(a.map(h => h.eur)) } : null; };
  const swing = k => { const a = of(k === 'LU' ? 'DE' : k).map(today).filter(Boolean); return a.length ? Math.max(...a.map(x => x.hi - x.lo)) : null; };
  const lost = 'The prices could not be loaded.', wait = 'Loading today’s prices.';
  function sayNow() {
    const a = areasAt(S.H, start()); if (!a.length) return { title: 'What power costs across Europe', lead: S.en === undefined ? wait : S.en ? 'We have no prices for this hour.' : lost };
    const same = x => a.filter(q => n1(q.eur) === n1(x.eur)), lo = same(a[0]), hi = same(a[a.length - 1]), neg = a.filter(x => x.eur < -.05), one = (L, w) => (L.length === 1 ? full(L[0].z) : `${L.length} price areas`);
    return { title: neg.length ? `Power costs less than nothing in ${neg.length === 1 ? full(neg[0].z) : neg.length + ' price areas'} this hour` : `${one(lo)} ${lo.length === 1 ? 'has' : 'share'} the lowest power price this hour`,
      lead: lo.length === a.length ? `All ${a.length} price areas have the same price.` : `It goes from ${n1(a[0].eur)} EUR/MWh in ${one(lo)} to ${n1(a[a.length - 1].eur)} in ${one(hi)}. Choose a country to see its hours.`, fresh: `${span(start(), start() + HOUR, CET)} Central European Time. Set the day before.`,
      figs: [[eur(a[0].eur), '', 'per MWh, lowest'], [eur(a[a.length - 1].eur), '', 'per MWh, highest'], [eur(mean(a.map(x => x.eur))), '', `per MWh, average of ${a.length} price areas`], [neg.length, '', 'areas below zero']] };
  }
  function saySwing() {
    const a = Object.keys(S.H).map(z => ({ z, d: today(z) })).filter(x => x.d).sort((x, y) => y.d.hi - y.d.lo - x.d.hi + x.d.lo); if (!a.length) return { title: 'How much the price moves today', lead: S.en === undefined ? wait : S.en ? 'We have too few of today’s prices.' : lost };
    const x = a[0], y = a[a.length - 1];
    return { title: `The price moves most in ${full(x.z)} today`, lead: `From ${n1(x.d.lo)} to ${n1(x.d.hi)} EUR/MWh between the cheapest and the dearest hour. It moves least in ${full(y.z)}: ${n1(y.d.hi - y.d.lo)} EUR/MWh.`, fresh: 'All of today’s hours, also those that have passed.', figs: [[eur(x.d.hi - x.d.lo), '', 'per MWh, largest difference today'], [eur(y.d.hi - y.d.lo), '', 'per MWh, smallest'], [a.length, '', 'price areas with prices for today']] };
  }
  function card(k) {
    if (k === 'GB') { const b = britain(), L = T.now() == null ? S.links : [], way = (q, o) => L.filter(f => f[q] === k).map(f => [land(f[o]), f.mw]).sort((x, y) => y[1] - x[1]); return { now: T.now() == null, figs: b ? [b.fig] : [], notes: b ? b.notes : ['We have no day-ahead price for Great Britain.'], in: way('to', 'from'), out: way('from', 'to'), noFlows: '' }; }
    const t = shown(), c = countryAt(S.H, k, t), s = swing(k), at = f => (f.to === k ? [land(f.from), f.mw] : [land(f.to), f.mw]), L = T.now() == null ? S.links.filter(f => f.from === k || f.to === k) : [];
    return { now: T.now() == null, figs: c ? [[eur(c.eur), '', c.of > 1 ? `per MWh, average of ${c.n === c.of ? 'its' : c.n + ' of its ' + c.of} price areas` : 'per MWh'], ...(s == null ? [] : [[eur(s), '', 'per MWh, between today’s cheapest and dearest hour']])] : [], notes: c ? [`${eur(c.eur)} per MWh is ${F.cents(c.eur)} cents per kWh, without tax and grid fees.`] : [S.en === undefined ? wait : F.noPrice(k) || 'We have no price for this hour.'],
      more: c && c.of > 1 ? [['Each price area', N.table('EUR/MWh', ['Area', 'Price'], c.areas.map(x => [esc(full(x.z)), n1(x.eur)]))]] : [], in: L.filter(f => f.to === k).map(at).sort((x, y) => y[1] - x[1]), out: L.filter(f => f.from === k).map(at).sort((x, y) => y[1] - x[1]), noFlows: T.now() == null ? 'We have no figures for power across the borders now.' : 'Power across the borders is only shown for now.' };
  }
  const britain = () => (T.now() == null && S.en && g.NordlBritain ? g.NordlBritain.mark(S.en, Date.now()) : null);   // an index, for now only, never in the lists or averages
  const frame = F.create($('top'), {
    label: 'Power prices in Europe', load: (p, late) => NordlData.load(p, late), time: T, flows: () => (T.now() == null ? S.links : []),
    views: {
      now: { name: 'Price this hour', layers: ['flows'], say: sayNow, scale: 'price', value: k => { const b = k === 'GB' && britain(), c = countryAt(S.H, k, shown()); return b ? b.eur : c ? c.eur : null; }, written: k => { const b = k === 'GB' && britain(); return b ? b.map : ''; }, means: () => F.priceMeans(T.now() == null ? 'this hour' : 'in the hour shown'), parts: k => { const c = countryAt(S.H, k, shown()); return ((c && c.areas) || []).filter(x => F.AREAS[x.z]).map(x => [...F.AREAS[x.z], x.eur]); }, note: () => 'Colour: the average of the country’s price areas. Grey: no price.' + (britain() ? ' Great Britain: an index of short-term trades, not a day-ahead price.' : '') },
      swing: { name: 'How much it moves today', layers: [], say: saySwing, value: swing, means: 'The dearest hour today minus the cheapest, euro per MWh.', note: 'Colour: the dearest hour minus the cheapest, in the price area where it moves most.', scale: { b: [-1e9, 25, 50, 100, 200], c: ['#33506b', '#4f6a63', '#8a7a45', '#b4682f', '#b8382c'], a: 'Under €25', z: '€200 or more per MWh', u: 'euro per MWh between the cheapest and the dearest hour', s: v => '€' + Math.round(v) } }
    },
    codes: () => [...new Set(Object.values(Z).map(z => z[1])), 'LU'], country: card, on: { country: k => { if (k) fromMap(k); } },
    lost: () => (S.en === null || S.eg === null ? `<p>${S.en === null ? lost : 'The figures for power across the borders could not be loaded.'} <button type="button" class="np-btn" data-again>Try again</button></p>` : '')
  });

  /* ---------- the chosen area ---------- */
  function answer(V, now) {
    const z = S.zone, tz = V.tz, h = V.hour; $('ppTitle').textContent = `${full(z)}: the price now`; put('ppGuess', S.guess);
    if (!S.en) { put('ppSay', S.en === undefined ? wait : lost); ['ppFigs', 'ppLevel', 'ppNowSrc'].forEach(i => put(i, '')); return; }
    if (z === 'GB') { { const b = g.NordlBritain && g.NordlBritain.mark(S.en, now); put('ppSay', b ? `<b>${esc(b.notes[0])}</b> ${esc(b.notes[1])}` : '<b>We have no day-ahead price for Great Britain.</b>'); } ['ppFigs', 'ppLevel', 'ppNowSrc'].forEach(i => put(i, '')); return; }
    const last = V.hours[V.hours.length - 1], lo = run(V.hours, now, 3, 1), day = V.today.length >= 20 ? mean(V.today.map(x => x.eur)) : null;
    put('ppSay', h ? `Power costs <b>${n1(h.eur)} EUR/MWh</b> from ${to(h.t, h.t + HOUR, tz)}, local time.` : `<b>We have no price for this hour.</b> ${last ? `The newest we have is for ${date(last.t, tz)}, ${span(last.t, last.t + HOUR, tz)}.` : 'No prices for this area have reached us.'}`);
    put('ppLevel', h ? R.levelText(V.level) + (V.quarter ? `<p class="nl-src">This quarter-hour, ${span(V.quarter.t, V.quarter.t + V.quarter.len, tz)}: ${n1(V.quarter.eur)} EUR/MWh. The hour is the average of its ${h.q.length} quarter-hours.</p>` : '') : '');
    put('ppFigs', [[h ? n1(h.eur) : '–', 'EUR/MWh this hour', h ? 'The wholesale price.' : 'Not known.'], [h ? n2(h.eur / 10) : '–', 'euro cents per kWh', h && h.local != null ? `${n2(h.local)} ${esc(h.cur)} per kWh.` : 'The same price, per kWh.'], [day == null ? '–' : n1(day), 'EUR/MWh, today’s average', day == null ? 'Too few of today’s hours are known.' : `From ${n1(Math.min(...V.today.map(x => x.eur)))} to ${n1(Math.max(...V.today.map(x => x.eur)))}.`],
      [lo ? span(lo.t, lo.end, tz) : '–', 'cheapest three hours still to come', lo ? `${word(lo.t, tz, now).replace(/^./, c => c.toUpperCase())}, ${n1(lo.eur)} EUR/MWh on average.` : 'We have prices for fewer than three more hours.']].map(([v, t, n]) => `<div><b>${esc(v)}</b><span>${esc(t)}</span><small>${n}</small></div>`).join(''));
    const src = h || last, file = now - Date.parse(S.en.generated);
    put('ppNowSrc', `The market price, without tax, grid fee and your supplier’s markup. Not what your bill says.${src ? ` Source: ${link(src.url, src.src)}.` : ''}${file > 2 * HOUR ? ` <b>The page’s data file is from ${R.ago(file)}.</b>` : ''}`);
  }
  function chart(V, now) {
    const tz = V.tz, has = { today: V.today, tomorrow: V.tomorrow }, pick = $('ppDay'); if (!has[S.day].length) S.day = 'today'; const list = has[S.day], prev = S.day === 'today' ? V.yesterday : V.today;
    $('ppHoursTitle').textContent = `${full(S.zone)}, hour by hour`; const empty = !S.en || !list.length; ['ppKey', 'ppEnds'].forEach(i => { $(i).hidden = empty; });
    if (empty) { pick.replaceChildren(); put('ppHoursSay', S.en === undefined ? wait : S.en === null ? lost : `We have no hourly prices for ${esc(full(S.zone))} today.`); $('ppChart').replaceChildren(); put('ppHoursSrc', ''); put('paTable', '<p class="np-none">No hourly prices for this area today.</p>'); return; }
    N.choose(pick, 'Choose a day', [['today', 'Today'], ...(V.tomorrow.length ? [['tomorrow', 'Tomorrow']] : [])], S.day, d => { S.day = d; draw(); });
    const lo = run(V.hours, now, 3, 1), hi = run(V.hours, now, 3, -1), mark = lo && list.some(h => h.t >= lo.t && h.t < lo.end), at = r => `${word(r.t, tz, now)} ${span(r.t, r.end, tz)}`, cet = +clock(now, CET).slice(0, 2);
    put('ppHoursSay', (lo ? `Cheapest three hours still to come: <b>${at(lo)}</b>, ${n1(lo.eur)} EUR/MWh on average.${hi && hi.t !== lo.t ? ` Dearest: ${at(hi)}, ${n1(hi.eur)} EUR/MWh.` : ''}` : 'We have prices for fewer than three more hours, so we name no cheapest three.') + (V.tomorrow.length ? (V.tomorrow.length >= 20 ? ` Tomorrow’s average: <b>${n1(mean(V.tomorrow.map(x => x.eur)))} EUR/MWh</b>.` : '') : ` ${cet < 14 ? 'Tomorrow’s prices usually come around 13:00 Central European Time.' : 'Tomorrow’s prices have not reached us yet.'}`));
    // every hour of the day has its place, also one without a price
    const a = list[0].t, z = list[list.length - 1].t, n = Math.round((z - a) / HOUR) + 1, slot = Array.from({ length: n }, (_, i) => list.find(h => h.t === a + i * HOUR) || null), low = h => lo && h.t >= lo.t && h.t < lo.end, old = Object.fromEntries(prev.map(h => [clock(h.t, tz), h.eur]));
    const only = f => slot.map(h => (h && f(h) ? h.eur : null)), was = slot.map((h, i) => { const v = old[clock(a + i * HOUR, tz)]; return v === undefined ? null : v; }), before = was.some(num), gone = slot.some(h => h && h.t + HOUR <= now);
    put('ppKey', `<span><i style="--c:${C.base}"></i>Now and still to come</span>${gone ? `<span><i style="--c:${C.past}"></i>Has passed</span>` : ''}${mark ? `<span><i style="--c:${C.low}"></i>Cheapest three still to come</span>` : ''}${before ? `<span><i class="pp-dash" style="--c:${C.before}"></i>The day before</span>` : ''}`);
    N.plot($('ppChart'), { n, start: Math.max(0, slot.findIndex(h => h && h.t <= now && now < h.t + HOUR)), series: [{ v: only(h => h.t + HOUR <= now), c: C.past, bars: true }, { v: only(h => h.t + HOUR > now && !low(h)), c: C.base, bars: true }, { v: only(low), c: C.low, bars: true }, ...(before ? [{ v: was, c: C.before, d: '7 5', w: 2.4 }] : [])],
      ticks: slot.map((_, i) => [i, clock(a + i * HOUR, tz).slice(0, 2)]).filter((q, i) => i % 3 === 0), label: `Price by hour, ${full(S.zone)}, ${date(a, tz)}`,
      say: i => `<b>${date(a, tz)}, ${span(a + i * HOUR, a + (i + 1) * HOUR, tz)}</b>: ${slot[i] ? `${n1(slot[i].eur)} EUR/MWh, ${n2(slot[i].eur / 10)} euro cents per kWh` : 'no price'}.${was[i] == null ? '' : ` The day before: ${n1(was[i])}.`}` });
    const rank = (t, L) => `<div>${N.table(t, ['Hour', 'EUR/MWh'], L.map(h => [h.t <= now ? `Now, to ${clock(h.t + HOUR, tz)}` : span(h.t, h.t + HOUR, tz), n1(h.eur)]))}</div>`, E = S.day === 'today' ? V.ends : V.ends2, w = S.day === 'today' ? 'left today' : 'tomorrow';
    put('ppEnds', E.cheap.length ? rank(`Cheapest single hours ${w}`, E.cheap) + rank(`Dearest single hours ${w}`, E.dear) : '<p>This is the last hour of today that we have a price for.</p>');
    const src = [...new Map(list.map(h => [h.src, h.url]))]; put('ppHoursSrc', `EUR/MWh, average for each hour, local time. An empty place means no price. Source: ${src.map(([s, u]) => link(u, s)).join('; ')}.`); table(V);
  }
  function table(V) {
    if (!$('paTableFold').open) return; const rows = [...V.today, ...V.tomorrow], cur = (rows.find(h => h.local != null) || {}).cur, q = rows.some(h => h.q);
    put('paTable', rows.length ? N.table(`${full(S.zone)}, local time. ${[...new Set(rows.map(h => h.src))].join('; ')}`, ['Hour', 'EUR/MWh', 'Cents/kWh', ...(cur ? [cur + '/kWh'] : []), ...(q ? ['Quarter-hours, EUR/MWh'] : [])], rows.map(h => [`${date(h.t, V.tz, { month: 'short' })}, ${span(h.t, h.t + HOUR, V.tz)}`, n2(h.eur), minus((h.eur / 10).toFixed(3)), ...(cur ? [h.local != null ? minus(h.local.toFixed(3)) : 'not given'] : []), ...(q ? [h.q ? h.q.map(n2).join(' · ') : 'not given'] : [])])) : '<p class="np-none">No hourly prices for this area today.</p>');
  }
  function why(V, now) {
    const L = [], h = V.hour, k = landOf(S.zone), gw = v => (v / 1000).toFixed(1) + ' GW', near = $('ppNear'), A = h ? R.neighbours(S.en, S.zone, h) : { same: [], cheaper: [], dearer: [] }, all = [...A.cheaper, ...A.same, ...A.dearer];
    if (V.today.length >= 20 && V.yesterday.length >= 20) { const a = mean(V.today.map(x => x.eur)), b = mean(V.yesterday.map(x => x.eur)), by = Math.abs(a - b); L.push(['Today and yesterday', `Today’s average is ${n1(a)} EUR/MWh, ${by < 1 ? 'about the same as' : `${n1(by)} ${a < b ? 'lower' : 'higher'} than`} yesterday’s ${n1(b)}.`]); }
    if (V.today.length >= 20) { const n = V.today.filter(x => x.eur < 0).length; L.push(['Hours below zero today', n ? `${n} of ${V.today.length}. Below zero means that sellers pay to deliver power.` : `None of today’s ${V.today.length} hours.`]); }
    const G = S.eg && g.OvInsights ? R.generation(OvInsights.hourRows(S.eg)[k], now) : null;
    if (G) { const one = (f, t) => (G.avg[f] == null || G.last[f] == null || (f !== 'load' && Math.max(G.avg[f], G.last[f]) < 50) ? null : `${t} ${gw(G.last[f])} (average ${gw(G.avg[f])})`), x = [one('wind', 'wind'), one('solar', 'sun'), one('load', 'use')].filter(Boolean), age = now - G.last.t - HOUR;
      if (x.length) L.push([`${land(k)}, ${span(G.last.t, G.last.t + HOUR, V.tz)}`, `${x.join(', ').replace(/^./, m => m.toUpperCase())}.<small>${age > 2 * HOUR ? `This is from ${hoursAgo(age)}, not the hour of the price. ` : ''}Averages over ${G.n} hours, for the whole country. Source: ${esc(G.last.src)}.</small>`]); }
    else if (S.eg === null) L.push(['Power being made', 'These figures could not be loaded.']); else if (S.eg && S.zone !== 'GB') L.push([`Power being made in ${land(k)}`, 'We have no complete figures from the last day.']);
    const Q = S.en && S.en.reservoirs, r = Q && Q.zones && Q.zones[S.zone]; if (r && num(r.fill)) L.push([`Reservoirs in ${S.zone}`, `${Math.round(r.fill * 100)} % full${num(r.normal) ? `. The median for this week of the year is ${Math.round(r.normal * 100)} %` : ''}.<small>Week ${esc(Q.week)}, ${esc(Q.year)}. Source: NVE.${Q.stale ? ' An older figure: the newest could not be fetched.' : ''}</small>`]);
    $('ppWhy').hidden = !S.en || (!L.length && !all.length); put('ppFacts', L.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${b}</dd></div>`).join('')); near.hidden = !all.length;
    if (all.length) put('ppNear', `<h3 class="np-sub">Areas next to it, this hour</h3>${N.table('EUR/MWh, cheapest first', ['Price area', 'Price', 'Difference'], [{ zone: S.zone, eur: h.eur, own: true }, ...all].sort((a, b) => a.eur - b.eur).map(x => [x.own ? `${esc(full(x.zone))} (chosen)` : `<button type="button" class="pp-link" data-zone="${esc(x.zone)}">${esc(full(x.zone))}</button>`, n1(x.eur), x.own ? '' : Math.abs(x.eur - h.eur) < .5 ? 'same price' : `${n1(Math.abs(x.eur - h.eur))} ${x.eur < h.eur ? 'cheaper' : 'dearer'}`]))}<p class="nl-src">Areas joined by a line usually share one price while the line has room, and part when it is full.</p>`);
  }
  function tool(V, now) {
    const lo = run(V.hours, now, 3, 1), hi = run(V.hours, now, 3, -1), box = $('ppKwh'), kwh = +box.value; if (!S.en || !lo || !hi || hi.eur - lo.eur < .005) { put('ppSave', S.en ? 'There is nothing to compare: we have too few hours still to come, or they all cost the same.' : ''); return; }
    if (box.value === '' || !(kwh >= 0) || kwh > 1e6) { put('ppSave', 'Type a number from 0 to 1,000,000.'); return; } const at = r => `${word(r.t, V.tz, now)} ${span(r.t, r.end, V.tz)}`, a = cost(kwh, lo.eur), b = cost(kwh, hi.eur);
    put('ppSave', `<b>${money(b - a)}</b> less in the cheapest three hours than in the dearest. ${kwh.toLocaleString('en-GB')} kWh costs ${money(a)} ${at(lo)}, and ${money(b)} ${at(hi)}.`);
  }

  /* ---------- the last weeks ---------- */
  async function archive() {
    if (S.arch !== undefined) return; S.arch = null; put('ppWeeksSay', 'Loading the hours we have kept.');
    try { const ix = await NordlData.json('data/archive/index-v1.json'), parts = ix.partitions.filter(p => p.kind === 'day-ahead').sort((a, b) => (a.month < b.month ? -1 : 1)).slice(-2), docs = await Promise.all(parts.map(p => NordlData.json('data/' + p.path))); S.rows = docs.flatMap(d => d.rows); S.arch = true; } catch { S.arch = false; }
    weeks();
  }
  function weeks() {
    $('ppWeeksTitle').textContent = `${full(S.zone)}, the last weeks`; const off = () => { ['ppWeeksKey', 'paWeeks', 'ppCsv'].forEach(i => { $(i).hidden = true; }); $('ppGrid').replaceChildren(); put('ppGridRead', ''); put('ppWeeksSrc', ''); }; if (S.arch == null) return off();
    if (!S.arch) { off(); put('ppWeeksSay', 'The hours we have kept could not be loaded. <button type="button" class="np-btn" data-archive>Try again</button>'); return; }
    const H = kept(S.rows, S.zone), all = days(H, tzOf(S.zone)), D = all.slice(-42), known = [...new Set(S.rows.map(r => r.zone))].filter(z => Z[z]).sort(); if (!D.length) { off(); put('ppWeeksSay', `We have not kept the hours for ${esc(full(S.zone))}. We keep them for: ${known.map(z => esc(coded(z) ? z : Z[z][0])).join(', ')}.`); return; }
    const w = D.filter(d => d.avg != null), lo = w.reduce((a, d) => (!a || d.avg < a.avg ? d : a), null), hi = w.reduce((a, d) => (!a || d.avg > a.avg ? d : a), null), gaps = D.filter(d => d.avg == null);
    put('ppWeeksSay', w.length < 2 ? 'We have too few whole days to compare yet.' : `The cheapest day was <b>${dayName(lo.day)}</b>, ${n1(lo.avg)} EUR/MWh on average. The dearest was <b>${dayName(hi.day)}</b>, ${n1(hi.avg)}.${w.length < 14 ? ` Our hourly archive for this area only starts on ${dayName(D[0].day)}.` : ''}`);
    ['ppWeeksKey', 'paWeeks', 'ppCsv'].forEach(i => { $(i).hidden = false; }); put('ppWeeksKey', HC.map((c, i) => `<span><i style="--c:${c}"></i>${HT[i]}</span>`).join('')); grid(D.slice().reverse());
    const src = [...new Set(H.map(h => h.src))]; put('ppWeeksSrc', `EUR/MWh. ${D.length} days, newest first, local time. An empty square means that we have no price.${gaps.length ? ` Not every hour is known on ${gaps.slice(0, 6).map(d => dayName(d.day)).join(', ')}${gaps.length > 6 ? ` and ${gaps.length - 6} more days` : ''}.` : ''} Source: ${src.map(esc).join('; ')}.`);
    put('ppWeeksTable', N.table(`${full(S.zone)}, EUR/MWh, day by day`, ['Day', 'Average', 'Lowest hour', 'Highest hour'], D.slice().reverse().map(d => [dayName(d.day), ...(d.avg == null ? [`${d.n} hours known`, '–', '–'] : [n1(d.avg), n1(d.lo), n1(d.hi)])]))); S.csv = H;
  }
  // One square per hour. Pointing, touch and the arrow keys read it; the text below says the figure
  function grid(D) {
    const box = $('ppGrid'), NS = 'http://www.w3.org/2000/svg', el = (t, a, s) => { const e = document.createElementNS(NS, t); Object.entries(a).forEach(([k, v]) => e.setAttribute(k, v)); if (s != null) e.textContent = s; return e; }; box.replaceChildren();
    const W = Math.round(box.clientWidth) || 900, L = 58, rh = 20, top = 22, bw = (W - L) / 24, H = top + D.length * rh, s = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'slider', tabindex: 0, 'aria-label': `Price by hour and day, ${full(S.zone)}. The table below has every day.`, 'aria-valuemin': 0, 'aria-valuemax': D.length * 24 - 1 });
    for (let i = 0; i < 24; i += 6) s.append(el('text', { x: L + i * bw + 1, y: 14 }, String(i).padStart(2, '0')));
    D.forEach((d, r) => { s.append(el('text', { x: 0, y: top + r * rh + 14 }, dayName(d.day, { month: 'short' }))); d.cells.forEach((v, i) => { if (v != null) s.append(el('rect', { x: (L + i * bw + .75).toFixed(2), y: top + r * rh + .75, width: Math.max(1, bw - 1.5).toFixed(2), height: rh - 1.5, rx: 2, fill: shade(v) })); }); });
    const cur = el('rect', { class: 'pp-cur', width: bw, height: rh, rx: 2 }); s.append(cur); let at = 0;
    const show = i => { at = Math.max(0, Math.min(D.length * 24 - 1, i)); const r = Math.floor(at / 24), c = at % 24, v = D[r].cells[c]; cur.setAttribute('x', L + c * bw); cur.setAttribute('y', top + r * rh); const t = `<b>${dayName(D[r].day)}, ${String(c).padStart(2, '0')}:00–${String((c + 1) % 24).padStart(2, '0')}:00</b>: ${v == null ? 'no price' : n1(v) + ' EUR/MWh'}.`; put('ppGridRead', t); s.setAttribute('aria-valuenow', at); s.setAttribute('aria-valuetext', $('ppGridRead').textContent); };
    const point = e => { const b = s.getBoundingClientRect(), c = Math.floor(((e.clientX - b.left) / b.width * W - L) / bw), r = Math.floor(((e.clientY - b.top) / b.height * H - top) / rh); if (c >= 0 && c < 24 && r >= 0 && r < D.length) show(r * 24 + c); };
    s.addEventListener('pointermove', point); s.addEventListener('pointerdown', point); s.addEventListener('keydown', e => { const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 24, ArrowUp: -24 }[e.key]; if (by) { e.preventDefault(); show(at + by); } }); box.append(s); show(at);
  }

  /* ---------- all areas, Great Britain and the model test ---------- */
  function areas() {
    const q = $('ppFind').value.trim().toLowerCase(), a = areasAt(S.H, start()), none = Object.keys(Z).filter(z => z !== 'GB' && !a.some(x => x.z === z)), hit = z => `${z} ${Z[z][0]} ${land(landOf(z))}`.toLowerCase().includes(q), rows = a.filter(x => hit(x.z)), btn = z => `<button type="button" class="pp-link" data-zone="${esc(z)}">${esc(full(z))}</button>${coded(z) || z.startsWith('IT-') ? `<small>${esc(land(landOf(z)))}</small>` : ''}`;
    put('ppAreasSay', S.en === undefined ? wait : S.en === null ? lost : a.length ? `${a.length} areas have a price for ${to(start(), start() + HOUR, CET)} Central European Time. Choose one to see its hours.` : 'No area has a price for this hour.');
    put('ppAreas', !S.en ? '' : rows.length ? N.table(`${rows.length} price areas, cheapest first`, ['Area', 'EUR/MWh now', 'Cents/kWh', 'Lowest to highest today'], rows.map(x => { const d = today(x.z); return [btn(x.z), `<i class="pp-dot" style="--c:${F.SCALES.price.c[F.SCALES.price.b.filter(b => x.eur >= b).length - 1]}"></i>${n1(x.eur)}`, n2(x.eur / 10), d ? `${n1(d.lo)} to ${n1(d.hi)}` : 'not all hours known']; })) : '<p class="np-none">No area with that name has a price now.</p>');
    put('ppNone', S.en && none.length ? `No price for this hour: ${none.map(full).map(esc).join(', ')}.` : '');
    put('gbMarketIndex', S.en === undefined ? wait : S.en && S.en.marketIndex && g.NordlBritain ? esc(g.NordlBritain.say(S.en, Date.now())) : 'We do not collect Great Britain’s price index at the moment.');
  }
  async function model() {
    if (!$('priceModelFold').open || S.model) return; S.model = true;
    try { const d = await NordlData.json('docs/v86-price-benchmark-results.json'), m = d.metrics, e = m.mae_eur_mwh, n = v => v.toFixed(2); put('priceModelRows', `<p>We tested simple ways to guess the daily price in NO2 on ${esc(m.test)} days in 2025. This is how far off each was on average. Lower is better. It is a test on past days, not a forecast.</p>${N.rank([['median_28d', 'Median of the last 28 days'], ['ridge', 'Regression'], ['lag_2d', 'The price two days before'], ['lag_7d', 'The price a week before']].map(([k, t]) => [t, e[k], n(e[k]) + ' EUR/MWh']))}<p class="nl-src">The regression did not beat the median. Its range held the true price on ${(100 * m.test_interval_coverage).toFixed(1)} % of the days; the aim was 80 %. Source: Energy-Charts.info / Bundesnetzagentur | SMARD.de, CC BY 4.0. <a href="docs/v86-price-benchmark-results.json">The whole test (JSON)</a>.</p>`); }
    catch { S.model = false; put('priceModelRows', '<p class="np-none">The test could not be loaded. Close and open this part to try again.</p>'); }
  }

  /* ---------- together ---------- */
  function draw() { const now = Date.now(), V = R.view(S.en || null, S.zone, now); answer(V, now); chart(V, now); why(V, now); tool(V, now); areas(); }
  function choose(z, quiet) {
    if (!Z[z]) return; S.zone = z; S.guess = ''; $('paZone').value = z; try { localStorage.setItem(KEY, z); } catch { /* private window */ }
    const u = new URL(location.href); u.searchParams.set('zone', z); history.replaceState(null, '', u); $('ppShared').textContent = ''; if (!quiet) frame.country(landOf(z)); draw(); if (S.arch !== undefined) weeks();
  }
  function fromMap(k) { const c = k === 'LU' ? 'DE' : k, a = of(c); if (a.length && landOf(S.zone) !== c) choose({ SE: 'SE3', NO: 'NO1' }[c] || a[0], true); }
  function data() {
    const old = S.hours.join(), en = S.en || null, now = Date.now(); if (S.made !== en) { S.made = en; S.H = en ? Object.fromEntries(Object.keys(Z).filter(z => z !== 'GB').map(z => [z, R.hoursOf(en, z)]).filter(x => x[1].length)) : {}; }
    const a = R.dayOf(now, CET); S.hours = [...new Set(Object.values(S.H).flat().map(h => h.t))].filter(t => R.dayOf(t, CET) >= a).sort((x, y) => x - y); if (T.now() != null && S.hours.join() !== old) T.set(null); T.count = Math.max(1, S.hours.length);
    S.links = S.eg ? Object.values(RULE.links(S.eg, 7 * HOUR)) : []; frame.update(); draw();
  }
  const sel = $('paZone'), group = (t, a) => `<optgroup label="${esc(t)}">${a.map(z => `<option value="${z}">${esc(coded(z) ? `${z} · ${Z[z][0]}` : Z[z][0])}</option>`).join('')}</optgroup>`, multi = ['NO', 'SE', 'DK', 'IT'];
  sel.innerHTML = multi.map(k => group(land(k), of(k))).join('') + group('Other countries', Object.keys(Z).filter(z => !multi.includes(landOf(z))).sort((a, b) => Z[a][0].localeCompare(Z[b][0])));
  { const asked = new URLSearchParams(location.search).get('zone'), saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })(), guess = R.guess(Intl.DateTimeFormat().resolvedOptions().timeZone); S.zone = Z[asked] ? asked : Z[saved] ? saved : guess || 'NO1'; sel.value = S.zone;
    if (!Z[asked] && !Z[saved]) S.guess = guess ? `We guessed ${esc(full(guess))} from your time zone${of(landOf(guess)).length > 1 ? `, which cannot tell the areas in ${esc(land(landOf(guess)))} apart` : ''}. Change it here; the page remembers your choice.` : 'We do not know your price area, so this is only an example. Choose yours here; the page remembers it.'; if (Z[asked]) frame.country(landOf(asked)); }
  sel.addEventListener('change', () => choose(sel.value)); $('ppFind').addEventListener('input', areas); $('ppKwh').addEventListener('input', () => tool(R.view(S.en || null, S.zone, Date.now()), Date.now())); $('paTableFold').addEventListener('toggle', () => table(R.view(S.en || null, S.zone, Date.now()))); $('priceModelFold').addEventListener('toggle', model);
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-zone],[data-again],[data-share],[data-archive],#ppCsv'); if (!b) return;
    if (b.dataset.zone) { choose(b.dataset.zone); $('priceNow').scrollIntoView({ behavior: 'instant' }); sel.focus({ preventScroll: true }); return; }
    if (b.dataset.again != null) return ask(true); if (b.dataset.archive != null) { S.arch = undefined; return archive(); }
    if (b.dataset.share != null) { const u = new URL(location.href); u.searchParams.set('zone', S.zone); u.hash = ''; const done = t => { $('ppShared').textContent = t; }; return navigator.clipboard ? navigator.clipboard.writeText(u.href).then(() => done('The link is copied.'), () => done(u.href)) : done(u.href); }
    if (S.csv) N.csv(`nordl-power-prices-${S.zone}.csv`, ['hour_utc', 'eur_per_mwh', 'credit', 'source', 'licence'], S.csv.map(h => [new Date(h.t).toISOString(), +h.eur.toFixed(3), h.src, h.url, h.licence]));
  });
  // the names of the parts on the old page lead to the same content here
  function unfold() { const e = location.hash.length > 1 && $(location.hash.slice(1)); if (!e) return; if (e.id === 'paWeeks' || e.id === 'ppWeeks') archive(); if (e.matches('details')) e.open = true; requestAnimationFrame(() => e.scrollIntoView({ behavior: 'instant' })); }
  function ask(again) { [['en', EN], ['eg', EG]].forEach(([q, path]) => { if (again && S[q]) return; S[q] = undefined; const got = d => { if (d || !S[q]) S[q] = d || null; data(); }; NordlData.load(path, got).then(got); }); if (again) data(); }
  new IntersectionObserver((a, o) => { if (a.some(x => x.isIntersecting)) { o.disconnect(); archive(); } }, { rootMargin: '400px' }).observe($('ppWeeks')); let wide = 0; new ResizeObserver(() => { const w = $('ppGrid').clientWidth; if (w && wide && Math.abs(w - wide) > 4 && S.arch) weeks(); wide = w; }).observe($('ppGrid'));
  addEventListener('hashchange', unfold); setInterval(() => { if (!document.hidden && !T.playing()) data(); }, 60000); document.addEventListener('visibilitychange', () => { if (!document.hidden) data(); }); data(); ask(); unfold();
})(typeof window === 'undefined' ? globalThis : window);
