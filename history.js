/* History and charts (history.html): Norway's reservoirs week by week since 1995, the same week in other years, and a chart of your own with up to four lines.
 * Data: hydro-v1.json (NVE), the hourly price and daily gas storage archives, energy.json for the newest prices, and Fingrid's three-minute measurements.
 * A week, day or hour without a figure stays an empty place: it is never filled and never zero. Charts and lists: page-parts.js.
 * The functions at the top draw nothing, so node can test them. */
(function (g) {
  'use strict';
  const node = typeof module === 'object' && module.exports, R = node ? require('./prices-answer.js') : g.NordlPriceRules, Z = R.Z;
  const num = v => typeof v === 'number' && isFinite(v), HOUR = 36e5, DAY = 864e5, WEEK = 7 * DAY, THREE = 18e4, FG = { 192: 'Production', 193: 'Use', 181: 'Wind power', 191: 'Hydropower' };
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null), code = r => `${r.year}-W${String(r.week).padStart(2, '0')}`;
  // The Monday that starts an ISO week; null when that year has no such week
  function monday(y, w) { if (!Number.isInteger(y) || !(w >= 1 && w <= 53)) return null; const d = new Date(Date.UTC(y, 0, 4)); d.setUTCDate(4 - (d.getUTCDay() + 6) % 7 + (w - 1) * 7); return new Date(+d + 3 * DAY).getUTCFullYear() === y ? +d : null; }
  // One area's weeks in order: [{ t, year, week, fill, normal, twh }]
  const weeks = (rows, zone) => rows.filter(r => r.zone === zone && num(r.fill_pct) && r.fill_pct >= 0 && r.fill_pct <= 100 && monday(r.year, r.week) != null).map(r => ({ t: monday(r.year, r.week), year: r.year, week: r.week, code: code(r), fill: r.fill_pct, normal: num(r.normal_pct) ? r.normal_pct : null, twh: num(r.stored_twh) ? r.stored_twh : null })).sort((a, b) => a.t - b.t);
  // The same week in every year, and how many earlier years had less water
  function sameWeek(W, at) { const all = W.filter(x => x.week === at.week), before = all.filter(x => x.year < at.year); return { all, before: before.length, lower: before.filter(x => x.fill < at.fill).length }; }
  // Lines on one common time axis: { t0, step, n, v: [[number or null]] }. Values that do not stand on a step are left out
  function grid(lines, step) {
    const t = lines.flatMap(l => [l.rows.length ? l.rows[0][0] : null, l.rows.length ? l.rows[l.rows.length - 1][0] : null]).filter(num); if (!t.length) return null; const t0 = Math.min(...t), n = Math.round((Math.max(...t) - t0) / step) + 1;
    return { t0, step, n, v: lines.map(l => { const v = new Array(n).fill(null); l.rows.forEach(([x, y]) => { const i = (x - t0) / step; if (Number.isInteger(i) && num(y)) v[i] = y; }); return v; }) };
  }
  // The average of each line, only over the times that every line has
  function shared(G) { const at = []; for (let i = 0; i < G.n; i++) if (G.v.every(v => v[i] != null)) at.push(i); return { n: at.length, means: at.length ? G.v.map(v => mean(at.map(i => v[i]))) : null }; }
  const until = (rows, span) => { const last = rows.length ? rows[rows.length - 1][0] : 0; return span ? rows.filter(r => r[0] > last - span) : rows; };
  /* Hourly prices: { zone: { rows: [[hour, EUR/MWh]], src } }. An hour needs all its quarters. When a day was collected twice the newest one counts; the newest file fills hours the archive does not have */
  function prices(arch, en) {
    const best = {}, out = {}; (arch || []).forEach(r => { const k = r.zone + r.delivery_date; if (r.unit === 'EUR/MWh' && Z[r.zone] && (!best[k] || String(r.first_retrieved_at) > String(best[k].first_retrieved_at))) best[k] = r; });
    const put = (z, t, v, src) => { const o = out[z] || (out[z] = { by: new Map(), src: new Set() }); if (!o.by.has(t)) { o.by.set(t, v); o.src.add(src); } };
    Object.values(best).forEach(r => { const per = HOUR / 1000 / r.interval_seconds, t0 = Date.parse(r.start_utc); if (!Number.isInteger(per) || t0 % HOUR) return; for (let i = 0; i + per <= r.prices.length; i += per) { const a = r.prices.slice(i, i + per); if (a.every(num)) put(r.zone, t0 + i / per * HOUR, mean(a), r.attribution || r.source); } });
    if (en) Object.keys(Z).filter(z => z !== 'GB').forEach(z => R.hoursOf(en, z).forEach(h => put(z, h.t, h.eur, h.src)));
    return Object.fromEntries(Object.entries(out).map(([z, o]) => [z, { rows: [...o.by].sort((a, b) => a[0] - b[0]), src: [...o.src] }]));
  }
  // Gas storage in per cent, one figure a day; the newest reading of a day counts
  function gas(rows) { const by = {}; rows.forEach(r => { if (!num(r.fullPct) || !isFinite(Date.parse(r.date))) return; const c = by[r.code] || (by[r.code] = { name: r.name, d: {} }), o = c.d[r.date]; if (!o || String(r.first_retrieved_at) > o[1]) c.d[r.date] = [r.fullPct, String(r.first_retrieved_at)]; }); return Object.fromEntries(Object.entries(by).map(([k, c]) => [k, { name: c.name, rows: Object.entries(c.d).map(([d, v]) => [Date.parse(d), v[0]]).sort((a, b) => a[0] - b[0]) }])); }
  // Fingrid: whole three-minute steps in MW. Two different values for one time from the same reading: neither is used
  function fingrid(doc) {
    if (!doc || doc.license !== 'https://creativecommons.org/licenses/by/4.0/' || !Array.isArray(doc.rows)) return {}; const by = {};
    doc.rows.forEach(r => { const t = Date.parse(r.time); if (!FG[r.datasetId] || r.unit !== 'MW' || !num(r.value) || Date.parse(r.endTime) - t !== THREE) return; const got = Date.parse(r.retrievedAt || r.firstRetrievedAt) || 0, d = by[r.datasetId] || (by[r.datasetId] = new Map()), o = d.get(t); if (!o || got > o.got) d.set(t, { v: r.value, got }); else if (got === o.got && o.v !== r.value) o.no = true; });
    return Object.fromEntries(Object.entries(by).map(([k, d]) => [k, [...d].filter(x => !x[1].no).map(([t, o]) => [t, o.v]).sort((a, b) => a[0] - b[0])]));
  }
  const api = { monday, weeks, sameWeek, grid, shared, until, prices, gas, fingrid };
  if (node) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), N = g.NordlParts, esc = N.esc, COL = ['#2f86c9', '#d07a22', '#8a63d2', '#12936a'], AREA = { NO1: 'East Norway', NO2: 'South Norway', NO3: 'Central Norway', NO4: 'North Norway', NO5: 'West Norway' };
  const S = { hydro: undefined, zone: 'NO1', from: null, to: null, set: 'prices', month: '', span: 0, on: [], L: {}, turn: 0 }, put = (id, html) => { const e = $(id); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } };
  const n1 = v => v.toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace('-', '−'), day = (t, more) => new Date(t).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric', ...more }), full = z => { const c = /^[A-Z]{2}[0-9]$/.test(z); return c ? `${z}, ${Z[z][0]}` : Z[z][0]; };
  const again = what => `${what} could not be loaded. <button type="button" class="np-btn" data-again>Try again</button>`;
  // A list always shows what the page uses: the browser can empty it or put back an old choice when a visitor returns
  const list = (id, items, now) => { const e = $(id), html = items.map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join(''); if (e.dataset.is !== html) { e.dataset.is = html; e.innerHTML = html; } if (e.value !== now || e.selectedIndex < 0) e.value = now; };

  /* ---------- the reservoirs ---------- */
  function water() {
    N.choose($('hiZones'), 'Choose an area', Object.keys(AREA).map(z => [z, `${z}, ${AREA[z]}`]), S.zone, z => { S.zone = z; try { localStorage.setItem('energy-hydro-area', z); } catch { /* private window */ } water(); });
    const none = html => { put('hiSay', html); ['hiFigs', 'hiChart', 'hiTable', 'hiYearSay', 'hiYears'].forEach(i => { $(i).replaceChildren(); delete $(i).dataset.is; }); $('hiCsv').hidden = $('hiKey').hidden = true; };
    if (!S.hydro) { none(S.hydro === null ? again('The reservoir history') : 'Loading the weeks since 1995.'); return; }
    const all = weeks(S.hydro.rows, S.zone); if (!all.length) { none('We have no weeks for this area.'); return; }
    const last = all[all.length - 1], codes = all.map(w => w.code); if (!codes.includes(S.to)) S.to = last.code; if (!codes.includes(S.from)) S.from = all[Math.max(0, all.length - 52)].code; if (S.from > S.to) [S.from, S.to] = [S.to, S.from];
    const opts = all.slice().reverse().map(w => [w.code, `Week ${w.week}, ${w.year}`]); list('hiFrom', opts, S.from); list('hiTo', opts, S.to);
    const W = all.filter(w => w.code >= S.from && w.code <= S.to), end = W[W.length - 1], lo = W.reduce((a, w) => (w.fill < a.fill ? w : a)), hi = W.reduce((a, w) => (w.fill > a.fill ? w : a)), by = end.normal == null ? null : end.fill - end.normal, pre = S.to !== last.code ? null : [13, 52, 260, 0].find(n => S.from === (n ? all[Math.max(0, all.length - n)].code : all[0].code));
    N.choose($('hiSpan'), 'How far back', [['13', '13 weeks'], ['52', '1 year'], ['260', '5 years'], ['0', `Since ${all[0].year}`]], pre == null ? '' : String(pre), n => { S.to = last.code; S.from = +n ? all[Math.max(0, all.length - n)].code : all[0].code; water(); });
    const word = by == null ? 'We have no normal for that week.' : Math.abs(by) < 1 ? 'That is about normal for the week.' : `That is <b>${n1(Math.abs(by))} percentage points ${by < 0 ? 'less' : 'more'}</b> than normal for the week.`;
    put('hiSay', `The reservoirs in ${AREA[S.zone]} (${S.zone}) were <b>${n1(end.fill)}% full</b> in week ${end.week}, ${end.year}. ${word}`);
    put('hiFigs', [[n1(end.fill) + '%', 'full', `week ${end.week}, ${end.year}`], [by == null ? 'Not known' : `${by > 0 ? '+' : ''}${n1(by)}`, 'against normal', 'percentage points'], [`${n1(lo.fill)}%`, 'lowest in the chart', `week ${lo.week}, ${lo.year}`], [`${n1(hi.fill)}%`, 'highest in the chart', `week ${hi.week}, ${hi.year}`]].map(([b, t, s]) => `<div><b>${b}</b><span>${t}</span><small>${s}</small></div>`).join(''));
    const G = grid([{ rows: W.map(w => [w.t, w.fill]) }, { rows: W.map(w => [w.t, w.normal]) }], WEEK), years = new Set(), ticks = []; for (let i = 0; i < G.n; i++) { const d = new Date(G.t0 + i * WEEK), y = d.getUTCFullYear(), k = G.n > 110 ? y : `${y}-${d.getUTCMonth()}`; if (!years.has(k)) { years.add(k); if (i) ticks.push([i, G.n > 110 ? String(y) : d.toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'short' })]); } }
    N.plot($('hiChart'), { n: G.n, series: [{ v: G.v[0], c: COL[0] }, { v: G.v[1], c: '#8593a6', d: '7 6', w: 2.2 }], ticks, label: `How full the reservoirs in ${S.zone} were, per cent, week by week`, say: i => { const t = G.t0 + i * WEEK, w = W.find(x => x.t === t); return w ? `<b>Week ${w.week}, ${w.year}</b>: ${n1(w.fill)}% full${w.normal == null ? '' : `, normal ${n1(w.normal)}%`}${w.twh == null ? '' : `, ${n1(w.twh)} TWh`}.` : `<b>Week of ${day(t)}</b>: no figure.`; } });
    $('hiKey').hidden = $('hiCsv').hidden = false; S.csv = W;
    put('hiTable', N.table(`${S.zone}, the ${Math.min(104, W.length)} newest weeks of those chosen`, ['Week', 'Full', 'Normal', 'Stored, TWh'], W.slice(-104).reverse().map(w => [`Week ${w.week}, ${w.year}`, w.fill.toFixed(2) + '%', w.normal == null ? 'not known' : w.normal.toFixed(2) + '%', w.twh == null ? 'not known' : w.twh.toFixed(2)])));
    const Y = sameWeek(all, end), first = Y.all[0].year, n = end.year - first + 1, v = Array.from({ length: n }, (_, i) => { const x = Y.all.find(a => a.year === first + i); return x ? x.fill : null; });
    $('hiYearTitle').textContent = `Week ${end.week} in every year`; put('hiYearSay', Y.before < 5 ? 'We have too few earlier years to compare with.' : `There was less water than this in <b>${Y.lower} of the ${Y.before} earlier years</b> we have, back to ${first}.`);
    N.plot($('hiYears'), { n, series: [{ v, c: COL[0], bars: true }], ticks: v.map((_, i) => [i, String(first + i)]).filter((_, i) => i % 5 === 0), label: `How full the reservoirs in ${S.zone} were in week ${end.week}, year by year`, say: i => `<b>Week ${end.week}, ${first + i}</b>: ${v[i] == null ? 'no figure' : n1(v[i]) + '% full'}.` });
  }

  /* ---------- a chart of your own ---------- */
  const json = p => g.NordlData.json(p), month = m => new Date(m + '-15').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), parts = async kind => { const d = S.index || (S.index = await json('data/archive/index-v1.json')); return d.partitions.filter(p => p.kind === kind).sort((a, b) => (a.month < b.month ? 1 : -1)); }, rowsOf = async list => (await Promise.all(list.map(p => json('data/' + p.path)))).flatMap(d => d.rows);
  // Each set: name, unit, step, the spans to choose between, the first lines, and get(month) => { id: { name, rows } }
  const SETS = {
    prices: { name: 'Power prices', unit: 'EUR/MWh', step: HOUR, spans: [['7', '7 days'], ['1', '24 hours'], ['30', '30 days'], ['0', 'All of it']], first: ['NO1', 'NO2', 'DE-LU'], months: async () => [['', 'The last two months'], ...(await parts('day-ahead')).slice(2).map(p => [p.month, month(p.month)])],
      get: async m => { const a = await parts('day-ahead'), rows = await rowsOf(m ? a.filter(p => p.month === m) : a.slice(0, 2)), en = m ? null : await json('data/energy.json').catch(() => null); return Object.fromEntries(Object.entries(prices(rows, en)).map(([z, o]) => [z, { name: full(z), rows: o.rows, src: o.src }])); }, note: 'The day-ahead market price, the average of each hour, without tax and grid fees. Times are UTC. How far back we have kept the hours differs from area to area. Prices for hours still to come are published prices, not forecasts.' },
    hydro: { name: 'Norwegian reservoirs', unit: '%', step: WEEK, spans: [['365', '1 year'], ['1826', '5 years'], ['0', 'Since 1995']], first: ['NO1', 'NO2', 'NO3'], get: async () => { const d = await json('data/hydro-v1.json'); return Object.fromEntries(Object.keys(AREA).map(z => [z, { name: `${z}, ${AREA[z]}`, rows: weeks(d.rows, z).map(w => [w.t, w.fill]), src: ['NVE, NLOD'] }])); }, note: 'How full the reservoirs were each week, not how much power they made. The date is the Monday of the week.' },
    gas: { name: 'Gas in storage', unit: '%', step: DAY, spans: [['30', '30 days'], ['0', 'All of it']], first: ['EU', 'DE', 'FR'], get: async () => Object.fromEntries(Object.entries(gas(await rowsOf(await parts('gas-storage')))).map(([k, c]) => [k, { ...c, src: ['GIE AGSI'] }])), note: 'How full the gas stores were on each gas day. We have kept these figures since November 2026.' },
    fingrid: { name: 'Finland, every three minutes', unit: 'MW', step: THREE, spans: [['1', '24 hours'], ['7', '7 days'], ['0', 'All of it']], first: ['192', '193'], months: async () => { const d = await json('data/observations/index-v1.json').catch(() => ({ datasets: [] })); return [['', 'The newest'], ...d.datasets.filter(r => r.provider === 'fingrid' && r.month).sort((a, b) => (a.month < b.month ? 1 : -1)).map(r => [r.path, month(r.month)])]; },
      get: async p => { const d = await json('data/' + (p || 'fingrid-v1.json')); return Object.fromEntries(Object.entries(fingrid(d)).map(([k, rows]) => [k, { name: FG[k], rows, src: ['Fingrid, CC BY 4.0'] }])); }, note: 'Measured by Finland’s grid operator. Times are UTC. Production minus use is not a measurement of trade with other countries.' }
  };
  async function load() {
    const q = SETS[S.set], me = ++S.turn; S.L = {}; S.state = 'wait'; chart();
    try { S.months = q.months ? await q.months() : null; const L = await q.get(S.month); if (me !== S.turn) return; S.L = Object.fromEntries(Object.entries(L).filter(x => x[1].rows.length).sort((a, b) => (S.set === 'fingrid' ? 0 : a[1].name.localeCompare(b[1].name)))); S.on = S.on.filter(k => S.L[k]); if (S.on.length < 2) S.on = [...new Set([...q.first, ...Object.keys(S.L)])].filter(k => S.L[k]).slice(0, 2); S.state = 'ok'; }
    catch { if (me !== S.turn) return; S.state = 'lost'; }
    chart();
  }
  const stamp = t => (S.set === 'hydro' || S.set === 'gas' ? day(t) : `${day(t, { month: 'short' })}, ${new Date(t).toISOString().slice(11, 16)} UTC`);
  function chart() {
    const q = SETS[S.set]; N.choose($('hcSets'), 'What to look at', Object.entries(SETS).map(([k, s]) => [k, s.name]), S.set, k => { S.set = k; S.month = ''; S.on = []; S.span = +SETS[k].spans[0][0]; load(); });
    N.choose($('hcSpan'), 'How long', q.spans, String(S.span), k => { S.span = +k; chart(); }); $('hcMonthBox').hidden = !(S.months && S.months.length > 1); if (S.months) list('hcMonth', S.months, S.month); put('hcNote', esc(q.note));
    const off = html => { put('hcSay', html); ['hcLines', 'hcKey', 'hcChart', 'hcTable', 'hcSrc'].forEach(i => { $(i).replaceChildren(); delete $(i).dataset.is; }); $('hcCsv').hidden = true; }; if (S.state !== 'ok') return off(S.state === 'lost' ? again('These figures') : 'Loading the figures.'); if (!Object.keys(S.L).length) return off('We have no figures here.');
    put('hcLines', Object.entries(S.L).map(([k, l]) => { const i = S.on.indexOf(k); return `<label${i < 0 ? '' : ` style="--c:${COL[i]}" class="is-on"`}><input type="checkbox" value="${esc(k)}"${i < 0 ? '' : ' checked'}${i < 0 && S.on.length > 3 ? ' disabled' : ''}>${esc(l.name)}</label>`; }).join(''));
    document.querySelectorAll('#hcLines input').forEach(e => { e.checked = S.on.includes(e.value); }); if (!S.on.length) { off('Choose at least one line.'); draw2(); return; }
    const newest = Math.max(...S.on.map(k => S.L[k].rows[S.L[k].rows.length - 1][0])), lines = S.on.map(k => ({ ...S.L[k], rows: S.L[k].rows.filter(r => !S.span || r[0] > newest - S.span * DAY) })), G = grid(lines, q.step), m = G && shared(G); if (!G) { put('hcSay', 'These lines have no figures in this time.'); return; }
    const u = q.unit === '%' ? '%' : ' ' + q.unit; put('hcSay', S.on.length < 2 ? `${esc(lines[0].name)}: <b>${n1(mean(lines[0].rows.map(r => r[1])))}${u}</b> on average. Choose up to four lines to compare.` : !m.n ? 'These lines have no times in common, so we give no averages.' : `On average, over the ${m.n.toLocaleString('en-GB')} times that all of them have: ${lines.map((l, i) => `${esc(l.name)} <b>${n1(m.means[i])}${u}</b>`).join('; ')}.`);
    const T = 5, ticks = Array.from({ length: T }, (_, i) => Math.round((G.n - 1) * (i + .5) / T)).map(i => { const d = new Date(G.t0 + i * q.step), long = G.n * q.step > 400 * DAY; return [i, G.n * q.step <= 1.1 * DAY ? d.toISOString().slice(11, 16) : d.toLocaleDateString('en-GB', { timeZone: 'UTC', ...(long ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }) })]; }).filter((x, i, a) => !i || x[1] !== a[i - 1][1]);
    put('hcKey', lines.map((l, i) => `<span><i style="--c:${COL[i]}"></i>${esc(l.name)}</span>`).join(''));
    N.plot($('hcChart'), { n: G.n, series: G.v.map((v, i) => ({ v, c: COL[i], w: 2.2 })), ticks, label: `${q.name}, ${q.unit}`, say: i => `<b>${stamp(G.t0 + i * q.step)}</b>: ${lines.map((l, j) => `${esc(l.name)} ${G.v[j][i] == null ? 'no figure' : n1(G.v[j][i]) + u}`).join('; ')}.` });
    const at = []; for (let i = G.n - 1; i >= 0 && at.length < 200; i--) if (G.v.some(v => v[i] != null)) at.push(i); put('hcTable', N.table(`${q.name}, ${q.unit}, the ${at.length} newest times in the chart`, ['Time', ...lines.map(l => esc(l.name))], at.map(i => [stamp(G.t0 + i * q.step), ...G.v.map(v => (v[i] == null ? 'no figure' : n1(v[i])))])));
    put('hcSrc', `Source: ${esc([...new Set(lines.flatMap(l => l.src))].join('; '))}. An empty place in the chart means that we have no figure.`); $('hcCsv').hidden = false; S.G = { G, lines, q };
  }
  const draw2 = () => { put('hcLines', Object.entries(S.L).map(([k, l]) => `<label><input type="checkbox" value="${esc(k)}">${esc(l.name)}</label>`).join('')); };

  /* ---------- together ---------- */
  try { const z = localStorage.getItem('energy-hydro-area'); if (AREA[z]) S.zone = z; } catch { /* private window */ }
  const ask = () => { S.hydro = undefined; water(); json('data/hydro-v1.json').then(d => { S.hydro = d.schema_version === 1 && Array.isArray(d.rows) ? d : null; }, () => { S.hydro = null; }).then(water); };
  ['From', 'To'].forEach(k => $('hi' + k).addEventListener('change', e => { S[k.toLowerCase()] = e.target.value; water(); })); $('hcMonth').addEventListener('change', e => { S.month = e.target.value; load(); });
  $('hcLines').addEventListener('change', e => { const k = e.target.value; if (e.target.checked) { if (S.on.length < 4) S.on.push(k); } else S.on = S.on.filter(x => x !== k); chart(); const b = [...document.querySelectorAll('#hcLines input')].find(x => x.value === k); if (b) b.focus({ preventScroll: true }); });
  $('hiCsv').addEventListener('click', () => N.csv(`nordl-reservoirs-${S.zone}.csv`, ['week', 'area', 'full_pct', 'normal_pct', 'stored_twh', 'attribution', 'source', 'license'], S.csv.map(w => [w.code, S.zone, w.fill, w.normal, w.twh, S.hydro.attribution, S.hydro.source, S.hydro.license])));
  $('hcCsv').addEventListener('click', () => { const { G, lines, q } = S.G, rows = []; for (let i = 0; i < G.n; i++) if (G.v.some(v => v[i] != null)) rows.push([new Date(G.t0 + i * q.step).toISOString(), ...G.v.map(v => v[i]), q.unit, lines.flatMap(l => l.src).filter((x, j, a) => a.indexOf(x) === j).join('; ')]); N.csv(`nordl-${S.set}.csv`, ['time_utc', ...lines.map(l => l.name), 'unit', 'source'], rows); });
  document.addEventListener('click', e => { const b = e.target.closest('[data-again]'); if (b) { if (b.closest('#hiSay')) ask(); else load(); } }); addEventListener('pageshow', () => { water(); chart(); });
  S.span = +SETS.prices.spans[0][0]; ask(); load();
})(typeof window === 'undefined' ? globalThis : window);
