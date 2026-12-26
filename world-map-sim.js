/* Simulated map (map.html): an almost empty map to build on. The visitor places power stations, data centres, lines and more
   from our 3D symbols, connects them, moves, turns, sizes and removes them. The build lives on this device only (and in a file the visitor saves).
   Rule: real and simulated never mix. While this map is on, every real layer is hidden; while it is off, nothing built here is drawn.
   Two exceptions, always amber and marked "real" in words: the real grid around the chosen thing, found by world-map-find.js, and copies of real
   things the visitor adds to the build with world-map-real.js (Nordic countries so far). A copy keeps its original values; the real data never changes.
   Sizes are the visitor's own numbers. What a build leads to is worked out by world-map-result.js: answer first, then why, then the proof. */
(function () {
  'use strict';
  if (!window.NordlFind || !window.NordlReal || !window.NordlResult) return;   // one of them was lost on the way: then there is no Simulated map, and world-map.js says so
  const KEEP = 'nordl-sim-v1', NATURE = 'nordl-sim-nature', MAX = 200, MAX_LINKS = 300, CLOSE = 14.6, SHEET = [6, 6];   // picture sheet world-map-models.webp: columns, rows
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
  const LINKS = { line: ['Power line', '#6fe3c4'], cable: ['Power cable', '#6fe3c4'], sea: ['Sea cable', '#9fdcff'], dc: ['HVDC cable', '#d7f26a'], gas: ['Gas pipe', '#f28fad'], water: ['Water pipe', '#58b9ff'], data: ['Data cable', '#caa1f2'] };
  const R = window.NordlResult, L = window.NordlReal, MAKES = new Set(KINDS.filter(k => k.role === 'make').map(k => k.kind)), POWER = new Set(['line', 'cable', 'sea', 'dc']), YARD = R.YARD;

  const $ = s => document.querySelector(s), open = new Set(['Make power']), NONE = { type: 'FeatureCollection', features: [] };
  let map, api, on = false, items = [], links = [], chosen = null, placing = null, moving = null, joining = null, back = [], forward = [], kept = true, drag = null, dragged = 0, found = null, round = 0, seen = null, checked = null, nature = null, last = null;
  const opened = new Set();

  // ------------------------------------------------------------------ the build: checked on the way in, kept on this device
  // anything read from storage or a file is untrusted: only known kinds, real positions and plain values get through
  const real = v => typeof v === 'number' && Number.isFinite(v), spot = p => Array.isArray(p) && real(p[0]) && real(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 85;
  const text = (s, n) => typeof s === 'string' ? s.trim().slice(0, n) : '';
  function clean(d) {
    if (!d || (d.schemaVersion !== 1 && d.schemaVersion !== 2) || !Array.isArray(d.items)) return null;      // 2: with copies of real things
    const out = [], ids = new Set(), was = new Map();
    for (const x of d.items) {
      if (out.length >= MAX) break;
      if (!x || typeof x !== 'object' || !Object.hasOwn(BY, x.kind) || !spot([x.lon, x.lat])) continue;
      const copy = x.real === undefined ? null : L.clean(x.real, MAKES); if (x.real !== undefined && (!copy || copy.of === 'line' || (copy.of === 'plant' ? !MAKES.has(x.kind) : x.kind !== 'substation'))) continue;      // never let a damaged copy pass as something new
      const k = BY[x.kind], size = copy && !(real(x.size) && x.size > 0 && x.size <= 1e9) ? (copy.of === 'station' ? null : copy.was.mw) : k.unit ? (real(x.size) && x.size > 0 && x.size <= 1e9 ? x.size : k.size) : null;
      let id = Number.isInteger(x.id) && x.id > 0 && x.id < 1e9 ? x.id : 1; while (ids.has(id)) id++; ids.add(id); if (!was.has(x.id)) was.set(x.id, id);
      const kv = v => real(v) && v >= 1 && v <= 1500 ? v : undefined, i = { id, kind: x.kind, name: text(x.name, 60) || k.name, lon: +x.lon.toFixed(6), lat: +x.lat.toFixed(6), size, turn: real(x.turn) ? ((x.turn % 360) + 360) % 360 : 0 };
      // only where they mean something: a substation's two voltages and number of transformers, a site's share of the year at full power
      if (copy) { i.name = copy.was.name; i.turn = 0; i.real = copy; if (x.closed === true) i.closed = true; out.push(i); continue; }
      const more = YARD.has(x.kind) ? { hi: kv(x.hi), lo: kv(x.lo), units: Number.isInteger(x.units) && x.units >= 1 && x.units <= 20 ? x.units : undefined } : k.role === 'make' || k.role === 'use' ? { load: real(x.load) && x.load > 0 && x.load <= 100 ? x.load : undefined } : {};
      for (const [n, v] of Object.entries(more)) if (v !== undefined) i[n] = v;
      out.push(i);
    }
    const end = e => !e || typeof e !== 'object' ? null : was.has(e.item) ? { item: was.get(e.item) }
      : spot(e.at) && e.item === undefined ? { at: [+e.at[0].toFixed(6), +e.at[1].toFixed(6)], name: text(e.name, 60) || 'Real substation', kvs: (Array.isArray(e.kvs) ? e.kvs : []).filter(v => real(v) && v >= 1 && v <= 1500).slice(0, 4) } : null;
    const joined = [];
    for (const l of Array.isArray(d.links) ? d.links : []) {
      if (joined.length >= MAX_LINKS) break;
      if (!l || typeof l !== 'object' || !Object.hasOwn(LINKS, l.type)) continue;
      const a = end(l.a), b = end(l.b); if (!a || !b || (a.item && a.item === b.item) || (a.at && b.at && a.at.join() === b.at.join() && l.real === undefined)) continue;
      const power = POWER.has(l.type), copy = l.real === undefined ? null : L.clean(l.real, MAKES); if (l.real !== undefined && (!copy || copy.of !== 'line' || l.type !== copy.was.type)) continue;
      joined.push({ id: joined.length + 1, type: l.type, a, b, via: (Array.isArray(l.via) ? l.via : []).filter(spot).slice(0, copy ? 130 : 40).map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]),
        kv: power ? (real(l.kv) && l.kv >= 1 && l.kv <= 1500 ? l.kv : 132) : null, circuits: power && Number.isInteger(l.circuits) && l.circuits >= 1 && l.circuits <= 40 ? l.circuits : 1, ...(copy ? { real: copy, ...(l.closed === true ? { closed: true } : {}) } : {}) });
    }
    return { items: out, links: joined };
  }
  const copies = () => [...items, ...links].filter(x => x.real), pathOf = x => x.a ? path(x) : null;
  const pack = () => copies().length ? JSON.stringify({ schemaVersion: 2, note: 'A build from the Nordl Energy Simulated map. Things with "real" are copies of real ones, as the visitor changed them; "was" holds the original values. The rest are not real sites.', items, links }) : JSON.stringify({ schemaVersion: 1, note: 'A build from the Nordl Energy Simulated map. Not real sites.', items, links });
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
  const number = v => api.fmt(v, Number.isInteger(+v.toFixed(1)) ? 0 : 1), sizeText = i => i.real && i.real.of === 'station' ? [i.real.was.kvs.length ? i.real.was.kvs.join('/') + ' kV' : '', i.size == null ? 'size not known' : number(i.size) + ' MVA, your number'].filter(Boolean).join(' · ') : i.size == null ? (i.real ? 'size not known' : '') : number(i.size) + ' ' + BY[i.kind].unit;
  const next = list => Math.max(0, ...list.map(x => x.id)) + 1, far = v => v < 1 ? Math.round(v * 1000 / 10) * 10 + ' m' : (v < 10 ? v.toFixed(1) : Math.round(v)) + ' km';
  const where = e => { if (e.at) return e.at; const i = item(e.item); return i ? [i.lon, i.lat] : null; }, called = e => e.at ? e.name : (item(e.item) || {}).name;
  // a real substation keeps its voltages when it is in the build; its closing is the visitor's
  const kvsOf = e => { const i = e.item && item(e.item); return e.kvs || (i && i.real && i.real.of === 'station' ? i.real.was.kvs : []); }, yardAt = p => items.find(i => i.real && i.real.of === 'station' && NordlFind.km([i.lon, i.lat], p) < .4);
  // a connection's name; a real line has none in our data, and an end that is not at a substation has no name either
  const lineName = l => { const n = [l.a, l.b].filter(e => !l.real || e.item || e.kvs.length).map(called); return n.length === 2 ? n.join(' – ') : `${l.real.was.kv} kV ${l.type === 'cable' ? 'cable' : 'line'}${n.length ? ' from ' + n[0] : ''}`; };
  const path = l => [where(l.a), ...l.via, where(l.b)], long = p => p.slice(1).reduce((t, q, i) => t + NordlFind.km(p[i], q), 0);
  // the build as world-map-result.js reads it: what runs in every line, and what is wrong
  // real substations in it stand for the real grid, as they do outside it; what runs in the real lines today is not known, so they are not calculated
  const plainEnd = e => { const i = e.item && item(e.item); return i && i.real && i.real.of === 'station' ? { at: [i.lon, i.lat], name: i.name, kvs: i.real.was.kvs } : e; };
  const build = () => ({ items: items.filter(i => !i.closed && !(i.real && i.real.of === 'station')).map(i => i.size == null && BY[i.kind].role ? { ...i, size: 0 } : i), links: links.filter(l => !l.real).map(l => ({ ...l, a: plainEnd(l.a), b: plainEnd(l.b) })), role: k => BY[k].role, length: l => long(path(l)), name: l => `${LINKS[l.type][0]} ${called(l.a)} – ${called(l.b)}` });
  function check() { const b = build(), flows = R.flows(b); checked = { build: b, flows, faults: [...R.faults(b, flows), ...realFaults()] }; }
  function realFaults() {      // what the visitor's own changes to real things leave behind
    const out = [];
    for (const l of links) for (const e of [l.a, l.b]) {
      const i = e.item && item(e.item), name = `${LINKS[l.type][0]} ${lineName(l)}`; if (l.closed) continue;
      if (i && i.closed) out.push({ link: l.id, bad: !l.real, text: `${name} ends at ${i.name}, which is ${i.real.of === 'plant' ? 'closed' : 'taken away'} in your plan` });
      else if (l.real && l.kv !== l.real.was.kv && kvsOf(e).length && !kvsOf(e).some(v => Math.abs(v - l.kv) <= .03 * l.kv)) out.push({ link: l.id, bad: false, text: `You set ${name} to ${l.kv} kV, but ${called(e)} has ${kvsOf(e).join(' and ')} kV. It would need new equipment` });
    }
    return out;
  }
  const faultsOf = id => checked.faults.filter(f => typeof id === 'string' ? 'L' + f.link === id : f.item === id);
  const joinedTo = (id, power) => links.filter(l => (l.a.item === id || l.b.item === id) && (!power || POWER.has(l.type)));

  // ------------------------------------------------------------------ on the map
  const fc = f => ({ type: 'FeatureCollection', features: f }), pt = (c, properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: c } }), ln = (c, properties) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: c } });
  const shapes = () => fc(items.map(i => pt([i.lon, i.lat], { id: i.id, name: i.real ? `${L.words(i)}: ${i.name}` : i.name, role: BY[i.kind].role, real: !!i.real, closed: !!i.closed, chosen: i.id === chosen, bad: faultsOf(i.id).some(f => f.bad) })));
  const linkText = l => (l.kv ? `${l.circuits > 1 ? l.circuits + ' × ' : ''}${l.kv} kV${l.type === 'dc' ? ' DC' : ''} · ` : '') + far(l.real && l.real.was.km || long(path(l)));
  const linkShapes = () => fc(links.map(l => ln(path(l), { id: 'L' + l.id, type: l.type, color: l.real ? '#f2a541' : LINKS[l.type][1], closed: !!l.closed, text: (l.real ? L.words(l) + ' · ' : '') + linkText(l), kv: l.kv || 0, bad: faultsOf('L' + l.id).some(f => f.bad), chosen: 'L' + l.id === chosen })));
  const natureShapes = () => fc((nature && nature.areas || []).filter(a => a.rings.length).map(a => ({ type: 'Feature', properties: { name: a.name, hit: a.inside || a.lines.length > 0 }, geometry: { type: 'Polygon', coordinates: a.rings } })));
  // the real substations on the map: those found for the chosen thing and those something is connected to
  function reals() {
    const out = found ? [...found.r.strong, found.r.weak].filter(s => s && !yardAt([s.lon, s.lat])) : [];
    for (const l of links) for (const e of [l.a, l.b]) if (e.at && !(l.real && !e.kvs.length) && !out.some(s => s.lon === e.at[0] && s.lat === e.at[1])) out.push({ lon: e.at[0], lat: e.at[1], name: e.name, kvs: e.kvs });
    return out;
  }
  function realShapes() {      // amber, and named as real
    return fc([...(found ? found.lines : []).map(l => ln(l.p, { kv: l.kv, cable: l.cable })), ...reals().map((s, n) => pt([s.lon, s.lat], { n, name: `Real: ${s.name || 'substation'}${s.kvs.length ? `\n${s.kvs.join('/')} kV` : ''}` }))]);
  }
  // pylons along the overhead lines, for the eye only: the real number and places would be another matter
  function pylons() {
    const out = [], gap = 0.32;
    for (const l of links) {
      if (l.type !== 'line' || l.real) continue;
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
    if (on) check(); put('sim-nature', natureShapes); put('sim', shapes); put('sim-links', linkShapes); put('sim-real', realShapes); put('sim-draft', draft);
    note();
    if (window.NordlMap3D) NordlMap3D.sim(on ? [...items.filter(i => !i.closed), ...pylons()] : null);
  }
  const note = () => { if (on) $('#wmSimNote').textContent = found || reals().length || copies().length || L.on ? 'Teal is yours, amber is real' : 'Simulated: only what you build'; };
  const draft = (to) => { if (!joining || !joining.from) return NONE; const p = [where(joining.from), ...joining.via, ...(Array.isArray(to) ? [to] : [])]; return p.length > 1 && p[0] ? fc([ln(p, { color: LINKS[joining.type][1] })]) : NONE; };
  function add() {      // called again after every change of map style
    if (!map || map.getSource('sim')) return;
    L.add(); check(); for (const [id, d] of [['sim-nature', natureShapes], ['sim', shapes], ['sim-links', linkShapes], ['sim-real', realShapes], ['sim-draft', draft]]) map.addSource(id, { type: 'geojson', data: on ? d() : NONE, ...(id === 'sim-real' ? { attribution: '© OpenStreetMap contributors (ODbL), via Overture Maps' } : id === 'sim-nature' ? { attribution: 'Protected areas: European Environment Agency' } : {}) });
    const zoom = (...s) => ['interpolate', ['exponential', 2], ['zoom'], ...s], isLine = ['==', ['geometry-type'], 'LineString'], isPoint = ['==', ['geometry-type'], 'Point'];
    const halo = { 'text-color': '#f4fbff', 'text-halo-color': '#04101a', 'text-halo-width': 1.6 }, font = { 'text-font': ['Noto Sans Bold'], 'text-size': 12 };
    const guard = ['case', ['get', 'hit'], '#ff6b6b', '#8ee68a'];
    map.addLayer({ id: 'sim-nature', type: 'fill', source: 'sim-nature', paint: { 'fill-color': guard, 'fill-opacity': .16 } });
    map.addLayer({ id: 'sim-nature-edge', type: 'line', source: 'sim-nature', paint: { 'line-color': guard, 'line-width': 1.4, 'line-opacity': .8 } });
    map.addLayer({ id: 'sim-real-line', type: 'line', source: 'sim-real', filter: isLine, paint: { 'line-color': '#f2a541', 'line-opacity': .55, 'line-width': ['step', ['get', 'kv'], 1, 100, 1.6, 200, 2.4, 380, 3.2] } });
    map.addLayer({ id: 'sim-real', type: 'circle', source: 'sim-real', filter: isPoint, paint: { 'circle-color': '#06101a', 'circle-radius': 7, 'circle-stroke-color': '#f2a541', 'circle-stroke-width': 3 } });
    const thick = ['step', ['get', 'kv'], 3, 1, 2, 45, 2.6, 100, 3.4, 200, 4.4, 380, 5.6], w = ['+', thick, ['case', ['get', 'chosen'], 2, 0]];      // thicker with the voltage
    map.addLayer({ id: 'sim-link-bad', type: 'line', source: 'sim-links', filter: ['get', 'bad'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ff5d5d', 'line-width': 14, 'line-opacity': .5 } });
    const body = { 'line-color': ['get', 'color'], 'line-width': w, 'line-opacity': ['case', ['get', 'closed'], .3, 1] };
    map.addLayer({ id: 'sim-link', type: 'line', source: 'sim-links', filter: ['!', ['in', ['get', 'type'], ['literal', ['cable', 'data', 'sea', 'dc']]]], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: body });
    map.addLayer({ id: 'sim-link-under', type: 'line', source: 'sim-links', filter: ['in', ['get', 'type'], ['literal', ['cable', 'data']]], layout: { 'line-join': 'round' }, paint: { ...body, 'line-dasharray': [2, 1.4] } });
    map.addLayer({ id: 'sim-link-sea', type: 'line', source: 'sim-links', filter: ['==', ['get', 'type'], 'sea'], layout: { 'line-join': 'round' }, paint: { ...body, 'line-dasharray': [4, 1] } });
    map.addLayer({ id: 'sim-link-dc', type: 'line', source: 'sim-links', filter: ['==', ['get', 'type'], 'dc'], layout: { 'line-join': 'round' }, paint: { ...body, 'line-dasharray': [6, 1, 1, 1] } });
    map.addLayer({ id: 'sim-link-hit', type: 'line', source: 'sim-links', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 18 } });
    map.addLayer({ id: 'sim-draft', type: 'line', source: 'sim-draft', paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [1, 1.2] } });
    map.addLayer({ id: 'sim-ring', type: 'circle', source: 'sim', filter: ['get', 'chosen'], paint: { 'circle-pitch-alignment': 'map', 'circle-color': '#6fe3c4', 'circle-opacity': .1, 'circle-stroke-color': '#6fe3c4', 'circle-stroke-width': 2,
      'circle-radius': zoom(12.1, 15, 12.3, 60, 15, 95, 19, 1500) } });
    map.addLayer({ id: 'sim-bad', type: 'circle', source: 'sim', filter: ['get', 'bad'], paint: { 'circle-color': '#ff5d5d', 'circle-opacity': .25, 'circle-radius': zoom(2, 9, 12, 17, 15, 40), 'circle-stroke-color': '#ff5d5d', 'circle-stroke-width': 2 } });
    map.addLayer({ id: 'sim-dot', type: 'circle', source: 'sim', paint: { 'circle-color': ['match', ['get', 'role'], 'make', '#ffd166', 'use', '#7cc4ff', 'store', '#8ee68a', '#c9d3df'], 'circle-radius': zoom(2, 5, 12, 8), 'circle-opacity': ['case', ['get', 'closed'], .2, 1], 'circle-stroke-color': ['case', ['get', 'real'], '#f2a541', '#06101a'], 'circle-stroke-width': ['case', ['get', 'real'], 3, 1.5] } });
    map.addLayer({ id: 'sim-link-label', type: 'symbol', source: 'sim-links', layout: { ...font, 'text-size': 11, 'symbol-placement': 'line-center', 'text-field': ['get', 'text'], 'text-offset': [0, -1] }, paint: halo });
    map.addLayer({ id: 'sim-real-label', type: 'symbol', source: 'sim-real', filter: isPoint, layout: { ...font, 'text-field': ['get', 'name'], 'text-anchor': 'top', 'text-offset': [0, .9] }, paint: { ...halo, 'text-color': '#ffc877' } });
    // names never cover each other: the map leaves out those without room, and places the chosen one first
    map.addLayer({ id: 'sim-label', type: 'symbol', source: 'sim', layout: { ...font, 'text-field': ['get', 'name'], 'text-anchor': 'top', 'text-offset': ['interpolate', ['exponential', 2], ['zoom'], 12, ['literal', [0, 1]], 12.3, ['literal', [0, 2.6]], 15, ['literal', [0, 4.2]], 18, ['literal', [0, 26]]], 'symbol-sort-key': ['case', ['get', 'chosen'], 0, 1], 'text-max-width': 12 }, paint: halo });
  }
  // under the pointer: a thing, a connection ('L4') or, while connecting, a real substation ({ real })
  function at(point, wantReal) {
    const near = (layers, d) => { layers = layers.filter(l => map.getLayer(l)); return layers.length ? map.queryRenderedFeatures([[point.x - d, point.y - d], [point.x + d, point.y + d]], { layers })[0] : null; };
    const f = window.NordlMap3D && NordlMap3D.hit(point); if (f && typeof f.properties.id === 'number') return f.properties.id;
    const d = near(['sim-dot'], 8); if (d) return d.properties.id;
    if (wantReal) { const r = near(['sim-real'], 12); if (r && reals()[r.properties.n]) return { real: reals()[r.properties.n] }; const t = L.hit(point); return t && t.of === 'station' ? { real: t } : null; }
    const l = near(['sim-link-hit'], 2); return l ? l.properties.id : f ? f.properties.id : null;
  }
  // while the map swaps its data for new data, MapLibre can throw "feature index out of bounds" for a moment. For the pointer's shape and a drag that is nothing found
  const swapping = e => /feature index out of bounds/.test(e && e.message), quiet = fn => { try { return fn(); } catch (e) { if (swapping(e)) return null; throw e; } };
  // L.hit keeps that to itself, so a press asks its layers first: then the press is asked again, not taken for the empty map
  const steady = p => { const layers = map.getStyle().layers.filter(l => l.source === 'real-here').map(l => l.id); if (layers.length) map.queryRenderedFeatures([[p.x - 12, p.y - 12], [p.x + 12, p.y + 12]], { layers }); };
  /* A press is not lost: the same place on the map is asked again on the next frames, for up to 300 ms. Then it is the empty map, except while connecting:
     there that would add a corner nobody asked for, so the visitor is told to press again. Right after a drawing a real substation can also be missing without
     an error. A press on one while connecting is then kept until the map finds it, as long as an ordinary press on a real thing is; no corner is left meanwhile.
     The visitor's next press, Escape or anything else that stops the connection ends it. The same goes for the visitor's own things, which are missing in the same
     way after a jump or when Undo brings one back: there an ordinary press is kept too, and nothing else at that place is opened first */
  let presses = 0;
  const due = q => L.due(q) || (!!map.getSource('sim-real') && !map.isSourceLoaded('sim-real') && reals().some(r => { const p = map.project([r.lon, r.lat]); return Math.abs(p.x - q.x) < 20 && Math.abs(p.y - q.y) < 20; }));
  const ownDue = q => !!map.getSource('sim') && !map.isSourceLoaded('sim') && items.some(i => { const p = map.project([i.lon, i.lat]); return Math.abs(p.x - q.x) < 14 && Math.abs(p.y - q.y) < 14; });
  function press(e) {
    if (placing) { presses++; put(e.lngLat); return; }
    const mine = ++presses, start = performance.now(), busy = joining, again = () => requestAnimationFrame(() => { if (mine === presses && on && !placing && joining === busy) ask(map.project(e.lngLat)); }), answer = (hit, t) => {
      if (busy) reach(hit, e.lngLat); else if (t) L.card(t); else if (hit === null && window.NordlWhere && NordlWhere.shown) { select(null); NordlWhere.tap([e.lngLat.lng, e.lngLat.lat]); } else { if (window.NordlWhere) NordlWhere.forget(); select(hit); }
    };
    const ask = point => {
      let hit, t = null; const ms = performance.now() - start, own = ownDue(point), wait = own || (!!busy && !!busy.from && due(point));
      try { steady(point); hit = at(point, !!busy); if (own && typeof hit !== 'number') hit = null; if (!busy && !own && hit === null) t = L.hit(point); } catch (x) {
        if (!swapping(x)) throw x;
        if (ms < (wait ? L.PATIENCE : 300)) again();
        else if (busy) api.status('The map was busy for a moment. Press once more.'); else answer(null, null);
        return;
      }
      if (wait && hit === null && (busy || ms < L.PATIENCE)) { if (ms < L.PATIENCE) again(); else api.status('The map was busy for a moment. Press once more.'); return; }
      answer(hit, t);
    };
    ask(e.point);
  }
  // the details opening on a phone change the size of the map, and that stops any movement: move once the new size is in place
  // A visitor who moves the map in the meantime keeps it: on a busy page the wait can be much longer than 180 ms, and the late movement took the map away again.
  // MINE marks this file's own movements; one that is still under way does not end the wait for the next
  const MINE = { ours: true }, view = () => { const c = map.getCenter(); return [c.lng * 1e6, c.lat * 1e6, map.getZoom() * 1e3, map.getPitch() * 10, map.getBearing() * 10]; };
  let soon = 0, was = null; const drop = () => { clearTimeout(soon); soon = 0; }, settled = fn => { drop(); was = view(); soon = setTimeout(() => { soon = 0; if (on && !drag) fn(); }, 180); };
  function yields() {
    const box = map.getCanvasContainer(); for (const k of ['wheel', 'pointerdown', 'touchstart']) box.addEventListener(k, drop, { capture: true, passive: true });
    box.addEventListener('keydown', e => { if (/^(Arrow|[-+=_]$)/.test(e.key)) drop(); }, true);
    // buttons, the search and the rest. A new size of the map also says 'movestart' and 'move', but the view stays and nothing is under way after it
    map.on('movestart', e => { if (soon && !e.ours) queueMicrotask(() => { if (map.isMoving()) drop(); }); });
    map.on('move', e => { if (!soon) return; const v = view(); if (e.ours) was = v; else if (v.some((x, i) => Math.abs(x - was[i]) > 1)) drop(); });
  }
  const goTo = i => settled(() => map.flyTo({ center: [i.lon, i.lat], ...middle(), zoom: Math.max(map.getZoom(), CLOSE), pitch: Math.max(map.getPitch(), 55), duration: 1800 }, MINE));
  const wideScreen = () => !matchMedia('(max-width: 760px), (max-width: 1020px) and (max-height: 500px) and (pointer: coarse)').matches;      // the same words as in world-map.css: a phone on its side has no panels over the map
  // what the open panels take of the map from the left and from the right. A tablet held upright and a narrow window are asked for what is open now; a large screen keeps room for both
  const ROOMY = 1190, taken = () => { const w = map.getCanvas().clientWidth, panel = $('#wmPanel'), box = $('#wmInfo');
    return { left: document.body.classList.contains('wm-closed') ? 0 : panel.offsetLeft + panel.offsetWidth, right: box.hidden ? 0 : w - box.offsetLeft }; };
  function sides() {
    const w = map.getCanvas().clientWidth; if (w >= ROOMY) return { left: 420, right: 370 };
    const t = taken(), left = t.left ? t.left + 48 : 60, right = t.right ? t.right + 38 : 60;
    return w - left - right < 240 && t.left && t.right ? { left: t.left + 14, right: t.right + 14 } : { left, right };      // little room between the two: all of the strip. Small and whole is better than large and half under the details
  }
  // the middle of what is free, where that is not the middle of the map
  const middle = () => { if (!wideScreen() || map.getCanvas().clientWidth >= ROOMY) return {}; const t = taken(); return { offset: [(t.left - t.right) / 2, 0] }; };
  function fit(points) {      // all of these in view, clear of the panels
    settled(() => { const b = points.reduce((x, p) => x.extend(p), new maplibregl.LngLatBounds(points[0], points[0])), c = map.getCanvas().clientHeight;
      map.fitBounds(b, { padding: wideScreen() ? { ...sides(), top: 90, bottom: 90 } : { left: 45, right: 60, top: Math.min(170, c * .42), bottom: Math.min(95, c * .25) }, maxZoom: CLOSE, pitch: 0, bearing: 0, duration: 1400 }, MINE); });
  }
  // on a phone the details cover the lower half: slide the map if the thing would be hidden there or behind the panels
  const reveal = i => settled(() => {
    const q = map.project([i.lon, i.lat]), { clientWidth: w, clientHeight: h } = map.getCanvas(), wide = wideScreen(), tight = wide && w < ROOMY, t = tight ? taken() : null;
    const left = tight ? Math.max(60, t.left + 20) : wide ? 390 : 60, right = tight ? Math.max(60, t.right + 20) : wide ? 350 : 60;
    if (q.x < left || q.x > w - right || q.y < Math.min(170, h * .42) || q.y > h - Math.min(100, h * .25)) map.easeTo({ center: [i.lon, i.lat], ...middle(), duration: 500 }, MINE);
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
  // from "Where can it go?": a thing of this kind and size at a place found there
  function place(kind, p, size) {
    if (!Object.hasOwn(BY, kind) || !spot(p)) return; if (items.length >= MAX) { api.status(`A build can hold ${MAX} things.`); return; }
    stop(); let i; change(() => { i = { id: next(items), kind, name: free(BY[kind].name), lon: +p[0].toFixed(6), lat: +p[1].toFixed(6), size: size > 0 && size <= 1e9 ? size : BY[kind].size, turn: 0 }; items.push(i); }); select(i.id); goTo(i);
  }
  function free(name) { const used = new Set(items.map(i => i.name)); let n = name, c = 2; while (used.has(n)) n = `${name} ${c++}`; return n; }
  function remove(id) {
    const x = item(id) || link(id); if (x && x.real) return takeOut(x);
    change(() => { if (link(id)) links = links.filter(l => 'L' + l.id !== id); else { items = items.filter(i => i.id !== id); links = links.filter(l => l.a.item !== id && l.b.item !== id); } if (chosen === id) chosen = null; });
    info();
  }
  const beside = (o, km, dir = 90) => { const r = dir * Math.PI / 180; return { lon: +(o.lon + Math.sin(r) * km / (111.32 * Math.cos(o.lat * Math.PI / 180))).toFixed(6), lat: +(o.lat + Math.cos(r) * km / 110.57).toFixed(6) }; };
  // ---- copies of real things: into the build, out of it, changed, and back as they were
  function include(t) {
    const had = L.taken(copies(), pathOf).get(t.id); if (had) { select(had.a ? 'L' + had.id : had.id); return; }
    const isLine = t.of === 'line'; if (isLine ? links.length >= MAX_LINKS : items.length >= MAX) { api.status(isLine ? `A build can hold ${MAX_LINKS} connections.` : `A build can hold ${MAX} things.`); return; }
    const x = L.copy(t); stop(); api.status('');
    change(() => {
      if (isLine) { x.id = next(links); for (const n of ['a', 'b']) { const y = x[n].kvs.length && yardAt(x[n].at); if (y && !(n === 'b' && x.a.item === y.id)) x[n] = { item: y.id }; } links.push(x); return; }
      x.id = next(items); items.push(x);
      if (t.of === 'station') for (const l of links) for (const [n, m] of [['a', 'b'], ['b', 'a']]) if (l[n].at && l[n].kvs.length && l[m].item !== x.id && NordlFind.km(l[n].at, [x.lon, x.lat]) < .4) l[n] = { item: x.id };
    });
    L.refresh(); select(isLine ? 'L' + x.id : x.id); if (!isLine) reveal(x);
    const b = $('#wmInfo [data-do="done"]'); if (b) b.focus({ preventScroll: true });
  }
  function takeOut(x) {      // out of the plan: a substation's connections stay, on the real one; a plant's new connections have nothing left to hold on to
    const mine = x.a ? [] : links.filter(l => l.a.item === x.id || l.b.item === x.id), plant = !x.a && x.real.of === 'plant';
    change(() => {
      if (x.a) links = links.filter(l => l.id !== x.id);
      else {
        items = items.filter(i => i.id !== x.id); if (plant) links = links.filter(l => l.a.item !== x.id && l.b.item !== x.id);
        else for (const l of links) for (const n of ['a', 'b']) if (l[n].item === x.id) l[n] = plainEndOf(x);
      }
      if (chosen === (x.a ? 'L' + x.id : x.id)) chosen = null;
    });
    api.status(plant && mine.length ? 'Out of your plan, with the connections you made to it. Undo brings it back.' : 'Out of your plan. Undo brings it back.'); L.refresh(); info();
  }
  const plainEndOf = i => ({ at: [i.lon, i.lat], name: i.name, kvs: i.real.was.kvs.slice(0, 4) });
  function putBack(x) { const w = x.real.was; delete x.closed; if (x.real.of === 'plant') { x.kind = w.kind; x.size = w.mw; } else if (x.real.of === 'station') x.size = null; else { x.kv = w.kv; x.circuits = w.circuits; } }
  function copy(id) {
    if (items.length >= MAX) { api.status(`A build can hold ${MAX} things.`); return; }
    const o = item(id), c = { ...o, id: next(items), name: free(BY[o.kind].name), ...beside(o, .26) };
    if (c.lon > 180) c.lon -= 360;
    change(() => items.push(c)); select(c.id); reveal(c);
  }
  function select(id) { L.forget(); if (id !== chosen) found = nature = null; chosen = id; draw(); panel(); info(); }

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
  const realEnd = r => { const y = yardAt([r.lon, r.lat]); return y ? { item: y.id } : outsideEnd(r); }, outsideEnd = r => ({ at: [r.lon, r.lat], name: (r.name || 'Real substation').slice(0, 60), kvs: r.kvs.slice(0, 4) });
  function reach(hit, ll) {      // a tap while connecting
    if (typeof hit === 'string') hit = null;
    if (!joining.from) { if (typeof hit === 'number') { joining.from = { item: hit }; joinBar(); draw(); } return; }
    if (hit === null) { if (ll && joining.via.length < 40) { joining.via.push([+ll.lng.toFixed(6), +ll.lat.toFixed(6)]); draw(); } return; }
    if (hit === joining.from.item) return;
    const { type, from, via } = joining, b = typeof hit === 'number' ? { item: hit } : realEnd(hit.real); if (b.item && b.item === from.item) return; stop();
    let l; change(() => { l = join(type, from, b, via); }); select('L' + l.id);
  }
  const lanes = (type, kv, mw) => Math.min(40, Math.max(1, Math.ceil(mw / R.cap(type, kv) - .001)));
  // voltage: the real substation's own, else what a substation at the end is set to, else what the larger of the two ends needs
  function join(type, a, b, via = [], kv = null) {
    const power = POWER.has(type), mw = strength(a, b), n = NordlFind.need(mw || 1), site = [a, b].some(e => mwOf(e)), yard = [a, b].map(e => e.item && item(e.item)).find(i => i && YARD.has(i.kind) && (i.hi || i.lo));
    if (type === 'dc') kv = mw > 1400 ? 525 : 320;
    else if (power && !kv) { const kvs = [a, b].flatMap(kvsOf); kv = kvs.length ? [...kvs].sort((x, y) => x - y).find(v => v >= n.kv) || Math.max(...kvs) : yard ? (site ? yard.lo || yard.hi : yard.hi || yard.lo) : mw && mw <= 15 ? (type === 'sea' ? 33 : 22) : { 45: 66, 100: 132, 200: 300, 380: 420 }[n.kv]; }
    const l = { id: next(links), type, a, b, via, kv: power ? kv : null, circuits: power ? lanes(type, kv, mw) : 1 }; links.push(l); return l;
  }
  const mwOf = e => { const i = e.item && item(e.item); return i && BY[i.kind].role ? i.size : 0; }, strength = (a, b) => Math.max(mwOf(a), mwOf(b));
  // "Build the connection": a substation beside the site, a cable to it, and a line on to the real substation
  function buildTo(id, s) {
    if (items.length >= MAX || links.length + 2 > MAX_LINKS) { api.status('This build is full.'); return; }
    const i = item(id), dir = Math.atan2((s.lon - i.lon) * Math.cos(i.lat * Math.PI / 180), s.lat - i.lat) * 180 / Math.PI, kv = Math.min(...s.kvs.filter(v => v >= NordlFind.need(i.size).kv), s.kvs[0]);
    change(() => {
      const t = yardFor(i, dir, Math.min(.3, s.km / 2)); t.hi = kv; t.lo = 33;
      join('cable', { item: i.id }, { item: t.id }, [], 33); join('line', { item: t.id }, realEnd(s), [], kv).circuits = lanes('line', kv, i.size);
    });
    info(); fit([[i.lon, i.lat], [s.lon, s.lat]]);
  }

  // two transformers, each able to carry it all: one may fail
  const spare = mw => Math.ceil(mw / .9 / 10) * 20;
  function yardFor(i, dir, km) { const t = { id: next(items), kind: 'substation', name: free(`${i.name} substation`.slice(0, 56)), ...beside(i, km, dir), size: spare(i.size), turn: 0, units: 2 }; items.push(t); return t; }
  function fix(f) {      // "Fix it": the plain remedy for a fault, one Undo away
    if (f.fix === 'yard' && (items.length >= MAX || links.length >= MAX_LINKS)) { api.status('This build is full.'); return; }
    change(() => {
      const l = f.link && link('L' + f.link), i = f.item && item(f.item);
      if (f.fix === 'more') l.circuits = lanes(l.type, l.kv, f.mw);
      else if (f.fix === 'kv') { l.kv = f.to; l.circuits = Math.max(l.circuits, lanes(l.type, l.kv, f.mw)); }
      else if (f.fix === 'free') { delete i.hi; delete i.lo; }
      else if (f.fix === 'spare') { i.units = Math.max(2, i.units || 1); i.size = Math.max(i.size, i.kind === 'platform' ? Math.ceil(f.mw) * 2 : spare(f.mw)); }
      else if (f.fix === 'yard') {
        const high = joinedTo(i.id, true).filter(l => l.type !== 'dc' && l.kv > 36), to = where(high[0].a.item === i.id ? high[0].b : high[0].a), next = high[0].via.length ? (high[0].a.item === i.id ? high[0].via[0] : high[0].via[high[0].via.length - 1]) : to;
        const t = yardFor(i, Math.atan2((next[0] - i.lon) * Math.cos(i.lat * Math.PI / 180), next[1] - i.lat) * 180 / Math.PI, Math.min(.3, NordlFind.km([i.lon, i.lat], next) / 2));
        for (const l of high) { if (l.a.item === i.id) l.a = { item: t.id }; else l.b = { item: t.id }; }
        join('cable', { item: i.id }, { item: t.id }, [], 33);
      }
    });
    info();
  }

  // ------------------------------------------------------------------ panel and details
  const pic = k => `<i class="wm-pic" style="background-position:${k.i % SHEET[0] / (SHEET[0] - 1) * 100}% ${Math.floor(k.i / SHEET[0]) / (SHEET[1] - 1) * 100}%" aria-hidden="true"></i>`;
  const swatch = t => `<i class="wm-wire${t === 'cable' || t === 'data' || t === 'sea' || t === 'dc' ? ' dash' : ''}" style="--c:${LINKS[t][1]}" aria-hidden="true"></i>`;
  function show() { draw(); panel(); }
  function panel() {
    const box = $('#wmSim'), e = api.esc, of = (r, fromReal) => items.filter(i => BY[i.kind].role === r && !i.closed && (!fromReal || i.real)), sum = (r, fromReal) => of(r, fromReal).reduce((t, i) => t + (i.size || 0), 0), unsized = items.filter(i => BY[i.kind].role && !i.closed && i.size == null).length;
    const held = document.activeElement && box.contains(document.activeElement) ? ['pick', 'act', 'go', 'rm', 'join'].filter(k => k in document.activeElement.dataset).map(k => `[data-${k}="${document.activeElement.dataset[k]}"]`)[0] : null;
    const row = (id, picture, name, sub, bad = faultsOf(id).some(f => f.bad)) => `<div class="wm-row${id === chosen ? ' sel' : ''}"><button type="button" class="wm-item" data-go="${id}">${picture}<span>${e(name)}<small>${bad ? '<b class="wm-warn">Problem</b> · ' : ''}${e(sub)}</small></span></button><button type="button" class="wm-rm" data-rm="${id}" aria-label="${isReal(id) ? `Take ${e(name)} out of my plan` : `Remove ${e(name)}`}" title="${isReal(id) ? 'Take out of my plan' : 'Remove'}">×</button></div>`;
    const isReal = id => !!(item(id) || link(id) || {}).real, thing = i => row(i.id, pic(BY[i.kind]), i.name, [i.real ? L.words(i) : '', sizeText(i), i.real && L.gone(i) ? 'not found in our data now' : '', !i.real && BY[i.kind].role && !joinedTo(i.id, true).length ? 'not connected' : ''].filter(Boolean).join(' · '));
    const wireRow = l => row('L' + l.id, l.real ? '<i class="wm-wire" style="--c:#f2a541" aria-hidden="true"></i>' : swatch(l.type), lineName(l), [l.real ? L.words(l) : '', LINKS[l.type][0], linkText(l), l.real && L.gone(l, path(l)) ? 'not found in our data now' : ''].filter(Boolean).join(' · '));
    const mark = (s, x) => (L.state(x) === 'closed' ? 'changed' : L.state(x)) === s, part = (s, title, cls) => { const a = items.filter(i => mark(s, i)), b = links.filter(l => mark(s, l)); return a.length + b.length ? `<h2 class="wm-part ${cls}"><i aria-hidden="true"></i>${title} <span class="wm-n">${a.length + b.length}</span></h2>${a.map(thing).join('')}${b.map(wireRow).join('')}` : ''; };
    const fresh = items.filter(i => !i.real), wires = links.filter(l => !l.real), mixed = copies().length > 0;
    box.innerHTML = `<p class="wm-note wm-lead">${items.length ? 'Pick something to add, then tap or click the map.' : 'An empty map to build on. Go to a place, pick something below, then tap or click the map where it should stand.'}</p><section class="wm-here" data-here></section>
      ${items.length || links.length ? `<section class="wm-on"><h2>Your build</h2>${missed && unseen() ? '<div class="wm-note" data-unchecked role="status">The map data did not load. We tried a few times. So we could not check whether the real things in your plan are still in our data, or have a corrected number. Your plan is not changed.<div class="wm-acts"><button type="button" class="wm-btn" data-act="check">Try again</button></div></div>' : ''}
        <dl class="wm-sum">${['make', 'store', 'use'].map(r => `<div><dt>${ROLE[r]}</dt><dd>${number(sum(r))} MW${sum(r, true) ? `<small>${number(sum(r, true))} from real plants</small>` : ''}</dd></div>`).join('')}</dl>
        <p class="wm-note">${mixed ? 'Sizes added up at full power, real and new. What you closed is not counted.' : 'The sizes you set, added up at full power. Click one of them to see what it leads to.'}${unsized ? ` ${unsized} without a known size ${unsized > 1 ? 'are' : 'is'} left out.` : ''}${items.some(i => i.kind === 'town') ? ' Towns are counted in people, so they are not in the sums.' : ''}</p>
        ${part('same', 'Real, as it is', 'same')}${part('changed', 'Real, changed by you', 'changed')}${mixed && fresh.length + wires.length ? `<h2 class="wm-part fresh"><i aria-hidden="true"></i>New, placed by you <span class="wm-n">${fresh.length + wires.length}</span></h2>` : ''}${fresh.map(thing).join('')}
        ${wires.length ? `${mixed ? '' : '<h2>Connections</h2>'}${wires.map(wireRow).join('')}` : ''}
        ${altered() ? `<div class="wm-plan"><h2>What your changes lead to</h2><p class="wm-note" data-sum role="status">${e(summed)}</p><div class="wm-acts"><button type="button" class="wm-btn wm-build" data-act="report">Report on my changes</button><button type="button" class="wm-btn" data-act="csv">Table (CSV)</button></div></div>` : ''}</section>` : ''}
      <h2 class="wm-add">Connect things</h2>
      <div class="wm-chips wm-joins">${Object.entries(LINKS).map(([t, v]) => `<button type="button" class="wm-tchip${joining && joining.type === t ? ' on' : ''}" data-join="${t}">${swatch(t)}${v[0]}</button>`).join('')}</div>
      <h2 class="wm-add">Add something</h2>
      ${GROUPS.map(g => `<details class="wm-group" data-group="${g}"${open.has(g) ? ' open' : ''}><summary><h2>${g}</h2><span class="wm-n">${KINDS.filter(k => k.group === g).length}</span></summary>
        <div class="wm-kinds">${KINDS.filter(k => k.group === g).map(k => `<button type="button" class="wm-kind${placing === k.kind && !moving ? ' on' : ''}" data-pick="${k.kind}">${pic(k)}<span>${k.name}</span></button>`).join('')}</div></details>`).join('')}
      <div class="wm-acts"><button type="button" class="wm-btn" data-act="undo"${back.length ? '' : ' disabled'}>Undo</button><button type="button" class="wm-btn" data-act="redo"${forward.length ? '' : ' disabled'}>Redo</button>
        <button type="button" class="wm-btn" data-act="save"${items.length || links.length ? '' : ' disabled'}>Save as file</button><button type="button" class="wm-btn" data-act="load">Open file</button><button type="button" class="wm-btn" data-act="versus"${items.length || links.length ? '' : ' disabled'}>Compare with a saved plan</button><button type="button" class="wm-btn" data-act="clear"${items.length || links.length ? '' : ' disabled'}>Remove all</button></div>
      <p class="wm-note">${kept ? 'Your build is kept in this browser, on this device only. Save it as a file to move it or keep a copy.' : 'This browser is not letting us keep your build. Save it as a file before you leave.'}</p>`;
    const id = v => v[0] === 'L' ? v : +v; L.panel();
    box.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => startPlacing(b.dataset.pick));
    box.querySelectorAll('[data-join]').forEach(b => b.onclick = () => startJoining(b.dataset.join));
    box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { stop(); const v = id(b.dataset.go); select(v); const l = link(v); if (l) fit(path(l)); else goTo(item(v)); });
    box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { stop(); remove(id(b.dataset.rm)); });
    box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => ACT[b.dataset.act](b));
    const told = box.querySelector('[data-sum]'); if (told) explained().then(r => { if (told.isConnected) told.textContent = summed = NordlChange.summary(r); });
    box.querySelectorAll('.wm-group').forEach(d => d.ontoggle = () => { d.open ? open.add(d.dataset.group) : open.delete(d.dataset.group); });
    if (held) { const b = box.querySelector(held); if (b) b.focus({ preventScroll: true }); }
  }
  let summed = 'Working it out…';
  const ACT = {
    report: b => busyWith(b, planReport), csv: b => busyWith(b, async () => offer([NordlChange.csv(await explained())], 'text/csv;charset=utf-8', `nordl-plan-changes-${today()}.csv`)), versus: () => pickFile(comparePlans),
    undo: () => step(back, forward), redo: () => step(forward, back),
    clear: () => { stop(); change(() => { items = []; links = []; chosen = null; }); info(); api.status('Removed. Undo brings it back.'); },
    save: () => { offer([pack()], 'application/json', 'nordl-simulated-map.json'); },
    load: () => pickFile(t => read(t)), check: () => { api.status(''); known(); panel(); },
  };
  const today = () => new Date().toISOString().slice(0, 10);
  function offer(parts, type, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(parts, { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
  function pickFile(use) { const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json'; f.onchange = async () => { const x = f.files[0]; if (x) use(x.size < 3e6 ? await x.text() : '', x.name); }; f.click(); }
  async function busyWith(b, fn) { const t = b.textContent; b.disabled = true; b.textContent = 'Making it…'; try { await fn(); } finally { b.disabled = false; b.textContent = t; } }
  function read(t) {
    const d = unpack(t); stop();
    if (!d) { api.status('That file is not a build from this map.'); return; }
    change(() => { ({ items, links } = d); chosen = null; }); info(); api.status(''); known(); if (items[0]) goTo(items[0]); else if (links[0]) fit(path(links[0]));
  }
  const done = () => `<div class="wm-done"><button type="button" class="wm-btn" data-do="done">Done</button><span>${kept ? 'Placed and saved. Changes save by themselves.' : 'Placed, but this browser is not saving it.'}</span></div>`;
  function info() {
    const box = $('#wmInfo'), i = item(chosen), l = link(chosen);
    if (!on) return;
    if (!i && !l) { found = seen = nature = null; box.hidden = true; document.body.classList.remove('wm-detail'); return; }
    box.hidden = false; document.body.classList.add('wm-detail'); document.body.classList.remove('wm-open'); api.panelState();
    if ((l || i).real) realInfo(box, l || i); else if (l) linkInfo(box, l); else itemInfo(box, i);
    if (seen !== chosen) { const q = box.parentElement; q.scrollTop = chosen ? box.offsetTop - q.offsetTop : 0; seen = chosen; }
    box.querySelector('.wm-x').onclick = box.querySelector('[data-do="done"]').onclick = () => select(null);
  }
  // what is wrong, in words, each with its remedy
  const faultList = fs => fs.length ? `<ul class="wm-faults">${fs.map(f => `<li>${dot(f.bad ? 'bad' : 'look')}<span>${api.esc(f.text)}.${f.fix ? ` <button type="button" class="wm-btn" data-fix="${checked.faults.indexOf(f)}">Fix it</button>` : ''}</span></li>`).join('')}</ul>` : '';
  const fixes = box => { const fs = checked.faults; box.querySelectorAll('[data-fix]').forEach(b => b.onclick = () => fix(fs[+b.dataset.fix])); };
  function linkInfo(box, l) {
    const e = api.esc, power = POWER.has(l.type), mw = checked.flows.link.get(l.id) || 0, can = power ? R.cap(l.type, l.kv) * l.circuits : 0, km = long(path(l)), wide = R.strip(l.type, l.kv), volts = power ? [...new Set([...R.VOLTS[l.type], l.kv, ...(l.type === 'dc' ? [] : [...kvsOf(l.a), ...kvsOf(l.b)])])].sort((a, b) => a - b) : [];
    box.innerHTML = `<button type="button" class="wm-x" aria-label="Close details">×</button><p class="wm-kicker">Simulated · ${LINKS[l.type][0]}</p><h2>${e(called(l.a))} – ${e(called(l.b))}</h2>
      <div class="wm-form"><label>Type<select data-l="type">${Object.entries(LINKS).map(([t, v]) => `<option value="${t}"${t === l.type ? ' selected' : ''}>${v[0]}</option>`).join('')}</select></label>
      ${power ? `<label>Voltage<select data-l="kv">${volts.map(v => `<option value="${v}"${v === l.kv ? ' selected' : ''}>${v} kV</option>`).join('')}</select></label><label>Side by side<input data-l="circuits" type="number" min="1" max="40" step="1" value="${l.circuits}"></label>` : ''}</div>
      ${faultList(faultsOf('L' + l.id))}
      <dl><dt>Length</dt><dd>${far(km)}${l.via.length ? '' : ', straight'}</dd>${power ? `<dt>Can carry</dt><dd>about ${number(Math.round(can))} MW</dd><dt>Carries at most</dt><dd>${number(mw)} MW${mw ? ` (${Math.round(mw / can * 100)}%)` : ''}</dd>${mw ? `<dt>Lost on the way</dt><dd>${number(R.lost(l.type, l.kv, l.circuits, km, mw))} MW at most</dd>` : ''}${wide ? `<dt>Kept clear</dt><dd>about ${wide} m wide</dd>` : ''}` : ''}</dl>
      ${power ? `<p class="wm-src">Calculated with ordinary wires for this voltage, used to 85%. ${l.type === 'dc' ? 'The capacity is that of cables already built. ' : ''}The width kept clear is our estimate. A real plan needs the grid company’s own numbers.</p>` : ''}
      ${done()}<div class="wm-acts"><button type="button" class="wm-btn" data-do="view">Show all of it</button><button type="button" class="wm-btn" data-do="remove">Remove</button></div>`;
    const self = () => link('L' + l.id), set = fn => { change(() => fn(self())); info(); };
    box.querySelector('[data-l="type"]').onchange = ev => set(x => { const was = x.type; x.type = ev.target.value; if (!POWER.has(x.type)) { x.kv = null; x.circuits = 1; } else { if (!x.kv || (was === 'dc') !== (x.type === 'dc')) x.kv = x.type === 'dc' ? 320 : 132; x.circuits = Math.max(1, lanes(x.type, x.kv, mw || strength(x.a, x.b))); } });
    if (power) {
      box.querySelector('[data-l="kv"]').onchange = ev => set(x => { x.kv = +ev.target.value; });
      box.querySelector('[data-l="circuits"]').onchange = ev => { const v = parseInt(ev.target.value, 10); if (v >= 1 && v <= 40) set(x => { x.circuits = v; }); else info(); };
    }
    fixes(box); box.querySelector('[data-do="view"]').onclick = () => fit(path(self())); box.querySelector('[data-do="remove"]').onclick = () => remove('L' + l.id);
  }
  // the copy of a real thing: what you can change, then the original values with source and date
  function realInfo(box, x) {
    const e = api.esc, of = x.real.of, w = x.real.was, id = x.a ? 'L' + x.id : x.id, s = L.state(x), closed = s === 'closed', plant = of === 'plant', line = of === 'line', name = line ? lineName(x) : x.name, kinds = k => BY[k].name;
    const mine = line ? [] : joinedTo(x.id), away = line ? 'Take this line away' : plant ? 'Close this plant' : 'Take this substation away', volts = line ? [...new Set([...R.VOLTS[x.type], x.kv, w.kv, ...kvsOf(x.a), ...kvsOf(x.b)])].sort((a, b) => a - b) : [];
    box.innerHTML = `<button type="button" class="wm-x" aria-label="Close details">×</button><p class="wm-kicker wm-isreal">${L.words(x)} · ${line ? LINKS[x.type][0] : BY[closed && plant ? w.kind : x.kind].name}</p><h2>${e(name)}</h2>
      ${closed ? `<p>${plant ? 'Closed' : 'Taken away'} in your plan only. It is still there in reality.</p>` : plant ? `<div class="wm-form"><label>Kind of plant<select data-r="kind">${KINDS.filter(k => MAKES.has(k.kind)).map(k => `<option value="${k.kind}"${k.kind === x.kind ? ' selected' : ''}>${k.name}</option>`).join('')}</select></label><label>Size, MW<input data-r="size" type="number" min="0" step="any" inputmode="decimal" value="${x.size ?? ''}" placeholder="Not known"></label></div>`
        : line ? `<div class="wm-form"><label>Voltage<select data-r="kv">${volts.map(v => `<option value="${v}"${v === x.kv ? ' selected' : ''}>${v} kV</option>`).join('')}</select></label><label>Circuits<input data-r="circuits" type="number" min="1" max="40" step="1" value="${x.circuits}"></label></div>` : `<div class="wm-form"><label>Size, MVA (your number)<input data-r="size" type="number" min="0" step="any" inputmode="decimal" value="${x.size ?? ''}" placeholder="Not known"></label></div><p class="wm-src">We do not know its real size. You can type your own number.</p>`}
      ${faultList(faultsOf(id))}
      ${done()}<div class="wm-acts">${s === 'same' ? '' : '<button type="button" class="wm-btn wm-build" data-r="back">Put back as it is</button>'}${closed ? '' : `<button type="button" class="wm-btn" data-r="close">${away}</button>`}<button type="button" class="wm-btn" data-r="out">Take out of my plan</button></div>
      ${s === 'same' ? '' : '<section class="wm-result" data-effect><p class="wm-src">Working out what this leads to…</p></section>'}
      <h3>As it really is</h3>${L.facts(L.original(of, w, kinds), e)}
      ${line ? `<p class="wm-src">Ordinary wires at ${w.kv} kV carry about ${number(Math.round(R.cap(w.type, w.kv) * w.circuits))} MW (estimated). How much of that is free is not known. ${L.pieced(w.pieces)}</p>` : plant ? '<p class="wm-src">How it is connected to the grid today is not in our data.</p>' : ''}${(n => n ? `<p class="wm-note" data-said>${e(n.text)} <span class="wm-src">Source: ${e(n.source)}</span></p>` : '')(L.entry(x, pathOf(x)).note)}
      <p class="wm-src">Source: ${e(x.real.source)}${x.real.date ? `, data of ${e(x.real.date)}` : ''}. “From source” means we read it there. We did not measure it ourselves.${L.gone(x, pathOf(x)) ? ' <b>We can no longer find it for certain in our data.</b> These are the values saved in your plan.' : ''}</p>
      ${line || closed ? '' : `<h3>Connect to something</h3><div class="wm-chips wm-joins">${Object.entries(LINKS).map(([t, v]) => `<button type="button" class="wm-tchip" data-from="${t}">${swatch(t)}${v[0]}</button>`).join('')}</div>`}
      ${mine.length ? `<ul class="wm-mine">${mine.map(l => `<li><button type="button" class="wm-item" data-link="L${l.id}">${swatch(l.type)}<span>${e(called(l.a.item === x.id ? l.b : l.a))}<small>${l.real ? L.words(l) + ' · ' : ''}${e(linkText(l))}</small></span></button></li>`).join('')}</ul>` : ''}`;
    const self = () => line ? link(id) : item(id), set = fn => { const f = document.activeElement && box.contains(document.activeElement) && document.activeElement.dataset.r; api.status(''); change(() => fn(self())); info(); const b = f && (box.querySelector(`[data-r="${f}"]`) || box.querySelector('[data-r="back"], [data-r="close"]')); if (b) b.focus({ preventScroll: true }); }, on_ = (n, event, fn) => { const b = box.querySelector(`[data-r="${n}"]`); if (b) b[event] = () => fn(b); };
    on_('kind', 'onchange', b => set(t => { t.kind = b.value; }));
    on_('size', 'onchange', b => { const v = parseFloat(b.value); if (b.value === '' && (plant ? w.mw === null : true)) { if (x.size !== null) set(t => { t.size = null; }); } else if (v > 0 && v <= 1e9) { api.status(''); if (v !== x.size) set(t => { t.size = v; }); } else { api.status(plant ? 'A size must be more than 0. To close the plant, press Close this plant.' : 'A size must be more than 0.'); info(); } });
    on_('kv', 'onchange', b => set(t => { t.kv = +b.value; }));
    on_('circuits', 'onchange', b => { const v = parseInt(b.value, 10); if (v >= 1 && v <= 40) set(t => { t.circuits = v; }); else info(); });
    on_('back', 'onclick', () => set(putBack)); on_('close', 'onclick', () => set(t => { t.closed = true; })); on_('out', 'onclick', () => takeOut(self()));
    box.querySelectorAll('[data-from]').forEach(b => b.onclick = () => startJoining(b.dataset.from, x.id));
    box.querySelectorAll('[data-link]').forEach(b => b.onclick = () => { select(b.dataset.link); fit(path(link(b.dataset.link))); });
    fixes(box); if (s !== 'same') effect(box.querySelector('[data-effect]'), id);
  }
  // before and after a change to a real thing, worked out by world-map-change.js
  const changes = () => copies().map(x => plain(L.entry(x, pathOf(x))));
  // the same for any plan, with its place, and a key that is the same for the same real thing in two plans
  function planOf(its, ls) {
    const at = e => { if (e.at) return e.at; const i = its.find(x => x.id === e.item); return i ? [i.lon, i.lat] : null; }, r = p => p.map(v => v.toFixed(3)).join();
    return [...its, ...ls].filter(x => x.real).map(x => {
      const p = x.a ? [at(x.a), ...x.via, at(x.b)].filter(Boolean) : [[x.lon, x.lat]], mid = p[p.length >> 1], w = x.real.was, v = plain(L.entry(x, x.a ? p : null));
      return { ...v, at: mid, key: x.a ? ['line', w.type, w.kv, w.km, r((x.via.length ? x.via : p)[(x.via.length || p.length) >> 1])].join() : [x.real.of, w.name, r(mid)].join() };
    });
  }
  async function given() {
    const [ok, c] = await Promise.all([(copies().length ? L : NordlFind).load(keen).catch(() => false), loadClimate().catch(() => null)]);
    return { climate: c, country: v => { const a = ok && NordlFind.area(...v.at); return a ? a.country : null; }, fmt: api.fmt, energy: v => v.was.gwh ? { gwh: v.was.gwh, year: 'a normal year (1991–2020)', source: v.source } : null };
  }
  const explained = async (its = items, ls = links) => { const g = await given(); return NordlChange.explain(planOf(its, ls), g); }, altered = () => copies().some(x => L.state(x) !== 'same');
  async function effect(at, id) {
    const g = await given(); if (!on || !at.isConnected) return;
    const all = planOf(items, links), X = window.NordlChange;
    at.innerHTML = `${X.html(X.explain(all.filter(v => v.id === id), g), X.explain(all, g), api.esc, opened)}<div class="wm-acts"><button type="button" class="wm-btn" data-plan="report">Report on my changes</button><button type="button" class="wm-btn" data-plan="csv">Table (CSV)</button></div>`;
    at.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => ACT[b.dataset.plan](b));
    at.querySelectorAll('details').forEach(d => { d.ontoggle = () => { d.open ? opened.add(d.dataset.row) : opened.delete(d.dataset.row); }; });
  }
  // with copies of real things in the build: is each of them still in our data?
  // The request can fail: then it is made again a few times with a longer pause each time, and after that the page says what it could not check
  const PAUSES = [0, 2000, 5000, 10000], unseen = () => copies().some(x => L.gone(x, pathOf(x)) === null); let asked = 0, missed = false;
  async function known() {
    const mine = ++asked; missed = false;
    for (const ms of PAUSES) {
      if (ms) await new Promise(d => setTimeout(d, ms));
      if (mine !== asked || !on || !copies().length) return;
      const ok = await L.load(api.get).catch(() => false); if (mine !== asked || !on) return;
      if (ok && !drag) { panel(); const x = item(chosen) || link(chosen); if (x && x.real && !$('#wmInfo').contains(document.activeElement)) info(); }
      if (!unseen()) return;
    }
    missed = true; panel(); api.status('The map data did not load. The real things in your plan are not checked. See Build.');
  }
  function itemInfo(box, i) {
    const k = BY[i.kind], e = api.esc, mine = joinedTo(i.id), yard = YARD.has(i.kind), linked = joinedTo(i.id, true).length > 0, volt = v => `<option value="">As connected</option>${[...new Set([22, 33, 66, 110, 132, 220, 300, 420, ...(v ? [v] : [])])].sort((a, b) => a - b).map(x => `<option${x === v ? ' selected' : ''}>${x}</option>`).join('')}`;
    const find_ = '<section class="wm-find" data-find></section>', result_ = '<section class="wm-result" data-result></section>';
    box.innerHTML = `<button type="button" class="wm-x" aria-label="Close details">×</button><p class="wm-kicker">Simulated · ${k.name}</p><h2>${e(i.name)}</h2>
      <div class="wm-form"><label>Name<input data-f="name" maxlength="60" value="${e(i.name)}" autocomplete="off"></label>
      ${k.unit ? `<label>Size, ${k.unit}<input data-f="size" type="number" min="0" step="any" inputmode="decimal" value="${i.size}"></label>` : ''}${yard ? `<label>From, kV<select data-f="hi">${volt(i.hi)}</select></label><label>To, kV<select data-f="lo">${volt(i.lo)}</select></label><label>Transformers<input data-f="units" type="number" min="1" max="20" step="1" value="${i.units || 1}"></label>` : ''}</div>
      <p class="wm-src">${k.unit && i.size === k.size ? 'This size is an example. Set your own.' : ''}</p><p class="wm-warn" data-ground hidden></p>
      ${done()}
      <div class="wm-acts"><button type="button" class="wm-btn" data-do="move">Move</button><button type="button" class="wm-btn" data-do="left" aria-label="Turn left">⟲ Turn</button><button type="button" class="wm-btn" data-do="right" aria-label="Turn right">Turn ⟳</button><button type="button" class="wm-btn" data-do="copy">Copy</button><button type="button" class="wm-btn" data-do="remove">Remove</button></div>
      ${k.role ? (linked ? result_ + find_ : find_ + result_) : faultList(faultsOf(i.id)) + find_}
      <h3>Connect to something</h3><div class="wm-chips wm-joins">${Object.entries(LINKS).map(([t, v]) => `<button type="button" class="wm-tchip" data-from="${t}">${swatch(t)}${v[0]}</button>`).join('')}</div>
      ${mine.length ? `<ul class="wm-mine">${mine.map(l => `<li><button type="button" class="wm-item" data-link="L${l.id}">${swatch(l.type)}<span>${e(called(l.a.item === i.id ? l.b : l.a))}<small>${e(linkText(l))}</small></span></button></li>`).join('')}</ul>` : ''}
      <p class="wm-src">${Math.abs(i.lat).toFixed(4)}° ${i.lat < 0 ? 'S' : 'N'}, ${Math.abs(i.lon).toFixed(4)}° ${i.lon < 0 ? 'W' : 'E'} · you placed this; it is not a real site</p>`;
    box.querySelector('[data-f="name"]').onchange = ev => { const v = ev.target.value.trim().slice(0, 60) || k.name; if (v !== i.name) change(() => { item(i.id).name = v; }); info(); };
    const size = box.querySelector('[data-f="size"]');
    if (size) size.onchange = () => { const v = parseFloat(size.value); if (v > 0 && v <= 1e9) { api.status(''); if (v !== i.size) change(() => { item(i.id).size = v; }); } else api.status('A size must be more than 0.'); info(); };
    for (const n of ['hi', 'lo']) { const s = box.querySelector(`[data-f="${n}"]`); if (s) s.onchange = () => { change(() => { const t = item(i.id); if (s.value) t[n] = +s.value; else delete t[n]; if (t.hi && t.lo && t.hi < t.lo) [t.hi, t.lo] = [t.lo, t.hi]; }); info(); }; }
    const units = box.querySelector('[data-f="units"]'); if (units) units.onchange = () => { const v = parseInt(units.value, 10); if (v >= 1 && v <= 20) change(() => { item(i.id).units = v; }); info(); };
    fixes(box);
    const spin = d => { change(() => { const t = item(i.id); t.turn = (t.turn + d + 360) % 360; }); };
    const DO = { move: () => startPlacing(i.kind, i.id), copy: () => copy(i.id), remove: () => remove(i.id), left: () => spin(-15), right: () => spin(15) };
    box.querySelectorAll('[data-do]').forEach(b => { if (DO[b.dataset.do]) b.onclick = () => DO[b.dataset.do](); });
    box.querySelectorAll('[data-from]').forEach(b => b.onclick = () => startJoining(b.dataset.from, i.id));
    box.querySelectorAll('[data-link]').forEach(b => b.onclick = () => { select(b.dataset.link); fit(path(link(b.dataset.link))); });
    ground(box, i); find(box, i); if (k.role) results(box, i);
  }
  // sea or land under it, read from the background map; the satellite view has no such layer, and then nothing is said
  function ground(box, i) {
    const p = box.querySelector('[data-ground]'), look = () => {
      if (!p.isConnected || !item(i.id)) return;
      const ids = map.getStyle().layers.filter(l => l['source-layer'] === 'water' && l.type === 'fill').map(l => l.id), q = map.project([i.lon, i.lat]), c = map.getCanvas();
      if (!ids.length || map.getZoom() < 9 || q.x < 0 || q.y < 0 || q.x > c.clientWidth || q.y > c.clientHeight) return;
      const found = quiet(() => map.queryRenderedFeatures(q, { layers: ids })); if (!found) { map.once('idle', look); map.triggerRepaint(); return; }      // not known just now is not the same as no water: look again
      const wet = found.length > 0, wrong = AT_SEA.has(i.kind) ? !wet : wet && i.kind !== 'dam' && i.kind !== 'hydro' && i.kind !== 'pylon' && i.kind !== 'gauge';
      p.hidden = !wrong; p.textContent = AT_SEA.has(i.kind) ? 'This stands on land. It belongs in the sea.' : 'This stands in water. Move it to land.';
    };
    if (map.loaded() && !map.isMoving()) look(); else map.once('idle', look);
  }

  // ------------------------------------------------------------------ what it leads to: the answer, then why, then the proof
  const DOT = { good: ['✓', 'Good'], look: ['!', 'Look at this'], bad: ['×', 'Problem'], unknown: ['?', 'Not known'], wait: ['…', 'Checking'], '': ['i', 'For information'] };
  const dot = d => `<i class="wm-dot ${d || 'plain'}" role="img" aria-label="${DOT[d][1]}">${DOT[d][0]}</i>`;
  let climate = null, asking = 0;
  const allowed = () => { try { return localStorage.getItem(NATURE) === '1'; } catch { return !!allowed.now; } };
  const allow = () => { allowed.now = true; try { localStorage.setItem(NATURE, '1'); } catch { /* only for this visit then */ } };
  // for the answers about a site and for the real things of a country: a file that does not come is asked for two times more before we say that it is missing
  const keen = async u => { for (const ms of [0, 3000, 8000]) { if (ms) await new Promise(d => setTimeout(d, ms)); const d = await api.get(u); if (d) return d; } return null; };
  const lostLine = names => names.length ? `<p class="wm-note" role="status" data-lost>Could not be loaded: ${names.join('; ')}. <button type="button" class="wm-btn" data-ask>Try again</button></p>` : '';
  const loadClimate = () => climate || (climate = keen('data/world-map/nordic-climate-v1.json').then(d => { if (!d || d.schemaVersion !== 1) { climate = null; return null; } return d; }));
  async function facts() {
    const F = NordlFind, room = F.loadRoom(keen).catch(() => false);
    const [ok, energy, c] = await Promise.all([F.load(keen), F.energy ? F.energy : (F.energy = keen('data/energy.json').then(d => { if (!d) F.energy = null; else setTimeout(() => { F.energy = null; }, 600000); return d; })),
      loadClimate()]);
    const spare = await room, lost = [[ok, 'the grid data'], [energy, 'power prices'], [c, 'climate figures'], [spare, 'room on the grid']].filter(x => !x[0]).map(x => x[1]);
    return { ok, energy, climate: c, lost };
  }
  // the real grid near a site, without the substations the visitor took away
  function nearby(i) { const r = NordlFind.near(i.lon, i.lat, i.size), still = s => { const y = yardAt([s.lon, s.lat]); return !y || !y.closed; }; return r && { ...r, strong: r.strong.filter(still), weak: r.weak && still(r.weak) ? r.weak : null }; }
  // everything the answer for one site is made from, except nature, which is asked for apart
  async function basis(i) {
    const F = NordlFind, d = await facts(), area = d.ok ? F.area(i.lon, i.lat) : null;
    return { ok: d.ok, lost: d.lost, item: i, role: BY[i.kind].role, ...checked, area, found: area && nearby(i), price: area && F.price(d.energy, area.zone), climate: d.climate, room: F.room, now: Date.now(), nature: allowed() ? undefined : 'ask', fmt: api.fmt, far };
  }
  function askNature(i) {
    const g = checked.flows.groups.find(x => x.nodes.includes(i.id));
    return R.nature([i.lon, i.lat], (g ? g.links : []).map(l => ({ id: l.id, type: l.type, kv: l.kv, path: path(l) })), NordlFind.km);
  }
  async function results(box, i) {
    const at = box.querySelector('[data-result]'), mine = ++asking, here = () => mine === asking && on && chosen === i.id && at.isConnected;
    if (!at.innerHTML) at.innerHTML = '<h3>What it leads to</h3><p class="wm-src">Working it out…</p>';
    const c = await basis(i); if (!here()) return;
    // without the grid data we do not know which country this is, so there is no answer to give
    if (!c.ok && NordlFind.possible(i.lon, i.lat)) { at.innerHTML = `<h3>What it leads to</h3>${lostLine(c.lost)}`; at.querySelector('[data-ask]').onclick = () => { at.innerHTML = ''; results(box, i); find(box, i); }; return; }
    drawResult(at, i, c);
    if (!c.area || c.nature === 'ask') { if (nature) { nature = null; draw(); } return; }
    const w = await askNature(i); if (!here()) return;
    c.nature = w; nature = w; draw(); drawResult(at, i, c);
  }
  const KIND = { source: 'From source', measured: 'Measured', calculated: 'Calculated', estimated: 'Estimated', yours: 'Yours' };
  function drawResult(at, i, c) {
    const box = at.closest('#wmInfo');
    const a = last = R.answer(c), e = api.esc, others = items.filter(x => x.id !== i.id && BY[x.kind].role && !x.real), k = BY[i.kind];
    const held = document.activeElement && at.contains(document.activeElement) && document.activeElement.closest('[data-row]');
    at.innerHTML = `<h3>What it leads to</h3><p class="wm-verdict ${a.dot}" role="status">${dot(a.dot)}<b>${e(a.verdict)}</b></p>
      ${a.rows.map(r => `<details class="wm-res" data-row="${r.id}"${opened.has(r.id) ? ' open' : ''}><summary>${dot(r.dot)}<span><b>${r.title}</b>${e(r.line)}</span></summary>
        ${r.ask ? '<p>Looks for protected areas, forest, bog and farmland under the site and its lines. For this the places are sent to the European Environment Agency’s map service, without your name or anything else about you.</p><button type="button" class="wm-btn" data-nature>Check nature and land</button>' : ''}
        ${r.more.map(t => `<p>${e(t)}</p>`).join('')}
        ${(r.links || []).length ? `<p class="wm-links">${r.links.map(l => `<a href="${e(l[1])}" target="_blank" rel="noopener">${e(l[0])}</a>`).join('')}</p>` : ''}
        ${r.fix ? '<button type="button" class="wm-btn wm-build" data-fix>Fix it</button>' : ''}
        ${r.id === 'energy' ? `<label class="wm-share">Your own share of the year at full power, %<input data-load type="number" min="0.1" max="100" step="any" inputmode="decimal" value="${i.load || ''}" placeholder="${a.share}"></label>` : ''}
        ${r.facts.length ? `<dl>${r.facts.map(f => `<dt>${e(f[0])}</dt><dd>${e(f[1])} <em class="wm-kind-${f[2]}">${KIND[f[2]]}</em></dd>`).join('')}</dl>
          <details class="wm-proof" data-row="${r.id}-proof"${opened.has(r.id + '-proof') ? ' open' : ''}><summary>Where the numbers come from</summary><ul>${[...new Map(r.facts.map(f => [f[3], f])).values()].map(f => `<li>${e(f[3])}</li>`).join('')}</ul></details>` : ''}</details>`).join('')}
      ${lostLine(c.lost || [])}<p class="wm-src"><b>Not worked out here:</b> ${a.open.map(e).join('; ').toLowerCase()}.</p>
      <div class="wm-acts"><button type="button" class="wm-btn" data-report>Download report</button><label class="wm-with"><span class="wm-sr">Compare with</span><select data-with><option value="">Compare with…</option>${others.map(o => `<option value="${o.id}">${e(o.name)}</option>`).join('')}<option value="file">Another plan, from a file…</option></select></label></div>
      ${others.length ? '' : `<p class="wm-src">To compare two places, press Copy, move the copy, and choose Compare.</p>`}`;
    { const b = at.querySelector('[data-ask]'); if (b) b.onclick = () => { at.innerHTML = ''; results(box, i); find(box, i); }; }
    at.querySelectorAll('details').forEach(d => { d.ontoggle = () => { d.open ? opened.add(d.dataset.row) : opened.delete(d.dataset.row); }; });
    if (held) { const s = at.querySelector(`[data-row="${held.dataset.row}"] summary`); if (s) s.focus({ preventScroll: true }); }
    const mend = at.querySelector('[data-fix]'); if (mend) mend.onclick = () => fix(a.rows.find(r => r.fix).fix);
    const n = at.querySelector('[data-nature]'); if (n) n.onclick = () => { allow(); opened.add('nature'); info(); };
    const share = at.querySelector('[data-load]'); if (share) share.onchange = () => { const v = parseFloat(share.value); change(() => { const t = item(i.id); if (v > 0 && v <= 100) t.load = v; else delete t.load; }); info(); };
    const save = at.querySelector('[data-report]');
    save.onclick = async () => { save.disabled = true; save.textContent = 'Making the report…'; try { await report(i, c); } finally { save.disabled = false; save.textContent = 'Download report'; } };
    const w = at.querySelector('[data-with]'); if (w) w.onchange = () => { const v = w.value, o = item(+v); w.value = ''; if (v === 'file') ACT.versus(); else if (o) compare(i, o); };
  }
  // two sites side by side, row by row
  async function compare(...pair) {
    const box = $('#wmCompare'), e = api.esc, cs = await Promise.all(pair.map(basis));
    const fill = () => {
      const as = cs.map(R.answer), ids = [...new Set(as.flatMap(a => a.rows.map(r => r.id)))], cell = r => r ? `<div>${dot(r.dot)}<span>${e(r.line)}</span></div>` : '<div><span>Does not apply</span></div>';
      box.innerHTML = `<button type="button" class="wm-x" aria-label="Close">×</button><h2>Side by side</h2><div class="wm-two wm-two-top">${pair.map((i, n) => `<div><b>${e(i.name)}</b><small>${e(BY[i.kind].name)}, ${e(sizeText(i))}${cs[n].area ? ` · ${cs[n].area.zone}` : ''}</small><p class="wm-verdict ${as[n].dot}">${dot(as[n].dot)}<b>${e(as[n].verdict)}</b></p></div>`).join('')}</div>
        ${ids.map(id => { const rs = as.map(a => a.rows.find(r => r.id === id)); return `<h3>${(rs[0] || rs[1]).title}</h3><div class="wm-two">${rs.map(cell).join('')}</div>`; }).join('')}
        <p class="wm-src">Same method and sources for both. Open each one for its numbers and where they come from.</p>`;
      box.querySelector('.wm-x').onclick = () => box.close();
    };
    box.setAttribute('aria-label', 'Compare two places'); fill(); if (!box.open) box.showModal();
    if (!allowed()) return;
    await Promise.all(cs.map(async (c, n) => { if (c.area) { c.nature = await askNature(pair[n]); if (box.open) fill(); } }));
  }
  // this plan beside one saved before: what each changes on real things, in the same rows
  async function comparePlans(t, file) {
    const d = unpack(t), box = $('#wmCompare'), e = api.esc; if (!d) { api.status('That file is not a build from this map.'); return; } api.status('');
    if ([...d.items, ...d.links].some(x => x.real)) await L.load(keen).catch(() => null);
    const [a, b] = await Promise.all([explained(), explained(d.items, d.links)]), fresh = [[items, links], [d.items, d.links]].map(l => l.flat().filter(x => !x.real).length), other = String(file || 'Saved plan').replace(/\.json$/i, '').slice(0, 40); if (!on) return;
    box.setAttribute('aria-label', 'Compare two plans');
    box.innerHTML = `<button type="button" class="wm-x" aria-label="Close">×</button><h2>Two plans side by side</h2>${NordlChange.versusHtml(a, b, ['This plan', other], e)}${fresh[0] + fresh[1] ? `<p class="wm-src">Only changes to real things are compared. New things you placed are not in these figures: ${fresh[0]} in this plan, ${fresh[1]} in the other.</p>` : ''}`;
    box.querySelector('.wm-x').onclick = () => box.close(); if (!box.open) box.showModal(); box.scrollTop = 0;
  }
  const settledMap = () => new Promise(done => { const t = setTimeout(done, 4000); map.once('idle', () => { clearTimeout(t); done(); }); map.triggerRepaint(); });      // everything drawn, not a picture of a moment ago
  // the browser can take the graphics away (little memory, a computer that slept); then every picture is empty, so wait until they are back and the map is built again
  const lost = () => { const g = map.getCanvas().getContext('webgl2'); return !!g && g.isContextLost(); };
  const snap = () => new Promise(done => { const t = setTimeout(() => done(''), 10000); map.once('render', () => { clearTimeout(t); try { done(map.getCanvas().toDataURL('image/jpeg', .85)); } catch { done(''); } }); map.triggerRepaint(); });
  async function picture() {
    for (let n = 0; n < 2; n++) {
      for (let k = 0; lost() && k < 40; k++) await new Promise(done => setTimeout(done, 250));
      let gone = lost(); if (gone) return '';
      const mark = () => { gone = true; }; map.once('webglcontextlost', mark);
      await settledMap(); const pic = gone ? '' : await snap(); map.off('webglcontextlost', mark);
      if (!gone && pic.startsWith('data:image/jpeg')) return pic;
    }
    return '';
  }
  const SURE = 'From source: read from the source named, not measured by us. Calculated: worked out from sources by the method named. Estimated: a rule of thumb. Yours: a number you set. Not known: we do not hold it, and it is never counted as 0.';
  // one file that opens anywhere and prints: the answer, the numbers, how each was found and what was not checked
  const STYLE = 'body{font:15px/1.5 system-ui,sans-serif;color:#14212e;max-width:900px;margin:24px auto;padding:0 18px}h1{margin:0}h2{margin:28px 0 6px;font-size:19px}img{width:100%;border-radius:8px}table{border-collapse:collapse;width:100%;font-size:13.5px}th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid #d5dde5;overflow-wrap:anywhere}.s td:nth-child(3){white-space:nowrap}.v{font-size:19px;font-weight:700}.n{color:#51606f;font-size:13px}@media print{h2{break-after:avoid}tr{break-inside:avoid}}h3{margin:22px 0 4px;font-size:16px}.ba{table-layout:fixed;margin:6px 0}.ba th:first-child{width:34%}.ba small{display:block;color:#51606f;font-weight:400}.ba em{display:inline-block;padding:0 6px;border:1px solid #b9c4cf;border-radius:9px;color:#33414e;font-size:11.5px;font-style:normal;white-space:nowrap}@page{size:A4;margin:15mm}@media print{body{max-width:none;margin:0;padding:0;font-size:11pt}h3{break-after:avoid}.ba,li{break-inside:avoid}.thing p{break-after:avoid}.thing p:last-child{break-after:auto}img{max-height:95mm;object-fit:contain}}@media(max-width:480px){.ba{font-size:12.5px}.ba th,.ba td{padding:5px 4px}}';
  // what the plan changes on real things. New things stay out of these figures, and are only counted
  async function planReport() {
    const e = api.esc, [r, pic] = await Promise.all([explained(), picture()]), fresh = [...items, ...links].filter(x => !x.real).length;
    offer([`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>What this plan changes</title><style>${STYLE}</style></head><body>
      <p class="n">A plan made on a simulated map, not a real project. Nordl Energy, ${today()}</p><h1>What this plan changes</h1>${NordlChange.report(r, e)}
      ${fresh ? `<h3>New things in the plan</h3><p>${fresh === 1 ? 'One new thing or connection is in this plan too. It is simulated, so it is' : `${fresh} new things and connections are in this plan too. They are simulated, so they are`} not in any figure above. A new site has its own report: open it on the map.</p>` : ''}
      ${pic ? `<h3>The map</h3><img src="${pic}" alt="The map as it stood when the report was made"><p class="n">Map © OpenStreetMap contributors. Teal is simulated, amber is real.</p>` : ''}
      <p class="n">${SURE} A first look only. It does not replace a study by the grid company or the owner.</p></body></html>`], 'text/html', `nordl-plan-report-${today()}.html`);
  }
  async function report(i, c) {
    const e = api.esc, now = new Date(), g = c.flows.groups.find(x => x.nodes.includes(i.id)), day = now.toISOString().slice(0, 10);
    const wires = g ? g.links.map(l => [`${called(l.a)} – ${called(l.b)}`, `${LINKS[l.type][0]}, ${l.circuits} × ${l.kv} kV`, far(long(path(l))), `${number(c.flows.link.get(l.id) || 0)} MW`, `about ${number(Math.round(R.cap(l.type, l.kv) * l.circuits))} MW`]) : [];
    // nature may still be on its way when the button is pressed: the report waits for the answer (or for none), and never says "Checking"
    const [pic, w, real] = await Promise.all([picture(), c.nature === undefined && c.area ? askNature(i) : c.nature, explained()]), a = R.answer({ ...c, nature: w });
    const table = (head, rows) => `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${e(String(x))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(i.name)}: simulated site report</title><style>
      ${STYLE}</style></head><body>
      <p class="n">Simulated site, not a real one. Nordl Energy, ${day}</p><h1>${e(i.name)}</h1><p>${e(BY[i.kind].name)}, ${e(sizeText(i))}, at ${i.lat.toFixed(5)}, ${i.lon.toFixed(5)}${c.area ? `. Price area ${c.area.zone}, ${e(c.area.country)}` : ''}</p><p class="v">${e(a.verdict)}</p>
      ${pic ? `<img src="${pic}" alt="The site on the map"><p class="n">Map © OpenStreetMap contributors. Teal is simulated, amber is real.</p>` : '<p class="n">The map picture is missing: the browser could not draw it just then. Reload the map and download the report again to get it.</p>'}
      <h2>In short</h2>${table(['Subject', 'Mark', 'Result'], a.rows.map(r => [r.title, DOT[r.dot][1], r.line]))}
      <h2>The numbers</h2><div class="s">${table(['What', 'Value', 'How sure', 'Source or method'], a.rows.flatMap(r => r.facts.map(f => [f[0], f[1], KIND[f[2]], f[3]])))}</div>
      <h2>Good to know</h2><ul>${a.rows.flatMap(r => r.more).map(t => `<li>${e(t)}</li>`).join('')}${a.rows.flatMap(r => r.links || []).map(l => `<li><a href="${e(l[1])}">${e(l[0])}</a></li>`).join('')}</ul>
      ${g ? `<h2>Connections</h2>${table(['Connection', 'Type', 'Length', 'At most', 'Can carry'], wires)}` : ''}
      ${real.changes.length ? `<h2>What your plan changes on real things</h2><p class="n">Worked out apart from the simulated site above. None of its figures are in here.</p>${NordlChange.report(real, e)}` : ''}
      <h2>Not worked out${real.changes.length ? ' for the site' : ''}</h2><p>${a.open.map(e).join('. ')}.</p><p class="n">${SURE} This is a first look and does not replace the grid company’s study, an environmental assessment or a permit.</p></body></html>`;
    offer([html], 'text/html', `nordl-site-report-${day}.html`);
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
    const { ok, energy } = await facts();
    if (!here()) return;
    if (!ok) { at.innerHTML = `${head}${lostLine(['the grid data'])}`; at.querySelector('[data-ask]').onclick = () => { at.innerHTML = ''; find(box, i); results(box, i); }; return; }
    const area = F.area(i.lon, i.lat), r = area && nearby(i);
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
      ${s ? `<p>${e(area.country)} now makes ${api.fmt(Math.round(s.makes))} MW, mostly ${s.top.map(([n, v]) => `${WORD[n] || n} (${Math.round(v * 100)}%)`).join(' and ')}${s.usesKind === 'unknown' ? '. What it uses is not known now.' : `, and uses ${s.usesKind === 'estimated' ? `about ${api.fmt(Math.round(s.uses / 100) * 100)} MW <em>Estimated</em>` : `${api.fmt(Math.round(s.uses))} MW`}. ${mw} MW is ${s.usesKind === 'estimated' ? 'about ' : ''}${(i.size / s.uses * 100).toFixed(i.size / s.uses < (s.usesKind === 'estimated' ? .001 : .01) ? 2 : 1)}% of that use.${s.usesKind === 'estimated' ? ` We worked it out: made, plus taken in, minus sent out. Give or take ${api.fmt(s.usesGive)} MW. Statnett’s own figure does not fit what the grid operators report, so we do not show it.` : ''}`}${s.hours > 2 ? ` These figures are ${Math.floor(s.hours)} hours old.` : ''}</p>` : ''}
      ${w ? `<p>Reservoirs in ${area.zone} are ${api.fmt(w.fill, 1)}% full${w.normal ? `; normal for the week is ${api.fmt(w.normal, 1)}%` : ''}.</p>` : ''}
      ${r.plants.length ? `<p>Power plants within 50 km: ${r.plantCount}${r.plantCount > 1 ? `, together ${api.fmt(Math.round(r.plantMw))} MW` : ''}. Largest: ${r.plants.map(x => `${e(x.name)} (${api.fmt(Math.round(x.mw))} MW)`).join(', ')}.</p>` : ''}
      <p class="wm-src"><b>Room on the grid:</b> see “What it leads to”. Only the grid company can promise it, and there may be a queue. Distances are straight lines, and strong enough is a rule of thumb.</p>
      <p class="wm-src">Sources: ${e(F.sources.grid)}; ${e(F.sources.plants)}${p ? '; price: ' + e(p.source) : ''}${s ? '; supply: ' + e(s.source) : ''}.</p>`;
    at.querySelectorAll('[data-show]').forEach(b => b.onclick = () => { const x = all[+b.dataset.show]; fit([[i.lon, i.lat], [x.lon, x.lat]]); });
    at.querySelectorAll('[data-wire]').forEach(b => b.onclick = () => { const x = all[+b.dataset.wire]; if (links.length >= MAX_LINKS) return; change(() => join('line', { item: i.id }, realEnd(x))); info(); fit([[i.lon, i.lat], [x.lon, x.lat]]); });
    const b = at.querySelector('[data-build]'); if (b) b.onclick = () => buildTo(i.id, r.strong[0]);
  }

  // ------------------------------------------------------------------ switching, pointer and keys
  function set(to) {
    if (on === to) return;
    on = to; stop(); chosen = null; drag = null; found = nature = null; api.closeInfo(); api.status('');
    document.body.classList.toggle('wm-simming', on); document.body.classList.remove('wm-open');
    document.querySelectorAll('[data-mode]').forEach(b => { const me = (b.dataset.mode === 'sim') === on; b.classList.toggle('on', me); b.setAttribute('aria-pressed', me); });
    $('.wm-panel-toggle').textContent = on ? 'Build' : 'Layers'; $('#wmSim').hidden = $('#wmSimNote').hidden = !on; $('#wmPanel').setAttribute('aria-label', on ? 'Things to build' : 'Map layers');
    if (window.NordlWhere) { $('#wmWhere').hidden = $('#wmBuild').hidden = !on; NordlWhere.mode(on); } L.off(); if (on) known(); api.onMode(on); api.panelState(); show();
  }
  function attach(m, o) {
    map = m; api = o; yields(); if (window.NordlWhere) NordlWhere.attach(m, o);
    L.attach(m, { ...o, get: keen }, { on: () => on, note, add: include, clear: () => { stop(); select(null); }, kind: k => BY[k].name, added: () => L.taken(copies(), pathOf),
      see: t => { if (t.of === 'line') fit(t.path); else settled(() => map.easeTo({ center: [t.lon, t.lat], zoom: Math.max(map.getZoom(), 9.5), duration: 900 }, MINE)); } });
    try { ({ items, links } = unpack(localStorage.getItem(KEEP)) || { items: [], links: [] }); } catch { kept = false; }
    document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => set(b.dataset.mode === 'sim'));
    $('#wmPlace [data-middle]').onclick = () => put(map.getCenter());
    const cancel = () => { stop(); draw(); panel(); info(); }; $('#wmPlace [data-cancel]').onclick = cancel;
    map.on('click', e => { if (on && Date.now() - dragged >= 300) press(e); }); addEventListener('pointerdown', () => { presses++; }, { capture: true, passive: true });
    map.on('mousemove', e => {
      if (!on || drag) return;
      const id = placing || joining ? null : quiet(() => at(e.point)); map.getCanvas().style.cursor = placing || joining ? 'crosshair' : id ? (item(id) || { real: 1 }).real ? 'pointer' : 'grab' : L.hit(e.point) ? 'pointer' : '';
      if (joining && joining.from) { const s = map.getSource('sim-draft'); if (s) s.setData(draft([e.lngLat.lng, e.lngLat.lat])); }
    });
    // drag to move: with a mouse anything, with a finger only what is already chosen, so that the map can still be pushed around
    const down = (e, touch) => {
      if (!on || placing || joining || (touch ? e.points.length !== 1 : e.originalEvent.button !== 0)) { drag = null; return; }
      const id = quiet(() => at(e.point)), i = item(id); if (!i || i.real || (touch && id !== chosen)) return;      // a real thing stays where it is
      e.preventDefault(); drag = { id, from: e.point, dlon: i.lon - e.lngLat.lng, dlat: i.lat - e.lngLat.lat, moved: false };
    };
    const to = e => {
      if (!drag) return;
      if (!drag.moved) { if (Math.hypot(e.point.x - drag.from.x, e.point.y - drag.from.y) < 5) return; drag.moved = true; remember(); nature = null; if (chosen !== drag.id) found = null; chosen = drag.id; map.getCanvas().style.cursor = 'grabbing'; }
      const i = item(drag.id); i.lon = +(((e.lngLat.lng + drag.dlon + 180) % 360 + 360) % 360 - 180).toFixed(6); i.lat = +Math.max(-85, Math.min(85, e.lngLat.lat + drag.dlat)).toFixed(6); draw();
    };
    const up = () => { if (drag && drag.moved) { dragged = Date.now(); keep(); panel(); info(); map.getCanvas().style.cursor = ''; } drag = null; };
    map.on('mousedown', e => down(e, false)); map.on('touchstart', e => down(e, true)); map.on('mousemove', to); map.on('touchmove', to);
    window.addEventListener('mouseup', up); window.addEventListener('touchend', up); window.addEventListener('touchcancel', up);
    window.addEventListener('keydown', e => {
      if (!on || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      const z = (e.ctrlKey || e.metaKey) && e.key.toLowerCase();
      if (e.key === 'Escape') { presses++; if (placing || joining) cancel(); else if (chosen) select(null); }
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
  window.NordlSim = { attach, add() { add(); if (window.NordlWhere) NordlWhere.add(); }, set, place, read, get on() { return on; }, /* a movement of the map is waiting or under way */ get moving() { return !!soon || !!map && map.isMoving(); }, get items() { return plain(items); }, get links() { return plain(links); }, get found() { return found && plain(found.r); }, changes, /* the real things in the build: { id, of, state, gone, was, now, source, date } */ get faults() { check(); return plain(checked.faults); }, get result() { return last && plain(last); }, deselect() { L.forget(); chosen = null; found = nature = null; if (on) { draw(); panel(); } }, KINDS: KINDS.map(k => k.kind) };
})();
