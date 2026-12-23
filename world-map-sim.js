/* Simulated map (map.html): an almost empty map to build on. The visitor places power stations, data centres, lines and more
   from our 3D symbols, moves, turns, sizes and removes them. The build lives on this device only (and in a file the visitor saves).
   Rule: real and simulated never mix. While this map is on, every real layer is hidden; while it is off, nothing built here is drawn.
   Sizes are the visitor's own numbers. The starting ones are examples and nothing is calculated from them beyond adding them up. */
(function () {
  'use strict';
  const KEEP = 'nordl-sim-v1', MAX = 200, CLOSE = 14.6, SHEET = [6, 6];   // picture sheet world-map-models.webp: columns, rows
  // kind, name, role in the totals, unit, starting size, group; in the order of the picture sheet
  const KINDS = [
    ['turbine', 'Wind farm', 'make', 'MW', 100, 'Make power'], ['offshore', 'Offshore wind farm', 'make', 'MW', 500, 'Make power'], ['solar', 'Solar park', 'make', 'MW', 50, 'Make power'],
    ['hydro', 'Hydro plant', 'make', 'MW', 100, 'Make power'], ['nuclear', 'Nuclear plant', 'make', 'MW', 1000, 'Make power'], ['smr', 'Small reactors', 'make', 'MW', 300, 'Make power'],
    ['gas', 'Gas plant', 'make', 'MW', 400, 'Make power'], ['coal', 'Coal plant', 'make', 'MW', 600, 'Make power'], ['bio', 'Bioenergy plant', 'make', 'MW', 50, 'Make power'],
    ['geothermal', 'Geothermal plant', 'make', 'MW', 50, 'Make power'], ['tidal', 'Tidal power', 'make', 'MW', 10, 'Make power'], ['battery', 'Battery park', 'store', 'MW', 50, 'Store power'],
    ['hydrogen', 'Hydrogen plant', 'use', 'MW', 20, 'Use power'], ['dam', 'Dam', '', '', null, 'Water'], ['substation', 'Substation', '', 'MVA', 300, 'Grid'],
    ['converter', 'HVDC converter', '', 'MW', 700, 'Grid'], ['pylon', 'Pylon', '', 'kV', 420, 'Grid'], ['platform', 'Offshore substation', '', 'MW', 500, 'Grid'],
    ['datacentre', 'Data centre', 'use', 'MW', 100, 'Use power'], ['factory', 'Factory', 'use', 'MW', 50, 'Use power'], ['town', 'Town', '', 'people', 10000, 'Use power'],
    ['charging', 'Charging station', 'use', 'MW', 2, 'Use power'], ['refinery', 'Refinery', '', 'barrels a day', 200000, 'Oil and gas'], ['lng', 'LNG terminal', '', 'bcm a year', 5, 'Oil and gas'],
    ['gasplant', 'Gas processing plant', '', 'million m³ a day', 20, 'Oil and gas'], ['rig', 'Oil and gas platform', '', '', null, 'Oil and gas'], ['capture', 'CO₂ capture', '', 'tonnes a year', 400000, 'Oil and gas'],
    ['waterworks', 'Drinking-water works', '', 'm³ a day', 50000, 'Water'], ['wastewater', 'Wastewater plant', '', 'm³ a day', 50000, 'Water'], ['desalination', 'Desalination plant', '', 'm³ a day', 100000, 'Water'],
    ['pumping', 'Pumping station', '', 'm³ a day', 20000, 'Water'], ['tower', 'Water tower', '', 'm³', 1000, 'Water'], ['gauge', 'River station', '', '', null, 'Water'],
  ].map(([kind, name, role, unit, size, group], i) => ({ kind, name, role, unit, size, group, i }));
  const BY = Object.fromEntries(KINDS.map(k => [k.kind, k])), GROUPS = ['Make power', 'Use power', 'Store power', 'Grid', 'Oil and gas', 'Water'];
  const ROLE = { make: 'Can make', store: 'Batteries', use: 'Can use' };

  const $ = s => document.querySelector(s), open = new Set(['Make power']);
  let map, api, on = false, items = [], chosen = null, placing = null, moving = null, back = [], forward = [], kept = true, drag = null, dragged = 0;

  // ------------------------------------------------------------------ the build: checked on the way in, kept on this device
  // anything read from storage or a file is untrusted: only known kinds, real positions and plain values get through
  function clean(list) {
    if (!Array.isArray(list)) return null;
    const out = [], ids = new Set();
    for (const x of list) {
      if (out.length >= MAX) break;
      if (!x || typeof x !== 'object' || !Object.hasOwn(BY, x.kind) || typeof x.lon !== 'number' || typeof x.lat !== 'number' || !(Math.abs(x.lon) <= 180 && Math.abs(x.lat) <= 85)) continue;
      const k = BY[x.kind], size = k.unit ? (typeof x.size === 'number' && x.size > 0 && x.size <= 1e9 ? x.size : k.size) : null;
      let id = Number.isInteger(x.id) && x.id > 0 && x.id < 1e9 ? x.id : 1; while (ids.has(id)) id++; ids.add(id);
      out.push({ id, kind: x.kind, name: (typeof x.name === 'string' && x.name.trim().slice(0, 60)) || k.name, lon: +x.lon.toFixed(6), lat: +x.lat.toFixed(6), size, turn: Number.isFinite(x.turn) ? ((x.turn % 360) + 360) % 360 : 0 });
    }
    return out;
  }
  const pack = () => JSON.stringify({ schemaVersion: 1, note: 'A build from the Nordl Energy Simulated map. Not real sites.', items });
  function unpack(text) { try { const d = JSON.parse(text); return d && d.schemaVersion === 1 ? clean(d.items) : null; } catch { return null; } }
  function keep() { try { localStorage.setItem(KEEP, pack()); kept = true; } catch { kept = false; } }
  function remember() { back.push(JSON.stringify(items)); if (back.length > 60) back.shift(); forward = []; }
  function change(fn) { remember(); fn(); keep(); show(); }
  function step(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(items)); items = JSON.parse(from.pop());
    if (!items.some(i => i.id === chosen)) chosen = null;
    stopPlacing(); keep(); show(); info();
  }
  const number = v => api.fmt(v, Number.isInteger(+v.toFixed(1)) ? 0 : 1);
  const item = id => items.find(i => i.id === id), sizeText = i => i.size == null ? '' : number(i.size) + ' ' + BY[i.kind].unit;

  // ------------------------------------------------------------------ on the map
  const shapes = () => ({ type: 'FeatureCollection', features: items.map(i => ({ type: 'Feature', properties: { id: i.id, name: i.name, role: BY[i.kind].role, chosen: i.id === chosen }, geometry: { type: 'Point', coordinates: [i.lon, i.lat] } })) });
  function draw() {
    if (map.getSource('sim')) map.getSource('sim').setData(on ? shapes() : { type: 'FeatureCollection', features: [] });
    if (window.NordlMap3D) NordlMap3D.sim(on ? items : null);
  }
  function add() {      // called again after every change of map style
    if (!map || map.getSource('sim')) return;
    map.addSource('sim', { type: 'geojson', data: on ? shapes() : { type: 'FeatureCollection', features: [] } });
    const zoom = (...s) => ['interpolate', ['exponential', 2], ['zoom'], ...s];
    map.addLayer({ id: 'sim-ring', type: 'circle', source: 'sim', filter: ['get', 'chosen'], paint: { 'circle-pitch-alignment': 'map', 'circle-color': '#6fe3c4', 'circle-opacity': .1, 'circle-stroke-color': '#6fe3c4', 'circle-stroke-width': 2,
      'circle-radius': zoom(12.1, 15, 12.3, 60, 15, 95, 19, 1500) } });
    map.addLayer({ id: 'sim-dot', type: 'circle', source: 'sim', paint: { 'circle-color': ['match', ['get', 'role'], 'make', '#ffd166', 'use', '#7cc4ff', 'store', '#8ee68a', '#c9d3df'], 'circle-radius': zoom(2, 5, 12, 8), 'circle-stroke-color': '#06101a', 'circle-stroke-width': 1.5 } });
    map.addLayer({ id: 'sim-label', type: 'symbol', source: 'sim', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': ['interpolate', ['exponential', 2], ['zoom'], 12, ['literal', [0, 1]], 12.3, ['literal', [0, 2.6]], 15, ['literal', [0, 4.2]], 18, ['literal', [0, 26]]], 'text-allow-overlap': true, 'text-max-width': 12 },
      paint: { 'text-color': '#f4fbff', 'text-halo-color': '#04101a', 'text-halo-width': 1.6 } });
  }
  function at(point) {      // the thing under the pointer
    const f = window.NordlMap3D && NordlMap3D.hit(point); if (f) return f.properties.id;
    if (!map.getLayer('sim-dot')) return null;
    const d = map.queryRenderedFeatures([[point.x - 8, point.y - 8], [point.x + 8, point.y + 8]], { layers: ['sim-dot'] })[0]; return d ? d.properties.id : null;
  }
  // the details opening on a phone change the size of the map, and that stops any movement: move once the new size is in place
  let soon = 0; const settled = fn => { clearTimeout(soon); soon = setTimeout(() => { if (on && !drag) fn(); }, 180); };
  const goTo = i => settled(() => map.flyTo({ center: [i.lon, i.lat], zoom: Math.max(map.getZoom(), CLOSE), pitch: Math.max(map.getPitch(), 55), duration: 1800 }));

  // on a phone the details cover the lower half: slide the map if the thing would be hidden there or behind the panels
  const reveal = i => settled(() => {
    const q = map.project([i.lon, i.lat]), { clientWidth: w, clientHeight: h } = map.getCanvas(), side = w > 760 ? 390 : 60;
    if (q.x < side || q.x > w - (w > 760 ? 350 : 60) || q.y < 170 || q.y > h - 100) map.easeTo({ center: [i.lon, i.lat], duration: 500 });
  });

  // ------------------------------------------------------------------ placing, moving, removing
  function startPlacing(kind, id) {
    if (!id && items.length >= MAX) { api.status(`A build can hold ${MAX} things.`); return; }
    placing = kind; moving = id || null; api.status(''); document.body.classList.remove('wm-open', 'wm-detail'); $('#wmInfo').hidden = true; api.panelState();
    const n = moving ? item(moving).name : BY[kind].name;
    $('#wmPlace b').textContent = moving ? `Move ${n}` : n; $('#wmPlace').hidden = false; map.getCanvas().style.cursor = 'crosshair'; panel();
    $('#wmPlace [data-middle]').focus({ preventScroll: true });
  }
  function stopPlacing() { placing = moving = null; $('#wmPlace').hidden = true; map.getCanvas().style.cursor = ''; }
  function put(ll) {
    const lon = +(((ll.lng + 180) % 360 + 360) % 360 - 180).toFixed(6), lat = +Math.max(-85, Math.min(85, ll.lat)).toFixed(6), kind = placing, id = moving; stopPlacing();
    let i;
    if (id) change(() => { i = item(id); i.lon = lon; i.lat = lat; });
    else change(() => { i = { id: Math.max(0, ...items.map(x => x.id)) + 1, kind, name: free(BY[kind].name), lon, lat, size: BY[kind].size, turn: 0 }; items.push(i); });
    select(i.id); if (map.getZoom() < 13) goTo(i); else reveal(i);
  }
  function free(name) { const used = new Set(items.map(i => i.name)); let n = name, c = 2; while (used.has(n)) n = `${name} ${c++}`; return n; }
  function remove(id) { change(() => { items = items.filter(i => i.id !== id); if (chosen === id) chosen = null; }); info(); }
  function copy(id) {
    if (items.length >= MAX) { api.status(`A build can hold ${MAX} things.`); return; }
    const o = item(id), c = { ...o, id: Math.max(...items.map(x => x.id)) + 1, name: free(BY[o.kind].name), lon: +(o.lon + 260 / (111320 * Math.cos(o.lat * Math.PI / 180))).toFixed(6) };
    if (c.lon > 180) c.lon -= 360;
    change(() => items.push(c)); select(c.id); reveal(c);
  }
  function select(id) { chosen = id; draw(); panel(); info(); }

  // ------------------------------------------------------------------ panel and details
  const pic = k => `<i class="wm-pic" style="background-position:${k.i % SHEET[0] / (SHEET[0] - 1) * 100}% ${Math.floor(k.i / SHEET[0]) / (SHEET[1] - 1) * 100}%" aria-hidden="true"></i>`;
  function show() { draw(); panel(); }
  function panel() {
    const box = $('#wmSim'), e = api.esc, sum = r => items.filter(i => BY[i.kind].role === r).reduce((t, i) => t + i.size, 0);
    const held = document.activeElement && box.contains(document.activeElement) ? ['pick', 'act', 'go', 'rm'].filter(k => k in document.activeElement.dataset).map(k => `[data-${k}="${document.activeElement.dataset[k]}"]`)[0] : null;
    box.innerHTML = `<p class="wm-note wm-lead">${items.length ? 'Pick something to add, then tap or click the map.' : 'An empty map to build on. Go to a place, pick something below, then tap or click the map where it should stand.'}</p>
      ${items.length ? `<section class="wm-on"><h2>Your build</h2>
        <dl class="wm-sum">${['make', 'store', 'use'].map(r => `<div><dt>${ROLE[r]}</dt><dd>${number(sum(r))} MW</dd></div>`).join('')}</dl>
        <p class="wm-note">The sizes you set, added up at full power. How much really runs each hour is not worked out yet.${items.some(i => i.kind === 'town') ? ' Towns are counted in people, so they are not in the sums.' : ''}</p>
        ${items.map(i => `<div class="wm-row${i.id === chosen ? ' sel' : ''}"><button type="button" class="wm-item" data-go="${i.id}">${pic(BY[i.kind])}<span>${e(i.name)}<small>${e(sizeText(i))}</small></span></button><button type="button" class="wm-rm" data-rm="${i.id}" aria-label="Remove ${e(i.name)}" title="Remove">×</button></div>`).join('')}</section>` : ''}
      <h2 class="wm-add">Add something</h2>
      ${GROUPS.map(g => `<details class="wm-group" data-group="${g}"${open.has(g) ? ' open' : ''}><summary><h2>${g}</h2><span class="wm-n">${KINDS.filter(k => k.group === g).length}</span></summary>
        <div class="wm-kinds">${KINDS.filter(k => k.group === g).map(k => `<button type="button" class="wm-kind${placing === k.kind && !moving ? ' on' : ''}" data-pick="${k.kind}">${pic(k)}<span>${k.name}</span></button>`).join('')}</div></details>`).join('')}
      <div class="wm-acts"><button type="button" class="wm-btn" data-act="undo"${back.length ? '' : ' disabled'}>Undo</button><button type="button" class="wm-btn" data-act="redo"${forward.length ? '' : ' disabled'}>Redo</button>
        <button type="button" class="wm-btn" data-act="save"${items.length ? '' : ' disabled'}>Save as file</button><button type="button" class="wm-btn" data-act="load">Open file</button><button type="button" class="wm-btn" data-act="clear"${items.length ? '' : ' disabled'}>Remove all</button></div>
      <p class="wm-note">${kept ? 'Your build is kept in this browser, on this device only. Save it as a file to move it or keep a copy.' : 'This browser is not letting us keep your build. Save it as a file before you leave.'}</p>`;
    box.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => startPlacing(b.dataset.pick));
    box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { stopPlacing(); select(+b.dataset.go); goTo(item(+b.dataset.go)); });
    box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { stopPlacing(); remove(+b.dataset.rm); });
    box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => ACT[b.dataset.act]());
    box.querySelectorAll('.wm-group').forEach(d => d.ontoggle = () => { d.open ? open.add(d.dataset.group) : open.delete(d.dataset.group); });
    if (held) { const b = box.querySelector(held); if (b) b.focus({ preventScroll: true }); }
  }
  const ACT = {
    undo: () => step(back, forward), redo: () => step(forward, back),
    clear: () => { stopPlacing(); change(() => { items = []; chosen = null; }); info(); api.status('Removed. Undo brings it back.'); },
    save: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([pack()], { type: 'application/json' })); a.download = 'nordl-simulated-map.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); },
    load: () => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json'; f.onchange = async () => { if (f.files[0]) read(f.files[0].size < 1e6 ? await f.files[0].text() : ''); }; f.click(); },
  };
  function read(text) {
    const next = unpack(text); stopPlacing();
    if (!next) { api.status('That file is not a build from this map.'); return; }
    change(() => { items = next; chosen = null; }); info(); api.status(''); if (items[0]) goTo(items[0]);
  }
  function info() {
    const box = $('#wmInfo'), i = item(chosen);
    if (!on) return;
    if (!i) { box.hidden = true; document.body.classList.remove('wm-detail'); return; }
    const k = BY[i.kind], e = api.esc;
    box.innerHTML = `<button type="button" class="wm-x" aria-label="Close details">×</button><p class="wm-kicker">Simulated · ${k.name}</p><h2>${e(i.name)}</h2>
      <div class="wm-form"><label>Name<input data-f="name" maxlength="60" value="${e(i.name)}" autocomplete="off"></label>
      ${k.unit ? `<label>Size, ${k.unit}<input data-f="size" type="number" min="0" step="any" inputmode="decimal" value="${i.size}"></label>` : ''}</div>
      <p class="wm-src">${k.unit && i.size === k.size ? 'This size is an example. Set your own.' : ''}</p>
      <div class="wm-done"><button type="button" class="wm-btn" data-do="done">Done</button><span>${kept ? 'Placed and saved. Changes save by themselves.' : 'Placed, but this browser is not saving it.'}</span></div>
      <div class="wm-acts"><button type="button" class="wm-btn" data-do="move">Move</button><button type="button" class="wm-btn" data-do="left" aria-label="Turn left">⟲ Turn</button><button type="button" class="wm-btn" data-do="right" aria-label="Turn right">Turn ⟳</button><button type="button" class="wm-btn" data-do="copy">Copy</button><button type="button" class="wm-btn" data-do="remove">Remove</button></div>
      <p class="wm-src">${Math.abs(i.lat).toFixed(4)}° ${i.lat < 0 ? 'S' : 'N'}, ${Math.abs(i.lon).toFixed(4)}° ${i.lon < 0 ? 'W' : 'E'} · you placed this; it is not a real site</p>`;
    box.hidden = false; document.body.classList.add('wm-detail'); document.body.classList.remove('wm-open'); api.panelState();
    box.querySelector('.wm-x').onclick = () => select(null);
    box.querySelector('[data-f="name"]').onchange = ev => { const v = ev.target.value.trim().slice(0, 60) || k.name; if (v !== i.name) change(() => { item(i.id).name = v; }); info(); };
    const size = box.querySelector('[data-f="size"]');
    if (size) size.onchange = () => { const v = parseFloat(size.value); if (v > 0 && v <= 1e9) { api.status(''); if (v !== i.size) change(() => { item(i.id).size = v; }); } else api.status('A size must be more than 0.'); info(); };
    const DO = { done: () => select(null), move: () => startPlacing(i.kind, i.id), copy: () => copy(i.id), remove: () => remove(i.id), left: () => spin(-15), right: () => spin(15) };
    const spin = d => { change(() => { const t = item(i.id); t.turn = (t.turn + d + 360) % 360; }); };
    box.querySelectorAll('[data-do]').forEach(b => b.onclick = () => DO[b.dataset.do]());
  }

  // ------------------------------------------------------------------ switching, pointer and keys
  function set(to) {
    if (on === to) return;
    on = to; stopPlacing(); chosen = null; drag = null; api.closeInfo(); api.status('');
    document.body.classList.toggle('wm-simming', on); document.body.classList.remove('wm-open');
    document.querySelectorAll('[data-mode]').forEach(b => { const me = (b.dataset.mode === 'sim') === on; b.classList.toggle('on', me); b.setAttribute('aria-pressed', me); });
    $('.wm-panel-toggle').textContent = on ? 'Build' : 'Layers'; $('#wmSim').hidden = $('#wmSimNote').hidden = !on; $('#wmPanel').setAttribute('aria-label', on ? 'Things to build' : 'Map layers');
    api.onMode(on); api.panelState(); show();
  }
  function attach(m, o) {
    map = m; api = o;
    try { items = unpack(localStorage.getItem(KEEP)) || []; } catch { kept = false; }
    document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => set(b.dataset.mode === 'sim'));
    $('#wmPlace [data-middle]').onclick = () => put(map.getCenter());
    $('#wmPlace [data-cancel]').onclick = () => { stopPlacing(); panel(); info(); };
    map.on('click', e => { if (!on || Date.now() - dragged < 300) return; if (placing) put(e.lngLat); else select(at(e.point)); });
    map.on('mousemove', e => { if (on && !drag) map.getCanvas().style.cursor = placing ? 'crosshair' : at(e.point) ? 'grab' : ''; });
    // drag to move: with a mouse anything, with a finger only what is already chosen, so that the map can still be pushed around
    const down = (e, touch) => {
      if (!on || placing || (touch ? e.points.length !== 1 : e.originalEvent.button !== 0)) { drag = null; return; }
      const id = at(e.point); if (!id || (touch && id !== chosen)) return;
      e.preventDefault(); const i = item(id); drag = { id, from: e.point, dlon: i.lon - e.lngLat.lng, dlat: i.lat - e.lngLat.lat, moved: false };
    };
    const to = e => {
      if (!drag) return;
      if (!drag.moved) { if (Math.hypot(e.point.x - drag.from.x, e.point.y - drag.from.y) < 5) return; drag.moved = true; remember(); chosen = drag.id; map.getCanvas().style.cursor = 'grabbing'; }
      const i = item(drag.id); i.lon = +(((e.lngLat.lng + drag.dlon + 180) % 360 + 360) % 360 - 180).toFixed(6); i.lat = +Math.max(-85, Math.min(85, e.lngLat.lat + drag.dlat)).toFixed(6); draw();
    };
    const up = () => { if (drag && drag.moved) { dragged = Date.now(); keep(); panel(); info(); map.getCanvas().style.cursor = ''; } drag = null; };
    map.on('mousedown', e => down(e, false)); map.on('touchstart', e => down(e, true)); map.on('mousemove', to); map.on('touchmove', to);
    window.addEventListener('mouseup', up); window.addEventListener('touchend', up); window.addEventListener('touchcancel', up);
    window.addEventListener('keydown', e => {
      if (!on || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      const z = (e.ctrlKey || e.metaKey) && e.key.toLowerCase();
      if (e.key === 'Escape') { if (placing) { stopPlacing(); panel(); info(); } else if (chosen) select(null); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && chosen && !placing) { e.preventDefault(); remove(chosen); }
      else if (z === 'z' && !e.shiftKey) { e.preventDefault(); ACT.undo(); } else if (z === 'y' || (z === 'z' && e.shiftKey)) { e.preventDefault(); ACT.redo(); }
    });
    // the same build open in another tab: take over what was saved there, so that neither tab overwrites the other with an old copy
    window.addEventListener('storage', e => { if (e.key !== KEEP || drag) return; items = unpack(e.newValue) || []; back = []; forward = []; if (!item(chosen)) chosen = null; if (moving && !item(moving)) stopPlacing(); if (on) { show(); if (!placing) info(); } });
    if (new URLSearchParams(location.search).get('map') === 'simulated') set(true);
  }
  window.NordlSim = { attach, add, set, read, get on() { return on; }, get items() { return JSON.parse(JSON.stringify(items)); }, deselect() { chosen = null; if (on) { draw(); panel(); } }, KINDS: KINDS.map(k => k.kind) };
})();
