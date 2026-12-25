/* The Planned projects page, answer first: what is planned in Norway or in Great Britain, and how far it has come. The two registers are
 * never added together. Every figure comes from data/planned-projects-v1.json, which scripts/planned_summary.py counts from the
 * registers at each site build; no figure stands in this file. A plan is never called built, and old entries are said to be old.
 * Norway's register with search and map (infrastructure.js, project-atlas.js) stands folded below and loads when it is opened.
 * The functions at the top draw nothing, so node can test them. */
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
  const api = { size, power, giants, day, month, mw, gw, kind, clean };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  /* ---------- the page ---------- */
  const $ = id => document.getElementById(id), box = $('news'), sel = $('plCountry'); if (!box || !sel) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FILE = 'data/planned-projects-v1.json', KEY = 'energy-planned-country', S = { sum: undefined, at: 'NO' };
  try { if (localStorage.getItem(KEY) === 'GB') S.at = 'GB'; } catch { /* private window: not remembered */ }
  sel.value = S.at;

  const card = (h, big, text) => `<div class="pa-card"><h3>${h}</h3><p class="pl-n"><b>${big}</b></p><p>${text}</p></div>`;
  function norway(N) {
    const w = N.waiting, big = w.largest.map(r => `${esc(clean(r.name))} (${n0(r.mw)} MW)`), top = N.given.largest[0], early = [N.notice, N.draft], L = N.notice.largest[0];
    return `<h2 id="plTitle">Planned water power in Norway</h2><p class="pa-when">NVE\u2019s register on ${day(N.asOf)}</p>
<p class="pa-big"><b>${n0(w.stations)}</b> <span>${w.stations === 1 ? 'station waits' : 'stations wait'} for a decision</span></p>
<p class="pa-kwh">${size(w)}.${big.length ? ` The largest: ${join(big)}.` : ''}</p>
<p class="pa-level"><b>Planned does not mean built.</b> Some of them replace or extend an old station, so this is not all new power. ${N.building.stations ? `${many(N.building.stations, 'station is', 'stations are')} listed as being built.` : 'The register lists no station as being built.'}</p>
<div class="pa-cards">${card(`Permission in the last ${N.years} years`, many(N.given.stations, 'station'), `${size(N.given)}.${top ? ` The largest is ${esc(clean(top.name))}, ${mw(top.mw)}, on ${day(top.date)}.` : ''}`)}
${card('Early plans, no application yet', many(early[0].stations + early[1].stations, 'station'), `${n0(N.notice.stations)} have sent NVE a notice, <b>${mw(N.notice.mw)}</b>${L ? `, the largest ${esc(clean(L.name))} with ${mw(L.mw)}` : ''}. ${n0(N.draft.stations)} have a draft application, <b>${mw(N.draft.mw)}</b>.`)}
${card(`Decided in ${N.year}`, many(N.givenYear.stations + N.refusedYear.stations, 'station'), `${n0(N.givenYear.stations)} got permission, ${n0(N.refusedYear.stations)} ${N.refusedYear.stations === 1 ? 'was' : 'were'} refused.`)}</div>
<p class="pa-small">Only water power, because NVE\u2019s register behind this page holds only water power. Norway\u2019s plans for wind, sun and the grid are not here.</p>`;
  }
  function britain(B) {
    const b = B.building, o = B.buildingOld, top = b.largest[0], since = month(B.cut);
    return `<h2 id="plTitle">Being built in Great Britain</h2><p class="pa-when">The government\u2019s planning register, ${month(B.release + '-01')}</p>
<p class="pa-big"><b>${n0(b.projects)}</b> <span>projects are reported as being built</span></p>
<p class="pa-kwh">${cap(power(b))}.${top ? ` The largest is ${esc(clean(top.name))}, ${esc(kind(top.kind))}, ${mw(top.mw)}.` : ''}</p>
<p class="pa-level"><b>Only entries updated since ${since}.</b> ${n0(o.projects)} more are listed as being built, but nobody has updated them since before then. Some may be finished. ${esc(giants(o))}</p>
<div class="pa-cards">${card('Permission, not reported as started', many(B.permission.projects, 'project'), `${cap(power(B.permission))}. Not every one of them will be built.`)}
${card('Waiting for a decision', many(B.waiting.projects, 'project'), `${cap(power(B.waiting))}.`)}</div>
<p class="pa-small">Power stations and storage, without the grid. ${n0(b.noSize)}, ${n0(B.permission.noSize)} and ${n0(B.waiting.noSize)} of these projects give no size. Northern Ireland is not included. Storage holds power and makes none, so the two are not added.</p>`;
  }
  const MONEY = { USDm: 'USD', CADm: 'CAD', EURm: 'EUR', SEKm: 'SEK', GBPm: 'GBP', NOKm: 'NOK' };
  function why(D) {
    const F = D.factories.rows, paid = F.filter(r => r.amount), top = paid.find(r => MONEY[r.amount[1]]);
    return `<h3>What belongs to it</h3><dl><div><dt>What it costs</dt><dd>We have no cost figures for these projects.${paid.length ? ` What we do have is ${many(F.length, 'factory', 'factories')} for grid equipment, ${n0(paid.length)} with an amount${top ? `, such as ${esc(top.company)} in ${esc(top.place)}: ${n0(top.amount[0])} million ${MONEY[top.amount[1]]}${top.target ? `, planned for ${esc(top.target)}` : ''}` : ''}.<small>The amounts are in different currencies and of different kinds, so there is no total. <a href="grid-supply.html#manufacturing-projects">See the factories</a></small>` : ''}</dd></div>
<div><dt>Where they are</dt><dd>${S.at === 'NO' ? '<a href="#news" data-pl-open="plRegister">Find a station on the map or in the register</a><small>Places are approximate. Private owners are not shown.</small>' : '<a href="map.html">See each British project on the world map</a><small>One point a project, as in the register.</small>'}</dd></div></dl>`;
  }

  const table = (caption, head, rows) => `<div class="wa-scroll" tabindex="0" role="region" aria-label="${esc(caption)}"><table><caption>${esc(caption)}</caption><thead><tr>${head.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
  const z = v => (v ? n0(v) : '\u2013');
  const FOLD = {
    plNorway({ norway: N }) {
      const o = N.givenOld;
      return `<p class="sub">${many(o.stations, 'permission is', 'permissions are')} older than ${N.years} years (${o.withSize ? mw(o.mw) : 'no size'}). They may have run out, been given more time or been built. The register does not say, so they are not in the answer above. The same goes for ${many(N.waitingOld.stations, 'application')}.</p>` +
        table('Norway: every stage in the register', ['Stage', 'NVE\u2019s word', 'Stations', 'With a size', 'MW'], N.codes.map(c => [c.name, c.nve, z(c.stations), z(c.withSize), z(c.mw)])) +
        '<p class="sub">Refused, withdrawn and unclear cases are in the table as well, so the column has no total.</p>';
    },
    plBritain({ britain: B }) {
      const s = (r, k) => [z(r[k].projects), z(r[k].mw)], big = (k, t) => table(t, ['Project', 'Kind', 'MW', 'Updated'], B[k].largest.map(r => [clean(r.name), cap(kind(r.kind)), n0(r.mw), month(r.updated)]));
      return table(`Great Britain by kind, updated since ${month(B.cut)}`, ['Kind', 'Being built', 'MW', 'Permission', 'MW', 'Waiting', 'MW'], B.kinds.map(r => [cap(kind(r.kind)), ...s(r, 'building'), ...s(r, 'permission'), ...s(r, 'waiting')])) +
        big('buildingOld', `Listed as being built, not updated since before ${month(B.cut)}: the largest`) +
        table('Great Britain: every stage in the register, whatever the date', ['Stage in the register', 'Projects', 'Power, MW', 'Storage, MW', 'No size'], B.stages.map(r => [r.name, z(r.projects), z(r.power.mw), z(r.storage.mw), z(r.noSize)])) +
        '<p class="sub">A project can stand with both power and storage. Hydrogen plants are counted as projects, but make a fuel and not power, so their size is in neither column. An old date does not prove that an entry is wrong.</p>';
    },
    plMethod({ norway: N, britain: B }) {
      return `<p>The figures are counted from the two registers each time this site is built. Norway and Great Britain are never added together.</p>
<ul><li>A station that stands several times in NVE\u2019s register with the same case, name and stage counts once. The newest date is used.</li><li>Pumps are counted as stations, but use power, so their size is in no sum.</li><li>A British project that stands twice with the same name, kind, place and stage counts once, with its newest entry.</li><li>${N.years} years for Norway and ${B.years} years for Great Britain are our own limits, not rules of the registers.</li><li>${n0(B.outside || 0)} entries in the British file lie outside Great Britain and are left out.</li></ul>
<p class="sub">Norway: ${esc(N.attribution)}, <a href="${esc(N.source)}">register</a>, <a href="${esc(N.license)}">NLOD licence</a>, read on ${day(N.asOf)}. Great Britain: <a href="${esc(B.source)}">Renewable Energy Planning Database</a>, published ${day(B.published)}. ${esc(B.attribution)} <a href="${esc(B.license)}">Licence</a>.</p>
<p class="sub">Download: <a href="${FILE}" download>the figures on this page</a> \u00b7 <a href="data/energy-projects-v1.json" download>Norway\u2019s register</a> \u00b7 <a href="data/uk-repd-projects-v1.json" download>the British register</a></p>`;
    }
  };
  function put(e, html) {   // changed parts only, and the keyboard keeps its place
    if (e.dataset.was === html) return; const a = document.activeElement, i = e.contains(a) ? [...e.querySelectorAll('a,button')].indexOf(a) : -1;
    e.innerHTML = html; e.dataset.was = html; if (i >= 0) { const b = e.querySelectorAll('a,button')[i]; if (b) b.focus({ preventScroll: true }); }
  }
  function folds() { for (const id in FOLD) { const d = $(id); if (d.open) put(d.querySelector('div'), S.sum ? FOLD[id](S.sum) : S.sum === null ? '<p>These figures could not be loaded.</p>' : '<p>Loading\u2026</p>'); } }
  function draw() {
    if (box.hidden) return;
    if (S.sum === undefined) { S.sum = false; const got = d => { S.sum = d && d.schema_version === 1 && d.norway && d.britain ? d : null; draw(); }; NordlData.load(FILE, got).then(got); }
    const D = S.sum;
    put($('plAnswer'), D ? (S.at === 'NO' ? norway(D.norway) : britain(D.britain)) : '<h2 id="plTitle">Planned projects</h2>' + (D === null ? '<p class="pa-miss"><b>The figures could not be loaded.</b> They exist, but did not reach this page.</p><button type="button" class="pa-again" data-load-again>Try again</button>' : '<p class="sub">Loading the registers\u2026</p>'));
    put($('plWhy'), D ? why(D) : ''); folds();
  }
  sel.addEventListener('change', () => { S.at = sel.value; try { localStorage.setItem(KEY, S.at); } catch { /* private window */ } draw(); });
  for (const id in FOLD) $(id).addEventListener('toggle', folds);
  document.addEventListener('click', e => { const t = e.target.closest ? e.target : null; if (!t) return; const f = t.closest('[data-pl-open]'); if (f) { e.preventDefault(); const d = $(f.dataset.plOpen); d.open = true; setTimeout(() => d.scrollIntoView({ behavior: 'instant' }), 60); } });
  NordlData.when(['news'], draw);
})(typeof window === 'object' ? window : globalThis);
