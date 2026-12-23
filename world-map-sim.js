/* Simulated map (map.html): an almost empty map to build on. The visitor places power stations, data centres, lines and more
   from our 3D symbols, connects them, moves, turns, sizes and removes them. The build lives on this device only (and in a file the visitor saves).
   Rule: real and simulated never mix. While this map is on, every real layer is hidden; while it is off, nothing built here is drawn.
   One exception, always amber and marked "real": the real grid around the chosen thing, found by world-map-find.js (Nordic countries so far).
   Sizes are the visitor's own numbers. The starting ones are examples, and what a line can carry is a rule of thumb; both say so. */
(function () {
  'use strict';
  const KEEP = 'nordl-sim-v1', MAX = 200, MAX_LINKS = 300, CLOSE = 14.6, SHEET = [6, 6];   // picture sheet world-map-models.webp: columns, rows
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
  const ROLE = { make: 'Can make', store: 'Batteries', use: 'Can use' }, AT_SEA = new Set(['offshore', 'platform', 'rig', 'tidal']);
  // what can run between two things
  const LINKS = { line: ['Power line', '#6fe3c4'], cable: ['Power cable', '#6fe3c4'], gas: ['Gas pipe', '#f28fad'], water: ['Water pipe', '#58b9ff'], data: ['Data cable', '#caa1f2'] };
  const POWER = new Set(['line', 'cable']), VOLTS = [22, 33, 66, 132, 220, 300, 420];

  const $ = s => document.querySelector(s), open = new Set(['Make power']), NONE = { type: 'FeatureCollection', features: [] };
  let map, api, on = false, items = [], links = [], chosen = null, placing = null, moving = null, joining = null, back = [], forward = [], kept = true, drag = null, dragged = 0, found = null, round = 0, seen = null;

  // ------------------------------------------------------------------ the build: checked on the way in, kept on this device
  // anything read from storage or a file is untrusted: only known kinds, real positions and plain values get through
  const real = v => typeof v === 'number' && Number.isFinite(v), spot = p => Array.isArray(p) && real(p[0]) && real(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 85;
  const text = (s, n) => typeof s === 'string' ? s.trim().slice(0, n) : '';
  function clean(d) {
    if (!d || d.schemaVersion !== 1 || !Array.isArray(d.items)) return null;
    const out = [], ids = new Set(), was = new Map();
    for (const x of d.items) {
      if (out.length >= MAX) break;
      if (!x || typeof x !== 'object' || !Object.hasOwn(BY, x.kind) || !spot([x.lon, x.lat])) continue;
      const k = BY[x.kind], size = k.unit ? (real(x.size) && x.size > 0 && x.size <= 1e9 ? x.size : k.size) : null;
      let id = Number.isInteger(x.id) && x.id > 0 && x.id < 1e9 ? x.id : 1; while (ids.has(id)) id++; ids.add(id); if (!was.has(x.id)) was.set(x.id, id);
      out.push({ id, kind: x.kind, name: text(x.name, 60) || k.name, lon: +x.lon.toFixed(6), lat: +x.lat.toFixed(6), size, turn: real(x.turn) ? ((x.turn % 360) + 360) % 360 : 0 });
    }
    const end = e => !e || typeof e !== 'object' ? null : was.has(e.item) ? { item: was.get(e.item) }
      : spot(e.at) && e.item === undefined ? { at: [+e.at[0].toFixed(6), +e.at[1].toFixed(6)], name: text(e.name, 60) || 'Real substation', kvs: (Array.isArray(e.kvs) ? e.kvs : []).filter(v => real(v) && v >= 1 && v <= 1500).slice(0, 4) } : null;
    const joined = [];
    for (const l of Array.isArray(d.links) ? d.links : []) {
      if (joined.length >= MAX_LINKS) break;
      if (!l || typeof l !== 'object' || !Object.hasOwn(LINKS, l.type)) continue;
      const a = end(l.a), b = end(l.b); if (!a || !b || (a.at && b.at) || (a.item && a.item === b.item)) continue;
      const power = POWER.has(l.type);
      joined.push({ id: joined.length + 1, type: l.type, a, b, via: (Array.isArray(l.via) ? l.via : []).filter(spot).slice(0, 40).map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]),
        kv: power ? (real(l.kv) && l.kv >= 1 && l.kv <= 1500 ? l.kv : 132) : null, circuits: power && Number.isInteger(l.circuits) && l.circuits >= 1 && l.circuits <= 40 ? l.circuits : 1 });
    }
    return { items: out, links: joined };
  }
  const pack = () => JSON.stringify({ schemaVersion: 1, note: 'A build from the Nordl Energy Simulated map. Not real sites.', items, links });
  function unpack(t) { try { return clean(JSON.parse(t)); } catch { return null; } }
  function keep() { try { localStorage.setItem(KEEP, pack()); kept = true; } catch { kept = false; } }
  const state = () => JSON.stringify({ items, links });
  function remember() { back.push(state()); if (back.length > 60) back.shift(); forward = []; }
  function change(fn) { remember(); fn(); keep(); show(); }
  function step(from, to) {
    if (!from.length) return;
    to.push(state()); ({ items, links } = JSON.parse(from.pop()));
    if (!item(chosen) && !link(chosen)) chosen = null;
    stop(); keep(); show(); info();
  }
  // a chosen thing is its number; a chosen connection is 'L' and its number
  const item = id => items.find(i => i.id === id), link = id => typeof id === 'string' && id[0] === 'L' ? links.find(l => 'L' + l.id === id) : undefined;
  const number = v => api.fmt(v, Number.isInteger(+v.toFixed(1)) ? 0 : 1), sizeText = i => i.size == null ? '' : number(i.size) + ' ' + BY[i.kind].unit;
  const next = list => Math.max(0, ...list.map(x => x.id)) + 1, far = v => v < 1 ? Math.round(v * 1000 / 10) * 10 + ' m' : (v < 10 ? v.toFixed(1) : Math.round(v)) + ' km';
  const where = e => { if (e.at) return e.at; const i = item(e.item); return i ? [i.lon, i.lat] : null; }, called = e => e.at ? e.name : (item(e.item) || {}).name;
  const path = l => [where(l.a), ...l.via, where(l.b)], long = p => p.slice(1).reduce((t, q, i) => t + NordlFind.km(p[i], q), 0);
  const joinedTo = (id, power) => links.filter(l => (l.a.item === id || l.b.item === id) && (!power || POWER.has(l.type)));

  // ------------------------------------------------------------------ on the map
  const fc = f => ({ type: 'FeatureCollection', features: f }), pt = (c, properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: c } }), ln = (c, properties) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: c } });
  const shapes = () => fc(items.map(i => pt([i.lon, i.lat], { id: i.id, name: i.name, role: BY[i.kind].role, chosen: i.id === chosen })));
  const linkText = l => (l.kv ? `${l.circuits > 1 ? l.circuits + ' × ' : ''}${l.kv} kV · ` : '') + far(long(path(l)));
  const linkShapes = () => fc(links.map(l => ln(path(l), { id: 'L' + l.id, type: l.type, color: LINKS[l.type][1], text: linkText(l), chosen: 'L' + l.id === chosen })));
  // the real substations on the map: those found for the chosen thing and those something is connected to
  function reals() {
    const out = found ? [...found.r.strong, found.r.weak].filter(Boolean) : [];
    for (const l of links) for (const e of [l.a, l.b]) if (e.at && !out.some(s => s.lon === e.at[0] && s.lat === e.at[1])) out.push({ lon: e.at[0], lat: e.at[1], name: e.name, kvs: e.kvs });
    return out;
  }
  function realShapes() {      // amber, and named as real
    return fc([...(found ? found.lines : []).map(l => ln(l.p, { kv: l.kv, cable: l.cable })), ...reals().map((s, n) => pt([s.lon, s.lat], { n, name: `Real: ${s.name || 'substation'}${s.kvs.length ? `\n${s.kvs.join('/')} kV` : ''}` }))]);
  }
  // pylons along the overhead lines, for the eye only: the real number and places would be another matter
  function pylons() {
    const out = [], gap = 0.32;
    for (const l of links) {
      if (l.type !== 'line') continue;
      const p = path(l), total = long(p), n = total < .1 ? 0 : Math.min(400, Math.max(2, Math.round(total / gap))); let run = 0, k = 1;
      for (let i = 1; i < p.length && out.length < 600; i++) {
        const d = NordlFind.km(p[i - 1], p[i]), turn = Math.atan2((p[i][0] - p[i - 1][0]) * Math.cos(p[i][1] * Math.PI / 180), p[i][1] - p[i - 1][1]) * 180 / Math.PI;
        for (; k < n && d > 0 && k * total / n <= run + d; k++) { const t = (k * total / n - run) / d; out.push({ id: 'L' + l.id, kind: 'pylon', name: '', lon: p[i - 1][0] + t * (p[i][0] - p[i - 1][0]), lat: p[i - 1][1] + t * (p[i][1] - p[i - 1][1]), turn, extra: true }); }
        run += d;
      }
    }
    return out;
  }
  function draw() {
    const put = (id, d) => { const s = map.getSource(id); if (s) s.setData(on ? d() : NONE); };
    put('sim', shapes); put('sim-links', linkShapes); put('sim-real', realShapes); put('sim-draft', draft);
    if (on) $('#wmSimNote').textContent = found || reals().length ? 'Teal is yours, amber is real' : 'Simulated: only what you build';
    if (window.NordlMap3D) NordlMap3D.sim(on ? [...items, ...pylons()] : null);
  }
  const draft = (to) => { if (!joining || !joining.from) return NONE; const p = [where(joining.from), ...joining.via, ...(Array.isArray(to) ? [to] : [])]; return p.length > 1 && p[0] ? fc([ln(p, { color: LINKS[joining.type][1] })]) : NONE; };
  function add() {      // called again after every change of map style
    if (!map || map.getSource('sim')) return;
    for (const [id, d] of [['sim', shapes], ['sim-links', linkShapes], ['sim-real', realShapes], ['sim-draft', draft]]) map.addSource(id, { type: 'geojson', data: on ? d() : NONE, ...(id === 'sim-real' ? { attribution: '© OpenStreetMap contributors (ODbL), via Overture Maps' } : {}) });
    const zoom = (...s) => ['interpolate', ['exponential', 2], ['zoom'], ...s], isLine = ['==', ['geometry-type'], 'LineString'], isPoint = ['==', ['geometry-type'], 'Point'];
    const halo = { 'text-color': '#f4fbff', 'text-halo-color': '#04101a', 'text-halo-width': 1.6 }, font = { 'text-font': ['Noto Sans Bold'], 'text-size': 12 };
    map.addLayer({ id: 'sim-real-line', type: 'line', source: 'sim-real', filter: isLine, paint: { 'line-color': '#f2a541', 'line-opacity': .55, 'line-width': ['step', ['get', 'kv'], 1, 100, 1.6, 200, 2.4, 380, 3.2] } });
    map.addLayer({ id: 'sim-real', type: 'circle', source: 'sim-real', filter: isPoint, paint: { 'circle-color': '#06101a', 'circle-radius': 7, 'circle-stroke-color': '#f2a541', 'circle-stroke-width': 3 } });
    const w = ['case', ['get', 'chosen'], 5, 3], body = { 'line-color': ['get', 'color'], 'line-width': w };
    map.addLayer({ id: 'sim-link', type: 'line', source: 'sim-links', filter: ['!', ['in', ['get', 'type'], ['literal', ['cable', 'data']]]], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: body });
    map.addLayer({ id: 'sim-link-under', type: 'line', source: 'sim-links', filter: ['in', ['get', 'type'], ['literal', ['cable', 'data']]], layout: { 'line-join': 'round' }, paint: { ...body, 'line-dasharray': [2, 1.4] } });
    map.addLayer({ id: 'sim-link-hit', type: 'line', source: 'sim-links', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 18 } });
    map.addLayer({ id: 'sim-draft', type: 'line', source: 'sim-draft', paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [1, 1.2] } });
    map.addLayer({ id: 'sim-ring', type: 'circle', source: 'sim', filter: ['get', 'chosen'], paint: { 'circle-pitch-alignment': 'map', 'circle-color': '#6fe3c4', 'circle-opacity': .1, 'circle-stroke-color': '#6fe3c4', 'circle-stroke-width': 2,
      'circle-radius': zoom(12.1, 15, 12.3, 60, 15, 95, 19, 1500) } });
    map.addLayer({ id: 'sim-dot', type: 'circle', source: 'sim', paint: { 'circle-color': ['match', ['get', 'role'], 'make', '#ffd166', 'use', '#7cc4ff', 'store', '#8ee68a', '#c9d3df'], 'circle-radius': zoom(2, 5, 12, 8), 'circle-stroke-color': '#06101a', 'circle-stroke-width': 1.5 } });
    map.addLayer({ id: 'sim-link-label', type: 'symbol', source: 'sim-links', layout: { ...font, 'text-size': 11, 'symbol-placement': 'line-center', 'text-field': ['get', 'text'], 'text-offset': [0, -1] }, paint: halo });
    map.addLayer({ id: 'sim-real-label', type: 'symbol', source: 'sim-real', filter: isPoint, layout: { ...font, 'text-field': ['get', 'name'], 'text-anchor': 'top', 'text-offset': [0, .9] }, paint: { ...halo, 'text-color': '#ffc877' } });
    map.addLayer({ id: 'sim-label', type: 'symbol', source: 'sim', layout: { ...font, 'text-field': ['get', 'name'], 'text-anchor': 'top', 'text-offset': ['interpolate', ['exponential', 2], ['zoom'], 12, ['literal', [0, 1]], 12.3, ['literal', [0, 2.6]], 15, ['literal', [0, 4.2]], 18, ['literal', [0, 26]]], 'text-allow-overlap': true, 'text-max-width': 12 }, paint: halo });
  }
  // under the pointer: a thing, a connection ('L4') or, while connecting, a real substation ({ real })
  function at(point, wantReal) {
    const near = (layers, d) => { layers = layers.filter(l => map.getLayer(l)); return layers.length ? map.queryRenderedFeatures([[point.x - d, point.y - d], [point.x + d, point.y + d]], { layers })[0] : null; };
    const f = window.NordlMap3D && NordlMap3D.hit(point); if (f && typeof f.properties.id === 'number') return f.properties.id;
    const d = near(['sim-dot'], 8); if (d) return d.properties.id;
    if (wantReal) { const r = near(['sim-real'], 12); return r && reals()[r.properties.n] ? { real: reals()[r.properties.n] } : null; }
    const l = near(['sim-link-hit'], 2); return l ? l.properties.id : f ? f.properties.id : null;
  }
  // the details opening on a phone change the size of the map, and that stops any movement: move once the new size is in place
  let soon = 0; const settled = fn => { clearTimeout(soon); soon = setTimeout(() => { if (on && !drag) fn(); }, 180); };
  const goTo = i => settled(() => map.flyTo({ center: [i.lon, i.lat], zoom: Math.max(map.getZoom(), CLOSE), pitch: Math.max(map.getPitch(), 55), duration: 1800 }));
  const wideScreen = () => map.getCanvas().clientWidth > 760;
  function fit(points) {      // all of these in view, clear of the panels
    settled(() => { const b = points.reduce((x, p) => x.extend(p), new maplibregl.LngLatBounds(points[0], points[0])), c = map.getCanvas().clientHeight;
      map.fitBounds(b, { padding: wideScreen() ? { left: 420, right: 370, top: 90, bottom: 90 } : { left: 45, right: 60, top: Math.min(170, c * .42), bottom: Math.min(95, c * .25) }, maxZoom: CLOSE, pitch: 0, bearing: 0, duration: 1400 }); });
  }
  // on a phone the details cover the lower half: slide the map if the thing would be hidden there or behind the panels
  const reveal = i => settled(() => {
    const q = map.project([i.lon, i.lat]), { clientWidth: w, clientHeight: h } = map.getCanvas(), side = w > 760 ? 390 : 60;
    if (q.x < side || q.x > w - (w > 760 ? 350 : 60) || q.y < 170 || q.y > h - 100) map.easeTo({ center: [i.lon, i.lat], duration: 500 });
  });

  // ------------------------------------------------------------------ placing, moving, removing
  function bar(title, hint, middle) {
    document.body.classList.remove('wm-open', 'wm-detail'); $('#wmInfo').hidden = true; api.panelState();
    $('#wmPlace b').textContent = title; $('#wmPlace span').textContent = hint; $('#wmPlace [data-middle]').hidden = !middle; $('#wmPlace').hidden = false; map.getCanvas().style.cursor = 'crosshair';
  }
  function startPlacing(kind, id) {
    stop(); if (!id && items.length >= MAX) { api.status(`A build can hold ${MAX} things.`); return; }
    placing = kind; moving = id || null; api.status('');
    bar(moving ? `Move ${item(moving).name}` : BY[kind].name, 'Tap or click the map where it should stand', true); choices(); panel(); $('#wmPlace [data-middle]').focus({ preventScroll: true });
  }
  function stop() { placing = moving = joining = null; $('#wmPlace').hidden = true; map.getCanvas().style.cursor = ''; const s = map.getSource('sim-draft'); if (s) s.setData(NONE); }
  function put(ll) {
    const lon = +(((ll.lng + 180) % 360 + 360) % 360 - 180).toFixed(6), lat = +Math.max(-85, Math.min(85, ll.lat)).toFixed(6), kind = placing, id = moving; stop();
    let i;
    if (id) change(() => { i = item(id); i.lon = lon; i.lat = lat; });
    else change(() => { i = { id: next(items), kind, name: free(BY[kind].name), lon, lat, size: BY[kind].size, turn: 0 }; items.push(i); });
    select(i.id); if (map.getZoom() < 13) goTo(i); else reveal(i);
  }
  function free(name) { const used = new Set(items.map(i => i.name)); let n = name, c = 2; while (used.has(n)) n = `${name} ${c++}`; return n; }
  function remove(id) {
    change(() => { if (link(id)) links = links.filter(l => 'L' + l.id !== id); else { items = items.filter(i => i.id !== id); links = links.filter(l => l.a.item !== id && l.b.item !== id); } if (chosen === id) chosen = null; });
    info();
  }
  const beside = (o, km, dir = 90) => { const r = dir * Math.PI / 180; return { lon: +(o.lon + Math.sin(r) * km / (111.32 * Math.cos(o.lat * Math.PI / 180))).toFixed(6), lat: +(o.lat + Math.cos(r) * km / 110.57).toFixed(6) }; };
  function copy(id) {
    if (items.length >= MAX) { api.status(`A build can hold ${MAX} things.`); return; }
    const o = item(id), c = { ...o, id: next(items), name: free(BY[o.kind].name), ...beside(o, .26) };
    if (c.lon > 180) c.lon -= 360;
    change(() => items.push(c)); select(c.id); reveal(c);
  }
  function select(id) { if (id !== chosen) found = null; chosen = id; draw(); panel(); info(); }

  // ------------------------------------------------------------------ connecting: first thing, corners if wanted, last thing
  function startJoining(type, id) {
    stop(); if (links.length >= MAX_LINKS) { api.status(`A build can hold ${MAX_LINKS} connections.`); return; }
    if (items.length < 1 || (items.length < 2 && !reals().length)) { api.status('Place two things first, then connect them.'); return; }
    joining = { type, from: id ? { item: id } : null, via: [] }; api.status(''); joinBar(); draw(); panel();
  }
  function joinBar() {
    const f = joining.from; bar(LINKS[joining.type][0] + (f ? ` from ${called(f)}` : ''), f ? 'Tap what it should reach. Tap the empty map to add a corner.' : 'Tap the thing it should start from.', false); choices();
  }
  function choices() {      // the same choice as a list, for keyboards and for things outside the view
    const s = $('#wmPlace select'); s.hidden = !joining; if (!joining) return;
    const f = joining.from, ends = f && !f.at ? reals() : [];
    s.innerHTML = `<option value="">Or choose from a list</option>${items.filter(i => !f || i.id !== f.item).map(i => `<option value="${i.id}">${api.esc(i.name)}</option>`).join('')}${ends.map((r, n) => `<option value="r${n}">Real: ${api.esc(r.name || 'substation')}${r.kvs.length ? ` ${r.kvs[0]} kV` : ''}</option>`).join('')}`;
    s.onchange = () => { const v = s.value; if (!v) return; reach(v[0] === 'r' ? { real: ends[+v.slice(1)] } : +v); };
  }
  const realEnd = r => ({ at: [r.lon, r.lat], name: r.name || 'Real substation', kvs: r.kvs });
  function reach(hit, ll) {      // a tap while connecting
    if (typeof hit === 'string') hit = null;
    if (!joining.from) { if (typeof hit === 'number') { joining.from = { item: hit }; joinBar(); draw(); } return; }
    if (hit === null) { if (ll && joining.via.length < 40) { joining.via.push([+ll.lng.toFixed(6), +ll.lat.toFixed(6)]); draw(); } return; }
    if (hit === joining.from.item) return;
    const { type, from, via } = joining, b = typeof hit === 'number' ? { item: hit } : realEnd(hit.real); stop();
    let l; change(() => { l = join(type, from, b, via); }); select('L' + l.id);
  }
  // voltage: the real substation's own, else what the larger of the two ends needs
  function join(type, a, b, via = [], kv = null) {
    const power = POWER.has(type), mw = strength(a, b), n = NordlFind.need(mw || 1);
    if (power && !kv) { const kvs = [a, b].flatMap(e => e.kvs || []); kv = kvs.length ? [...kvs].sort((x, y) => x - y).find(v => v >= n.kv) || Math.max(...kvs) : mw && mw <= 15 ? 22 : { 45: 66, 100: 132, 200: 300, 380: 420 }[n.kv]; }
    const l = { id: next(links), type, a, b, via, kv: power ? kv : null, circuits: power ? Math.min(40, Math.max(1, Math.ceil(mw / NordlFind.carry(kv)))) : 1 }; links.push(l); return l;
  }
  const mwOf = e => { const i = e.item && item(e.item); return i && BY[i.kind].role ? i.size : 0; }, strength = (a, b) => Math.max(mwOf(a), mwOf(b));
  // "Build the connection": a substation beside the site, a cable to it, and a line on to the real substation
  function buildTo(id, s) {
    if (items.length >= MAX || links.length + 2 > MAX_LINKS) { api.status('This build is full.'); return; }
    const i = item(id), dir = Math.atan2((s.lon - i.lon) * Math.cos(i.lat * Math.PI / 180), s.lat - i.lat) * 180 / Math.PI, kv = Math.min(...s.kvs.filter(v => v >= NordlFind.need(i.size).kv), s.kvs[0]);
    change(() => {
      const t = { id: next(items), kind: 'substation', name: free(`${i.name} substation`.slice(0, 56)), ...beside(i, Math.min(.3, s.km / 2), dir), size: Math.ceil(i.size / .9 / 10) * 10, turn: 0 }; items.push(t);
      const c = join('cable', { item: i.id }, { item: t.id }, [], 33); c.circuits = Math.min(40, Math.ceil(i.size / NordlFind.carry(33)));
      const l = join('line', { item: t.id }, realEnd(s), [], kv); l.circuits = Math.min(40, Math.ceil(i.size / NordlFind.carry(kv)));
    });
    info(); fit([[i.lon, i.lat], [s.lon, s.lat]]);
  }

  // ------------------------------------------------------------------ panel and details
  const pic = k => `<i class="wm-pic" style="background-position:${k.i % SHEET[0] / (SHEET[0] - 1) * 100}% ${Math.floor(k.i / SHEET[0]) / (SHEET[1] - 1) * 100}%" aria-hidden="true"></i>`;
  const swatch = t => `<i class="wm-wire${t === 'cable' || t === 'data' ? ' dash' : ''}" style="--c:${LINKS[t][1]}" aria-hidden="true"></i>`;
  function show() { draw(); panel(); }
  function panel() {
    const box = $('#wmSim'), e = api.esc, sum = r => items.filter(i => BY[i.kind].role === r).reduce((t, i) => t + i.size, 0);
    const held = document.activeElement && box.contains(document.activeElement) ? ['pick', 'act', 'go', 'rm', 'join'].filter(k => k in document.activeElement.dataset).map(k => `[data-${k}="${document.activeElement.dataset[k]}"]`)[0] : null;
    const row = (id, picture, name, sub) => `<div class="wm-row${id === chosen ? ' sel' : ''}"><button type="button" class="wm-item" data-go="${id}">${picture}<span>${e(name)}<small>${e(sub)}</small></span></button><button type="button" class="wm-rm" data-rm="${id}" aria-label="Remove ${e(name)}" title="Remove">×</button></div>`;
    box.innerHTML = `<p class="wm-note wm-lead">${items.length ? 'Pick something to add, then tap or click the map.' : 'An empty map to build on. Go to a place, pick something below, then tap or click the map where it should stand.'}</p>
      ${items.length ? `<section class="wm-on"><h2>Your build</h2>
        <dl class="wm-sum">${['make', 'store', 'use'].map(r => `<div><dt>${ROLE[r]}</dt><dd>${number(sum(r))} MW</dd></div>`).join('')}</dl>
        <p class="wm-note">The sizes you set, added up at full power. How much really runs each hour is not worked out yet.${items.some(i => i.kind === 'town') ? ' Towns are counted in people, so they are not in the sums.' : ''}</p>
        ${items.map(i => row(i.id, pic(BY[i.kind]), i.name, [sizeText(i), BY[i.kind].role && !joinedTo(i.id, true).length ? 'not connected' : ''].filter(Boolean).join(' · '))).join('')}
        ${links.length ? `<h2>Connections</h2>${links.map(l => row('L' + l.id, swatch(l.type), `${called(l.a)} – ${called(l.b)}`, `${LINKS[l.type][0]} · ${linkText(l)}`)).join('')}` : ''}</section>` : ''}
      <h2 class="wm-add">Connect things</h2>
      <div class="wm-chips wm-joins">${Object.entries(LINKS).map(([t, v]) => `<button type="button" class="wm-tchip${joining && joining.type === t ? ' on' : ''}" data-join="${t}">${swatch(t)}${v[0]}</button>`).join('')}</div>
      <h2 class="wm-add">Add something</h2>
      ${GROUPS.map(g => `<details class="wm-group" data-group="${g}"${open.has(g) ? ' open' : ''}><summary><h2>${g}</h2><span class="wm-n">${KINDS.filter(k => k.group === g).length}</span></summary>
        <div class="wm-kinds">${KINDS.filter(k => k.group === g).map(k => `<button type="button" class="wm-kind${placing === k.kind && !moving ? ' on' : ''}" data-pick="${k.kind}">${pic(k)}<span>${k.name}</span></button>`).join('')}</div></details>`).join('')}
      <div class="wm-acts"><button type="button" class="wm-btn" data-act="undo"${back.length ? '' : ' disabled'}>Undo</button><button type="button" class="wm-btn" data-act="redo"${forward.length ? '' : ' disabled'}>Redo</button>
        <button type="button" class="wm-btn" data-act="save"${items.length ? '' : ' disabled'}>Save as file</button><button type="button" class="wm-btn" data-act="load">Open file</button><button type="button" class="wm-btn" data-act="clear"${items.length ? '' : ' disabled'}>Remove all</button></div>
      <p class="wm-note">${kept ? 'Your build is kept in this browser, on this device only. Save it as a file to move it or keep a copy.' : 'This browser is not letting us keep your build. Save it as a file before you leave.'}</p>`;
    const id = v => v[0] === 'L' ? v : +v;
    box.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => startPlacing(b.dataset.pick));
    box.querySelectorAll('[data-join]').forEach(b => b.onclick = () => startJoining(b.dataset.join));
    box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { stop(); const v = id(b.dataset.go); select(v); const l = link(v); if (l) fit(path(l)); else goTo(item(v)); });
    box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { stop(); remove(id(b.dataset.rm)); });
    box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => ACT[b.dataset.act]());
    box.querySelectorAll('.wm-group').forEach(d => d.ontoggle = () => { d.open ? open.add(d.dataset.group) : open.delete(d.dataset.group); });
    if (held) { const b = box.querySelector(held); if (b) b.focus({ preventScroll: true }); }
  }
  const ACT = {
    undo: () => step(back, forward), redo: () => step(forward, back),
    clear: () => { stop(); change(() => { items = []; links = []; chosen = null; }); info(); api.status('Removed. Undo brings it back.'); },
    save: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([pack()], { type: 'application/json' })); a.download = 'nordl-simulated-map.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); },
    load: () => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json'; f.onchange = async () => { if (f.files[0]) read(f.files[0].size < 1e6 ? await f.files[0].text() : ''); }; f.click(); },
  };
  function read(t) {
    const d = unpack(t); stop();
    if (!d) { api.status('That file is not a build from this map.'); return; }
    change(() => { ({ items, links } = d); chosen = null; }); info(); api.status(''); if (items[0]) goTo(items[0]);
  }
  const done = () => `<div class="wm-done"><button type="button" class="wm-btn" data-do="done">Done</button><span>${kept ? 'Placed and saved. Changes save by themselves.' : 'Placed, but this browser is not saving it.'}</span></div>`;
  function info() {
    const box = $('#wmInfo'), i = item(chosen), l = link(chosen);
    if (!on) return;
    if (!i && !l) { found = seen = null; box.hidden = true; document.body.classList.remove('wm-detail'); return; }
    box.hidden = false; document.body.classList.add('wm-detail'); document.body.classList.remove('wm-open'); api.panelState();
    if (l) linkInfo(box, l); else itemInfo(box, i);
    if (seen !== chosen) { box.scrollTop = 0; seen = chosen; }
    box.querySelector('.wm-x').onclick = box.querySelector('[data-do="done"]').onclick = () => select(null);
  }
  function linkInfo(box, l) {
    const e = api.esc, power = POWER.has(l.type), mw = strength(l.a, l.b), can = power ? NordlFind.carry(l.kv) * l.circuits : 0, volts = [...new Set([...VOLTS, l.kv, ...(l.a.kvs || []), ...(l.b.kvs || [])])].filter(Boolean).sort((a, b) => a - b);
    box.innerHTML = `<button type="button" class="wm-x" aria-label="Close details">×</button><p class="wm-kicker">Simulated · ${LINKS[l.type][0]}</p><h2>${e(called(l.a))} – ${e(called(l.b))}</h2>
      <div class="wm-form"><label>Type<select data-l="type">${Object.entries(LINKS).map(([t, v]) => `<option value="${t}"${t === l.type ? ' selected' : ''}>${v[0]}</option>`).join('')}</select></label>
      ${power ? `<label>Voltage<select data-l="kv">${volts.map(v => `<option value="${v}"${v === l.kv ? ' selected' : ''}>${v} kV</option>`).join('')}</select></label><label>Side by side<input data-l="circuits" type="number" min="1" max="40" step="1" value="${l.circuits}"></label>` : ''}</div>
      <dl><dt>Length</dt><dd>${far(long(path(l)))}${l.via.length ? '' : ', straight'}</dd>${power ? `<dt>Can carry</dt><dd>about ${number(can)} MW${mw ? can >= mw ? `, enough for ${number(mw)} MW` : `. <b class="wm-warn">Too little for ${number(mw)} MW</b>` : ''}</dd>` : ''}</dl>
      ${power ? '<p class="wm-src">What it can carry is a rule of thumb. The exact number depends on the wires, the length and the grid around it.</p>' : ''}
      ${done()}<div class="wm-acts"><button type="button" class="wm-btn" data-do="view">Show all of it</button><button type="button" class="wm-btn" data-do="remove">Remove</button></div>`;
    const self = () => link('L' + l.id), set = fn => { change(() => fn(self())); info(); };
    box.querySelector('[data-l="type"]').onchange = ev => set(x => { x.type = ev.target.value; x.kv = POWER.has(x.type) ? x.kv || 132 : null; if (!x.kv) x.circuits = 1; });
    if (power) {
      box.querySelector('[data-l="kv"]').onchange = ev => set(x => { x.kv = +ev.target.value; });
      box.querySelector('[data-l="circuits"]').onchange = ev => { const v = parseInt(ev.target.value, 10); if (v >= 1 && v <= 40) set(x => { x.circuits = v; }); else info(); };
    }
    box.querySelector('[data-do="view"]').onclick = () => fit(path(self())); box.querySelector('[data-do="remove"]').onclick = () => remove('L' + l.id);
  }
  function itemInfo(box, i) {
    const k = BY[i.kind], e = api.esc, mine = joinedTo(i.id);
    box.innerHTML = `<button type="button" class="wm-x" aria-label="Close details">×</button><p class="wm-kicker">Simulated · ${k.name}</p><h2>${e(i.name)}</h2>
      <div class="wm-form"><label>Name<input data-f="name" maxlength="60" value="${e(i.name)}" autocomplete="off"></label>
      ${k.unit ? `<label>Size, ${k.unit}<input data-f="size" type="number" min="0" step="any" inputmode="decimal" value="${i.size}"></label>` : ''}</div>
      <p class="wm-src">${k.unit && i.size === k.size ? 'This size is an example. Set your own.' : ''}</p><p class="wm-warn" data-ground hidden></p>
      ${done()}
      <div class="wm-acts"><button type="button" class="wm-btn" data-do="move">Move</button><button type="button" class="wm-btn" data-do="left" aria-label="Turn left">⟲ Turn</button><button type="button" class="wm-btn" data-do="right" aria-label="Turn right">Turn ⟳</button><button type="button" class="wm-btn" data-do="copy">Copy</button><button type="button" class="wm-btn" data-do="remove">Remove</button></div>
      <section class="wm-find" data-find></section>
      <h3>Connect to something</h3><div class="wm-chips wm-joins">${Object.entries(LINKS).map(([t, v]) => `<button type="button" class="wm-tchip" data-from="${t}">${swatch(t)}${v[0]}</button>`).join('')}</div>
      ${mine.length ? `<ul class="wm-mine">${mine.map(l => `<li><button type="button" class="wm-item" data-link="L${l.id}">${swatch(l.type)}<span>${e(called(l.a.item === i.id ? l.b : l.a))}<small>${e(linkText(l))}</small></span></button></li>`).join('')}</ul>` : ''}
      <p class="wm-src">${Math.abs(i.lat).toFixed(4)}° ${i.lat < 0 ? 'S' : 'N'}, ${Math.abs(i.lon).toFixed(4)}° ${i.lon < 0 ? 'W' : 'E'} · you placed this; it is not a real site</p>`;
    box.querySelector('[data-f="name"]').onchange = ev => { const v = ev.target.value.trim().slice(0, 60) || k.name; if (v !== i.name) change(() => { item(i.id).name = v; }); info(); };
    const size = box.querySelector('[data-f="size"]');
    if (size) size.onchange = () => { const v = parseFloat(size.value); if (v > 0 && v <= 1e9) { api.status(''); if (v !== i.size) change(() => { item(i.id).size = v; }); } else api.status('A size must be more than 0.'); info(); };
    const spin = d => { change(() => { const t = item(i.id); t.turn = (t.turn + d + 360) % 360; }); };
    const DO = { move: () => startPlacing(i.kind, i.id), copy: () => copy(i.id), remove: () => remove(i.id), left: () => spin(-15), right: () => spin(15) };
    box.querySelectorAll('[data-do]').forEach(b => { if (DO[b.dataset.do]) b.onclick = () => DO[b.dataset.do](); });
    box.querySelectorAll('[data-from]').forEach(b => b.onclick = () => startJoining(b.dataset.from, i.id));
    box.querySelectorAll('[data-link]').forEach(b => b.onclick = () => { select(b.dataset.link); fit(path(link(b.dataset.link))); });
    ground(box, i); find(box, i);
  }
  // sea or land under it, read from the background map; the satellite view has no such layer, and then nothing is said
  function ground(box, i) {
    const p = box.querySelector('[data-ground]'), look = () => {
      if (!p.isConnected || !item(i.id)) return;
      const ids = map.getStyle().layers.filter(l => l['source-layer'] === 'water' && l.type === 'fill').map(l => l.id), q = map.project([i.lon, i.lat]), c = map.getCanvas();
      if (!ids.length || map.getZoom() < 9 || q.x < 0 || q.y < 0 || q.x > c.clientWidth || q.y > c.clientHeight) return;
      const wet = map.queryRenderedFeatures(q, { layers: ids }).length > 0, wrong = AT_SEA.has(i.kind) ? !wet : wet && i.kind !== 'dam' && i.kind !== 'hydro' && i.kind !== 'pylon' && i.kind !== 'gauge';
      p.hidden = !wrong; p.textContent = AT_SEA.has(i.kind) ? 'This stands on land. It belongs in the sea.' : 'This stands in water. Move it to land.';
    };
    if (map.loaded() && !map.isMoving()) look(); else map.once('idle', look);
  }

  // ------------------------------------------------------------------ real power near the chosen thing
  const WORD = { hydro: 'hydro', wind: 'wind', thermal: 'thermal plants', nuclear: 'nuclear', other: 'other sources' };
  async function find(box, i) {
    const at = box.querySelector('[data-find]'), k = BY[i.kind], e = api.esc, mine = ++round, F = window.NordlFind;
    const here = () => mine === round && on && chosen === i.id && at.isConnected;
    if (!F || !k.role) { if (found) { found = null; draw(); } return; }
    const head = `<h3>Real power near here</h3>`;
    if (!F.possible(i.lon, i.lat)) { at.innerHTML = `${head}<p class="wm-src">This works in Norway, Sweden, Finland and Denmark so far.</p>`; if (found) { found = null; draw(); } return; }
    if (!found) at.innerHTML = `${head}<p class="wm-src">Looking…</p>`;
    const [ok, energy] = await Promise.all([F.load(api.get), F.energy ? F.energy : (F.energy = api.get('data/energy.json').then(d => { if (!d) F.energy = null; else setTimeout(() => { F.energy = null; }, 600000); return d; }))]);
    if (!here()) return;
    if (!ok) { at.innerHTML = `${head}<p class="wm-src">The grid data could not load. Close this and open it again to retry.</p>`; return; }
    const area = F.area(i.lon, i.lat), r = area && F.near(i.lon, i.lat, i.size);
    if (!r) { at.innerHTML = `${head}<p class="wm-src">This works in Norway, Sweden, Finland and Denmark so far.</p>`; found = null; draw(); return; }
    found = { r, lines: F.lines(i.lon, i.lat, 25) }; draw();
    const p = F.price(energy, area.zone), s = F.supply(energy, area.country), w = F.water(energy, area.zone), mw = number(i.size), eur = v => '€' + api.fmt(Math.round(v)), makes = k.role === 'make';
    const linked = joinedTo(i.id, true).length > 0, all = [...r.strong, r.weak].filter(Boolean);
    const station = (x, n, note) => `<li><b>${e(x.name || 'Substation without a name')}</b><small>${x.kvs.join('/')} kV · ${far(x.km)} away${x.operator ? ' · ' + e(x.operator.split(';').join(', ')) : ''}${x.plant ? ' · at a power plant' : ''}${note || ''}</small>
      <span class="wm-acts"><button type="button" class="wm-btn" data-show="${n}">Show</button><button type="button" class="wm-btn" data-wire="${n}">Connect</button></span></li>`;
    at.innerHTML = `<h3>Real power near here <em>real data</em></h3>
      <p>${mw} MW needs about <b>${r.need.name}</b>${r.need.circuits > 1 ? `, with ${r.need.circuits} lines side by side` : ''}${r.need.small ? '. The local 11–22 kV grid may be enough, but we do not have that grid' : ''}.</p>
      ${r.strong.length ? `<h4>Nearest substations that are strong enough</h4><ul>${r.strong.map((x, n) => station(x, n)).join('')}</ul>` : '<p>No substation that strong within 150 km.</p>'}
      ${r.weak ? `<h4>Closer, but smaller</h4><ul>${station(r.weak, r.strong.length, ` · would take about ${r.weak.circuits} lines`)}</ul>` : ''}
      ${r.strong.length && !linked ? `<button type="button" class="wm-btn wm-build" data-build>Build the connection</button><p class="wm-src">Adds a substation next to it, a cable to that, and a line to ${e(r.strong[0].name || 'the nearest strong substation')}. One Undo takes it all back.</p>` : ''}
      ${r.line ? `<p>Nearest strong enough line: ${r.line.kv} kV, ${far(r.line.km)} away${r.line.cable ? ' (cable)' : ''}.</p>` : ''}
      <h4>Price area ${area.zone}, ${e(area.country)}</h4>
      ${area.border ? `<p class="wm-src">Close to ${area.border}. Our outlines are simplified, so check which area applies.</p>` : ''}${area.sea ? '<p class="wm-src">At sea: the nearest price area is used.</p>' : ''}
      ${p ? `<dl><dt>Price now</dt><dd>${eur(p.now)} per MWh</dd><dt>Today</dt><dd>${eur(p.mean)} on average, ${eur(p.min)} to ${eur(p.max)}</dd><dt>${makes ? 'Worth' : 'Cost'}</dt><dd>about ${eur(p.mean * i.size)} an hour at full power</dd></dl><p class="wm-src">Market price at today’s average, without grid fees and tax.</p>` : '<p class="wm-src">We hold no price for this hour.</p>'}
      ${s ? `<p>${e(area.country)} now makes ${api.fmt(Math.round(s.makes))} MW, mostly ${s.top.map(([n, v]) => `${WORD[n] || n} (${Math.round(v * 100)}%)`).join(' and ')}, and uses ${api.fmt(Math.round(s.uses))} MW. ${mw} MW is ${(i.size / s.uses * 100).toFixed(i.size / s.uses < .01 ? 2 : 1)}% of that use.${s.hours > 2 ? ` These figures are ${Math.floor(s.hours)} hours old.` : ''}</p>` : ''}
      ${w ? `<p>Reservoirs in ${area.zone} are ${api.fmt(w.fill, 1)}% full${w.normal ? `; normal for the week is ${api.fmt(w.normal, 1)}%` : ''}.</p>` : ''}
      ${r.plants.length ? `<p>Power plants within 50 km: ${r.plantCount}${r.plantCount > 1 ? `, together ${api.fmt(Math.round(r.plantMw))} MW` : ''}. Largest: ${r.plants.map(x => `${e(x.name)} (${api.fmt(Math.round(x.mw))} MW)`).join(', ')}.</p>` : ''}
      <p class="wm-src"><b>Not known here:</b> whether the grid has room. Only the grid company can say, and there may be a queue. Distances are straight lines, and strong enough is a rule of thumb.</p>
      <p class="wm-src">Sources: ${e(F.sources.grid)}; ${e(F.sources.plants)}${p ? '; price: ' + e(p.source) : ''}${s ? '; supply: ' + e(s.source) : ''}.</p>`;
    at.querySelectorAll('[data-show]').forEach(b => b.onclick = () => { const x = all[+b.dataset.show]; fit([[i.lon, i.lat], [x.lon, x.lat]]); });
    at.querySelectorAll('[data-wire]').forEach(b => b.onclick = () => { const x = all[+b.dataset.wire]; if (links.length >= MAX_LINKS) return; change(() => join('line', { item: i.id }, realEnd(x))); info(); fit([[i.lon, i.lat], [x.lon, x.lat]]); });
    const b = at.querySelector('[data-build]'); if (b) b.onclick = () => buildTo(i.id, r.strong[0]);
  }

  // ------------------------------------------------------------------ switching, pointer and keys
  function set(to) {
    if (on === to) return;
    on = to; stop(); chosen = null; drag = null; found = null; api.closeInfo(); api.status('');
    document.body.classList.toggle('wm-simming', on); document.body.classList.remove('wm-open');
    document.querySelectorAll('[data-mode]').forEach(b => { const me = (b.dataset.mode === 'sim') === on; b.classList.toggle('on', me); b.setAttribute('aria-pressed', me); });
    $('.wm-panel-toggle').textContent = on ? 'Build' : 'Layers'; $('#wmSim').hidden = $('#wmSimNote').hidden = !on; $('#wmPanel').setAttribute('aria-label', on ? 'Things to build' : 'Map layers');
    api.onMode(on); api.panelState(); show();
  }
  function attach(m, o) {
    map = m; api = o;
    try { ({ items, links } = unpack(localStorage.getItem(KEEP)) || { items: [], links: [] }); } catch { kept = false; }
    document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => set(b.dataset.mode === 'sim'));
    $('#wmPlace [data-middle]').onclick = () => put(map.getCenter());
    const cancel = () => { stop(); draw(); panel(); info(); }; $('#wmPlace [data-cancel]').onclick = cancel;
    map.on('click', e => { if (!on || Date.now() - dragged < 300) return; if (placing) put(e.lngLat); else if (joining) reach(at(e.point, true), e.lngLat); else select(at(e.point)); });
    map.on('mousemove', e => {
      if (!on || drag) return;
      map.getCanvas().style.cursor = placing || joining ? 'crosshair' : at(e.point) ? 'grab' : '';
      if (joining && joining.from) { const s = map.getSource('sim-draft'); if (s) s.setData(draft([e.lngLat.lng, e.lngLat.lat])); }
    });
    // drag to move: with a mouse anything, with a finger only what is already chosen, so that the map can still be pushed around
    const down = (e, touch) => {
      if (!on || placing || joining || (touch ? e.points.length !== 1 : e.originalEvent.button !== 0)) { drag = null; return; }
      const id = at(e.point), i = item(id); if (!i || (touch && id !== chosen)) return;
      e.preventDefault(); drag = { id, from: e.point, dlon: i.lon - e.lngLat.lng, dlat: i.lat - e.lngLat.lat, moved: false };
    };
    const to = e => {
      if (!drag) return;
      if (!drag.moved) { if (Math.hypot(e.point.x - drag.from.x, e.point.y - drag.from.y) < 5) return; drag.moved = true; remember(); if (chosen !== drag.id) found = null; chosen = drag.id; map.getCanvas().style.cursor = 'grabbing'; }
      const i = item(drag.id); i.lon = +(((e.lngLat.lng + drag.dlon + 180) % 360 + 360) % 360 - 180).toFixed(6); i.lat = +Math.max(-85, Math.min(85, e.lngLat.lat + drag.dlat)).toFixed(6); draw();
    };
    const up = () => { if (drag && drag.moved) { dragged = Date.now(); keep(); panel(); info(); map.getCanvas().style.cursor = ''; } drag = null; };
    map.on('mousedown', e => down(e, false)); map.on('touchstart', e => down(e, true)); map.on('mousemove', to); map.on('touchmove', to);
    window.addEventListener('mouseup', up); window.addEventListener('touchend', up); window.addEventListener('touchcancel', up);
    window.addEventListener('keydown', e => {
      if (!on || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      const z = (e.ctrlKey || e.metaKey) && e.key.toLowerCase();
      if (e.key === 'Escape') { if (placing || joining) cancel(); else if (chosen) select(null); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && chosen && !placing && !joining) { e.preventDefault(); remove(chosen); }
      else if (z === 'z' && !e.shiftKey) { e.preventDefault(); ACT.undo(); } else if (z === 'y' || (z === 'z' && e.shiftKey)) { e.preventDefault(); ACT.redo(); }
    });
    // the same build open in another tab: take over what was saved there, so that neither tab overwrites the other with an old copy
    window.addEventListener('storage', e => {
      if (e.key !== KEEP || drag) return;
      ({ items, links } = unpack(e.newValue) || { items: [], links: [] }); back = []; forward = []; const busy = placing && (!moving || item(moving)); if (!busy) stop();
      if (!item(chosen) && !link(chosen)) chosen = null; if (on) { show(); if (!busy) info(); }
    });
    if (new URLSearchParams(location.search).get('map') === 'simulated') set(true);
  }
  const plain = v => JSON.parse(JSON.stringify(v));
  window.NordlSim = { attach, add, set, read, get on() { return on; }, get items() { return plain(items); }, get links() { return plain(links); }, get found() { return found && plain(found.r); }, deselect() { chosen = null; found = null; if (on) { draw(); panel(); } }, KINDS: KINDS.map(k => k.kind) };
})();
