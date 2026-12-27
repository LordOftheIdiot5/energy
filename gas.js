/* Gas (gas.html): how full the stores are, where the gas comes from, LNG, gas use and pipelines. The first part works on the figures alone and is tested in
 * node (tests/test_gas_page.cjs); the second part draws. Which countries and days count for gas use is decided in gas-use.js, not here.
 * Missing is said in words and is never zero. A gas day that is still filling up is not shown. */
(function (g) {
  'use strict';
  const G = typeof module === 'object' && module.exports ? require('./gas-use.js') : g.NordlGasUse;
  const EU = 'EU', DAY = 86400e3, OLD_D = 5, ok = v => typeof v === 'number' && isFinite(v), sum = a => a.reduce((x, y) => x + y, 0);
  const fix = (v, d) => v.toLocaleString('en-GB', { minimumFractionDigits: 0, maximumFractionDigits: d }).replace(/^-/, '−').replace(/^−0$/, '0'), n0 = v => fix(v, 0), one = v => fix(v, 1), pct = v => one(v) + '%';
  const day = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }), short = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const THE = { NL: 'the ', GB: '', EU: '' }, gwh = v => v > 0 && v < .5 ? 'under 1 GWh' : n0(v) + ' GWh';

  /* ---------- the stores: GIE AGSI ---------- */
  // { eu, rows (fullest first), day: the newest gas day }. old: the figure is more than OLD_D days old
  function stores(doc, now) {
    const all = ((doc && doc.gasStorage && doc.gasStorage.countries) || []).filter(r => ok(r.fullPct) && r.date).map(r => ({ code: r.code, name: r.name, pct: r.fullPct, twh: ok(r.twh) ? r.twh : null, change: ok(r.changePct) ? r.changePct : null, day: r.date, old: !!r.stale || (now || Date.now()) - Date.parse(r.date + 'T05:00:00Z') - DAY > OLD_D * DAY }));
    const rows = all.filter(r => r.code !== EU).sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name));
    return { eu: all.find(r => r.code === EU) || null, rows, day: all.map(r => r.day).sort().pop() || null };
  }
  const store = (S, k) => k === EU ? S.eu : S.rows.find(r => r.code === k) || null;
  const step = r => r.change == null ? '' : Math.abs(r.change) < .005 ? 'The level is the same as the day before.' : `That is ${fix(Math.abs(r.change), 2)} percentage points ${r.change < 0 ? 'less' : 'more'} than the day before.`;
  // [title, sentence]
  function storeSays(S, k, name) {
    const r = store(S, k); if (!r) return [k === EU ? 'There is no figure for Europe’s gas stores' : `We have no store level for ${(THE[k] || '') + name}`, k === EU ? '' : 'That does not mean that the stores are empty.'];
    const own = S.rows.filter(x => x.day === r.day), a = own[0], z = own[own.length - 1], ends = k === EU && own.length > 1 ? `Fullest is ${(THE[a.code] || '') + a.name} with ${pct(a.pct)}, and least full is ${(THE[z.code] || '') + z.name} with ${pct(z.pct)}.` : '';
    return [`${k === EU ? 'Europe’s gas stores' : `The gas stores in ${(THE[k] || '') + name}`} ${r.old ? 'were' : 'are'} ${pct(r.pct)} full`, [r.twh == null ? '' : `They ${r.old ? 'held' : 'hold'} ${r.twh < 10 ? one(r.twh) : n0(r.twh)} TWh.`, step(r), ends, `${r.old ? 'Last known figure, gas' : 'Gas'} day ${day(r.day)}.`].filter(Boolean).join(' ')];
  }

  /* ---------- the days we have kept ourselves ---------- */
  function daily(weeks, k, what) {
    const D = weeks && weeks.gas, p = D && D.places.find(x => x.code === k); if (!p) return null;
    const v = p[what].map(x => ok(x) ? x : null), have = v.map((x, i) => x == null ? -1 : i).filter(i => i >= 0); if (!have.length) return null;
    const a = have[0], b = have[have.length - 1] + 1; return { name: p.name, code: k, days: D.days.slice(a, b), v: v.slice(a, b) };
  }
  function daysSay(P, what) {
    const u = what === 'pct' ? pct : v => n0(v) + ' TWh', a = P.v[0], z = P.v[P.v.length - 1], who = P.code === EU ? 'Europe’s stores' : `The stores in ${(THE[P.code] || '') + P.name}`, f = P.days[0], l = P.days[P.days.length - 1];
    return P.v.length < 2 ? `${who} had ${u(a)} on ${day(f)}.` : u(a) === u(z) ? `${who} had ${u(a)} on both ${day(f)} and ${day(l)}.` : `${who} went from ${u(a)}${what === 'pct' ? ' full' : ''} on ${day(f)} to ${u(z)} on ${day(l)}.`;
  }

  /* ---------- in and out: ENTSOG ---------- */
  const IN = { production: 'Own production', lng: 'LNG', storageWithdrawal: 'Taken from stores', imports: 'Pipelines from other countries', otherEntry: 'Other' }, OUT = { finalConsumers: 'To large users', distribution: 'To local networks', storageInjection: 'Put into stores', exports: 'Pipelines to other countries', otherExit: 'Other' };
  const key = k => k === 'GB' ? 'UK' : k;
  // the newest gas day that has ended, has had time to fill up, and has every company that normally reports. null when there is none in the last OLD_D days
  function flow(doc, k, now) {
    const c = doc && doc.countries && doc.countries[key(k)]; if (!c || !c.rows) return null; const got = Date.parse(doc.collectedAt), F = doc.rowFields, end = d => Date.parse(d + 'T05:00:00Z') + DAY, bad = c.incomplete || {};
    const r = c.rows.filter(x => end(x[0]) + G.SETTLE_H * 3600e3 <= got && (now || Date.now()) - end(x[0]) <= OLD_D * DAY && !(bad[x[0]] || []).length && x.some((v, i) => i && ok(v))).sort((a, b) => a[0] < b[0] ? -1 : 1).pop(); if (!r) return null;
    const at = Object.fromEntries(F.slice(1).map((f, i) => [f, ok(r[i + 1]) ? r[i + 1] : null])), next = Object.entries(c.neighbours || {}).map(([n, rows]) => { const x = rows.find(q => q[0] === r[0]); return x ? { to: n, in: ok(x[1]) ? x[1] : null, out: ok(x[2]) ? x[2] : null } : null; }).filter(x => x && (x.in || x.out)).sort((a, b) => (b.in || 0) + (b.out || 0) - (a.in || 0) - (a.out || 0));
    const list = L => Object.keys(L).filter(f => at[f] != null).map(f => [L[f], at[f]]).sort((a, b) => b[1] - a[1]); return { day: r[0], at, in: list(IN), out: list(OUT), next };
  }
  function flowSays(f, name, k) {
    const who = (THE[k] || '') + name; if (!f) return `ENTSOG has no complete gas day for ${who} in the last ${OLD_D} days.`; const T = sum(f.in.map(x => x[1])), a = f.in[0]; if (!T) return `The reports do not say where the gas in ${who} came from on gas day ${day(f.day)}.`;
    const W = { 'Own production': 'its own production', LNG: 'LNG', 'Taken from stores': 'its stores', 'Pipelines from other countries': 'pipelines from other countries', Other: 'other sources' };
    return `On gas day ${day(f.day)}, ${gwh(T)} came into the network in ${who}. The largest part, ${Math.round(a[1] / T * 100)}%, came from ${W[a[0]]}.`;
  }
  const NEAR = { 'DE-THE': 'Germany', 'BE-LUX': 'Belgium and Luxembourg', 'BE-L-ZONE': 'Belgium, low-calorific gas', 'BG-NGTS': 'Bulgaria', 'RO-TBP': 'Romania, transit pipe', 'DK-SE': 'Denmark and Sweden', 'EE-LV': 'Estonia and Latvia', 'PL-YAMAL': 'Poland, Yamal pipe', UK: 'Great Britain', 'UK-IUK': 'Great Britain, Interconnector', 'UK-NI': 'Northern Ireland', 'IE+UK-NI': 'Ireland and Northern Ireland', unspecified: 'Not named by ENTSOG' };
  const near = (k, nameOf) => NEAR[k] || nameOf(k) || k;
  // Europe: the four sources, of the days on which every country that reports supply is there
  const PARTS = [['outside', 'Pipelines from outside', '#8a6bcb'], ['lng', 'LNG', '#2b78d0'], ['storage', 'Taken from stores', '#d9822b'], ['production', 'Own production', '#1a9a7a']];
  const total = s => sum(PARTS.map(p => s[p[0]]));
  function supplySays(s) { if (!s || !total(s)) return `There is no day in the last ${OLD_D} days on which every country is complete.`; const T = total(s), W = { outside: 'pipelines from countries outside', lng: 'LNG', storage: 'the stores', production: 'Europe’s own production' }, L = PARTS.map(p => [W[p[0]], s[p[0]]]).sort((a, b) => b[1] - a[1]);
    return `${Math.round(L[0][1] / T * 100)}% of the gas came from ${L[0][0]}, and ${Math.round(L[1][1] / T * 100)}% from ${L[1][0]}. In all it was ${gwh(T)} on gas day ${day(s.d)}.`; }
  // every country's LNG on its own newest complete day, largest first; a country that has not reported LNG is not in the list
  const lng = (doc, now) => Object.keys((doc && doc.countries) || {}).map(k => { const f = flow(doc, k, now); return f && f.at.lng != null ? { code: k === 'UK' ? 'GB' : k, name: k === 'UK' ? 'Great Britain' : doc.countries[k].name, v: f.at.lng, day: f.day } : null; }).filter(x => x && x.v > 0).sort((a, b) => b.v - a.v);
  const used = M => M ? Object.values(M.C).filter(c => c.value != null).sort((a, b) => b.value - a.value) : [];

  const pure = { EU, stores, store, storeSays, daily, daysSay, flow, flowSays, near, supplySays, total, lng, used, pct, gwh, day };
  if (typeof module === 'object' && module.exports) { module.exports = pure; return; }

  /* ================================================ drawing ================================================ */
  const N = g.NordlParts, F = g.NordlMapFrame, $ = id => document.getElementById(id), esc = N.esc, put = (id, html) => { const e = $(id); if (e.innerHTML !== html) e.innerHTML = html; };
  const FILES = { energy: 'data/energy.json', flows: G.FLOWS, check: G.CHECK, yearly: G.YEARLY, monthly: G.MONTHLY, weeks: 'data/last-weeks-v1.json' };
  const D = {}, gone = {}, S = { k: EU, what: 'pct' }; let St = { eu: null, rows: [], day: null }, Use = null, Lng = [], pipes = 0;
  const again = '<button type="button" class="np-btn" data-load-again>Try again</button>', nameOf = k => k === EU ? 'Europe' : F.nameOf(k), codes = () => [...new Set([...St.rows.map(r => r.code), ...(D.flows ? Object.keys(D.flows.countries).map(k => k === 'UK' ? 'GB' : k) : []), ...(Use ? Object.keys(Use.C) : [])])].filter(k => F.nameOf(k) !== k);
  const wait = q => gone[q] ? `The figures could not be loaded. ${again}` : 'Loading the figures.', useOf = k => { const c = Use && Use.C[k]; return c && c.value != null ? c.value : null; };
  for (const q in FILES) { const got = d => { if (d) { D[q] = d; gone[q] = false; } else if (!D[q]) gone[q] = true; all(); }; NordlData.load(FILES[q], got).then(got); }

  const BLUE = ['#1a3550', '#1d4a78', '#24629f', '#2f7cc4', '#4796e0'], AMBER = ['#3a3042', '#5b4148', '#80534a', '#a8683f', '#d08a3a'];
  const own = () => '';   // no text of its own: the frame then writes the figure (without this it writes the page's label)
  let frame = null;   // the frame asks for the headline while it is being made, so this must exist before
  frame = F.create($('top'), {
    label: 'Map of gas in Europe', name: nameOf, codes, start: ['stores', 'use', 'lng', 'pipes'].includes(new URLSearchParams(location.search).get('map')) ? new URLSearchParams(location.search).get('map') : 'stores',
    views: {
      stores: { name: 'Gas stores', area: 'europe', at: [480, 640, 1.25], layers: [], label: own, scale: { b: [0, 30, 45, 60, 75], c: ['#4a3350', '#4b4a78', '#2f6a9a', '#2b8f9a', '#46b890'], a: 'Under 30%', z: '75% full or more', s: v => Math.round(v) + '%', u: 'how full the gas stores are', m: 'How full the gas stores in each country are.' }, value: k => { const r = store(St, k); return r ? r.pct : null; },
        note: () => St.day ? `Gas day ${day(St.day)}. Grey: we have no store level. Source: GIE AGSI.` : '', say: () => { if (!D.energy) return { title: 'Gas stores in Europe', lead: gone.energy ? 'The figures could not be loaded.' : 'Loading the figures.' }; const [title, lead] = storeSays(St, EU, 'Europe'); return { title, lead, figs: St.eu ? [[one(St.eu.pct), '%', 'full'], ...(St.eu.twh == null ? [] : [[n0(St.eu.twh), 'TWh', 'gas in store']])] : [] }; } },
      use: { name: 'Gas use', area: 'europe', at: [480, 640, 1.25], layers: [], label: own, scale: { b: [0, 100, 300, 600, 1000], c: AMBER, a: 'Under 100 GWh', z: '1,000 GWh a day or more', s: v => n0(v), u: 'gas used in one day, in GWh', m: 'Gas used in one gas day, in gigawatt-hours (GWh).' }, value: useOf,
        note: () => Use ? `${G.range(Use)}, the newest complete day for each country. Grey: no daily figure. Source: ENTSOG.` : '', say: () => { const R = used(Use); if (!R.length) return { title: 'Gas used in one day', lead: gone.flows || gone.check ? 'The figures could not be loaded.' : Use ? 'No country has a complete gas day now.' : 'Loading the figures.' }; return { title: `${nameOf(R[0].code)} uses the most gas`, lead: `${gwh(R[0].value)} in one day, of the ${R.length} countries with a daily figure.${useOf('DE') == null ? ' Germany has no daily figure that we can trust.' : ''}`, figs: R.slice(0, 3).map(r => [n0(r.value), 'GWh', nameOf(r.code)]) }; } },
      lng: { name: 'LNG', area: 'europe', at: [480, 640, 1.25], layers: [], label: own, scale: { b: [0, 100, 250, 400, 600], c: BLUE, a: 'Under 100 GWh', z: '600 GWh a day or more', s: v => n0(v), u: 'LNG into the network in one day, in GWh', m: 'Liquid gas that came by ship and went into the network in one gas day.' }, value: k => { const r = Lng.find(x => x.code === k); return r ? r.v : null; },
        note: () => Lng.length ? 'Per country, not per terminal. Grey: no LNG reported. Source: ENTSOG.' : '', say: () => Lng.length ? { title: `Most LNG comes in through ${THE[Lng[0].code] || ''}${nameOf(Lng[0].code)}`, lead: `${gwh(Lng[0].v)} on gas day ${day(Lng[0].day)}. ${Lng.length} countries report LNG.`, figs: Lng.slice(0, 3).map(r => [n0(r.v), 'GWh', nameOf(r.code)]) } : { title: 'LNG into Europe', lead: gone.flows ? 'The figures could not be loaded.' : D.flows ? 'No country has a complete gas day now.' : 'Loading the figures.' } },
      pipes: { name: 'Pipelines', area: 'europe', at: [480, 640, 1.25], layers: ['pipes'], say: () => { const L = frame && frame.layers, P = L && L.sources && L.sources.pipes; return { title: 'Gas pipelines in Europe', lead: 'The large pipelines that carry gas between and through countries, as of November 2025. The lines are simplified. We do not know how much gas is in a single pipe.', figs: P && P.pipelines ? [[n0(P.pipelines), '', 'pipelines in operation on the map']] : [] }; } }
    },
    country: k => {
      const r = store(St, k), f = flow(D.flows, k), u = useOf(k), c = Use && Use.C[k], L = [];
      if (f) { if (f.in.some(x => x[1] > 0)) L.push([`Gas in, ${short(f.day)}`, f.in.filter(x => x[1] > 0).map(x => [x[0], gwh(x[1])])]); if (f.out.some(x => x[1] > 0)) L.push([`Gas out, ${short(f.day)}`, f.out.filter(x => x[1] > 0).map(x => [x[0], gwh(x[1])])]); }
      return { now: false, figs: [r ? [one(r.pct), '%', `full, ${short(r.day)}`] : ['–', '', 'no store level'], ...(r && r.twh != null ? [[r.twh < 10 ? one(r.twh) : n0(r.twh), 'TWh', 'in store']] : []), ...(u == null ? [] : [[n0(u), 'GWh', `used, ${short(c.day)}`]])], lists: L, notes: [r ? '' : 'No store level does not mean that the stores are empty.', u != null || !c ? '' : c.monthly ? `Gas use: ${gwh(c.monthly.value)} a day, ${c.monthly.text}.` : c.why || ''].filter(Boolean) };
    },
    on: { country: k => { if (k) choose(k, true); }, view: v => { const u = new URL(location.href); if (v === 'stores') u.searchParams.delete('map'); else u.searchParams.set('map', v); history.replaceState(null, '', u); if (S.k !== EU) frame.country(S.k); } },
    lost: () => Object.values(gone).some(Boolean) ? `<p>Some figures could not be loaded. ${again}</p>` : ''
  });

  const fig = (v, u, title, note) => `<div><b>${v == null ? '–' : v + (u ? ' ' + u : '')}</b><span>${title}</span><small>${note}</small></div>`;
  function first() {
    const k = S.k, name = nameOf(k); $('gpTitle').textContent = k === EU ? 'Gas stores in Europe' : `${name}: gas stores`; if (!D.energy) { put('gpSay', wait('energy')); put('gpFigs', ''); return; }
    const r = store(St, k), f = k === EU ? null : flow(D.flows, k), s = Use && Use.supply, out = k === EU ? s && s.storage : f && f.at.storageWithdrawal, on = k === EU ? s && s.d : f && f.day; put('gpSay', esc(storeSays(St, k, name).join('. ').replace(/\. $/, '.')));
    const when = r ? `gas day ${short(r.day)}` : 'No figure.', L = [fig(r && one(r.pct) + '%', '', 'Full', when), fig(r && r.twh != null ? (r.twh < 10 ? one(r.twh) : n0(r.twh)) : null, 'TWh', 'Gas in store', when), fig(r && r.change != null ? (r.change > 0 ? '+' : '') + fix(r.change, 2) : null, 'points', 'Change in one day', r && r.change != null ? 'percentage points, from the day before' : 'No figure.'), fig(out == null ? null : n0(out), 'GWh', 'Taken out in one day', out == null ? 'No figure.' : `gas day ${short(on)}, ENTSOG`)];
    if (f && f.at.storageInjection != null) L.push(fig(n0(f.at.storageInjection), 'GWh', 'Put in in one day', `gas day ${short(f.day)}, ENTSOG`)); put('gpFigs', L.join(''));
  }
  function days() {
    N.choose($('gpDaysPick'), 'Percent or amount', [['pct', 'Percent full'], ['twh', 'TWh']], S.what, w => { S.what = w; days(); }); if (!D.weeks) { put('gpDaysSay', wait('weeks')); put('gpDays', ''); put('gpDaysSrc', ''); return; }
    const P = daily(D.weeks, S.k, S.what) || daily(D.weeks, EU, S.what), miss = P && P.code !== S.k; if (!P) { put('gpDaysSay', 'We have not kept any days yet.'); put('gpDays', ''); return; }
    put('gpDaysSay', esc((miss ? `We have not kept daily levels for ${(THE[S.k] || '') + nameOf(S.k)}, so this is Europe. ` : '') + daysSay(P, S.what))); const u = v => S.what === 'pct' ? pct(v) : fix(v, 1) + ' TWh', every = Math.max(1, Math.ceil(P.days.length / 6));
    N.plot($('gpDays'), { n: P.days.length, series: [{ v: P.v, c: '#2b78d0' }], ticks: P.days.map((d, i) => [i, short(d)]).filter((t, i) => i % every === 0), label: `${P.name}: ${S.what === 'pct' ? 'percent full' : 'TWh in store'}, day by day`, start: P.days.length - 1, say: i => `<b>${day(P.days[i])}</b>: ${P.v[i] == null ? 'no figure' : u(P.v[i])}.` });
    put('gpDaysSrc', `Our own archive begins on ${day(D.weeks.gas.since)}, so we cannot compare with earlier winters yet. An empty place in the line means that there is no figure. Source: GIE AGSI.`);
  }
  function supply() {
    if (!D.flows || !Use) { put('gpFlowSay', wait(gone.flows ? 'flows' : 'check')); put('gpFlow', ''); $('gpFlowChart').hidden = true; return; } const s = Use.supply, k = S.k, f = k === EU ? null : flow(D.flows, k); $('gpFlowChart').hidden = k !== EU;
    $('gpFlowTitle').textContent = k === EU ? 'Where Europe’s gas comes from' : `Gas in and out of ${(THE[k] || '') + nameOf(k)}`; put('gpFlowSay', esc(k === EU ? supplySays(s) : flowSays(f, nameOf(k), k)));
    const list = (t, L, c) => `<div><h3>${t}</h3>${L.length ? N.rank(L.map(x => [x[0], x[1], gwh(x[1]), x[2] || c, x[3]])) : '<p class="np-none">No figures.</p>'}</div>`;
    if (k === EU) {
      const T = s && total(s); put('gpFlow', T ? list('One gas day', PARTS.map(p => [p[1], s[p[0]], p[2], `${Math.round(s[p[0]] / T * 100)}% of the gas`]).sort((a, b) => b[1] - a[1])) + `<div><h3>What it covers</h3><p>${s.n} countries that report to ENTSOG where their gas comes from. Gas that moves between them is not counted twice. Norway is outside, so its pipelines count as “from outside”.</p></div>` : '');
      const Q = Use.series, v = q => Q.map(x => x.missing.length ? null : x[q]), every = Math.max(1, Math.ceil(Q.length / 6)); put('gpFlowKey', PARTS.map(p => `<span><i style="--c:${p[2]}"></i>${p[1]}</span>`).join(''));
      N.plot($('gpFlowPlot'), { n: Q.length, series: PARTS.map(p => ({ v: v(p[0]), c: p[2] })), ticks: Q.map((x, i) => [i, short(x.d)]).filter((t, i) => i % every === 0), label: 'Where Europe’s gas came from, GWh per gas day', start: Q.length - 1, none: 'No day in this file is complete.', say: i => `<b>${day(Q[i].d)}</b>: ${Q[i].missing.length ? `not shown, because these are not complete: ${esc(Q[i].missing.join(', '))}` : PARTS.map(p => `${p[1]} ${gwh(Q[i][p[0]])}`).join(', ')}.` });
    } else put('gpFlow', f ? list('Gas in', f.in, '#1a9a7a') + list('Gas out', f.out, '#d9822b') + (f.next.length ? `<div style="grid-column:1/-1">${N.table(`Across the borders, GWh, gas day ${day(f.day)}`, ['To or from', 'In', 'Out'], f.next.map(x => [esc(near(x.to, F.nameOf)), x.in == null ? 'No figure' : gwh(x.in), x.out == null ? 'No figure' : gwh(x.out)]))}<p class="np-guess">“Not named by ENTSOG” is mostly gas from countries outside its reports, such as Norway, and undersea pipes.</p></div>` : '') : '');
    put('gpFlowSrc', `Daily flows as the pipeline companies report them, mostly provisional. Only complete gas days are shown. Source: <a href="${esc(D.flows.sourceUrl)}">${esc(D.flows.attribution)}</a>.`);
  }
  function lngPart() {
    if (!D.flows) { put('gpLngSay', wait('flows')); put('gpLng', ''); return; } const T = sum(Lng.map(r => r.v)), d = [...new Set(Lng.map(r => r.day))].sort(); if (!Lng.length) { put('gpLngSay', 'No country has a complete gas day now.'); put('gpLng', ''); return; }
    put('gpLngSay', esc(`${Lng.length} countries took ${gwh(T)} of LNG into their networks in one gas day. ${THE[Lng[0].code] ? 'The ' : ''}${nameOf(Lng[0].code)} took ${Math.round(Lng[0].v / T * 100)}% of it.`));
    const bars = N.rank(Lng.map(r => [nameOf(r.code), r.v, gwh(r.v), r.code === S.k ? '#d9822b' : '', d.length > 1 ? `gas day ${short(r.day)}` : ''])).match(/<li>.*?<[/]li>/g), h = Math.ceil(bars.length / 2); put('gpLng', [bars.slice(0, h), bars.slice(h)].map(a => `<ol class="np-rank" style="align-content:start">${a.join('')}</ol>`).join(''));
    put('gpLngSrc', `${d.length > 1 ? 'Newest complete gas day for each country' : `Gas day ${day(d[0])}`}. We have no open list of where Europe’s terminals are that we may show, so the figures are per country. Source: ENTSOG.`);
  }
  function use() {
    if (!Use) { put('gpUseSay', wait(gone.check ? 'check' : 'flows')); put('gpUse', ''); return; } const R = used(Use), M = Use.monthly.map(k => Use.C[k]).filter(c => F.nameOf(c.code) !== c.code).sort((a, b) => b.monthly.value - a.monthly.value), bar = (c, v, note) => [nameOf(c.code), v, gwh(v), c.code === S.k ? '#d9822b' : '', note];
    const own = Use.C[S.k], mine = !own || S.k === EU ? '' : own.value != null ? `${THE[S.k] ? 'The ' : ''}${nameOf(S.k)} used ${gwh(own.value)} on gas day ${day(own.day)}${own.calculated ? ', calculated from flows in and out' : ''}.` : own.monthly ? `${THE[S.k] ? 'The ' : ''}${nameOf(S.k)} used ${gwh(own.monthly.value)} a day on average (${own.monthly.text}).` : own.why;
    put('gpUseSay', esc(mine || (R.length ? `${nameOf(R[0].code)} used the most, ${gwh(R[0].value)} in one gas day.` : 'No country has a complete gas day now.')));
    const both = [...R.map(c => bar(c, c.value, `${short(c.day)}${c.calculated ? ', calculated from flows' : ''}`)), ...M.map(c => bar(c, c.monthly.value, c.monthly.text))], bars = both.length ? N.rank(both).match(/<li>.*?<[/]li>/g) : [], ol = a => `<ol class="np-rank" style="align-content:start">${a.join('')}</ol>`;   // one scale for both lists
    put('gpUse', `<div><h3>One gas day</h3>${R.length ? ol(bars.slice(0, R.length)) : '<p class="np-none">No figures.</p>'}</div>${M.length ? `<div><h3>Average day over a month</h3>${ol(bars.slice(R.length))}</div>` : ''}`);
    const src = [...new Set(M.map(c => c.monthly.source))]; put('gpUseSrc', esc(`Gas used, in GWh per day. The two lists have the same scale but not the same time. A country has a daily figure only when its reports fit the official statistics. Sources: ENTSOG${src.length ? '; ' + src.join('; ') : ''}.`));
  }
  const line = k => { const r = store(St, k), f = flow(D.flows, k), c = Use && Use.C[k]; return { k, name: nameOf(k), r, lng: f && f.at.lng, fday: f && f.day, use: c && c.value != null ? c : null }; };
  const SORT = { name: ['Name', null], pct: ['Fullest first', x => x.r && x.r.pct], twh: ['Most gas in store', x => x.r && x.r.twh], use: ['Most gas used', x => x.use && x.use.value] };
  const rows = by => codes().map(line).sort((a, b) => { const v = SORT[by][1], x = v && v(a), y = v && v(b); return (v ? (x == null) - (y == null) || (x == null ? 0 : y - x) : 0) || a.name.localeCompare(b.name); });
  function table() {
    const no = v => v == null ? 'No figure' : v, R = rows($('gpSort').value || 'name'); put('gpAll', N.table('Stores, LNG and gas use, country by country', ['Country', 'Full', 'In store, TWh', 'Change in a day, points', 'Gas day of the stores', 'LNG in a day, GWh', 'Gas used in a day, GWh', 'Gas day of the flows'], R.map(x => [esc(x.name), x.r ? pct(x.r.pct) : 'No figure', no(x.r && x.r.twh != null ? one(x.r.twh) : null), no(x.r && x.r.change != null ? (x.r.change > 0 ? '+' : '') + fix(x.r.change, 2) : null), no(x.r && short(x.r.day)), no(x.lng == null ? null : n0(x.lng)), no(x.use && n0(x.use.value)), no(x.fday && short(x.fday))])));
    const W = D.weeks && D.weeks.gas; put('gpDaily', !W ? `<p>${wait('weeks')}</p>` : N.table('How full, percent, day by day', ['Gas day', ...W.places.map(p => esc(p.name))], W.days.map((d, i) => [day(d), ...W.places.map(p => ok(p.pct[i]) ? pct(p.pct[i]) : 'No figure')]).reverse()));
    put('gpWhy', Use ? N.table('Why a country has no daily figure for gas use', ['Country', 'Reason'], Object.values(Use.C).filter(c => c.value == null).sort((a, b) => a.name.localeCompare(b.name)).map(c => [esc(nameOf(c.code) === c.code ? c.name : nameOf(c.code)), `<span style="display:block;text-align:left">${esc(c.why)}</span>`])) : `<p>${wait(gone.check ? 'check' : 'flows')}</p>`);
    if (D.monthly) put('gpMonthly', Object.values(D.monthly.sources).map(s => `<a href="${esc(s.url)}">${esc(s.credit)}</a> (${esc(s.licence)})`).join('; '));
  }
  function choose(k, fromMap) {
    if (k !== EU && !codes().includes(k)) return; S.k = k; $('gpCountry').value = k; const u = new URL(location.href); if (k === EU) u.searchParams.delete('country'); else u.searchParams.set('country', k); history.replaceState(null, '', u); if (!fromMap) frame.country(k === EU ? '' : k); all();
  }
  let asked = (new URLSearchParams(location.search).get('country') || '').toUpperCase(), had = '';
  function lists() {
    const C = codes().map(k => [k, nameOf(k)]).sort((a, b) => a[1].localeCompare(b[1])), html = '<option value="EU">All of Europe</option>' + C.map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join(''); if (html !== had) { had = html; $('gpCountry').innerHTML = html; }
    if (asked && codes().includes(asked)) { S.k = asked; asked = ''; if (frame) frame.country(S.k); } $('gpCountry').value = S.k;
  }
  function all() {
    if (D.energy) St = stores(D.energy); if (D.flows && D.check) Use = G.model(D.flows, D.check, null, D.yearly, D.monthly); if (D.flows) Lng = lng(D.flows);
    if (!frame) return; lists(); frame.update(); first(); days(); supply(); lngPart(); use(); table();
  }
  $('gpCountry').addEventListener('change', e => choose(e.target.value)); $('gpSort').innerHTML = Object.entries(SORT).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join(''); $('gpSort').addEventListener('change', table);
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-save],[data-share]'); if (!b) return;
    if (b.dataset.share != null) { const u = new URL(location.href); u.hash = ''; const done = t => { $('gpShared').textContent = t; }; return navigator.clipboard ? navigator.clipboard.writeText(u.href).then(() => done('The link is copied.'), () => done(u.href)) : done(u.href); }
    if (b.dataset.save === 'countries') N.csv('nordl-gas-countries.csv', ['country', 'code', 'what', 'value', 'unit', 'gas_day', 'source'], [...(St.eu ? [{ k: EU, name: 'Europe', r: St.eu }] : []), ...rows('name')].flatMap(x => [...(x.r ? [['store level', x.r.pct, 'percent full'], ['gas in store', x.r.twh, 'TWh'], ['change from the day before', x.r.change, 'percentage points']].map(q => [x.name, x.k, ...q, x.r.day, 'GIE AGSI']) : []), ...(x.lng == null ? [] : [[x.name, x.k, 'LNG into the network', x.lng, 'GWh per day', x.fday, D.flows.attribution]]), ...(x.use ? [[x.name, x.k, x.use.calculated ? 'gas used, calculated from flows' : 'gas used', x.use.value, 'GWh per day', x.use.day, D.flows.attribution]] : [])]));
    if (b.dataset.save === 'days' && D.weeks) { const W = D.weeks.gas; N.csv('nordl-gas-stores-by-day.csv', ['place', 'code', 'gas_day', 'percent_full', 'TWh', 'source'], W.places.flatMap(p => W.days.map((d, i) => [p.name, p.code, d, p.pct[i], p.twh[i], 'GIE AGSI']))); }
  });
  function unfold() { const e = location.hash.length > 1 && $(location.hash.slice(1)); if (e && e.matches('details')) { e.open = true; requestAnimationFrame(() => e.scrollIntoView({ behavior: 'instant' })); } }
  addEventListener('hashchange', unfold); all(); unfold();
})(typeof window === 'undefined' ? globalThis : window);
