/* What is being built near me (near.html). Projects come from data/planned-near-v1.json (scripts/planned_projects.py), read again on the
   branch live-planned once its daily job runs; places from data/norway-places-v1.json. The place a visitor chooses or shares stays in the browser. */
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
    if (x.page === false) out.push(`NVE's map has this case, but NVE's website does not show it. ${x.step === 'building' ? 'We do not know why.' : 'It may be finished, or the permission may be out of use. We do not know.'}`);
    if (old(x)) out.push(`This status is more than ${OLD_YEARS} years old. We do not know if it is still planned.`);
    return out;
  }
  // an old entry says so: NVE keeps it, but that is no sign that somebody still means to build it
  const OLD_YEARS = 5, old = (x, now = Date.now()) => x.of !== 'plan' && x.step !== 'building' && !!x.since && now - Date.parse(x.since) > OLD_YEARS * 365.25 * 864e5;
  const many = (n, one, more) => `${n || 'no'} ${n === 1 ? one : more || one + 's'}`;
  // the answer in one sentence; what we did not find is not mentioned as a zero, and the two kinds are never added together
  function answer(rows, km, name) {
    const grid = rows.filter(r => r.x.of !== 'water').length;
    return `Within ${km} km of ${name} we found ${many(grid, 'grid project')} and ${many(rows.length - grid, 'planned water power station')}.`;
  }
  // how far the grid projects have come; together the parts are all of them
  function steps(rows) {
    const n = (...s) => rows.filter(r => r.x.of !== 'water' && s.includes(r.group)).length, be = k => k === 1 ? 'is' : 'are';
    const parts = [[n('building'), k => be(k) + ' being built'], [n('granted'), k => (k === 1 ? 'has' : 'have') + ' permission'], [n('decided'), k => (k === 1 ? 'was' : 'were') + ' decided after an appeal'],
      [n('stands'), () => 'may already be finished'], [n('applied', 'early'), k => be(k) + ' only applied for or planned']].filter(p => p[0]).map(([k, w]) => `${k} ${w(k)}`);
    return parts.length ? `Grid projects: ${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0]}.` : '';
  }
  const years = x => x.ready ? `Work expected to end ${x.ready[0] === x.ready[1] ? 'in ' + x.ready[0] : `between ${x.ready[0]} and ${x.ready[1]}`}, says the grid company` : '';
  if (typeof module !== 'undefined' && module.exports) { module.exports = { near, far, toPath, inside, stands, facts, notes, years, old, answer, steps, inNorway, STEPS }; return; }

  const LIVE = 'https://raw.githubusercontent.com/LordOftheIdiot5/energy/live-planned/planned-near-v1.json', FIRST = 8;
  const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const date = s => new Date(s.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const good = d => { if (!d || d.schemaVersion !== 1 || !Array.isArray(d.projects) || d.projects.length < 100) throw new Error('not whole'); return d; };
  // Files come through data-cache.js, like on the other pages: asked for again when one gets lost, and the page says so. The daily list gets one try
  // of 8 seconds; then the site's own copy. A daily list that has stood still for days is only used when it is newer than that copy.
  const age = d => (Date.now() - Date.parse(d.generated)) / 864e5, late = ms => new Promise((_, no) => setTimeout(() => no(new Error('late')), ms));
  const own = () => NordlData.json('data/planned-near-v1.json', { part: 'nrSay', what: 'the list of projects' }).then(good);
  async function list() {
    let live = null; try { live = good(await Promise.race([NordlData.json(LIVE, { tries: 1 }), late(8000)])); } catch { /* the site's copy */ }
    if (live && age(live) < 3) return live;
    if (!live) return own();
    const mine = await Promise.race([own(), late(8000)]).catch(() => null); return mine && age(mine) < age(live) ? mine : live;
  }
  let data = null, places = [], here = null, all = new Set(), lost = false;      // here: { at, name, own }: own when it is the visitor's own position
  const label = p => `${p[0]}, ${p[1]}`, reach = () => +$('#nrFar').value;

  /* ---------- the map: every project in the list, coloured by how far it has come, and a ring around the chosen place ---------- */
  const project = NordlLivingMap.project, COLOUR = { building: '#59e5bd', granted: '#ffd36b', decided: '#c9a6ff', applied: '#7fb8ff', early: '#a9bfd6', stands: '#7d8ea1' }, NORWAY = [...project(16.5, 65.2), 1.75];
  const LAYERS = ['stands', 'early', 'applied', 'decided', 'granted', 'building'];   // what is being built lies on top
  let marks = [], ring = [];
  const group = x => stands(x) ? 'stands' : x.step, title = Object.fromEntries(STEPS.map(s => [s[0], s[1]]));
  const tip = x => `<b>${esc(x.name)}</b>${esc(title[group(x)])}${x.of === 'water' ? `. Water power${x.mw ? `, ${x.mw} MW` : ''}` : x.kv.length ? `. ${x.kv.join(' and ')} kV` : ''}`;
  const pairs = a => { const o = []; for (let i = 0; i < a.length; i += 2) o.push([a[i] / 1000, a[i + 1] / 1000]); return o; };
  function draws(x) {      // a plan's area is drawn as its outline: nobody has said where inside it something will stand
    const colour = COLOUR[group(x)], html = tip(x), dot = at => { const path = [at, [at[0] + 4e-4, at[1]]]; return [{ kind: 'line', path, colour: '#04101c', width: 6.4, html: '', back: true }, { kind: 'line', path, colour, width: 4.6, html }]; };   // a very short line with round ends: a plain dot that keeps its colour where many lie close
    return (x.area || x.at).flatMap(a => { const p = pairs(a); return p.length < 2 ? dot(p[0]) : [{ kind: 'line', path: x.area ? [...p, p[0]] : p, colour, width: x.area ? .8 : 1.4, html }, ...(x.area ? [] : dot(p[p.length >> 1]))]; });
  }
  function circle(at, km) { const p = []; for (let i = 0; i <= 72; i++) { const a = i / 36 * Math.PI, lat = at[1] + km * Math.cos(a) / 110.57; p.push([at[0] + km * Math.sin(a) / (111.32 * Math.cos(lat * Math.PI / 180)), lat]); } return p; }
  const inReach = () => here && inNorway(here.at);
  const spot = () => inReach() ? [...project(...here.at), { 10: 14, 25: 11, 50: 6.5 }[reach()] || 8] : NORWAY;
  const counts = rows => { const n = s => rows.filter(r => s.includes(r.group)).length; return [[n(['building']), 'being built'], [n(['granted', 'decided']), 'have permission, or were decided after an appeal'], [n(['applied', 'early']), 'applied for or early plans'], [n(['stands']), 'may already be finished']].filter(q => q[0]).map(([k, t]) => [k.toLocaleString('en-GB'), '', t]); };
  function say() {
    const T = 'What is being built near you'; if (!data) return { title: T, lead: lost ? 'The list of projects did not load.' : 'Loading the projects.' };
    const rows = inReach() ? near(data.projects, here.at, reach()) : data.projects.map(x => ({ x, group: group(x) })), grid = rows.filter(r => r.x.of !== 'water');
    if (inReach()) return { title: T, lead: answer(rows, reach(), here.own ? 'where you are' : 'the middle of ' + here.name), figs: counts(grid), fresh: grid.length ? 'The figures count power lines and substations. From NVE, ' + date(data.generated) + '.' : '' };
    return { title: T, lead: `In all of Norway the list has ${many(grid.length, 'grid project')} and ${many(rows.length - grid.length, 'planned water power station')}. Choose a place to see what is close to you.`, figs: counts(grid), fresh: 'The figures count power lines and substations. From NVE, ' + date(data.generated) + '.' };
  }
  const frame = NordlMapFrame.create(document.getElementById('top'), { label: 'Projects near a place in Norway', detail: false, codes: () => [],
    views: { near: { name: 'Projects', layers: ['projects'], at: NORWAY, say } },
    extra: { projects: { name: 'Projects', marks: () => [...marks, ...ring], key: STEPS.map(s => [COLOUR[s[0]], s[1]]), note: 'A line is a power line or the outline of a plan. A dot is a station, or stands on a line so that it can be found. Several lines for one project can be routes to choose between.' } },
    country: () => ({ now: false }), lost: () => lost ? '<p>The list of projects did not load.</p>' : '' });
  // the card on the map: the page is about Norway only, so it asks for the municipality and not for a country
  $('.nl-m-card').insertAdjacentHTML('afterbegin', '<form class="nr-top" id="nrTopForm"><label for="nrTop">Choose your municipality</label><input id="nrTop" list="nrPlaces" autocomplete="off" placeholder="For example Sogndal"><button type="submit">Show it on the map</button><p id="nrTopSay" role="status">The list covers Norway only.</p></form>');
  function toMap() { ring = inReach() ? [{ kind: 'line', path: circle(here.at, reach()), colour: '#ffffff', width: 2, html: '' }, { at: here.at, kind: 'dot', size: 3, colour: '#ffffff', html: `<b>${here.own ? 'Where you are' : esc(here.name)}</b>` }] : []; frame.update(); if (frame.map) frame.map.look(spot()); }

  /* ---------- the lists ---------- */
  const link = x => x.page === false ? `<small>Case number ${esc(x.case)} at NVE, without a page of its own.</small>` : x.page === null ? `<a href="https://www.nve.no/konsesjon/konsesjonssaker/" target="_blank" rel="noopener">NVE's list of cases</a> <small>Case number ${esc(x.case)}</small>` : /^https:\/\/(www|plannett)\.nve\.no\//.test(x.link) ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${x.of === 'plan' ? 'Find the plan at NVE' : 'See the case at NVE'}</a> <small>${x.of === 'plan' ? 'Plan' : 'Case'} number ${esc(x.case || x.id.slice(1))}</small>` : '';
  const card = r => `<li class="nr-item" style="--c:${COLOUR[r.group]}"><h4 lang="no">${esc(r.x.name)}</h4><p class="nr-tags"><span class="nr-tag">${r.group === 'building' ? '' : 'Planned · '}${esc(r.x.status)}</span>${r.x.since ? ` <small>${r.x.of === 'plan' ? 'updated' : 'since'} ${date(r.x.since)}</small>` : ''}</p>
    <p>${facts(r).map(esc).join(' · ')}</p>${r.x.owner ? `<p>Owner: ${esc(r.x.owner)}</p>` : '<p>Owner: not shown, since it is not clearly a company</p>'}${years(r.x) ? `<p>${esc(years(r.x))}</p>` : ''}${notes(r.x).map(n => `<p class="nr-note">${esc(n)}</p>`).join('')}<p>${link(r.x)}</p></li>`;
  function groups(rows, id) {
    return STEPS.map(([step, title, why]) => { const mine = rows.filter(r => r.group === step); if (!mine.length) return ''; const key = id + step, open = all.has(key), list = `<p class="nr-why">${why}</p><ul class="nr-list">${(open ? mine : mine.slice(0, FIRST)).map(card).join('')}</ul>${mine.length > FIRST ? `<button type="button" class="np-btn" data-all="${key}" aria-expanded="${open}">${open ? 'Show fewer' : `Show all ${mine.length}`}</button>` : ''}`;
      return step === 'stands' ? `<details class="nr-group np-fold" ${open ? 'open' : ''}><summary><span>${title} <span class="nr-count">${mine.length}</span></span></summary><div>${list}</div></details>` : `<div class="nr-group"><h3>${title} <span class="nr-count">${mine.length}</span></h3>${list}</div>`; }).join('');
  }
  function draw() {
    const box = $('#nrOut'); if (!data) return; toMap(); $('#nrMore').textContent = ''; $('#nrSave').hidden = true;
    if (!here) { box.innerHTML = ''; $('#nrSay').textContent = 'Choose a place to see the list.'; return; }
    if (!inNorway(here.at)) { box.innerHTML = ''; $('#nrSay').textContent = 'This list covers Norway only. Choose a municipality in Norway.'; return; }
    const rows = near(data.projects, here.at, reach()), grid = rows.filter(r => r.x.of !== 'water'), water = rows.filter(r => r.x.of === 'water');
    $('#nrSay').textContent = answer(rows, reach(), here.own ? 'where you are' : 'the middle of ' + here.name); $('#nrMore').textContent = steps(rows); $('#nrSave').hidden = !rows.length;
    const none = (what, why) => `<p>We found no ${what} here. That does not prove that nothing is planned${why}. Try a longer distance.</p>`;
    box.innerHTML = `<section class="nl-band nl-soft" id="grid"><div class="nl-in"><h2>Power lines and substations</h2>${grid.length ? groups(grid, 'g') : none('grid projects', ': small local lines do not need a case at NVE')}</div></section><section class="nl-band" id="water"><div class="nl-in"><h2>Water power stations</h2><p>Planned, not built. The same stations are counted on <a href="planned-projects.html">Planned projects</a>, so do not add the two numbers.</p>${water.length ? groups(water, 'w') : none('water power plans', '')}</div></section>`;
  }
  function choose(next) { here = next; $('#nrTop').value = next && !next.own ? next.name : ''; $('#nrTopSay').textContent = 'The list is below the map.'; all = new Set(); const u = new URL(location); u.searchParams.delete('place'); if (next && !next.own) u.searchParams.set('place', next.name); u.searchParams.set('km', $('#nrFar').value); history.replaceState(null, '', u); draw(); }
  function typed(loud) {
    const v = $('#nrPlace').value.trim().toLowerCase(), hits = places.filter(p => label(p).toLowerCase() === v || p[0].toLowerCase() === v), some = hits.length ? hits : v.length > 2 ? places.filter(p => p[0].toLowerCase().startsWith(v)) : [];
    if (some.length === 1) { $('#nrPlace').value = label(some[0]); choose({ at: [some[0][2], some[0][3]], name: label(some[0]) }); return; }
    if (loud) $('#nrSay').textContent = some.length > 1 ? `More than one municipality fits: ${some.slice(0, 6).map(label).join('; ')}. Choose one from the list.` : 'We do not know that municipality. Choose one from the list.', $('#nrTopSay').textContent = $('#nrSay').textContent;
  }
  function mine() {
    if (!navigator.geolocation) { $('#nrSay').textContent = 'This browser cannot say where you are. Choose a municipality.'; return; }
    $('#nrSay').textContent = 'Asking the browser where you are…';
    navigator.geolocation.getCurrentPosition(g => { $('#nrPlace').value = ''; choose({ at: [g.coords.longitude, g.coords.latitude], name: '', own: true }); }, () => { $('#nrSay').textContent = 'The browser did not say where you are. Choose a municipality.'; }, { timeout: 15000, maximumAge: 600000 });
  }
  function save() {      // no position in the file, only the distances
    NordlParts.csv('nordl-projects-near-me.csv', ['name', 'kind', 'step', 'status', 'since', 'owner', 'kv', 'mw', 'km_away', 'case', 'source'], near(data.projects, here.at, reach()).map(r => [r.x.name, { grid: 'grid', plan: 'grid plan', water: 'water power' }[r.x.of], title[r.group], r.x.status, r.x.since || '', r.x.owner || '', r.x.kv.join(' '), r.x.mw == null ? null : r.x.mw, Math.round(r.km * 10) / 10, r.x.case || r.x.id.slice(1), 'NVE, NLOD 1.0']));
  }
  async function start() {
    const q = new URLSearchParams(location.search), km = q.get('km'); if ([...$('#nrFar').options].some(o => o.value === km)) $('#nrFar').value = km;
    $('#nrSay').textContent = 'Loading the projects…'; $('#nrAgain').hidden = true; lost = false;
    try {
      const [d, p] = await Promise.all([list(), NordlData.json('data/norway-places-v1.json', { part: 'nrSay', what: 'the municipalities' })]);
      data = d; places = p.places; marks = LAYERS.flatMap(s => d.projects.filter(x => group(x) === s)).flatMap(draws); marks = [...marks.filter(m => m.back), ...marks.filter(m => !m.back)]; $('#nrPlaces').innerHTML = places.map(x => `<option value="${esc(label(x))}"></option>`).join('');
      const days = Math.floor(age(d)), when = date(d.generated);
      $('#nrWhen').textContent = `From NVE's own lists, read on ${when}.${days > 3 ? ` That is ${days} days ago: newer projects are missing.` : ''}`; $('#nrWhen').hidden = false;
      $('#nrSource').innerHTML = `Source: ${esc(d.source)}, <a href="https://data.norge.no/nlod/no/1.0" target="_blank" rel="noopener">${esc(d.license)}</a>. ${esc(d.changed)} Municipalities: ${esc(p.source)}, ${esc(p.license)}. Map: Natural Earth.`;
      $('#nrLeft').innerHTML = Object.entries(d.leftOut).map(([k, n]) => `<li>${n.toLocaleString('en-GB')} ${esc(k)}</li>`).join('');
      if (q.get('place')) $('#nrPlace').value = q.get('place'); if ($('#nrPlace').value) { typed(true); if (!here) toMap(); } else draw();
    } catch { lost = true; frame.update(); $('#nrSay').textContent = 'The list did not load.'; $('#nrAgain').hidden = false; }
  }
  $('#nrPlace').addEventListener('change', () => typed(true)); $('#nrPlace').addEventListener('input', () => { if (places.some(p => label(p) === $('#nrPlace').value)) typed(false); });
  const top = loud => { $('#nrPlace').value = $('#nrTop').value; typed(loud); };
  $('#nrTopForm').addEventListener('submit', e => { e.preventDefault(); top(true); }); $('#nrTop').addEventListener('change', () => top(true)); $('#nrTop').addEventListener('input', () => { if (places.some(p => label(p) === $('#nrTop').value)) top(false); });
  $('#nrForm').addEventListener('submit', e => { e.preventDefault(); typed(true); }); $('#nrMine').addEventListener('click', mine); $('#nrAgain').addEventListener('click', start); $('#nrSave').addEventListener('click', save);
  $('#nrFar').addEventListener('change', () => { if (here) choose(here); });
  $('#nrOut').addEventListener('click', e => { const b = e.target.closest('[data-all]'); if (!b) return; const k = b.dataset.all; all.has(k) ? all.delete(k) : all.add(k); const y = scrollY; draw(); scrollTo({ top: y, behavior: 'instant' }); const again = document.querySelector(`[data-all="${k}"]`); if (again) again.focus({ preventScroll: true }); });
  start().then(() => { document.body.dataset.ready = '1'; });
})();
