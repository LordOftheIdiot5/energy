/* "Where can it go?" on the Simulated map: every square kilometre of the Nordic countries marked for one kind of site.
   The same file runs in three places: as a background worker (the sums), on the page (the menu and the map layer) and in tests.
   Data: data/world-map/nordic-where-v1.bin (scripts/nordic_where.py) and the substations in nordic-power-v1.json. All sums are made in the
   visitor's browser; what they look for is not sent anywhere.
   The limits are our own rules of thumb, shown and open to change. A square is judged as a whole: a good square can hold a bad plot, and the
   other way round. Room on the grid is what the grid companies have published for the substation a square would use, judged and worded by the
   same code as on the Simulated map (NordlResult.roomRow): too little is a thing to look at, no figure is said as such, and room is never a promise. */
(function (root) {
  'use strict';
  const GOOD = 'good', LOOK = 'look', BAD = 'bad';
  /* limits per kind: [good, still possible]. slope in degrees, people per km2, grid in km to a strong enough substation, build in % of the square,
     wind in m/s at 100 m, sun in kWh per m2 and year. The wind limits follow where the wind farms of today stand (nine in ten have 6 m/s or more) */
  const KINDS = {
    datacentre: { name: 'Data centre', role: 'use', miss: 'fibre and cooling water', mw: 100, grid: [10, 30], slope: [3, 7], people: [100, 1000], build: [50, 20] },
    factory: { name: 'Factory', role: 'use', miss: 'roads, workers and water', mw: 50, grid: [10, 30], slope: [3, 7], people: [100, 1000], build: [50, 20] },
    hydrogen: { name: 'Hydrogen plant', role: 'use', miss: 'water', mw: 20, grid: [10, 30], slope: [3, 7], people: [30, 300], build: [50, 20] },
    battery: { name: 'Battery park', role: 'store', mw: 50, grid: [3, 10], slope: [4, 8], people: [100, 1000], build: [30, 10] },
    turbine: { name: 'Wind farm', role: 'make', miss: 'radar and flight paths', mw: 100, grid: [15, 40], slope: [8, 15], people: [5, 30], build: [50, 20], wind: [7, 6], around: true },
    solar: { name: 'Solar park', role: 'make', mw: 50, grid: [8, 20], slope: [5, 10], people: [100, 1000], build: [50, 20], sun: [950, 800] },
  };
  const LAND = ['', 'homes and town', 'industry or roads', 'farmland', 'forest', 'heath, grass or rock', 'bog or marsh', 'water', 'glacier'];
  // above this yearly mean, ordinary turbines are not made for the place (class I of IEC 61400-1), and on ridges the wind map itself runs high
  const STORM = 10, blow = (v, t) => v ? Math.max(high(v / 10, t.wind), v / 10 > STORM ? 1 : 0) : 2;
  const R = 6378137, rad = Math.PI / 180;

  // ------------------------------------------------------------------ the grid of squares
  function read(buffer) {      // the unpacked file: length of the header, header, planes
    const n = new DataView(buffer).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n))), size = h.width * h.height, g = { ...h, size, p: {} };
    if (h.schemaVersion !== 1 || buffer.byteLength !== 4 + n + size * h.planes.length) throw new Error('not a grid file');
    h.planes.forEach((name, i) => { g.p[name] = new Uint8Array(buffer, 4 + n + i * size, size); });
    g.km = new Float32Array(h.height); for (let r = 0; r < h.height; r++) g.km[r] = h.cell / 1000 * Math.cos(lat(g, r) * rad);      // width of a square, by row
    return g;
  }
  const lat = (g, r) => (2 * Math.atan(Math.exp((g.y1 - (r + .5) * g.cell) / R)) - Math.PI / 2) / rad, lon = (g, c) => (g.x0 + (c + .5) * g.cell) / R / rad;
  function square(g, x, y) { const c = Math.floor((x * rad * R - g.x0) / g.cell), r = Math.floor((g.y1 - Math.log(Math.tan(Math.PI / 4 + y * rad / 2)) * R) / g.cell); return c >= 0 && r >= 0 && c < g.width && r < g.height ? r * g.width + c : -1; }
  const centre = (g, i) => [lon(g, i % g.width), lat(g, Math.floor(i / g.width))];
  const people = v => v ? 2 ** ((v - 1) / 4) : 0;
  function km(a, b) { const u = Math.sin((b[1] - a[1]) * rad / 2), v = Math.sin((b[0] - a[0]) * rad / 2); return 12742 * Math.asin(Math.min(1, Math.sqrt(u * u + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * v * v))); }

  // people per km2, in the square itself or over it and its eight neighbours
  function density(g, around) {
    const k = around ? 'd9' : 'd1'; if (g[k]) return g[k];
    const { width: w, height: h, size } = g, one = new Float32Array(size), table = Float32Array.from({ length: 256 }, (_, v) => people(v));
    for (let r = 0, i = 0; r < h; r++) { const a = g.km[r] * g.km[r]; for (let c = 0; c < w; c++, i++) one[i] = table[g.p.people[i]] / a; }
    if (!around) return g[k] = one;
    const out = new Float32Array(size);
    for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) { const i = r * w + c; if (g.p.zone[i]) out[i] = (one[i - w - 1] + one[i - w] + one[i - w + 1] + one[i - 1] + one[i] + one[i + 1] + one[i + w - 1] + one[i + w] + one[i + w + 1]) / 9; }
    return g[k] = out;
  }

  // the country of a station: that of its square, or of the nearest one on land within three squares
  function home(g, x, y) {
    const i = square(g, x, y); if (i < 0) return null; const c = i % g.width, r = (i - c) / g.width;
    for (let d = 0; d <= 3; d++) for (let b = -d; b <= d; b++) for (let a = -d; a <= d; a++) { if (Math.max(Math.abs(a), Math.abs(b)) !== d || c + a < 0 || c + a >= g.width || r + b < 0 || r + b >= g.height) continue; const z = g.p.zone[(r + b) * g.width + c + a]; if (z) return g.countries[z - 1]; }
    return null;
  }
  const strong = (g, stations, kv) => { if (!stations.ready) { stations.forEach(s => { s.country = home(g, s.lon, s.lat); }); stations.ready = true; } return stations.filter(s => s.kv >= kv && s.country); };
  // what is published for a station and this site: { mark: 'room' enough, 'short' too little or closed, '' no figure, row: the words }. now: the time
  const fmt = (v, d = 0) => Number(v).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  function published(s, t, dist) {
    const F = root.NordlFind, R = root.NordlResult; if (!F || !R) return { mark: '', row: null };
    if (s.room === undefined) s.room = F.room(s.lon, s.lat);
    const row = R.roomRow({ item: { kind: t.kind, size: t.mw }, role: KINDS[t.kind].role, found: { strong: [{ ...s, km: dist || 0 }] }, room: (x, y) => x === s.lon && y === s.lat ? s.room : F.room(x, y), now: Date.now(), fmt, far: v => say(v) + ' km' });
    return { mark: row.dot === '' ? 'room' : row.dot === 'look' ? 'short' : '', row };
  }
  /* the stations a site may use, and the mark of each. With t.room only those with enough published room */
  function choice(g, stations, t) {
    const all = strong(g, stations, t.kv), key = `${t.kv}|${t.kind}|${t.mw}`; g.marks = g.marks && g.marks.key === key && g.marks.of === stations ? g.marks : { key, of: stations, list: all.map(s => published(s, t).mark) };
    const m = g.marks.list; return t.room ? { list: all.filter((s, i) => m[i] === 'room'), mark: () => 'room', key: key + '|room' } : { list: all, mark: i => m[i], key: String(t.kv) };
  }
  /* km from every square to the nearest strong enough substation of its own country, and which one it is: an exact distance transform (Felzenszwalb and Huttenlocher)
     in squares, turned into km by the row's own width. North to south that width changes by under 1% over 30 km. */
  function distance(g, stations, kv) { return reach(g, stations, { key: String(kv), list: strong(g, stations, kv) }).km; }
  function reach(g, stations, { key: kv, list }) {
    if (!g.far || g.of !== stations) { g.far = new Map(); g.of = stations; } if (g.far.has(kv)) return g.far.get(kv);
    const { width: w, height: h, size } = g, out = new Float32Array(size).fill(Infinity), who = new Int16Array(size).fill(-1), n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1), from = new Int32Array(n), BIG = 1e12;
    const pass = len => { let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < len; q++) { let s; do { const p = v[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * (q - p)); } while (s <= z[k] && --k >= 0); k++; v[k] = q; z[k] = s; z[k + 1] = Infinity; }
      k = 0; for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; const p = v[k]; d[q] = (q - p) * (q - p) + f[p]; from[q] = p; } };
    for (const country of new Set(g.countries)) {
      const mine = g.countries.map(c => c === country), seeds = list.filter(s => s.country === country); if (!seeds.length) continue;
      let c0 = w, c1 = 0, r0 = h, r1 = 0; const see = (r, c) => { if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r; };
      for (let r = 0, i = 0; r < h; r++) for (let c = 0; c < w; c++, i++) { const q = g.p.zone[i]; if (q && mine[q - 1]) see(r, c); }
      const at = seeds.map(s => [square(g, s.lon, s.lat), list.indexOf(s)]).filter(a => a[0] >= 0); at.forEach(([i]) => see(Math.floor(i / w), i % w));
      const bw = c1 - c0 + 1, bh = r1 - r0 + 1, a = new Float64Array(bw * bh).fill(BIG), own = new Int16Array(bw * bh).fill(-1), row = new Int16Array(bw); at.forEach(([i, s]) => { const j = (Math.floor(i / w) - r0) * bw + i % w - c0; a[j] = 0; own[j] = s; });
      const col = new Int16Array(bh);
      for (let c = 0; c < bw; c++) { for (let r = 0; r < bh; r++) f[r] = a[r * bw + c]; pass(bh); for (let r = 0; r < bh; r++) col[r] = own[from[r] * bw + c]; for (let r = 0; r < bh; r++) { a[r * bw + c] = d[r]; own[r * bw + c] = col[r]; } }
      for (let r = 0; r < bh; r++) { for (let c = 0; c < bw; c++) f[c] = a[r * bw + c]; pass(bw); for (let c = 0; c < bw; c++) row[c] = own[r * bw + from[c]]; const i = (r + r0) * w + c0; for (let c = 0; c < bw; c++) { const q = g.p.zone[i + c]; if (q && mine[q - 1]) { out[i + c] = Math.sqrt(d[c]) * g.km[r + r0]; who[i + c] = row[c]; } } }
    }
    if (g.far.size > 4) g.far.clear(); const both = { km: out, who }; g.far.set(kv, both); return both;
  }

  // ------------------------------------------------------------------ the marks
  // what the visitor asks for, completed with our own limits; the second limit follows the first when that is changed
  function rules(o) {
    const k = KINDS[o.kind], pair = (name, v) => v > 0 ? [v, k[name][1] / k[name][0] * v] : k[name];
    return { kind: o.kind, mw: o.mw > 0 ? o.mw : k.mw, kv: o.kv || 45, country: o.country || '', around: !!k.around, grid: pair('grid', o.grid), slope: pair('slope', o.slope), people: pair('people', o.people), build: k.build,
      wind: k.wind && (o.wind > 0 ? [o.wind, o.wind - 1] : k.wind), sun: k.sun || null, forest: !o.noForest, farm: !o.noFarm, room: !!o.room, guard: o.noGuard ? [0, 0] : [0, 50] };
  }
  const low = (v, [a, b]) => v <= a ? 0 : v <= b ? 1 : 2, high = (v, [a, b]) => v >= a ? 0 : v >= b ? 1 : 2;
  const WORTH = { room: 1.5, short: 0, '': 0 };      // among places with the same mark, published room comes first
  /* level per square: 0 not looked at, 1 no, 2 possible with two or more things to look at, 3 with one, 4 everything within the limits */
  function score(g, stations, o) {
    const t = rules(o), use = choice(g, stations, t), { km: far, who } = reach(g, stations, use), marks = use.list.map((s, i) => use.mark(i)), room = { room: 0, short: 0, '': 0 }, near = density(g, t.around), P = g.p, level = new Uint8Array(g.size), points = new Float32Array(g.size), count = [0, 0, 0, 0, 0], area = [0, 0, 0, 0, 0], allow = g.countries.map(c => !t.country || c === t.country);
    for (let r = 0, i = 0; r < g.height; r++) for (let c = 0; c < g.width; c++, i++) {
      const z = P.zone[i]; if (!z || !allow[z - 1]) continue;
      let l = 1;
      const a = low(far[i], t.grid), b = low(P.slope[i] / 2, t.slope), d = low(near[i], t.people), e = high(P.build[i], t.build), f = low(P.guard[i], t.guard), w = t.wind ? blow(P.wind[i], t) : 0, s = t.sun ? P.sun[i] ? high(P.sun[i] * 5, t.sun) : 2 : 0;
      if (a < 2 && b < 2 && d < 2 && e < 2 && f < 2 && w < 2 && s < 2 && (t.forest || P.land[i] !== 4) && (t.farm || P.land[i] !== 3)) {
        const mark = marks[who[i]], looks = a + b + d + e + f + w + s + (mark === 'short'); room[mark] += g.km[r] * g.km[r]; l = looks ? looks > 1 ? 2 : 3 : 4;
        // for the order within a level: how far inside the limits, with the wind or the sun counting most
        points[i] = l * 10 + WORTH[mark] + (1 - far[i] / t.grid[1]) * 2 + (1 - P.slope[i] / 2 / t.slope[1]) + (1 - near[i] / t.people[1]) + P.build[i] / 100 + (t.wind ? (Math.min(P.wind[i] / 10, STORM) - t.wind[1]) * 1.5 : 0) + (t.sun ? (P.sun[i] * 5 - t.sun[1]) / 60 : 0);
      }
      level[i] = l; count[l]++; area[l] += g.km[r] * g.km[r];
    }
    for (const q in room) room[q] = Math.round(room[q]); return { rules: t, level, points, count, area: area.map(Math.round), room };
  }
  // the best squares, at least `apart` km from each other; single good squares in poor surroundings are passed over
  function best(g, s, n = 5, apart = 40) {
    const w = g.width, cells = [];
    for (let i = w + 1; i < g.size - w - 1; i++) if (s.level[i] >= 2) { let around = 0; for (const d of [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]) if (s.level[i + d] >= 2) around++; if (around >= 4) cells.push(i); }
    cells.sort((a, b) => s.points[b] - s.points[a]); const out = [];
    for (const i of cells) { if (out.length === n) break; const p = centre(g, i); if (out.every(o => km(o.at, p) >= apart)) out.push({ at: p, level: s.level[i], zone: g.zones[g.p.zone[i] - 1] }); }
    return out;
  }
  const say = v => v < 10 ? v.toFixed(1) : String(Math.round(v));
  // one square in words: [{ title, dot, line }]
  function explain(g, stations, o, x, y) {
    const i = square(g, x, y); if (i < 0 || !g.p.zone[i]) return null;
    const t = rules(o), P = g.p, D = [GOOD, LOOK, BAD], z = P.zone[i] - 1, land = g.countries[z], rows = [], dens = density(g, t.around)[i], use = choice(g, stations, t), { km: fars, who } = reach(g, stations, use), own = use.list[who[i]], away = own && km([x, y], [own.lon, own.lat]), pub = own && published(own, t, away);
    const far = fars[i], add = (title, m, line) => rows.push({ title, dot: D[m], line });
    if (t.wind) add('Wind', blow(P.wind[i], t), !P.wind[i] ? 'Not in the wind map' : P.wind[i] / 10 > STORM ? `Over ${STORM} m/s on average, 100 m up: more than ordinary turbines are made for` : `${(P.wind[i] / 10).toFixed(1)} m/s on average, 100 m up`);
    if (t.sun) add('Sun', P.sun[i] ? high(P.sun[i] * 5, t.sun) : 2, P.sun[i] ? `${P.sun[i] * 5} kWh a year on each flat square metre` : 'Not known');
    add('Power grid', low(far, t.grid), own ? `${say(away)} km to ${own.name || 'a substation'}, ${own.kv} kV${t.room ? ', the nearest with enough published room' : ''}` : t.room ? 'No substation in this country has enough published room' : 'No strong enough substation in this country');
    if (pub && pub.row) rows.push({ title: 'Room on the grid', dot: pub.mark === 'short' ? LOOK : pub.mark ? 'plain' : 'unknown', line: [pub.row.line, ...pub.row.more.filter(m => m.startsWith('The figure is from'))].join('. '), links: pub.row.links });      // the second part: the figure is over a year old
    add('Nature', low(P.guard[i], t.guard), P.guard[i] ? `${P.guard[i]}% of this square is protected` : 'Nothing protected in this square');
    add('Ground', high(P.build[i], t.build), `${P.build[i]}% is dry, unprotected land outside towns. Mostly ${LAND[P.land[i]]}`);
    if ((P.land[i] === 4 && !t.forest) || (P.land[i] === 3 && !t.farm)) add('Your choice', 2, `You asked to avoid ${LAND[P.land[i]]}`);
    add('Steepness', low(P.slope[i] / 2, t.slope), `${say(P.slope[i] / 2)}° on average`);
    add('People', low(dens, t.people), dens < .5 ? 'Nobody lives here' : `About ${say(dens)} per km² ${t.around ? 'here and around' : 'here'}`);
    const bad = rows.filter(r => r.dot === BAD).length, looks = rows.filter(r => r.dot === LOOK).length;
    return { rows, zone: g.zones[z], country: land, dot: bad ? BAD : looks ? LOOK : GOOD, verdict: bad ? (bad === 1 ? 'One thing speaks against it' : `${bad} things speak against it`) : looks ? (looks === 1 ? 'Possible, with one thing to look at' : `Possible, with ${looks} things to look at`) : pub && pub.mark ? 'Fits all the limits' : 'Fits all the limits, but room on the grid is not known' };
  }
  const stationsOf = d => d.stations.map(s => ({ lon: s[0], lat: s[1], kv: +s[2].split('/')[0], name: s[3], operator: s[4] || '' }));
  // green for all good, paler for one thing to look at, yellow for more; the rest stays as the map is
  const COLOURS = [[0, 0, 0, 0], [0, 0, 0, 0], [255, 209, 102, 190], [176, 226, 120, 200], [70, 214, 128, 225]];
  function paint(level) { const out = new Uint8ClampedArray(level.length * 4), c = new Uint32Array(COLOURS.map(q => new DataView(Uint8Array.from(q).buffer).getUint32(0, true))), a = new Uint32Array(out.buffer); for (let i = 0; i < level.length; i++) a[i] = c[level[i]]; return out; }

  const api = { KINDS, published, read, square, centre, rules, distance, density, score, best, explain, stationsOf, paint, km };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ------------------------------------------------------------------ in the background: load once, answer every question
  if (typeof window === 'undefined') {
    let ready = null; importScripts('world-map-find.js?v=7', 'world-map-result.js?v=7');
    const load = () => ready || (ready = (async () => {
      const [a, b] = await Promise.all([fetch('data/world-map/nordic-where-v1.bin'), fetch('data/world-map/nordic-power-v1.json'), NordlFind.loadRoom(u => fetch(u).then(r => r.ok ? r.json() : null)).catch(() => false)]); if (!a.ok || !b.ok) throw new Error('no data');
      return { g: read(await new Response(a.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), stations: stationsOf(await b.json()) };
    })().catch(e => { ready = null; throw e; }));
    root.onmessage = async e => {
      const { id, what, o, at } = e.data;
      try {
        const { g, stations } = await load();
        if (what === 'explain') { root.postMessage({ id, answer: explain(g, stations, o, at[0], at[1]) }); return; }
        const s = score(g, stations, o), picture = paint(s.level); root.postMessage({ id, answer: { picture, width: g.width, height: g.height, x0: g.x0, y1: g.y1, cell: g.cell, count: s.count, area: s.area, rules: s.rules, room: s.room, best: best(g, s), sources: g.sources, grids: Object.values((NordlFind.room(0, 0) || { sources: {} }).sources).map(q => `Room on the grid: ${q.name}. Licence: ${q.licence}`) } }, [picture.buffer]);
      } catch { root.postMessage({ id, answer: null, failed: true }); }
    };
    return;
  }

  // ------------------------------------------------------------------ on the page: the menu, the layer and the answer for a tapped place
  const $ = s => document.querySelector(s), canvas = document.createElement('canvas'), DOT = { good: ['✓', 'Good'], look: ['!', 'Look at this'], bad: ['×', 'Problem'], unknown: ['?', 'Not known'], plain: ['i', 'For information'] };
  let map, page, on = false, shown = false, open = false, wish = { kind: '' }, last = null, asked = 0, busy = false, failed = false, worker = null, spot = null, tuned = false; const waiting = new Map();
  canvas.width = canvas.height = 1;
  function ask(what, more) {
    if (!worker) { worker = new Worker('world-map-where.js?v=7'); worker.onmessage = e => { const f = waiting.get(e.data.id); waiting.delete(e.data.id); if (f) f(e.data.answer); }; worker.onerror = () => { waiting.forEach(f => f(null)); waiting.clear(); worker = null; }; }
    const id = ++asked; return new Promise(done => { waiting.set(id, done); worker.postMessage({ id, what, ...more }); });
  }
  const dot = d => `<i class="wm-dot ${d}" role="img" aria-label="${DOT[d][1]}">${DOT[d][0]}</i>`, size = () => wish.mw > 0 ? wish.mw : KINDS[wish.kind].mw, asking = () => ({ ...wish, kv: NordlFind.need(size()).kv });
  const corners = a => { const X = x => x / R / rad, Y = y => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) / rad, w = X(a.x0), e = X(a.x0 + a.width * a.cell), n = Y(a.y1), s = Y(a.y1 - a.height * a.cell); return [[w, n], [e, n], [e, s], [w, s]]; };
  function add() {      // called again after every change of map style
    if (!map || !last || map.getSource('sim-where')) return;
    map.addSource('sim-where', { type: 'canvas', canvas, coordinates: corners(last), animate: false });
    map.addSource('sim-where-spot', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Land and nature: European Environment Agency; wind: Global Wind Atlas; people: Eurostat; sun: NASA POWER' });
    map.addLayer({ id: 'sim-where', type: 'raster', source: 'sim-where', layout: { visibility: shown && on ? 'visible' : 'none' }, paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 9, .8, 14, .3] } }, map.getLayer('sim-nature') ? 'sim-nature' : undefined);
    map.addLayer({ id: 'sim-where-spot', type: 'circle', source: 'sim-where-spot', layout: { visibility: shown && on ? 'visible' : 'none' }, paint: { 'circle-radius': 9, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } }); mark();
  }
  const FRAME = { '': [[4.5, 54.6], [31.5, 71.2]], Norway: [[4.5, 57.9], [31.2, 71.2]], Sweden: [[10.9, 55.3], [24.2, 69.1]], Finland: [[19.4, 59.7], [31.6, 70.1]], Denmark: [[8, 54.5], [15.2, 57.8]] };
  const frame = () => map.fitBounds(FRAME[wish.country || ''], { padding: !matchMedia('(max-width: 760px), (max-width: 1020px) and (max-height: 500px) and (pointer: coarse)').matches ? { left: 390, right: 40, top: 80, bottom: 40 } : 20, pitch: 0, bearing: 0, duration: 1200 });
  // a ring at the place being explained
  function mark() { const s = map && map.getSource('sim-where-spot'); if (s) s.setData({ type: 'FeatureCollection', features: spot && shown && on ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: spot } }] : [] }); }
  function show(v) { shown = v; mark(); for (const l of ['sim-where', 'sim-where-spot']) if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', shown && on ? 'visible' : 'none'); }
  async function run() {
    const mine = JSON.stringify(wish); busy = true; failed = false; draw();
    const a = await ask('score', { o: asking() }); if (mine !== JSON.stringify(wish) || !wish.kind) return;
    busy = false; if (!a) { failed = true; draw(); return; }
    const first = !last; last = a; canvas.width = a.width; canvas.height = a.height; canvas.getContext('2d').putImageData(new ImageData(a.picture, a.width, a.height), 0, 0); a.picture = null;
    add(); const s = map.getSource('sim-where'); if (s && !first) { s.play(); map.once('render', () => s.pause()); } show(true); draw();
    if (spot) tap(spot);
  }
  function clear() { wish = { kind: '' }; tuned = false; spot = null; busy = failed = false; show(false); draw(); page.closeInfo(); }
  function draw() {
    const box = $('#wmWhere'); if (!box) return; const e = page.esc, k = KINDS[wish.kind], t = k && rules(asking()), n = v => page.fmt(Math.round(v)), held = document.activeElement && box.contains(document.activeElement) ? ['kind', 'w', 'best', 'act'].filter(q => q in document.activeElement.dataset).map(q => `[data-${q}="${document.activeElement.dataset[q]}"]`)[0] : null;
    const field = (name, label, v, step) => `<label>${label}<input data-w="${name}" type="number" min="0" step="${step}" inputmode="decimal" value="${v}"></label>`, tick = (name, label) => `<label class="wm-tick"><input data-w="${name}" type="checkbox"${wish[name] ? ' checked' : ''}> ${label}</label>`;
    box.innerHTML = `<details class="wm-where"${open ? ' open' : ''}><summary><h2>Where can it go?</h2></summary>
      <p class="wm-note">Choose what to build. The map of Norway, Sweden, Finland and Denmark then shows where it fits.</p>
      <div class="wm-chips">${Object.entries(KINDS).map(([q, v]) => `<button type="button" class="wm-tchip${q === wish.kind ? ' on' : ''}" data-kind="${q}" aria-pressed="${q === wish.kind}">${v.name}</button>`).join('')}</div>
      ${k ? `<div class="wm-form wm-two">${field('mw', 'Size, MW', size(), 'any')}<label>Country<select data-w="country"><option value="">All four</option>${['Norway', 'Sweden', 'Finland', 'Denmark'].map(c => `<option${c === wish.country ? ' selected' : ''}>${c}</option>`).join('')}</select></label></div>
      ${tick('room', 'Only where enough room on the grid is published')}
      <p class="wm-src" role="status">${busy ? 'Working it out…' : failed ? 'The map data could not load. <button type="button" class="wm-btn" data-act="again">Try again</button>' : ''}</p>
      ${last && !busy && !failed ? `<ul class="wm-key"><li><i style="background:#46d680"></i>Fits all the limits <b>${n(last.area[4])} km²</b></li><li><i style="background:#b0e278"></i>One thing to look at <b>${n(last.area[3])} km²</b></li><li><i style="background:#ffd166"></i>Two or more <b>${n(last.area[2])} km²</b></li></ul>
        <p class="wm-note">No colour: something speaks against it. Tap the map to see why.</p>
        ${wish.room ? '' : `<h3>Room on the grid for ${page.fmt(size())} MW</h3><ul class="wm-key wm-room"><li>Enough published <b>${n(last.room.room)} km²</b></li><li>Not enough published, or closed <b>${n(last.room.short)} km²</b></li><li>No figure <b>${n(last.room[''])} km²</b></li></ul>`}
        <p class="wm-note">Published by the grid companies for the nearest strong substation, and only for some of them. An estimate: only the grid company can promise it.</p>
        ${last.best.length ? `<h3>Best places by these limits</h3><ol class="wm-best">${last.best.map((b, i) => `<li><button type="button" class="wm-btn" data-best="${i}">${b.at[1].toFixed(2)}° N, ${b.at[0].toFixed(2)}° E · ${e(b.zone)}</button></li>`).join('')}</ol>` : `<p>No place fits. ${wish.room ? 'Try a smaller size (some companies’ maps stop at 50 MW), untick the published room, or try' : 'Try'} wider limits.</p>`}` : ''}
      <details class="wm-tune"${tuned ? ' open' : ''}><summary>Change the limits</summary><div class="wm-form">${field('grid', 'Good distance to the grid, km', t.grid[0], 1)}${field('slope', 'Good steepness, degrees', t.slope[0], 1)}${field('people', 'Good with at most this many people per km²', t.people[0], 1)}${t.wind ? field('wind', 'Good wind, m/s', t.wind[0], .5) : ''}</div>
        ${tick('noGuard', 'Nothing protected at all')}${tick('noForest', 'Avoid forest')}${tick('noFarm', 'Avoid farmland')}
        <p class="wm-src">These limits are our rules of thumb. Yellow reaches up to ${say(t.grid[1])} km from the grid, ${say(t.slope[1])}° and ${n(t.people[1])} people per km².</p></details>
      <p class="wm-src"><b>Not in this map:</b> what already stands there, who owns the land, zoning, reindeer, rare species${k.miss ? `, ${k.miss}` : ''}. Squares are about 1 km wide, so check the exact place.</p>
      ${last ? `<details class="wm-proof"><summary>Where the data comes from</summary><ul>${[...new Set(Object.values(last.sources)), ...last.grids, NordlFind.sources ? NordlFind.sources.grid : 'Substations: OpenStreetMap contributors, via Overture Maps'].map(s => `<li>${e(s)}</li>`).join('')}</ul></details>` : ''}
      <div class="wm-acts"><button type="button" class="wm-btn wm-see" data-act="see">See the map</button><button type="button" class="wm-btn" data-act="clear">Clear</button></div>` : ''}</details>`;
    const d = box.querySelector('.wm-where'), u = box.querySelector('.wm-tune'); d.ontoggle = () => { open = d.open; }; if (u) u.ontoggle = () => { tuned = u.open; };
    box.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => { if (b.dataset.kind === wish.kind) { clear(); return; } wish = { kind: b.dataset.kind, country: wish.country }; const m = !last; run(); if (m) frame(); });
    box.querySelectorAll('[data-w]').forEach(f => f.onchange = () => { const q = f.dataset.w, v = f.type === 'checkbox' ? f.checked : f.tagName === 'SELECT' ? f.value : parseFloat(f.value); if (typeof v === 'number' && !(v > 0 && v < 1e6)) { draw(); return; } wish = { ...wish, [q]: v }; run(); if (q === 'country') frame(); });
    box.querySelectorAll('[data-best]').forEach(b => b.onclick = () => { const p = last.best[+b.dataset.best].at; map.flyTo({ center: p, zoom: 11, pitch: 0, duration: 1600 }); tap(p); });
    const act = { again: run, clear, see: () => { document.body.classList.remove('wm-open'); page.panelState(); } }; box.querySelectorAll('[data-act]').forEach(b => b.onclick = act[b.dataset.act]);
    if (held) { const b = box.querySelector(held); if (b) b.focus({ preventScroll: true }); }
  }
  // the answer for one place, in the details panel
  async function tap(p) {
    if (!shown || !wish.kind) return false; spot = p; mark(); const a = await ask('explain', { o: asking(), at: p }); if (spot !== p || !on) return true;
    const box = $('#wmInfo'), e = page.esc; if (!a) { NordlWhere.forget(); page.closeInfo(); return true; }
    box.hidden = false; document.body.classList.add('wm-detail'); document.body.classList.remove('wm-open'); page.panelState();
    box.innerHTML = `<button type="button" class="wm-x" aria-label="Close details">×</button><p class="wm-kicker">Where can it go? · ${e(a.zone)}, ${e(a.country)}</p><h2>${KINDS[wish.kind].name}, ${page.fmt(size())} MW</h2>
      <p class="wm-verdict ${a.dot}" role="status">${dot(a.dot)}<b>${e(a.verdict)}</b></p><ul class="wm-faults">${a.rows.map(r => `<li>${dot(r.dot)}<span><b>${e(r.title)}</b><br>${e(r.line)}${(r.links || []).length ? `<br><span class="wm-links">${r.links.map(l => `<a href="${e(l[1])}" target="_blank" rel="noopener">${e(l[0])}</a>`).join('')}</span>` : ''}</span></li>`).join('')}</ul>
      <button type="button" class="wm-btn wm-build" data-put>Put it here</button><p class="wm-src">Places it in your build. From there you can connect it to the real grid and see what it leads to.</p>
      <p class="wm-src">${p[1].toFixed(4)}° N, ${p[0].toFixed(4)}° E. The square around it is about 1 km wide.</p>`;
    box.scrollTop = 0; box.querySelector('.wm-x').onclick = () => { NordlWhere.forget(); page.closeInfo(); }; box.querySelector('[data-put]').onclick = () => { NordlWhere.forget(); NordlSim.place(wish.kind, p, size()); };
    return true;
  }
  root.NordlWhere = { ...api, attach(m, o) { map = m; page = o; draw(); }, add, tap, mode(v) { on = v; if (!v) spot = null; if (map) show(shown); }, forget() { spot = null; mark(); }, get last() { return last; }, get shown() { return shown && on; } };
})(typeof window === 'undefined' ? globalThis : window);
