/* What is being built near me (near.html). Projects come from data/planned-near-v1.json (scripts/planned_projects.py), read again every day on the
   branch live-planned; places from data/norway-places-v1.json. The place a visitor chooses or shares stays in the browser. */
(() => {
  'use strict';
  const STEPS = [['building', 'Being built', 'The grid company says that it is being carried out or finished.'], ['granted', 'Permission given', 'NVE has said yes. We do not know if the work has started.'], ['decided', 'Decided after an appeal', 'The appeal is over. Open the case to see if the answer was yes.'],
    ['applied', 'Applied for', 'NVE has not decided yet, or the decision has been appealed.'], ['early', 'Early plans', 'Nothing has been applied for yet, and plans change.'], ['stands', 'May already be finished', 'There is a permission, but our map already has a line or substation in the same place. The work can be finished, or new things can come beside or instead of the old ones.']];
  const flat = (a, b) => { const k = 111.32 * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180); return [(a[0] - b[0]) * k, (a[1] - b[1]) * 110.57]; };
  // km from p to a path of lon, lat, lon, lat... in thousandths of a degree
  function toPath(p, path) {
    let best = Infinity, last = null;
    for (let i = 0; i < path.length; i += 2) {
      const q = flat([path[i] / 1000, path[i + 1] / 1000], p);
      if (last) { const dx = q[0] - last[0], dy = q[1] - last[1], n = dx * dx + dy * dy, t = n ? Math.max(0, Math.min(1, -(last[0] * dx + last[1] * dy) / n)) : 0; best = Math.min(best, Math.hypot(last[0] + t * dx, last[1] + t * dy)); }
      else best = Math.min(best, Math.hypot(q[0], q[1]));
      last = q;
    }
    return best;
  }
  const inside = (p, rings) => { let n = false; for (const r of rings) for (let i = 0; i < r.length; i += 2) { const j = i ? i - 2 : r.length - 2, x = p[0] * 1000, y = p[1] * 1000; if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) n = !n; } return n; };
  const far = (p, x) => x.area ? inside(p, x.area) ? 0 : Math.min(...x.area.map(r => toPath(p, r))) : Math.min(...x.at.map(r => toPath(p, r)));
  const stands = x => (x.step === 'granted' || x.step === 'decided') && (x.stands >= 80 || !!x.old);
  // the projects within km of p, each with its distance and its group, the nearest first
  const near = (all, p, km) => all.map(x => ({ x, km: far(p, x), group: stands(x) ? 'stands' : x.step })).filter(r => r.km <= km).sort((a, b) => a.km - b.km || a.x.name.localeCompare(b.x.name));
  const inNorway = p => p[0] > 4 && p[0] < 31.5 && p[1] > 57.5 && p[1] < 71.5;
  const where = km => km < 1 ? 'less than 1 km away' : km < 10 ? `about ${km.toFixed(1)} km away` : `about ${Math.round(km)} km away`;
  function facts(r) {
    const x = r.x, out = [x.area && r.km === 0 ? 'In the area drawn for this plan' : x.area ? `The area of the plan is ${where(r.km)}` : x.routes ? `Nearest possible route is ${where(r.km)}` : where(r.km).replace(/^./, c => c.toUpperCase())];
    if (x.has.length) out.push(x.has.map(h => ({ line: 'overhead line', cable: 'underground cable', 'sea cable': 'sea cable', station: 'substation or other station' })[h]).join(', ').replace(/^./, c => c.toUpperCase()));
    if (x.kv.length) out.push(x.kv.map(v => String(v)).join(' and ') + ' kV');
    if (x.of === 'water') out.push(x.mw ? `${x.mw} MW` : 'Size not given');
    return out;
  }
  function notes(x) {
    const out = [];
    if (x.routes) out.push('Several possible routes are drawn. Not all of them will be built.');
    if (x.of !== 'water' && x.stands == null && !x.old && (x.step === 'granted' || x.step === 'decided')) out.push('We could not check if it is already built.');
    if (x.step === 'building' && x.stands >= 80) out.push('Our map already has a line or substation here. The work may be finished, or it changes what stands there.');
    if (x.of === 'grid' && (x.step === 'granted' || x.step === 'decided') && x.stands >= 20 && x.stands < 80) out.push(`On about ${x.stands}% of the way, a line with this voltage already stands.`);
    return out;
  }
  const years = x => x.ready ? `Work expected to end ${x.ready[0] === x.ready[1] ? 'in ' + x.ready[0] : `between ${x.ready[0]} and ${x.ready[1]}`}, says the grid company` : '';
  if (typeof module !== 'undefined' && module.exports) { module.exports = { near, far, toPath, inside, stands, facts, notes, years, inNorway, STEPS }; return; }

  const LIVE = 'https://raw.githubusercontent.com/LordOftheIdiot5/energy/live-planned/planned-near-v1.json', FIRST = 8;
  const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const date = s => new Date(s.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const read = async (u, ms) => { const r = await fetch(u, { cache: 'no-cache', signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); };
  const good = d => { if (!d || d.schemaVersion !== 1 || !Array.isArray(d.projects) || d.projects.length < 100) throw new Error('not whole'); return d; };
  let data = null, places = [], here = null, all = new Set();      // here: { at, name, own }: own when it is the visitor's own position
  const label = p => `${p[0]}, ${p[1]}`;
  const link = x => /^https:\/\/(www|plannett)\.nve\.no\//.test(x.link) ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${x.of === 'plan' ? 'Find the plan at NVE' : 'See the case at NVE'} ↗</a> <small>${x.of === 'plan' ? 'Plan' : 'Case'} number ${esc((/id=(\d+)/.exec(x.link) || [, x.id.slice(1)])[1])}</small>` : '';
  const card = r => `<li class="nr-item"><h4 lang="no">${esc(r.x.name)}</h4><p class="nr-tags"><span class="nr-tag">${r.group === 'building' ? '' : 'Planned · '}${esc(r.x.status)}</span>${r.x.since ? ` <small>${r.x.of === 'plan' ? 'updated' : 'since'} ${date(r.x.since)}</small>` : ''}</p>
    <p>${facts(r).map(esc).join(' · ')}</p>${r.x.owner ? `<p>Owner: ${esc(r.x.owner)}</p>` : '<p>Owner: not a company we can name</p>'}${years(r.x) ? `<p>${esc(years(r.x))}</p>` : ''}${notes(r.x).map(n => `<p class="nr-note">${esc(n)}</p>`).join('')}<p>${link(r.x)}</p></li>`;
  function groups(rows, id) {
    return STEPS.map(([step, title, why]) => { const mine = rows.filter(r => r.group === step); if (!mine.length) return ''; const key = id + step, open = all.has(key), list = `<p class="nr-why">${why}</p><ul class="nr-list">${(open ? mine : mine.slice(0, FIRST)).map(card).join('')}</ul>${mine.length > FIRST ? `<button type="button" class="en-button" data-all="${key}" aria-expanded="${open}">${open ? 'Show fewer' : `Show all ${mine.length}`}</button>` : ''}`;
      return step === 'stands' ? `<details class="nr-group" ${open ? 'open' : ''}><summary>${title} <span>${mine.length}</span></summary>${list}</details>` : `<div class="nr-group"><h3>${title} <span>${mine.length}</span></h3>${list}</div>`; }).join('');
  }
  function draw() {
    const box = $('#nrOut'), km = +$('#nrFar').value; if (!data) return;
    if (!here) { box.innerHTML = ''; $('#nrSay').textContent = 'Choose a place to see the list.'; return; }
    if (!inNorway(here.at)) { box.innerHTML = ''; $('#nrSay').textContent = 'This list covers Norway only. Choose a municipality in Norway.'; return; }
    const rows = near(data.projects, here.at, km), grid = rows.filter(r => r.x.of !== 'water'), water = rows.filter(r => r.x.of === 'water'), n = s => grid.filter(r => r.group === s).length;
    $('#nrSay').textContent = `Within ${km} km of ${here.own ? 'where you are' : 'the middle of ' + here.name}: ${grid.length || 'no'} grid project${grid.length === 1 ? '' : 's'}${grid.length ? ` (${n('building')} being built, ${n('granted')} with permission)` : ''} and ${water.length || 'no'} water power station${water.length === 1 ? '' : 's'} planned.`;
    const none = (what, why) => `<p>We found no ${what} here. That does not prove that nothing is planned${why}. Try a longer distance.</p>`;
    box.innerHTML = `<section class="panel" id="grid"><h2>Power lines and substations</h2>${grid.length ? groups(grid, 'g') : none('grid projects', ': small local lines do not need a case at NVE')}</section><section class="panel" id="water"><h2>Water power stations</h2><p>Planned, not built. Owners who are private people are not named.</p>${water.length ? groups(water, 'w') : none('water power plans', '')}</section>`;
  }
  function choose(next) { here = next; all = new Set(); const u = new URL(location); u.searchParams.delete('place'); if (next && !next.own) u.searchParams.set('place', next.name); u.searchParams.set('km', $('#nrFar').value); history.replaceState(null, '', u); draw(); }
  function typed(loud) {
    const v = $('#nrPlace').value.trim().toLowerCase(), hits = places.filter(p => label(p).toLowerCase() === v || p[0].toLowerCase() === v), some = hits.length ? hits : v.length > 2 ? places.filter(p => p[0].toLowerCase().startsWith(v)) : [];
    if (some.length === 1) { $('#nrPlace').value = label(some[0]); choose({ at: [some[0][2], some[0][3]], name: label(some[0]) }); return; }
    if (loud) $('#nrSay').textContent = some.length > 1 ? `More than one municipality fits: ${some.slice(0, 6).map(label).join('; ')}. Choose one from the list.` : 'We do not know that municipality. Choose one from the list.';
  }
  function mine() {
    if (!navigator.geolocation) { $('#nrSay').textContent = 'This browser cannot say where you are. Choose a municipality.'; return; }
    $('#nrSay').textContent = 'Asking the browser where you are…';
    navigator.geolocation.getCurrentPosition(g => { $('#nrPlace').value = ''; choose({ at: [g.coords.longitude, g.coords.latitude], name: '', own: true }); }, () => { $('#nrSay').textContent = 'The browser did not say where you are. Choose a municipality.'; }, { timeout: 15000, maximumAge: 600000 });
  }
  async function start() {
    const q = new URLSearchParams(location.search), km = q.get('km'); if ([...$('#nrFar').options].some(o => o.value === km)) $('#nrFar').value = km;
    $('#nrSay').textContent = 'Loading the projects…'; $('#nrAgain').hidden = true;
    try {
      const [d, p] = await Promise.all([read(LIVE, 8000).then(good).catch(() => read('data/planned-near-v1.json', 30000).then(good)), read('data/norway-places-v1.json', 30000)]);
      data = d; places = p.places; $('#nrPlaces').innerHTML = places.map(x => `<option value="${esc(label(x))}"></option>`).join('');
      const days = Math.floor((Date.now() - Date.parse(d.generated)) / 864e5);
      $('#nrSource').innerHTML = `Source: ${esc(d.source)}, <a href="https://data.norge.no/nlod/no/1.0" target="_blank" rel="noopener">${esc(d.license)} ↗</a>. ${esc(d.changed)} Municipalities: ${esc(p.source)}, ${esc(p.license)}.${days > 3 ? ` <b>This list is ${days} days old.</b>` : ''}`;
      $('#nrLeft').innerHTML = Object.entries(d.leftOut).map(([k, n]) => `<li>${n.toLocaleString('en-GB')} ${esc(k)}</li>`).join('');
      if (q.get('place')) $('#nrPlace').value = q.get('place'); if ($('#nrPlace').value) typed(true); else draw();
    } catch { $('#nrSay').textContent = 'The list did not load.'; $('#nrAgain').hidden = false; }
  }
  $('#nrPlace').addEventListener('change', () => typed(true)); $('#nrPlace').addEventListener('input', () => { if (places.some(p => label(p) === $('#nrPlace').value)) typed(false); });
  $('#nrForm').addEventListener('submit', e => { e.preventDefault(); typed(true); }); $('#nrMine').addEventListener('click', mine); $('#nrAgain').addEventListener('click', start);
  $('#nrFar').addEventListener('change', () => { if (here) choose(here); });
  $('#nrOut').addEventListener('click', e => { const b = e.target.closest('[data-all]'); if (!b) return; const k = b.dataset.all; all.has(k) ? all.delete(k) : all.add(k); draw(); const again = document.querySelector(`[data-all="${k}"]`); if (again) again.focus(); });
  start();
})();
