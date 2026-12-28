/* Generation and flows (power-flows.html): what each country makes its power from, and where power goes between countries, hour by hour.
 * The rules are not here: generation-now.js says which figure is the newest, grid-answer.js says what may be concluded about one country, and
 * overview-insights.js puts the hours in order. Map: map-frame.js. Charts and lists: page-parts.js. The functions at the top draw nothing, so node can test them.
 * A missing border is named and gives no total; an hour without a figure is an empty place, never zero. */
(function (g) {
  'use strict';
  const node = typeof module === 'object' && module.exports, RULE = node ? require('./generation-now.js') : g.NordlGeneration, GRID = node ? require('./grid-answer.js') : g.NordlGrid;
  const HOUR = 3600e3, LIMIT = 7 * HOUR, num = v => typeof v === 'number' && isFinite(v), pair = (a, b) => [a, b].sort().join('-'), keyOf = t => new Date(t).toISOString().slice(0, 13);
  // The borders of one country by hour: { codes, missing, rows: [{ h, by: { code: MW or null }, net: MW or null }], src }. Positive = into the country
  function borderHours(eg, k) {
    const f = RULE.flows(eg)[k]; if (!f) return null; const ids = f.neighbours || [], codes = [...new Set(ids.map(n => n.code))], missing = f.missing || [];
    const rows = (f.hourly || []).map(r => { const by = {}; codes.forEach(c => { const v = ids.map((n, i) => (n.code === c ? r[i + 1] : undefined)).filter(x => x !== undefined); by[c] = v.every(num) ? v.reduce((a, b) => a + b, 0) : null; });
      const all = codes.map(c => by[c]); return { h: r[0].slice(0, 13), by, net: !missing.length && all.length && all.every(num) ? all.reduce((a, b) => a + b, 0) : null }; }).sort((a, b) => (a.h < b.h ? -1 : 1));
    return { codes, missing, rows, src: f.source || 'Energy-Charts' };
  }
  // hour -> every border once, from the first country that has it
  function byHour(eg) {
    const out = {}; Object.keys(RULE.flows(eg)).forEach(k => { const B = borderHours(eg, k); B.rows.forEach(r => { const at = out[r.h] = out[r.h] || {}; Object.entries(r.by).forEach(([o, mw]) => { const p = pair(k, o); if (mw == null || at[p]) return; at[p] = { from: mw > 0 ? o : k, to: mw > 0 ? k : o, mw: Math.abs(mw), src: B.src }; }); }); });
    return out;
  }
  // Every border once. Two countries can have sent different hours: the newest counts, so a line shows the figure that its newest country shows
  function links(eg) {
    const out = {}; Object.entries(RULE.flows(eg)).forEach(([k, f]) => { const code = Object.fromEntries((f.neighbours || []).map(n => [n.id, n.code])), at = f.latest.timeUtc; Object.entries(f.latest.byNeighbourMw || {}).forEach(([id, mw]) => { const o = code[id]; if (!o || !num(mw)) return; const p = pair(k, o); if (out[p] && Date.parse(out[p].at) >= Date.parse(at)) return; out[p] = { from: mw > 0 ? o : k, to: mw > 0 ? k : o, mw: Math.abs(mw), at, src: f.source || 'Energy-Charts' }; }); });
    return out;
  }
  // the borders now, largest first, each with the same hour the day before when that is known: { from, to, mw, at, src, was: MW in the same direction or null }
  function borders(eg, now) {
    const H = byHour(eg); return Object.entries(links(eg)).filter(([, f]) => now - Date.parse(f.at) <= LIMIT).map(([p, f]) => { const y = (H[keyOf(Date.parse(f.at) - 24 * HOUR)] || {})[p]; return { ...f, was: y ? (y.to === f.to ? y.mw : -y.mw) : null }; }).sort((a, b) => b.mw - a.mw);
  }
  // countries where every border has a figure: [{ k, mw, at }], most taken in first
  const nets = (eg, now) => Object.entries(RULE.flows(eg)).filter(([, f]) => f.latest && num(f.latest.netImportMw) && !(f.missing || []).length && now - Date.parse(f.latest.timeUtc) <= LIMIT).map(([k, f]) => ({ k, mw: f.latest.netImportMw, at: f.latest.timeUtc })).sort((a, b) => b.mw - a.mw);
  // reported points on an even row of places; what was not reported stays null
  function even(points, from, to, step) {
    const n = Math.round((to - from) / step), v = Array(Math.max(0, n)).fill(null); points.forEach(p => { const i = Math.round((p.t - from) / step); if (i >= 0 && i < n && num(p.v)) v[i] = p.v; }); return v;
  }
  // The day-ahead price of the hour that runs now, lowest and highest of a country's price zones; by the rules of the Prices page (R). null: no price for this hour
  function price(R, d, k, now) {
    if (!R || !d) return null; const all = Object.keys(R.Z).filter(z => R.Z[z][1] === k), got = all.map(z => R.view(d, z, now).hour).filter(Boolean); if (!got.length) return null;
    const v = got.map(h => h.eur); return { lo: Math.min(...v), hi: Math.max(...v), n: got.length, of: all.length, src: [...new Set(got.map(h => h.src))] };
  }
  // Great Britain's CO2 for each kWh, from its grid operator: { now: the newest finished half-hour or null when it is too old, rows, lo, hi }.
  // Only what the operator gives after the half-hour ("actual"); its forecasts are never shown
  function carbon(d, now) {
    const rows = ((d && d.units === 'gCO2/kWh' && d.rows) || []).map(r => ({ t: Date.parse(r.fromUtc), end: Date.parse(r.toUtc), g: r.actual })).filter(r => num(r.g) && r.g >= 0 && r.end <= now && now - r.t <= 24 * HOUR + LIMIT).sort((a, b) => a.t - b.t);
    if (!rows.length) return null; const last = rows[rows.length - 1], v = rows.map(r => r.g);
    return { now: now - last.end <= LIMIT ? last : null, last, rows, lo: Math.min(...v), hi: Math.max(...v) };
  }
  const api = { price, borderHours, byHour, borders, nets, even, carbon, LIMIT };
  if (node) { module.exports = api; return; }
  g.NordlFlows = api;

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), N = g.NordlParts, F = g.NordlMapFrame, esc = N.esc, gw = GRID.gw, C = GRID.C, name = k => (C[k] ? C[k][0] : F.nameOf(k)), the = k => (k === 'NL' ? 'the ' : '') + name(k), cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const FUEL = { hydro: ['Water', '#2b78d0'], wind: ['Wind', '#159a86'], solar: ['Sun', '#d99a12'], nuclear: ['Nuclear', '#b8408a'], gas: ['Gas', '#c9743a'], coal: ['Coal', '#7a5a49'], oil: ['Oil', '#a33d3d'], biomass: ['Biomass and waste', '#6f9440'], thermal: ['Heat plants, fuel not known', '#a07a5c'], other: ['Other sources', '#71859a'] };
  const IN = '#1a9a7a', OUT = '#d9822b', EG = 'data/europe-grid-v1.json', EN = 'data/energy.json', GB = 'data/gb-fuel-mix-v1.json', KEY = 'energy-grid-country';
  const S = { eg: undefined, en: undefined, gb: undefined, k: 'NO', border: '', guess: '', H: {}, hours: [], list: [], net: [] };
  const say = (t, tz, o) => new Date(t).toLocaleString('en-GB', { timeZone: tz, ...o }), clock = (t, tz) => say(t, tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), day = (t, tz) => say(t, tz, { day: 'numeric', month: 'short' });
  const ago = ms => (ms < 48 * HOUR ? Math.floor(ms / HOUR) + ' hours ago' : Math.floor(ms / 24 / HOUR) + ' days ago'), span = (t, end, tz) => clock(t, tz) + (end > t ? '–' + clock(end, tz) : '');
  const stamp = (x, tz, now) => `${day(x.t, tz)}, ${span(x.t, x.end, tz)}${now - x.end > 2 * HOUR ? ` (${ago(now - x.end)})` : ''}`, utc = h => `${day(h + ':00:00Z', 'UTC')}, ${h.slice(11)}:00 UTC`, minus = v => String(v).replace('-', '−');
  const put = (id, raw) => { const e = $(id), html = String(raw).replace(/([0-9]) (?=(?:%|[GMTk]Wh?)(?![A-Za-z0-9]))/g, '$1\u00a0'); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } }, any = () => S.eg || S.en || S.gb, waiting = () => [S.eg, S.en, S.gb].includes(undefined);
  const mix = h => { const R = g.OvInsights && S.eg ? OvInsights.hourRows(S.eg) : {}; return k => { const r = (R[k] || []).find(q => q.h === h); return r && !r.gap.length ? RULE.share(r.mix) : null; }; };

  /* the hour shown on the map: null is the newest hour of each border */
  const T = F.clock(1, i => (i == null ? 'Newest figures' : utc(S.hours[i])), null), shown = () => { const i = T.now(); return i == null ? null : S.hours[i]; };
  const flowsNow = () => { const h = shown(); return h ? Object.values(S.H[h] || {}) : S.list; };
  const netAt = k => { const h = shown(); if (!h) { const n = S.net.find(q => q.k === k); return n ? n.mw : null; } const B = S.B && S.B[k], r = B && B.rows.find(q => q.h === h); return r ? r.net : null; };
  const when = a => { if (!a.length) return ''; const t = a.map(x => Date.parse(x.at)), lo = Math.min(...t), hi = Math.max(...t); return lo === hi ? `Hour from ${utc(keyOf(hi))}.` : `Hours from ${clock(lo, 'UTC')} to ${clock(hi, 'UTC')} UTC, ${day(hi, 'UTC')}. Not every country has sent the same hour.`; };
  function flowSay() {
    const a = S.list; if (S.eg === undefined) return { title: 'Where power goes now', lead: 'Loading the newest figures.' };
    if (!a.length) return { title: 'Where power goes between countries', lead: S.eg ? `We have no border figures from the last ${LIMIT / HOUR} hours, so no lines are drawn.` : 'The border figures could not be loaded.' };
    const out = S.net.filter(q => q.mw < 0).length, most = S.net[S.net.length - 1];
    return { title: `${cap(the(a[0].from))} to ${the(a[0].to)} is the busiest border`, lead: `${gw(a[0].mw)} goes that way.${most && most.mw < 0 ? ` ${cap(the(most.k))} sends out most in all, ${gw(most.mw)}.` : ''} Choose a country to see its hours.`, fresh: when(a),
      figs: [[...F.power(a.reduce((s, f) => s + f.mw, 0)), 'between countries, each border counted once'], [a.length, '', 'borders with a figure'], [out, `of ${S.net.length}`, 'countries send out more than they take in'], [S.eg && missing().length, '', 'borders without a figure']] };
  }
  const missing = () => [...new Set(Object.entries(RULE.flows(S.eg)).flatMap(([k, f]) => (f.missing || []).map(o => pair(k, o))))].filter(p => !S.list.some(f => pair(f.from, f.to) === p));
  function madeNow() { const R = RULE.newest(S.eg || null, S.en || null, S.gb || null, Date.now()); return Object.entries(R).filter(([, c]) => c.genMw > 0 && !c.first && Date.now() - Date.parse(c.time) <= LIMIT + HOUR).map(([k, c]) => ({ k, ...c })); }
  function makeSay() {
    const a = madeNow(); if (!a.length) return { title: 'What Europe makes its power from', lead: waiting() ? 'Loading the newest figures.' : 'We have no production figures from the last hours.' };
    const all = a.reduce((s, c) => s + c.genMw, 0), ren = a.reduce((s, c) => s + c.genMw * c.ren / 100, 0) / all * 100, of = (...f) => a.reduce((s, c) => s + f.reduce((q, x) => q + Math.max(0, c.mix[x] || 0), 0), 0), wind = of('wind', 'windOnshore', 'windOffshore'), nuc = of('nuclear');
    return { title: `${Math.round(ren)} % of the power is renewable now`, lead: `Water, wind, sun and biomass together, in the ${a.length} countries with figures from the last hours. Wind makes ${gw(wind)}, nuclear ${gw(nuc)}.`,
      figs: [[Math.round(ren), '%', 'renewable'], [...F.power(all), 'made in all'], [...F.power(wind), 'wind'], [...F.power(nuc), 'nuclear']] };
  }
  const frame = F.create($('top'), {
    label: 'Generation and flows in Europe', load: (p, late) => NordlData.load(p, late), time: T, flows: flowsNow,
    views: {
      flows: { name: 'Who sends and who takes', numbers: 'flows', means: 'Power that moves between countries, in gigawatts (GW) or megawatts (MW). 1 GW is 1,000 MW.', layers: ['flows'], say: flowSay, value: netAt, note: 'Colour: all borders of the country together. Only countries where every border has a figure.',
        scale: { b: [-1e9, -3000, -1000, 0, 1000, 3000], c: ['#c0701f', '#8c5a2a', '#5a4a40', '#2b5359', '#25756c', '#23a083'], a: '3 GW or more out', z: '3 GW or more in', u: 'power in or out, all borders together', s: v => (v > 0 ? 'in ' : v < 0 ? 'out ' : '') + gw(v) } },
      made: { name: 'What runs', layers: ['flows'], say: makeSay, scale: 'ren', note: 'Colour: the renewable share of what the country makes.',
        value: k => { const h = shown(); if (h) { const s = mix(h)(k); return s ? s.ren : null; } const c = madeNow().find(q => q.k === k); return c ? c.ren : null; }, least: k => { const c = !shown() && madeNow().find(q => q.k === k); return !!(c && c.atLeast); } }
    },
    codes: () => Object.keys(C),
    country: k => {
      const h = shown(), at = f => (f.to === k ? [name(f.from), f.mw] : [name(f.to), f.mw]), P = h ? null : pictureOf(k), m = P && P.make;
      const a = P && P.b && P.b.nb.length ? P.b.nb.map(x => (x.mw > 0 ? { from: x.k, to: k, mw: x.mw } : { from: k, to: x.k, mw: -x.mw })) : flowsNow().filter(f => f.from === k || f.to === k);   // the same figures as below the map
      return { now: !h, in: a.filter(f => f.to === k).map(at).sort((x, y) => y[1] - x[1]), out: a.filter(f => f.from === k).map(at).sort((x, y) => y[1] - x[1]), noFlows: h ? 'No figure for this hour.' : 'We have no border figures now.',
        figs: m ? [[...F.power(m.made), 'made'], ...(m.used ? [[...F.power(m.used), m.usedKind === 'estimated' ? 'used, estimated' : 'used']] : [])] : [], mix: m ? m.mix.map(x => [FUEL[x.g][0], x.mw, FUEL[x.g][1]]) : [], notes: [P && !m ? 'Production is missing: we have no figure from the last 7 hours.' : ''] };
    },
    on: { country: k => { if (k) choose(k, true); } },
    lost: () => (S.eg === null || S.en === null ? '<p>Some figures could not be loaded. <button type="button" class="np-btn" data-load-again>Try again</button></p>' : '')
  });

  /* ---------- one country ---------- */
  const pictureOf = k => GRID.picture(S.en || null, S.eg || null, S.gb || null, k, Date.now());
  function country() {
    const k = S.k, now = Date.now(), P = pictureOf(k), m = P.make, b = P.b, tz = P.tz, src = new Map();
    $('pfTitle').textContent = `${name(k)}: ${m ? 'made, used and sent' : 'power across its borders'}`;
    if (!any() && waiting()) { put('pfSay', 'Loading the newest figures.'); put('pfFigs', ''); put('pfLists', ''); put('pfNote', ''); return; }
    const made = m ? `${now - m.end <= 2 * HOUR ? 'Makes' : 'Made'} <b>${gw(m.made)}</b>, ${GRID.madeText(m)}. ` : `<b>The production figure is missing.</b> ${P.lastMake ? `The newest we have is from ${stamp(P.lastMake, tz, now)}.` : 'None has reached us.'} `;
    const top = !b ? null : b.nb.find(x => x.mw > 0), low = !b ? null : b.nb.find(x => x.mw < 0), some = P.kind === 'part' && !b.part ? top && low ? ` Of the borders we see, most comes from ${the(top.k)} (${gw(top.mw)}) and most goes to ${the(low.k)} (${gw(low.mw)}).` : top ? ` Every border we see brings power in, most from ${the(top.k)} (${gw(top.mw)}).` : low ? ` Every border we see takes power out, most to ${the(low.k)} (${gw(low.mw)}).` : '' : '';
    put('pfSay', made + GRID.netText(P) + some + (m && m.first ? ` ${RULE.FIRST}` : ''));
    const net = P.net == null ? ['–', 'In or out in all', b && b.gone && b.gone.length ? `No figure for the border with ${b.gone.map(the).join(', ')}, so there is no total.` : b && b.part ? 'The source only shows cables that bring power in.' : P.kind === 'balance' ? `About even. Estimated, give or take ${gw(P.give)}.` : 'Not known.'] : [`${P.kind === 'estimated' ? 'About ' : ''}${gw(P.net)}`, P.net > 0 ? 'Taken in, all borders together' : 'Sent out, all borders together', P.kind === 'estimated' ? `Estimated: used minus made. Give or take ${gw(P.give)}.` : `Measured. ${stamp(b, tz, now)}.`];
    const ren = m && RULE.share(Object.fromEntries(m.mix.map(x => [x.g, x.mw])));
    put('pfFigs', [[m ? gw(m.made) : '–', 'Made', m ? `Measured. ${stamp(m, tz, now)}.` : 'Production is missing.'], [m && m.used ? (m.usedKind === 'estimated' ? 'About ' : '') + gw(m.used) : '–', 'Used', !m ? 'Not known without the production figures.' : !m.used ? 'The source gives no figure we can use.' : m.usedKind === 'estimated' ? 'Estimated: made, plus taken in, minus sent out.' : 'Measured, everyone in the country together.'], net,
      [ren ? `${m.mix.some(x => x.g === 'thermal') ? 'At least ' : ''}${Math.round(ren.ren)} %` : '–', 'Renewable', ren ? 'Water, wind, sun and biomass.' : 'Not known.']].map(([v, t, n]) => `<div><b>${esc(v)}</b><span>${esc(t)}</span><small>${esc(n)}</small></div>`).join(''));
    const old = m || P.lastMake, bb = b || P.old, nb = bb ? [...bb.nb.map(x => [name(x.k), x.mw, `${x.mw > 0 ? 'in' : 'out'} ${gw(x.mw)}`, x.mw > 0 ? IN : OUT]), ...bb.unsure.map(x => [name(x.k), x.mw, `${gw(x.mw)}, way not sure`, '#71859a'])] : [];
    put('pfLists', `<div><h3>What it makes power from</h3>${m ? N.rank(m.mix.map(x => [FUEL[x.g][0], x.mw, `${gw(x.mw)}, ${x.share < 1 ? 'under 1' : Math.round(x.share)} %`, FUEL[x.g][1]])) : `<p class="np-none">${old ? `Nothing from the last 7 hours. On ${stamp(old, tz, now)} it made ${gw(old.made)}, ${GRID.madeText(old)}.` : 'No production figures have reached us.'}</p>`}</div>
<div><h3>Across its borders</h3>${nb.length ? N.rank(nb) : '<p class="np-none">No border figures have reached us.</p>'}<p class="nl-src">${bb ? `${b ? '' : 'Old figures, not the situation now. '}${stamp(bb, tz, now)}, local time.${bb.gone && bb.gone.length ? ` No figure: ${bb.gone.map(name).map(esc).join(', ')}.` : ''}` : ''}</p></div>`);
    [m, b].forEach(x => { if (x) src.set(x.src, x.url); }); const from = [...src].map(([s, u]) => `<a href="${esc(u)}" rel="noopener noreferrer">${esc(s)}</a>`).join(', ');
    put('pfNote', `${P.gap != null ? `<p class="np-note">These figures do not add up: made and the borders together are ${gw(P.gap)} ${P.gap > 0 ? 'less' : 'more'} than what is used. A figure can be from another time, or something is not counted, such as pumping water up into a reservoir. We do not know which.</p>` : ''}<p class="nl-src">Times are local to ${esc(the(k))}. Measured: reported by the grid companies. Estimated: worked out by us.${from ? ` Source: ${from}.` : ''}${k === 'GB' ? ' Small solar and wind plants in Great Britain are not in the figure.' : ''}</p>`);
  }
  function hoursOf() {
    const k = S.k, B = S.B && S.B[k], has = B && B.rows.length; $('pfHoursTitle').textContent = `${name(k)}, hour by hour`; const pick = $('pfBorders');
    if (!has) { pick.replaceChildren(); put('pfHoursSay', S.eg === undefined ? 'Loading the hours.' : S.eg === null ? 'The border figures could not be loaded.' : `We have no border figures by the hour for ${esc(the(k))} from the last day.`); $('pfKey').hidden = true; $('pfChart').replaceChildren(); put('pfHoursSrc', ''); return; }
    const total = B.rows.some(r => r.net != null), codes = B.codes.slice().sort((a, b) => { const v = c => Math.max(...B.rows.map(r => Math.abs(r.by[c] || 0))); return v(b) - v(a); }); if (S.border === 'all' ? !total : !codes.includes(S.border)) S.border = total ? 'all' : codes[0];
    N.choose(pick, 'Choose a border', [...(total ? [['all', 'All borders together']] : []), ...codes.map(c => [c, name(c)])], S.border, v => { S.border = v; hoursOf(); });
    const all = S.border === 'all', rows = B.rows.slice(-24), v = rows.map(r => { const q = all ? r.net : r.by[S.border]; return q == null ? null : q / 1000; }), ok = v.filter(num), mean = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null, turned = ok.some(q => q > .0005) && ok.some(q => q < -.0005), who = all ? 'its neighbours' : the(S.border), tz = 'Europe/' + C[k][1], t = r => Date.parse(r.h + ':00:00Z');
    put('pfHoursSay', mean == null ? `No hour has a figure for ${esc(who)}.` : `Over ${ok.length} hours, ${esc(the(k))} ${mean >= 0 ? 'got' : 'sent'} <b>${gw(mean * 1000)}</b> on average ${mean >= 0 ? 'from' : 'to'} ${esc(who)}.${turned ? ' The direction changed on the way.' : ''}`);
    $('pfKey').hidden = false; put('pfKey', `<span><i style="--c:${IN}"></i>Into ${esc(the(k))}</span><span><i style="--c:${OUT}"></i>Out of ${esc(the(k))}</span>`);
    N.plot($('pfChart'), { n: rows.length, series: [{ v, c: IN, neg: OUT, bars: true }], ticks: rows.map((r, i) => [i, clock(t(r), tz)]).filter((q, i) => i % 3 === 0), label: `Power across the border by hour, ${name(k)} and ${all ? 'all neighbours' : name(S.border)}`,
      say: i => `<b>${day(t(rows[i]), tz)}, ${span(t(rows[i]), t(rows[i]) + HOUR, tz)}</b>: ${v[i] == null ? 'no figure' : v[i] === 0 ? 'nothing either way' : `${gw(v[i] * 1000)} ${v[i] > 0 ? 'in from' : 'out to'} ${esc(who)}`}.` });
    put('pfHoursSrc', `GW by hour, local time. An empty place means that the source has no figure for that hour.${B.missing.length ? ` No figure for the border with ${B.missing.map(the).map(esc).join(', ')}, so there is no total.` : ''} Source: ${esc(B.src)}.`);
  }
  function prices(k, now, tz) {   // here and at the neighbours, in the same hour
    const R = g.NordlPriceRules, P = pictureOf(k), next = [...new Set([...((P && P.b && P.b.nb) || []).map(x => x.k), ...((P && P.b && P.b.gone) || [])])];
    if (!R || !S.en) return ''; const at = Math.floor(now / HOUR) * HOUR, txt = p => { const f = v => minus(v.toFixed(1)); return f(p.lo) === f(p.hi) ? f(p.lo) : `${f(p.lo)} to ${f(p.hi)}`; };
    const rows = [k, ...next].map(c => [c, price(R, S.en, c, now)]), have = rows.filter(r => r[1]), none = rows.filter(r => !r[1]).map(r => the(r[0]));
    if (!have.length) return `<h3 class="np-sub">Power price this hour</h3><p class="np-none">We have no price for this hour here or at the neighbours.</p>`;
    return `<h3 class="np-sub">Power price this hour, ${span(at, at + HOUR, tz)}</h3>${N.table('EUR/MWh, set the day before', ['Country', 'Price'], have.map(([c, p]) => [esc(name(c)) + (c === k ? ' (chosen)' : ''), txt(p) + (p.n < p.of ? ` (${p.n} of ${p.of} price areas)` : '')]))}<p class="nl-src">Two figures are the lowest and highest price area.${none.length ? ` No price for ${esc(none.join(', '))}.` : ''} Power often goes towards the higher price, but these figures do not prove why it moved. Source: ${esc([...new Set(have.flatMap(r => r[1].src))].join(', '))}.</p>`;
  }
  function behind() {
    const k = S.k, now = Date.now(), tz = 'Europe/' + C[k][1], rows = S.eg && g.OvInsights ? OvInsights.hourRows(S.eg)[k] : null, G = GRID.against(rows, now), L = [];
    if (G) [['wind', 'Wind'], ['solar', 'Sun'], ['load', 'Use']].forEach(([f, word]) => { const a = G.avg[f], v = G.last[f]; if (a == null || v == null || Math.max(a, v) < 50) return; const q = v / a; L.push([word, `${gw(v)}, ${q > 1.1 ? 'above' : q < .9 ? 'below' : 'close to'} the average of ${gw(a)} over ${G.n} hours.`]); });
    const Q = prices(k, now, tz); put('pfPrice', Q); $('pfWhyTitle').hidden = $('pfWhySrc').hidden = !L.length; $('pfWhy').hidden = !L.length && !Q; put('pfWhyList', L.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')); put('pfWhySrc', G ? `${stamp({ t: G.last.t, end: G.last.t + HOUR }, tz, now)}, local time. These figures belong to the answer. They do not prove what caused it. Source: ${esc(G.last.src)}.` : '');
    const mw = v => Math.round(v).toLocaleString('en-GB'), told = (...f) => (rows || []).some(r => f.some(x => r.mix[x] != null)), wind = told('wind', 'windOnshore', 'windOffshore'), sun = told('solar'); $('pfDayName').textContent = name(k);
    put('pfDay', G ? N.table(`${name(k)}, whole hours, local time, MW`, ['Hour', 'Made', 'Used', 'Wind', 'Sun', 'Source'], G.past.slice().reverse().map(r => [`${day(r.t, tz)}, ${clock(r.t, tz)}`, mw(r.made), r.load == null ? 'not given' : mw(r.load), wind ? mw(r.wind) : 'not given', sun ? mw(r.solar) : 'not given', esc(r.src)])) + `<p class="nl-src">Hours with a source missing are left out.${RULE.marked(S.eg, k) && G.past.some(r => r.src === 'Energy-Charts') ? ' ' + RULE.FIRST : ''}</p><button type="button" class="np-btn" data-save="day">Download these hours (CSV)</button>` : '<p class="np-none">We have no complete hours from the last day for this country.</p>'); S.G = G; S.told = [wind, sun];
  }

  /* ---------- Europe ---------- */
  function europe() {
    const a = S.list, change = f => (f.was == null ? 'Same hour the day before: no figure' : `Same hour the day before: ${f.was < 0 ? `${gw(f.was)} the other way` : gw(f.was)}`);
    if (!a.length) { put('pfTopSay', S.eg === undefined ? 'Loading the newest figures.' : `We have no border figures from the last ${LIMIT / HOUR} hours.`); put('pfTop', ''); put('pfTopSrc', ''); $('pfNets').hidden = true; } else {
      const known = a.filter(f => f.was != null), turned = known.filter(f => f.was < 0 && f.mw >= 50).length, by = known.slice().sort((x, y) => Math.abs(y.mw - y.was) - Math.abs(x.mw - x.was))[0];
      put('pfTopSay', `${cap(esc(the(a[0].from)))} to ${esc(the(a[0].to))} is first, with ${gw(a[0].mw)}.${by ? ` The largest change since the same hour the day before is ${esc(the(by.from))} to ${esc(the(by.to))}: from ${by.was < 0 ? `${gw(by.was)} the other way` : gw(by.was)} to ${gw(by.mw)}.` : ''}${turned ? ` ${turned} ${turned === 1 ? 'border has' : 'borders have'} changed direction.` : ''}`);
      put('pfTop', N.rank(a.slice(0, 12).map(f => [`${name(f.from)} to ${name(f.to)}`, f.mw, gw(f.mw), '', change(f)]))); put('pfTopSrc', `Average for the hour. ${when(a)} Source: ${[...new Set(a.map(f => f.src))].map(esc).join(', ')}.`);
      $('pfNets').hidden = !S.net.length; const line = (q, w) => [name(q.k), q.mw, gw(q.mw), w], inn = S.net.filter(q => q.mw > 0).slice(0, 10), out = S.net.filter(q => q.mw < 0).reverse().slice(0, 10);
      put('pfNetsLists', `<div><h3>Take in most</h3>${inn.length ? N.rank(inn.map(q => line(q, IN))) : '<p class="np-none">None now.</p>'}</div><div><h3>Send out most</h3>${out.length ? N.rank(out.map(q => line(q, OUT))) : '<p class="np-none">None now.</p>'}</div>`);
      const gone = missing(); put('pfNetsSrc', `Only the ${S.net.length} countries where every border has a figure.${gone.length ? ` No figure now for: ${gone.map(p => p.split('-').map(name).join(' and ')).map(esc).join('; ')}.` : ''}`);
    }
    find();
  }
  function find() {
    const q = $('pfFind').value.trim().toLowerCase(), rows = S.list.filter(f => (name(f.from) + ' ' + name(f.to)).toLowerCase().includes(q)), mw = v => Math.round(v).toLocaleString('en-GB');
    put('pfAll', S.list.length ? rows.length ? N.table(`${rows.length} borders, MW`, ['From', 'To', 'MW', 'Same hour the day before', 'Hour, UTC', 'Source'], rows.map(f => [esc(name(f.from)), esc(name(f.to)), mw(f.mw), f.was == null ? 'no figure' : f.was < 0 ? mw(-f.was) + ', other way' : mw(f.was), utc(f.at.slice(0, 13)).replace(' UTC', ''), esc(f.src)])) : '<p class="np-none">No border with that name.</p>' : '<p class="np-none">No border figures now.</p>');
  }
  const AREA = { NO1: 'East Norway (NO1)', NO2: 'South-west Norway (NO2)', NO3: 'Middle Norway (NO3)', NO4: 'North Norway (NO4)', NO5: 'West Norway (NO5)', SE1: 'North Sweden (SE1)', SE2: 'Mid-north Sweden (SE2)', SE3: 'Mid-south Sweden (SE3)', SE4: 'South Sweden (SE4)', DK1: 'West Denmark (DK1)', DK2: 'East Denmark (DK2)', 'DE-LU': 'Germany and Luxembourg', EN: 'Great Britain' }, area = z => AREA[z] || name(z);
  function nordic() {
    if (!$('gridNordic').open) return; const G = S.en && S.en.grid; if (!G || !G.generation) { put('pfNordic', `<p class="np-none">${S.en === undefined ? 'Loading the figures.' : 'No Nordic figures have reached us.'}</p>`); return; }
    const parts = Object.entries(G.mix || {}).filter(([k, v]) => FUEL[k] && v > 0).sort((a, b) => b[1] - a[1]), links = (G.flows || []).filter(f => /^(NO|SE|DK|FI)/.test(f.from) || /^(NO|SE|DK|FI)/.test(f.to)).sort((a, b) => b.mw - a.mw).slice(0, 12);
    put('pfNordic', `<p>They make <b>${gw(G.generation)}</b> together. ${esc(cap(RULE.useTogether(G)))}. ${esc(G.renewableShare)} % is water and wind.</p><div class="np-two"><div><h3>What they make power from</h3>${N.rank(parts.map(([k, v]) => [FUEL[k][0], v, `${gw(v)}, ${Math.round(v / G.generation * 100)} %`, FUEL[k][1]]))}</div><div><h3>Largest flows between price areas</h3>${links.length ? N.rank(links.map(f => [`${area(f.from)} to ${area(f.to)}`, f.mw, gw(f.mw)])) : '<p class="np-none">No flow figures now.</p>'}</div></div>
<p class="nl-src">Norway, Sweden, Denmark, Finland, Estonia, Latvia and Lithuania. Norway, Sweden and Denmark are split into areas with their own prices. ${G.checkedAt ? `Read ${day(G.checkedAt, 'Europe/Oslo')}, ${clock(G.checkedAt, 'Europe/Oslo')} Norwegian time. ` : ''}Source: <a href="https://driftsdata.statnett.no/">Statnett</a>; Denmark: Energinet.</p>`);
  }

  /* ---------- Finland, and the forecasts and older border figures: fetched when their part is opened ---------- */
  const FI = { doc: undefined, id: '192', month: '', months: [], NAMES: { 192: 'Made', 193: 'Used', 191: 'Water power', 181: 'Wind power' } }, ES = { doc: undefined, id: '' }, tz = 'Europe/Helsinki';
  async function finland() {
    if (!$('gridFinland').open) return; if (FI.doc === undefined) { FI.doc = null; try { FI.doc = await NordlData.json('data/fingrid-v1.json'); } catch { FI.lost = true; } NordlData.json('data/observations/index-v1.json').then(d => { FI.months = (d.datasets || []).filter(x => x.provider === 'fingrid' && /^\d{4}-\d{2}$/.test(x.month || '') && x.path === `observations/fingrid/${x.month}.json`).map(x => x.month).sort().reverse(); finland(); }).catch(() => {}); }
    if (!FI.doc) { put('pfFinlandSay', FI.lost ? 'The Finnish figures could not be loaded.' : 'Loading the figures.'); return; }
    let D = FI.doc; if (FI.month) { put('pfFinlandSay', 'Loading the month.'); try { D = await NordlData.json(`data/observations/fingrid/${FI.month}.json`); } catch { put('pfFinlandSay', 'This month could not be loaded.'); return; } }
    const ids = [...new Set(FI.doc.rows.map(r => r.id))], seen = new Map(); D.rows.filter(r => r.id === FI.id).forEach(r => { const o = seen.get(r.time); if (!o || String(o.firstRetrievedAt || '') < String(r.firstRetrievedAt || '')) seen.set(r.time, r); }); const rows = [...seen.values()].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    N.choose($('pfFinlandPick'), 'Choose a figure', ids.map(i => [i, FI.NAMES[i] || i]), FI.id, v => { FI.id = v; finland(); });
    const sel = $('pfFinlandMonth'), opts = `<option value="">Newest</option>${FI.months.map(m => `<option value="${m}">${say(m + '-15', 'UTC', { month: 'long', year: 'numeric' })}</option>`).join('')}`; if (sel.dataset.is !== opts) { sel.dataset.is = opts; sel.innerHTML = opts; sel.value = FI.month; } sel.parentNode.hidden = !FI.months.length;
    S.fi = { rows, D }; if (!rows.length) { put('pfFinlandSay', 'No figures for this choice.'); $('pfFinland').replaceChildren(); return; }
    const last = rows[rows.length - 1], step = 180e3, a = Date.parse(rows[0].time), n = Math.round((Date.parse(last.time) - a) / step) + 1, v = even(rows.map(r => ({ t: Date.parse(r.time), v: r.value })), a, a + n * step, step), old = Date.now() - Date.parse(last.time), at = i => a + i * step;
    put('pfFinlandSay', `<b>${gw(last.value)}</b> ${esc((FI.NAMES[FI.id] || last.name).toLowerCase())}, measured ${day(last.time, tz)} at ${clock(last.time, tz)} Finnish time.${FI.month ? '' : old > 3 * HOUR ? ` That is ${ago(old)}.` : ''}`);
    N.plot($('pfFinland'), { n, series: [{ v: v.map(x => (x == null ? null : x / 1000)), c: '#2b78d0', w: 2.2 }], ticks: Array.from({ length: 9 }, (_, i) => Math.round(i * (n - 1) / 8)).map(i => [i, n > 1000 ? day(at(i), tz) : clock(at(i), tz)]), label: `Finland, ${FI.NAMES[FI.id] || last.name}, every three minutes`, say: i => `<b>${day(at(i), tz)}, ${clock(at(i), tz)}</b>: ${v[i] == null ? 'no figure' : gw(v[i])}.` });
  }
  const SERIES = s => { const [kind, a, b] = s.id.split(':'); return kind === 'flow' ? `Flow: ${area(a)} to ${area(b)}` : `Forecast use: ${area(a)}`; };
  async function entsoe() {
    if (!$('gridHistory').open) return; if (ES.doc === undefined) { ES.doc = null; put('pfOldSay', 'Loading the figures.'); try { const d = await NordlData.json('data/entsoe-open.json'); if (d.schemaVersion === 1) ES.doc = d; } catch { /* said below */ } if (!ES.doc) ES.lost = true; }
    if (!ES.doc) { if (ES.lost) put('pfOldSay', 'These figures could not be loaded.'); return; }
    const all = ES.doc.series.filter(s => s.status === 'ok' && Array.isArray(s.points) && s.points.length), sel = $('pfOldPick'); if (!sel.options.length) { sel.innerHTML = all.map(s => `<option value="${esc(s.id)}">${esc(SERIES(s))}</option>`).join(''); }
    const s = all.find(q => q.id === sel.value) || all[0]; if (!s) { put('pfOldSay', 'No figures were reported.'); return; }
    const a = Date.parse(s.startUtc), z = Date.parse(s.endUtc), step = Math.min(...s.points.map(p => p.resolutionMinutes || 60)) * 60e3, v = even(s.points.map(p => ({ t: Date.parse(p.startUtc), v: p.mw })), a, z, step), at = i => a + i * step, n = v.filter(num).length; S.es = s;
    put('pfOldSay', `${s.kind === 'physical_flow' ? 'Measured power across the border.' : 'What the grid company expected the day before. Not measured use.'} ${n} of ${v.length} ${step < HOUR ? 'quarter-hours' : 'hours'} have a figure.`);
    N.plot($('pfOld'), { n: v.length, series: [{ v: v.map(x => (x == null ? null : x / 1000)), c: '#2b78d0', bars: true }], ticks: v.map((_, i) => [i, clock(at(i), 'UTC')]).filter((q, i) => i % Math.round(3 * HOUR / step) === 0), label: SERIES(s), say: i => `<b>${day(at(i), 'UTC')}, ${clock(at(i), 'UTC')} UTC</b>: ${v[i] == null ? 'no figure' : gw(v[i])}.` });
    put('pfOldSrc', `GW, ${day(a, 'UTC')} to ${day(z, 'UTC')}, UTC. Older figures, not now. Collected ${day(ES.doc.generated, 'UTC')}. ${ES.doc.series.length === all.length ? '' : `${ES.doc.series.length - all.length} of ${ES.doc.series.length} rows had no figures. `}Source: <a href="https://transparency.entsoe.eu/">ENTSO-E Transparency Platform</a>, CC BY 4.0.`);
  }

  /* ---------- together ---------- */
  function choose(k, fromMap) {
    if (!C[k]) return; if (k !== S.k) S.border = ''; S.k = k; S.guess = ''; $('pfCountry').value = k; try { localStorage.setItem(KEY, k); } catch { /* private window */ }
    const u = new URL(location.href); u.searchParams.set('country', k); history.replaceState(null, '', u); if (!fromMap) frame.country(k); one();
  }
  /* ---------- Great Britain only: CO2 for each kWh, fetched when it is chosen ---------- */
  const CO = { doc: undefined };
  function co2() {
    const box = $('pfCarbon'); box.hidden = S.k !== 'GB'; if (box.hidden) return;
    if (CO.doc === undefined) { CO.doc = null; CO.wait = true; const got = d => { if (d) CO.doc = d; CO.wait = false; co2(); }; NordlData.load('data/gb-carbon-intensity-v1.json', got).then(got); }
    const now = Date.now(), tz = 'Europe/London', G = carbon(CO.doc, now), plot = $('pfCarbonPlot');
    if (!G) { put('pfCarbonSay', CO.doc ? 'We don’t know right now: the grid operator has given no finished half-hour lately.' : CO.wait ? 'Loading the figures.' : 'The figures could not be loaded.'); plot.replaceChildren(); put('pfCarbonSrc', ''); return; }
    put('pfCarbonSay', `${G.now ? `<b>${G.now.g} grams</b> of CO₂ for each kWh, ${stamp(G.now, tz, now)}.` : `We don’t know right now. The newest figure is ${G.last.g} grams, ${stamp(G.last, tz, now)}.`} In the half-hours below it went from ${G.lo} to ${G.hi} grams.`);
    const from = G.rows[0].t, step = HOUR / 2, v = even(G.rows.map(r => ({ t: r.t, v: r.g })), from, G.last.end, step), at = i => from + i * step;
    N.plot(plot, { n: v.length, series: [{ v, c: '#71859a', w: 2.2 }], ticks: v.map((_, i) => [i, clock(at(i), tz)]).filter((q, i) => i % 8 === 0), label: 'Great Britain, grams of CO₂ for each kWh, by half-hour', say: i => `<b>${day(at(i), tz)}, ${span(at(i), at(i) + step, tz)}</b>: ${v[i] == null ? 'no figure' : `${v[i]} grams`}.` });
    put('pfCarbonSrc', `Grams for each kWh, British time. An empty place means no figure. This is the grid operator’s own estimate and counts imported power too, so do not compare it with our estimates for other countries. Source: <a href="https://carbonintensity.org.uk/">Carbon Intensity API, NESO</a> (CC BY 4.0).`);
  }
  function one() { put('pfGuess', S.guess); country(); co2(); hoursOf(); behind(); }
  function data() {
    const eg = S.eg || null, now = Date.now(); S.H = eg ? byHour(eg) : {}; S.B = eg ? Object.fromEntries(Object.keys(RULE.flows(eg)).map(k => [k, borderHours(eg, k)])) : {}; S.list = eg ? borders(eg, now) : []; S.net = eg ? nets(eg, now) : [];
    const h = Object.keys(S.H).filter(q => now - Date.parse(q + ':00:00Z') <= 36 * HOUR).sort().slice(-24); if (T.now() != null && h.join() !== S.hours.join()) T.set(null); S.hours = h; T.count = Math.max(1, h.length); all();
  }
  function all() { frame.update(); one(); europe(); nordic(); }
  const sel = $('pfCountry'); sel.innerHTML = Object.keys(C).sort((a, b) => name(a).localeCompare(name(b))).map(k => `<option value="${k}">${esc(name(k))}</option>`).join('');
  { const read = q => { try { return localStorage.getItem(q); } catch { return null; } }, asked = (new URLSearchParams(location.search).get('country') || '').toUpperCase(), here = Object.keys(C).find(k => 'Europe/' + C[k][1] === Intl.DateTimeFormat().resolvedOptions().timeZone), saved = read(KEY);
    S.k = C[asked] ? asked : C[saved] ? saved : here || 'NO'; if (!C[asked] && !C[saved]) S.guess = here ? `We guessed ${esc(the(here))} from your time zone. Change it here; the page remembers your choice.` : 'We do not know your country, so this is only an example. Choose yours here; the page remembers it.'; sel.value = S.k; if (C[asked]) frame.country(asked); }
  sel.addEventListener('change', () => choose(sel.value)); $('pfFind').addEventListener('input', find); $('pfOldPick').addEventListener('change', entsoe); $('pfFinlandMonth').addEventListener('change', e => { FI.month = e.target.value; finland(); });
  $('gridNordic').addEventListener('toggle', nordic); $('gridFinland').addEventListener('toggle', finland); $('gridHistory').addEventListener('toggle', entsoe);
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-save],[data-share]'); if (!b) return; const iso = t => new Date(t).toISOString();
    if (b.dataset.share != null) { const u = new URL(location.href); u.searchParams.set('country', S.k); u.hash = ''; const done = t => { $('pfShared').textContent = t; }; return navigator.clipboard ? navigator.clipboard.writeText(u.href).then(() => done('The link is copied.'), () => done(u.href)) : done(u.href); }
    if (b.dataset.save === 'all') N.csv('nordl-power-flows.csv', ['from', 'to', 'mw', 'mw_same_hour_day_before', 'hour_utc', 'source'], S.list.map(f => [name(f.from), name(f.to), Math.round(f.mw), f.was == null ? null : Math.round(f.was), f.at, f.src]));
    if (b.dataset.save === 'hours') { const B = S.B && S.B[S.k]; if (B) N.csv(`nordl-borders-${S.k}.csv`, ['hour_utc', ...B.codes.map(name), 'all_borders_mw'], B.rows.map(r => [r.h + ':00:00Z', ...B.codes.map(c => r.by[c]), r.net])); }
    if (b.dataset.save === 'day' && S.G) N.csv(`nordl-generation-${S.k}.csv`, ['hour_utc', 'made_mw', 'used_mw', 'wind_mw', 'solar_mw', 'source'], S.G.past.map(r => [iso(r.t), Math.round(r.made), r.load, S.told[0] ? r.wind : null, S.told[1] ? r.solar : null, r.src]));
    if (b.dataset.save === 'finland' && S.fi) N.csv(`fingrid-${FI.id}${FI.month ? '-' + FI.month : ''}.csv`, ['time_utc', 'value', 'unit', 'name', 'source', 'licence'], S.fi.rows.map(r => [r.time, r.value, r.unit, r.name, 'Fingrid / data.fingrid.fi', 'CC BY 4.0']));
    if (b.dataset.save === 'old' && S.es) N.csv(`entsoe-${S.es.id.split(':').join('-')}.csv`, ['start_utc', 'minutes', 'mw', 'kind', 'source', 'licence'], S.es.points.map(p => [p.startUtc, p.resolutionMinutes, p.mw, S.es.kind, 'ENTSO-E Transparency Platform', 'CC BY 4.0']));
  });
  // #gridFinland and the other old names of parts open that part
  function unfold() { const e = location.hash.length > 1 && $(location.hash.slice(1)); if (e && e.matches('details')) { e.open = true; requestAnimationFrame(() => e.scrollIntoView({ behavior: 'instant' })); } }
  function ask() { [['eg', EG], ['en', EN], ['gb', GB]].forEach(([q, path]) => { const got = d => { if (d || !S[q]) S[q] = d || null; data(); }; NordlData.load(path, got).then(got); }); }
  addEventListener('hashchange', unfold); setInterval(() => { if (!document.hidden && !T.playing()) data(); }, 60000); all(); ask(); unfold();
})(typeof window === 'undefined' ? globalThis : window);
