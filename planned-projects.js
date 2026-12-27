/* Planned projects (planned-projects.html): what is planned and being built in Norway, Great Britain, the United States and at sea, and how far it has come.
 * The areas are never added together. The answer for Norway and Great Britain comes from data/planned-projects-v1.json, which scripts/planned_summary.py
 * counts at each site build; the others are counted here from their lists. A plan is never called built, and old entries are said to be old.
 * Map: map-frame.js. Bars and tables: page-parts.js. The functions at the top draw nothing, so node can test them. */
(function (g) {
  'use strict';
  const MONTH = 'January February March April May June July August September October November December'.split(' ');
  const num = v => typeof v === 'number' && isFinite(v), n0 = v => Math.round(v).toLocaleString('en-GB'), many = (n, one, more) => `${n0(n)} ${n === 1 ? one : more || one + 's'}`;
  const day = iso => `${+iso.slice(8, 10)} ${MONTH[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`, month = iso => `${MONTH[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;
  const mw = v => `${v < 10 && v % 1 ? v.toFixed(1) : n0(v)} MW`, gw = v => `${v >= 20000 ? n0(v / 1000) : (v / 1000).toFixed(1)} GW`;
  const KIND = { 'Solar Photovoltaics': 'solar', 'Wind Offshore': 'offshore wind', 'Wind Onshore': 'onshore wind', 'Pumped Storage Hydroelectricity': 'pumped water storage', 'EfW Incineration': 'waste burning', 'Advanced Conversion Technologies': 'gas from waste', 'Biomass (dedicated)': 'biomass', 'Biomass (co-firing)': 'biomass beside coal', 'Hot Dry Rocks (HDR)': 'heat from deep rock' };
  const kind = t => KIND[t] || String(t).toLowerCase(), cap = s => s.charAt(0).toUpperCase() + s.slice(1), clean = s => String(s).replace(/\s*\((was|formerly)[^)]*\)/i, '').replace(/\s*\(trinn (\d+)\)/i, ', stage $1');
  const join = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

  // "31 give a size, together ..." Without any size, that is said instead of a zero.
  function size(q) { return q.withSize ? `${q.withSize === q.stations ? 'Together' : `${many(q.withSize, 'gives', 'give')} a size, together`} <b>${mw(q.mw)}</b>` : 'None gives a size'; }
  function power(q) {   // the British sizes: power and storage beside each other, never one sum
    const L = []; if (q.power.mw) L.push(`<b>${gw(q.power.mw)}</b> that makes power`); if (q.storage.mw) L.push(`<b>${gw(q.storage.mw)}</b> of storage`);
    return L.length ? join(L) : 'No sizes given';
  }
  // The old entries that would change the picture: 1,000 MW or more, with the month of their newest update
  function giants(q) {
    const G = q.largest.filter(r => r.mw >= 1000); if (!G.length) return '';
    const when = [...new Set(G.map(r => month(r.updated)))];
    return `The largest of them ${G.length > 1 ? 'are' : 'is'} ${join(G.map(r => `${clean(r.name)} (${n0(r.mw)} MW)`))}, last updated in ${join(when)}.`;
  }

  /* ---------- the lists for the map and the search: data/planned-near-v1.json (Norway), planned-gb, planned-us and planned-sea ---------- */
  const STEP = [['building', 'Being built'], ['built', 'Built, not yet in use'], ['granted', 'Permission given'], ['applied', 'Applied for'], ['early', 'Early plans']], STORES = /battery|storage/;
  // Norway's rows become like the others: [lon, lat, name, kind, MW, step, date, place]
  const norwayRows = d => d.projects.map(x => { const a = (x.at || x.area)[0], i = (a.length >> 2) * 2; return [a[i] / 1000, a[i + 1] / 1000, x.name, x.of === 'water' ? 'water' : 'power lines and stations', x.mw || null, x.step === 'decided' ? 'granted' : x.step, x.since || null, x.place || '']; });
  // projects and sizes for each step; power and storage beside each other, never one sum
  function sums(rows) {
    const o = {}; for (const r of rows) { const s = o[r[5]] || (o[r[5]] = { projects: 0, noSize: 0, power: { projects: 0, mw: 0 }, storage: { projects: 0, mw: 0 } }); s.projects++; if (r[4] == null) { s.noSize++; continue; } const q = s[STORES.test(r[3]) ? 'storage' : 'power']; q.projects++; q.mw += r[4]; }
    return o;
  }
  // rows that fit the words, the step and the kind; the largest first, then the newest
  const found = (rows, words, step, kind) => { const w = words.trim().toLowerCase().split(/\s+/).filter(Boolean); return rows.filter(r => (!step || r[5] === step) && (!kind || r[3] === kind) && w.every(q => `${r[2]} ${r[7] || ''}`.toLowerCase().includes(q))).sort((a, b) => (b[4] || 0) - (a[4] || 0) || String(b[6] || '').localeCompare(String(a[6] || ''))); };
  const dated = s => !s ? 'not given' : s.length === 4 ? s : s.length === 7 ? month(s + '-01') : day(s);
  const api = { size, power, giants, day, month, mw, gw, kind, clean, norwayRows, sums, found, dated, STEP };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), P = g.NordlParts, esc = P.esc, COLOUR = { building: '#59e5bd', built: '#c9a6ff', granted: '#ffd36b', applied: '#7fb8ff', early: '#a9bfd6' };
  const AREA = { no: { name: 'Norway', file: 'planned-near-v1.json', what: 'NVE’s cases' }, gb: { name: 'Great Britain', file: 'planned-gb-v1.json', what: 'the British register' }, us: { name: 'United States', file: 'planned-us-v1.json', what: 'the US list' }, sea: { name: 'At sea', file: 'planned-sea-v1.json', what: 'the list of areas at sea' } };
  const S = { at: 'no', sum: undefined, list: {}, reg: undefined, open: 40 }, get = f => NordlData.load('data/' + f).then(d => d || null).catch(() => null);
  { const q = (new URLSearchParams(location.search).get('area') || '').toLowerCase(); let kept = null; try { kept = localStorage.getItem('energy-planned-country'); } catch { /* private window */ } S.at = AREA[q] ? q : kept === 'GB' ? 'gb' : 'no'; }
  const L = k => S.list[k || S.at], recent = r => !S.sum || r[6] >= S.sum.britain.cut;
  // Great Britain: an entry nobody has changed for two years is not on the map and is listed as old
  const drawn = k => { const l = L(k); return !l ? [] : k === 'gb' ? l.rows.filter(r => recent(r) && r[4] >= 1) : l.rows; };
  // Plain dots that keep their colour where many lie close; what is being built lies on top. On the map of Europe a dot is a very short line with round ends.
  const UP = ['early', 'applied', 'granted', 'built', 'building'], wide = v => (v >= 600 ? 11 : v >= 150 ? 8 : v >= 30 ? 6 : 4.4);
  const plain2 = (rows, globe, html) => { if (globe) return rows.map(r => ({ at: [r[0], r[1]], kind: 'spot', colour: COLOUR[r[5]], size: wide(r[4]) / 2, html: html(r) })); const path = r => [[r[0], r[1]], [r[0] + 4e-4, r[1]]]; return [...rows.map(r => ({ kind: 'line', path: path(r), colour: '#04101c', width: wide(r[4]) + 1.8 })), ...rows.map(r => ({ kind: 'line', path: path(r), colour: COLOUR[r[5]], width: wide(r[4]), html: html(r) }))]; };
  const made = {}; function marks() {
    const k = S.at, l = L(); if (!l) return []; const key = k + !!S.sum; if (made[key]) return made[key];
    return made[key] = plain2(drawn(k).filter(r => COLOUR[r[5]]).sort((a, b) => UP.indexOf(a[5]) - UP.indexOf(b[5])), k === 'us' || k === 'sea', r => `<b>${esc(clean(r[2]) || 'No name given')}</b>${esc(STEP.find(s => s[0] === r[5])[1])}. ${esc(cap(r[3]))}${r[4] ? ', ' + mw(r[4]) : ''}`);
  }
  const plural = (n, t) => n0(n) + ' ' + t, both = q => [q.power.mw ? `${gw(q.power.mw)} that makes power` : '', q.storage.mw ? `${gw(q.storage.mw)} of storage` : ''].filter(Boolean).join(' and ') || 'no sizes given';
  // the answer for each area: { h, when, big, note, figs: [[number, words, small html]], small }
  function answer() {
    const D = S.sum, l = L(), k = S.at;
    if (k === 'no') {
      if (!D) return null; const N = D.norway, w = N.waiting, top = N.given.largest[0], n = N.notice.largest[0];
      return { h: 'Planned power and grid in Norway', when: `NVE’s register on ${day(N.asOf)}`, big: `${n0(w.stations)} water power ${w.stations === 1 ? 'station waits' : 'stations wait'} for a decision.`, more: `${size(w)}.${w.largest.length ? ` The largest: ${join(w.largest.map(r => `${esc(clean(r.name))} (${n0(r.mw)} MW)`))}.` : ''}${l ? ` For the grid, NVE has ${n0(l.d.projects.filter(x => x.of !== 'water').length)} cases and plans for lines, cables and substations. They are on the map too.` : ''}`,
        note: `<b>Planned does not mean built.</b> Some of them replace or extend an old station, so this is not all new power. ${N.building.stations ? `${many(N.building.stations, 'station is', 'stations are')} listed as being built.` : 'The register lists no station as being built.'}`,
        figs: [[n0(w.stations), 'wait for a decision', `${size(w)}.`], [n0(N.given.stations), `got permission in the last ${N.years} years`, `${size(N.given)}.${top ? ` The largest is ${esc(clean(top.name))}, ${mw(top.mw)}, on ${day(top.date)}.` : ''}`], [n0(N.notice.stations + N.draft.stations), 'early plans, no application yet', `${n0(N.notice.stations)} have sent NVE a notice, <b>${mw(N.notice.mw)}</b>${n ? `, the largest ${esc(clean(n.name))} with ${mw(n.mw)}` : ''}. ${n0(N.draft.stations)} have a draft application, <b>${mw(N.draft.mw)}</b>.`], [n0(N.givenYear.stations + N.refusedYear.stations), `decided in ${N.year}`, `${n0(N.givenYear.stations)} got permission, ${n0(N.refusedYear.stations)} ${N.refusedYear.stations === 1 ? 'was' : 'were'} refused.`]],
        small: 'The figures above count water power only, because NVE’s register behind them holds only water power. How far each grid project has come is on the map and on <a href="near.html">Near me</a>. Some that have permission may already be finished; Near me lists those apart. Norway’s plans for wind and sun are not here.' };
    }
    if (k === 'gb') {
      if (!D) return null; const B = D.britain, b = B.building, o = B.buildingOld, top = b.largest[0], since = month(B.cut);
      return { h: 'Being built in Great Britain', when: `The government’s planning register, ${month(B.release + '-01')}`, big: `${n0(b.projects)} projects are reported as being built.`, more: `${cap(power(b))}.${top ? ` The largest is ${esc(clean(top.name))}, ${esc(kind(top.kind))}, ${mw(top.mw)}.` : ''}`,
        note: `<b>Only entries updated since ${since}.</b> ${n0(o.projects)} more are listed as being built, but nobody has updated them since before then. Some may be finished. ${esc(giants(o))}`,
        figs: [[n0(b.projects), 'being built', `${cap(power(b))}.`], [n0(B.permission.projects), 'have permission, not reported as started', `${cap(power(B.permission))}. Not every one of them will be built.`], [n0(B.waiting.projects), 'wait for a decision', `${cap(power(B.waiting))}.`]],
        small: `Power stations and storage, without the grid. ${n0(b.noSize)}, ${n0(B.permission.noSize)} and ${n0(B.waiting.noSize)} of these projects give no size. Northern Ireland is not included. Storage holds power and makes none, so the two are not added. The map shows the same entries when they give a size of 1 MW or more.` };
    }
    if (!l) return null; const Q = l.sums, z = s => Q[s] || { projects: 0, noSize: 0, power: { projects: 0, mw: 0 }, storage: { projects: 0, mw: 0 } }, top = found(l.rows, '', 'building', '')[0], of = s => `${cap(both(z(s)))}.${z(s).noSize ? ` ${many(z(s).noSize, 'gives', 'give')} no size.` : ''}`, b = z('building');
    if (k === 'us') return { h: 'Being built in the United States', when: `The Energy Information Administration’s list for ${month(l.d.release + '-01')}`, big: `${n0(b.projects)} power and storage projects are being built.`, more: `${cap(both(b))}.${top ? ` The largest is ${esc(clean(top[2]))}, ${esc(top[3])}, ${mw(top[4])}.` : ''}`,
      note: '<b>The owners report this themselves.</b> The date in the list is the first month the owner expects to run it. It often moves.', figs: [[n0(b.projects), 'being built', of('building')], [n0(z('built').projects), 'built, not yet in use', of('built')], [n0(z('granted').projects), 'have permission', of('granted')], [n0(z('applied').projects + z('early').projects), 'applied for or early plans', `${n0(z('applied').projects)} have applied: ${both(z('applied'))}. ${n0(z('early').projects)} have not: ${both(z('early'))}.`]],
      small: `${esc(l.d.note)} Several units of one plant count as one project. Storage holds power and makes none, so the two are not added.` };
    return { h: 'Wind power being built at sea', when: `EMODnet’s map of the seas around Europe, read on ${day(l.d.retrieved)}`, big: `${n0(b.projects)} areas at sea are being built out with wind power.`, more: `${cap(both(b))}.${top && top[4] ? ` The largest is ${esc(clean(top[2]))} (${esc(top[7])}), ${mw(top[4])}.` : ''}`,
      note: '<b>Most of the plans are early ideas.</b> The source calls an area planned long before anybody has applied to build there.', figs: [[n0(b.projects), 'being built', of('building')], [n0(z('granted').projects), 'have permission', of('granted')], [n0(z('early').projects), 'early plans', `${n0(z('early').noSize)} of them give no size, so we show no sum.`]],
      small: 'British and Norwegian waters are not here: their projects are in the national registers. The dot is the middle of the area, worked out by us.' };
  }
  const plain = h => h.replace(/<[^>]*>/g, ''), un = s => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
  function say() {
    const a = answer(); if (!a) { const lost = S.at === 'no' || S.at === 'gb' ? S.sum === null : L() === null; return { title: 'What is planned and being built', lead: lost ? 'The figures could not be loaded.' : 'Loading the registers.' }; }
    return { title: a.h, lead: a.big + ' ' + un(plain(a.more)), fresh: a.when + '.', figs: a.figs.slice(0, 4).map(f => [f[0], '', f[1]]) };
  }
  const at = { no: () => [...NordlLivingMap.project(16.5, 65.2), 1.75], gb: () => [...NordlLivingMap.project(-3.4, 55), 2.3] };
  const view = k => ({ name: AREA[k].name, layers: ['plans'], say, ...(k === 'us' ? { area: 'world', at: [-97, 38, 2.1] } : k === 'sea' ? { area: 'world', at: [10, 55, 3] } : { at: at[k]() }), note: () => S.at === 'gb' ? 'Entries nobody has updated for two years are left out here. They are in the list below.' : '' });
  const frame = NordlMapFrame.create($('top'), { label: 'Planned projects', detail: false, start: S.at, codes: () => [], country: () => ({ now: false }),
    views: Object.fromEntries(Object.keys(AREA).map(k => [k, view(k)])), extra: { plans: { name: 'Projects', marks, key: STEP.map(s => [COLOUR[s[0]], s[1]]), note: 'One dot a project. A larger dot is a larger project.' } },
    lost: () => L() === null ? `<p>${esc(cap(AREA[S.at].what))} could not be loaded, so the map has no dots.</p>` : '', on: { view: k => pick(k) } });

  // the card on the map: the four areas instead of a country list
  document.querySelector('.nl-m-card').insertAdjacentHTML('afterbegin', `<label class="pl-top"><span>Where</span><select id="plTop">${Object.entries(AREA).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('')}</select></label><p>Point at a dot to see the project. The list below has a search.</p>`);
  $('plTop').addEventListener('change', () => { pick($('plTop').value); frame.view(S.at); });

  function why() {
    const D = S.sum; if (!D) return ''; const money = { USDm: 'USD', CADm: 'CAD', EURm: 'EUR', SEKm: 'SEK', GBPm: 'GBP', NOKm: 'NOK' }, F = D.factories.rows, paid = F.filter(r => r.amount), top = paid.find(r => money[r.amount[1]]);
    return `<div><dt>What it costs</dt><dd>We have no cost figures for these projects.${paid.length ? ` What we do have is ${many(F.length, 'factory', 'factories')} for grid equipment, ${n0(paid.length)} with an amount${top ? `, such as ${esc(top.company)} in ${esc(top.place)}: ${n0(top.amount[0])} million ${money[top.amount[1]]}${top.target ? `, planned for ${esc(top.target)}` : ''}` : ''}.<small>The amounts are in different currencies and of different kinds, so there is no total. <a href="grid-supply.html#manufacturing-projects">See the factories</a></small>` : ''}</dd></div>
<div><dt>Where they are</dt><dd>On the map above, one point a project.<small>${S.at === 'no' ? 'Private owners are not shown. To see what is close to one place, with power lines and substations, use <a href="near.html">Near me</a>.' : 'The point is the one in the source.'}</small></dd></div>
<div><dt>Why so many never come</dt><dd>A permission says that somebody may build, not that they will.<small>Money, grid connection and time limits come after it. The registers do not say why a project has stopped.</small></dd></div>`;
  }
  const put = (e, html) => { if (e.dataset.was !== html) { e.dataset.was = html; e.innerHTML = html; } };
  function draw() {
    const a = answer(), missing = S.at === 'no' || S.at === 'gb' ? S.sum === null : L() === null; P.choose($('plArea'), 'Area', Object.entries(AREA).map(([k, v]) => [k, v.name]), S.at, k => { pick(k); frame.view(k); });
    $('plTop').value = S.at; $('plTitle').textContent = a ? a.h : 'Planned projects';
    put($('plAnswer'), a ? `<p class="np-guess">${esc(a.when)}</p><p class="np-big"><b>${esc(a.big)}</b> ${a.more}</p><p class="np-note">${a.note}</p><div class="np-figs">${a.figs.map(f => `<div><b>${esc(f[0])}</b><span>${esc(f[1])}</span><small>${f[2]}</small></div>`).join('')}</div><p class="nl-src">${a.small}</p>` : missing ? '<p class="np-none"><b>The figures could not be loaded.</b> They exist, but did not reach this page.</p><button type="button" class="np-btn" data-again>Try again</button>' : '<p class="np-big">Loading the registers.</p>');
    put($('plWhy'), why()); news(); folds(); search(); frame.update();
  }

  /* ---------- what changed last: the newest dates in NVE's cases ---------- */
  function news() {
    const l = S.list.no, box = $('plNews'); if (l === undefined) return; if (l === null) { put(box, '<li>NVE’s cases could not be loaded.</li>'); return; }
    const rows = l.d.projects.filter(x => x.since && x.since.slice(0, 10) <= l.d.generated.slice(0, 10)).sort((a, b) => b.since.localeCompare(a.since)).slice(0, 8);
    put(box, rows.map(x => `<li><b lang="no">${esc(clean(x.name))}</b><span>${day(x.since)}: ${esc(x.status.toLowerCase())}. ${x.of === 'water' ? 'Water power' + (x.mw ? ', ' + mw(x.mw) : '') : 'Power lines and stations' + (x.kv.length ? ', ' + x.kv.join(' and ') + ' kV' : '')}${x.owner ? '. ' + esc(x.owner) : ''}.</span>${/^https:\/\/(www|plannett)\.nve\.no\//.test(x.link || '') ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">See it at NVE</a>` : ''}</li>`).join(''));
    $('plNewsWhen').textContent = `The newest dates in NVE’s cases, read on ${day(l.d.generated)}. For a grid company’s own plan it is the day the plan was updated.`;
  }

  /* ---------- find one: Norway's whole water power register, the others as on the map, with the old entries ---------- */
  function rowsNow() {
    if (S.at !== 'no') return L() && L().rows; if (!S.reg || !S.sum) return S.reg === null ? null : undefined;
    return S.reg.rowsNow || (S.reg.rowsNow = S.reg.rows.map(r => [0, 0, r.name, 'water', null, String(r.licensing_code), r.status_date_ms ? new Date(r.status_date_ms).toISOString().slice(0, 10) : null, r.location || '']));
  }
  function search() {
    const all = rowsNow(), out = $('plFound'); if ($('plFindFold').open && S.at === 'no' && S.reg === undefined) { S.reg = false; get('energy-projects-v1.json').then(d => { S.reg = d && Array.isArray(d.rows) ? d : null; search(); }); }
    const norway = S.at === 'no', names = norway ? S.sum ? S.sum.norway.codes.map(c => [String(c.code), c.name]) : [] : STEP.filter(s => L() && L().sums[s[0]]), kinds = all && !norway ? [...new Set(all.map(r => r[3]))].sort() : [], key = S.at + names.length + kinds.length;
    $('plHow').textContent = { no: 'NVE’s whole water power register, also refused and old cases. An entry is a licence case, not a station that is built. The register gives no sizes here.', gb: 'The British register, also the entries nobody has updated for two years. They say so.', us: 'Every project in the US list.', sea: 'Every area at sea in the list. Some have no name in the source.' }[S.at];
    if ($('plStep').dataset.key !== key) { const s = $('plStep').value, k = $('plKind').value, was = $('plStep').dataset.key; $('plStep').innerHTML = '<option value="">All</option>' + names.map(q => `<option value="${esc(q[0])}">${esc(q[1])}</option>`).join(''); $('plKind').innerHTML = '<option value="">All</option>' + kinds.map(q => `<option value="${esc(q)}">${esc(cap(q))}</option>`).join(''); $('plKind').parentNode.hidden = norway; if (was && was.startsWith(S.at)) { $('plStep').value = s; $('plKind').value = k; } if ($('plStep').selectedIndex < 0) $('plStep').value = ''; if ($('plKind').selectedIndex < 0) $('plKind').value = ''; $('plStep').dataset.key = key; }
    if (!$('plFindFold').open) return; if (!all) { put(out, all === null ? '<p class="np-none">The list could not be loaded.</p>' : '<p>Loading the list.</p>'); $('plSave').hidden = true; return; }
    const hits = found(all, $('plFind').value, $('plStep').value, $('plKind').value), name = Object.fromEntries(names), old = r => S.at === 'gb' && !recent(r) ? ' (old entry)' : ''; S.hits = hits; $('plSave').hidden = !hits.length;
    if (norway) hits.sort((a, b) => String(b[6] || '').localeCompare(String(a[6] || '')));
    put(out, `<p role="status">${n0(hits.length)} of ${n0(all.length)} fit.</p>` + (hits.length ? P.table(`${AREA[S.at].name}: ${norway ? 'the newest date' : 'the largest'} first`, ['Name', norway ? 'Place' : 'Kind', ...(norway ? [] : ['MW']), 'Status', S.at === 'us' ? 'Expected to run' : 'Date'], hits.slice(0, S.open).map(r => [esc(r[2] || 'No name given') + (r[7] && !norway ? `, ${esc(r[7])}` : ''), esc(norway ? r[7] : cap(r[3])), ...(norway ? [] : [r[4] == null ? 'not given' : r[4] < 10 ? r[4] : n0(r[4])]), esc(name[r[5]] || r[5]) + old(r), dated(r[6])])) : '') + (hits.length > S.open ? '<button type="button" class="np-btn" data-more>Show 100 more</button>' : ''));
  }

  /* ---------- the proof, folded ---------- */
  const z = v => (v ? n0(v) : '–'), table = (c, h, r) => P.table(c, h, r.map(q => q.map(esc)));
  const FOLD = {
    plNorway({ norway: N }) {
      const o = N.givenOld;
      return `<p>${many(o.stations, 'permission is', 'permissions are')} older than ${N.years} years (${o.withSize ? mw(o.mw) : 'no size'}). They may have run out, been given more time or been built. The register does not say, so they are not in the answer above. The same goes for ${many(N.waitingOld.stations, 'application')}.</p>` +
        table('Norway: every stage in the register', ['Stage', 'NVE’s word', 'Stations', 'With a size', 'MW'], N.codes.map(c => [c.name, c.nve, z(c.stations), z(c.withSize), z(c.mw)])) + '<p class="nl-src">Refused, withdrawn and unclear cases are in the table as well, so the column has no total.</p>';
    },
    plBritain({ britain: B }) {
      const s = (r, k) => [z(r[k].projects), z(r[k].mw)];
      return table(`Great Britain by kind, updated since ${month(B.cut)}`, ['Kind', 'Being built', 'MW', 'Permission', 'MW', 'Waiting', 'MW'], B.kinds.map(r => [cap(kind(r.kind)), ...s(r, 'building'), ...s(r, 'permission'), ...s(r, 'waiting')])) +
        table(`Listed as being built, not updated since before ${month(B.cut)}: the largest`, ['Project', 'Kind', 'MW', 'Updated'], B.buildingOld.largest.map(r => [clean(r.name), cap(kind(r.kind)), n0(r.mw), month(r.updated)])) +
        table('Great Britain: every stage in the register, whatever the date', ['Stage in the register', 'Projects', 'Power, MW', 'Storage, MW', 'No size'], B.stages.map(r => [r.name, z(r.projects), z(r.power.mw), z(r.storage.mw), z(r.noSize)])) +
        '<p class="nl-src">A project can stand with both power and storage. Hydrogen plants are counted as projects, but make a fuel and not power, so their size is in neither column. An old date does not prove that an entry is wrong.</p>';
    },
    plMethod({ norway: N, britain: B }) {
      return `<p>The figures are counted from the registers each time this site is built. The areas are never added together.</p>
<ul class="pl-list"><li>A station that stands several times in NVE’s register with the same case, name and stage counts once. The newest date is used.</li><li>Pumps are counted as stations, but use power, so their size is in no sum.</li><li>A British project that stands twice with the same name, kind, place and stage counts once, with its newest entry.</li><li>${N.years} years for Norway and ${B.years} years for Great Britain are our own limits, not rules of the registers.</li><li>${n0(B.outside || 0)} entries in the British file lie outside Great Britain and are left out.</li></ul>
<p>Norway: ${esc(N.attribution)}, <a href="${esc(N.source)}">register</a>, <a href="${esc(N.license)}">NLOD licence</a>, read on ${day(N.asOf)}. Great Britain: <a href="${esc(B.source)}">Renewable Energy Planning Database</a>, published ${day(B.published)}. ${esc(B.attribution)} <a href="${esc(B.license)}">Licence</a>. United States: <a href="https://www.eia.gov/electricity/data/eia860m/">EIA, Preliminary Monthly Electric Generator Inventory</a> (public domain). At sea: <a href="https://emodnet.ec.europa.eu/en/human-activities">EMODnet Human Activities</a>, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Map: Natural Earth.</p>
<p>Download: <a href="data/planned-projects-v1.json" download>the figures on this page</a>, <a href="data/energy-projects-v1.json" download>Norway’s register</a>, <a href="data/uk-repd-projects-v1.json" download>the British register</a>, <a href="data/planned-us-v1.json" download>the US list</a>, <a href="data/planned-sea-v1.json" download>the areas at sea</a>.</p>`;
    }
  };
  function folds() { for (const id in FOLD) { const d = $(id); if (d.open) put(d.querySelector('div'), S.sum ? FOLD[id](S.sum) : S.sum === null ? '<p>These figures could not be loaded.</p>' : '<p>Loading.</p>'); } }

  const ready = () => { if (S.sum !== undefined && L() !== undefined) document.body.dataset.ready = '1'; };
  function load(k) { if (S.list[k] !== undefined) return; S.list[k] = undefined; get(AREA[k].file).then(d => { const rows = d && (k === 'no' ? Array.isArray(d.projects) && norwayRows(d) : d.rows); S.list[k] = rows ? { d, rows, sums: sums(rows) } : null; draw(); ready(); }); }
  function pick(k) { if (!AREA[k]) return; S.at = k; S.open = 40; try { localStorage.setItem('energy-planned-country', { no: 'NO', gb: 'GB' }[k] || k); } catch { /* private window */ } const u = new URL(location.href); u.searchParams.set('area', k); history.replaceState(null, '', u); load(k); draw(); }
  function begin() { S.sum = undefined; for (const k in S.list) if (S.list[k] === null) delete S.list[k]; load(S.at); load('no'); get('planned-projects-v1.json').then(d => { S.sum = d && d.schema_version === 1 && d.norway && d.britain ? d : null; draw(); ready(); }); }
  for (const id in FOLD) $(id).addEventListener('toggle', folds); $('plFindFold').addEventListener('toggle', search);
  ['input', 'change'].forEach(t => ['plFind', 'plStep', 'plKind'].forEach(i => $(i).addEventListener(t, () => { S.open = 40; search(); }))); $('plForm').addEventListener('submit', e => e.preventDefault());
  addEventListener('pageshow', () => { $('plTop').value = S.at; search(); });   // the browser can put old choices back into the menus
  document.addEventListener('click', e => { const t = e.target.closest ? e.target : null; if (!t) return; if (t.closest('[data-more]')) { S.open += 100; const y = scrollY; search(); scrollTo({ top: y, behavior: 'instant' }); } if (t.closest('[data-again]')) { begin(); draw(); }
    if (t.closest('#plSave')) { const no = S.at === 'no', names = Object.fromEntries(no ? S.sum.norway.codes.map(c => [String(c.code), c.name]) : STEP); P.csv(`nordl-planned-${S.at}.csv`, ['name', 'place', 'kind', 'mw', 'status', 'date', 'source'], S.hits.map(r => [r[2], r[7] || '', r[3], r[4], names[r[5]] || r[5], r[6] || '', { no: 'NVE, NLOD', gb: 'DESNZ REPD, OGL v3.0', us: 'EIA-860M', sea: 'EMODnet, CC BY 4.0' }[S.at]])); } });
  { const h = location.hash.slice(1); if (h === 'plRegister') { $('plFindFold').open = true; setTimeout(() => $('find').scrollIntoView({ behavior: 'instant' }), 60); } else if ($(h) && $(h).tagName === 'DETAILS') $(h).open = true; }
  begin(); draw();
})(typeof window === 'object' ? window : globalThis);
