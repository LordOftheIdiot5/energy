/* The living map: draws and moves, and knows nothing about where figures come from or what they mean.
 * map-frame.js gives it everything through set(), so this file can be exchanged for another map with the same few functions.
 *
 *   const map = NordlLivingMap.create(canvas, { pick(code), about(code), tip(html, x, y), still() });
 *   map.set({ base, world, layers, area, selected, colours, labels, flows, marks, show, only })
 *     base      data/living-map-v1.json         layers   data/living-map-layers-v1.json, or null until it is here
 *     world     data/living-map-world-v1.json, or null      area     'europe' (a flat map) or 'world' (a globe that can be turned)
 *     colours   { code: colour }; a country without one is grey ("no figure"). null: this map has no colours
 *     labels    { code: text }                  known    codes that can be chosen
 *     parts     { code: { all: text, at: [[lon, lat, text], ...] } }: a country with several texts (price areas). They are shown when all have room, otherwise 'all'
 *     numbers   'all': every flow gets its number where there is room; otherwise the largest only, and more when the visitor zooms in or chooses a country
 *     flows     [{ from, to, mw, text }]        only     [fuel numbers] of the plants that are drawn, or null for all
 *     marks     [{ at: [lon, lat], kind: 'dot' | 'ring' | 'arrow', size, deg, colour, html }]: a glowing dot (size: radius in pixels), a ring that
 *               spreads, or an arrow that points where deg says (0 north, 90 east). html is shown when it is pointed at
 *               or { kind: 'line', path: [[lon, lat], ...], colour, width, html } and { kind: 'area', path, colour, html }: a line, or a filled shape that the map
 *               closes. They lie on the still map, areas below lines and both below dots. On the globe a line stops at the edge, and an area with a corner
 *               behind is left out. The map keeps what it has worked out as long as a mark is the same object
 *     show      Set of 'plants', 'pipes', 'centres', 'flows'
 *   Where the map stands: Europe [x, y, zoom] in map units, or 'all' for the whole continent between the top and the buttons (foot(): how much they cover); the globe [longitude, latitude, zoom]. Flows are drawn on Europe only.
 *   map.look([x, y, zoom]), map.home(), map.zoom(factor), map.focus(code), map.report()
 *
 * Two canvases: the still map is drawn again only when it moves or changes; dots and outage rings are drawn each frame, and only while
 * something moves, the map is on the screen and the visitor accepts motion. The page's own scroll is never trapped. */
(function (g) {
  'use strict';
  const SEA = '#07121e', FUEL = ['#4fe3c1', '#ffd84d', '#4aa8ff', '#ff6fc4', '#ff9a4d', '#c98a6a', '#e0604a', '#9ad35a', '#b9c6d6'], GREY = '#22303f', PLAIN = '#14304a', OUTSIDE = '#122234';
  const ORDER = ['NO', 'SE', 'FI', 'FR', 'ES', 'DE', 'PL', 'IT', 'RO', 'IE', 'GB', 'GR', 'PT', 'AT', 'BG', 'CZ', 'HU', 'LT', 'DK', 'CH', 'NL', 'BE', 'SK', 'HR', 'RS', 'EE', 'LV', 'SI', 'BA', 'AL', 'MK', 'ME', 'UA', 'TR', 'MD', 'LU', 'XK', 'CY', 'MT'], ISLE = { CY: [900, 971, 878, 922], MT: [510, 994, 506, 514] }, NARROW = 1080, EUROPE = [28, 92, 750, 990], MOST = 14, LEAST = .7;
  // the same sum as project() in scripts/build_living_map.py (tests/test_living_map.cjs compares them)
  function project(lon, lat) {
    const R = Math.PI / 180, l = (lon - 13) * R, p = lat * R, o = 53 * R, k = Math.sqrt(2 / (1 + Math.sin(o) * Math.sin(p) + Math.cos(o) * Math.cos(p) * Math.cos(l))) * 1450;
    return [480 + k * Math.cos(p) * Math.sin(l), 560 - k * (Math.cos(o) * Math.sin(p) - Math.sin(o) * Math.cos(p) * Math.cos(l))];
  }
  // how many dots a line has: more power, more dots; long lines need more for the same look
  const dots = (mw, length) => Math.max(1, Math.round(length * (.012 + mw / 52000)));
  function curve(P, Q) { const dx = Q[0] - P[0], dy = Q[1] - P[1]; return { P, Q, C: [P[0] + dx / 2 - dy * .17, P[1] + dy / 2 + dx * .17], length: Math.hypot(dx, dy) }; }
  const along = (f, t) => [0, 1].map(i => (1 - t) ** 2 * f.P[i] + 2 * t * (1 - t) * f.C[i] + t * t * f.Q[i]);
  // a place for a text that crosses no other text and stays inside the map; false when there is none
  function room(taken, x, y, w, h, W, H) {
    if (x - w / 2 < 2 || x + w / 2 > W - 2 || y - h / 2 < 2 || y + h / 2 > H - 2) return false;
    if (taken.some(q => Math.abs(q[0] - x) < (q[2] + w) / 2 + 3 && Math.abs(q[1] - y) < (q[3] + h) / 2 + 2)) return false;
    taken.push([x, y, w, h]); return true;
  }
  function glow(colour, wide = 64) {
    const c = document.createElement('canvas'), m = wide / 2; c.width = c.height = wide; const x = c.getContext('2d'), r = x.createRadialGradient(m, m, 0, m, m, m);
    r.addColorStop(0, '#fff'); r.addColorStop(.12, colour); r.addColorStop(.3, colour + '88'); r.addColorStop(1, colour + '00'); x.fillStyle = r; x.fillRect(0, 0, wide, wide); return c;
  }

  function create(canvas, on) {
    const x = canvas.getContext('2d'), back = document.createElement('canvas'), b = back.getContext('2d'), light = FUEL.map(c => glow(c)), spark = FUEL.map(c => glow(c, 20)), centre = glow('#d59bff'), dot = glow('#bff6ff');
    const S = { base: null, world: null, layers: null, area: 'europe', selected: '', colours: null, labels: {}, parts: null, numbers: '', known: new Set(), flows: [], marks: [], show: new Set(), only: null };
    let W = 0, H = 0, ratio = 1, cam = [430, 500, .9], goal = null, k = 1, ox = 0, oy = 0, dirty = true, running = false, seen = true, frames = 0, stills = 0, bySize = [], lines = [], rings = [], marks = [], ways = [], areas = [], put = 0, scrolled = 0, deep = false; const tint = {}, DEEP = 2.4;
    let land = [], globe = [], around = null, pipes = null;
    const narrow = () => g.innerWidth <= NARROW, calm = () => on.still(), europe = () => S.area === 'europe', shapes = () => europe() ? land : globe, file = () => europe() ? S.layers : S.world;

    function set(next) {
      const was = S.area; Object.assign(S, next);
      if (next.base && next.base !== set.base) { set.base = next.base; land = next.base.land.map(l => [l[0], new Path2D(l[2])]); around = new Path2D(next.base.around); }
      if (next.layers && next.layers !== set.layers) { set.layers = next.layers; pipes = new Path2D(); next.layers.pipes.forEach(r => { pipes.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) pipes.lineTo(r[i], r[i + 1]); }); }
      const at = S.base ? S.base.at : {}; lines = S.flows.filter(f => at[f.from] && at[f.to]).map(f => { const c = curve(at[f.from], at[f.to]); return Object.assign(c, f, { n: dots(f.mw, c.length) }); }); bySize = lines.slice().sort((p, q) => q.mw - p.mw);
      marks = S.marks.filter(o => o.at).map(o => ({ ...o, p: project(...o.at) })); ways = S.marks.filter(o => o.kind === 'line'); areas = S.marks.filter(o => o.kind === 'area'); rings = marks.filter(o => o.kind === 'ring'); if (!europe() && !S.world) globe = [];
      if (was !== S.area) { home(); if (goal) { cam = goal; goal = null; } }
      paint();
    }
    /* ---------- where the map stands ---------- */
    const text = () => Math.max(W * .03, 18) + (W > 1600 ? Math.min(640, Math.max(440, W * .27)) : Math.min(440, W * .31));   // where the text ends: .nl-m-say in map-frame.css
    // Europe: k is pixels for a map unit. The globe: k is its radius in pixels, ox and oy its middle
    function place() {
      const n = narrow(); if (europe()) { if (n) { k = Math.max(.05, Math.min(W / 740, H / 800) * cam[2]); ox = W / 2 - cam[0] * k; oy = H * .5 - cam[1] * k; return; }
        // zoom 1: all of EUROPE between the top and the buttons. The height decides the size; the middle is half-way between the text and the card
        const foot = (on.foot ? on.foot() : 0) || 20, one = Math.min((H - foot - 14) / (EUROPE[3] - EUROPE[1]), (W - text() - 40) / (EUROPE[2] - EUROPE[0])), half = (EUROPE[2] - EUROPE[0]) / 2 * one;
        k = Math.max(.05, one * cam[2]); ox = Math.max(W * .55, text() + 16 + half) - cam[0] * k; oy = (H - foot + 14) / 2 - cam[1] * k; return; }
      // the globe stands to the right of the text (its width: .nl-m-say in map-frame.css)
      const one = n ? Math.min(W * .53, H * .47) : Math.min((W - text() - 40) * .52, H * .475); k = Math.max(20, one * cam[2]); ox = n ? W / 2 : Math.max(W * .5 + 60, text() + 30 + one); oy = H * (n ? .5 : .485); sin = Math.sin(cam[1] * RAD); cos = Math.cos(cam[1] * RAD); sinL = Math.sin(cam[0] * RAD); cosL = Math.cos(cam[0] * RAD);
    }
    const RAD = Math.PI / 180; let sin = 0, cos = 1, sinL = 0, cosL = 1;
    // Thousands of places are turned in every picture of the globe. Each is worked out once as a point on a ball of size 1 (three numbers); turning it is then a few multiplications
    const BALL = new WeakMap(); function onBall(a, pairs, x0 = 0) { let v = BALL.get(a); if (v) return v; const n = pairs ? a.length / 2 : a.length; v = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { const lon = (pairs ? a[2 * i] : a[i][x0]) * RAD, lat = (pairs ? a[2 * i + 1] : a[i][x0 + 1]) * RAD, c = Math.cos(lat); v[3 * i] = c * Math.cos(lon); v[3 * i + 1] = c * Math.sin(lon); v[3 * i + 2] = Math.sin(lat); } BALL.set(a, v); return v; }
    // draws the points of v that are in front as one line; a shape (closed) is laid along the edge where it goes behind. False: nothing of it is in front
    function trace(p, v, closed) {
      const n = v.length, a = cos * cosL, b1 = cos * sinL; let any = false; for (let i = 0; i < n; i += 3) if (a * v[i] + b1 * v[i + 1] + sin * v[i + 2] > 0) { any = true; break; } if (!any) return false; let pen = false;
      for (let i = 0; i < n; i += 3) { const f = v[i] * cosL + v[i + 1] * sinL, e = v[i + 1] * cosL - v[i] * sinL, h = cos * v[i + 2] - sin * f, d = sin * v[i + 2] + cos * f; let q = k; if (d <= 0) { if (!closed) { pen = false; continue; } q = k / (Math.hypot(e, h) || 1); } if (pen) p.lineTo(ox + e * q, oy - h * q); else { p.moveTo(ox + e * q, oy - h * q); pen = true; } }
      if (closed) p.closePath(); return true;
    }
    // while the globe is turned by hand or on its way, the smallest lights wait: it follows the finger, and all of them are back when it stands
    const busy = () => !!goal || (down.size > 0 && moved > 5), FEW = 3500;
    // a place on the globe: [x, y, how far it is turned towards us]; below 0 it is behind
    function ball(p) { const a = (p[0] - cam[0]) * RAD, q = p[1] * RAD, c = Math.cos(q), s = Math.sin(q), t = Math.cos(a); return [ox + k * c * Math.sin(a), oy - k * (cos * s - sin * c * t), sin * s + cos * c * t]; }
    function under(sx, sy) { const u = (sx - ox) / k, v = (oy - sy) / k, r = Math.hypot(u, v); if (r > .98) return null; const c = Math.asin(r), e = Math.cos(c); return [cam[0] + Math.atan2(u * r, r * cos * e - v * r * sin) / RAD, Math.asin(Math.max(-1, Math.min(1, e * sin + v * cos))) / RAD]; }
    const turned = (lon, lat, z) => [lon, Math.max(-80, Math.min(80, lat)), z], where = (p, flat) => { if (!europe()) return ball(p); const q = screen(flat || project(...p)); return [q[0], q[1], 1]; };
    const size = () => Math.max(.45, Math.min(1.15, k / cam[2] / (europe() ? .93 : 380))), screen = p => [p[0] * k + ox, p[1] * k + oy];
    const near1 = z => narrow() ? europe() ? Math.max(1, z * .85) : z : z;   // phones start closer in
    function look(to) { if (!europe()) { const d = ((to[0] - cam[0]) % 360 + 540) % 360 - 180; cam[0] = to[0] - d; }   // the short way around
      goal = [to[0], to[1], near1(to[2])]; if (calm()) { cam = goal; goal = null; } paint(); }
    const start = { europe: 'all', world: [12, 30, 1] }, begin = () => (start[S.area] !== 'all' ? start[S.area] : narrow() ? [430, 500, 1] : [(EUROPE[0] + EUROPE[2]) / 2, (EUROPE[1] + EUROPE[3]) / 2, 1]); const first = () => near1(begin()[2]); function home(to) { if (to) start[S.area] = to; look(begin()); }
    function focus(code) { const F = europe() ? S.base : S.world, p = F && F.at[code]; if (p) look([p[0], p[1], europe() ? 1.9 : Math.max(2, Math.min(cam[2], 4))]); }
    function zoom(f, sx = W / 2, sy = H / 2) {
      const c = goal || cam, z = Math.max(LEAST, Math.min(MOST, c[2] * f)); goal = null; if (!europe()) { const p = under(sx, sy); cam = turned(cam[0], cam[1], z); place(); const q = p && under(sx, sy); if (q) { const d = ((p[0] - q[0]) % 360 + 540) % 360 - 180; cam = turned(cam[0] + Math.max(-20, Math.min(20, d)), cam[1] + p[1] - q[1], z); } paint(); return; }
      const px = (sx - ox) / k, py = (sy - oy) / k, r = cam[2] / z; cam = [px + (cam[0] - px) * r, py + (cam[1] - py) * r, z]; paint(); }
    function measure() {
      const r = canvas.getBoundingClientRect(), d = Math.min(2, g.devicePixelRatio || 1); if (!r.width || (W === r.width && H === r.height && d === ratio)) return;
      W = r.width; H = r.height; ratio = d; [canvas, back].forEach(c => { c.width = Math.round(W * d); c.height = Math.round(H * d); }); paint();
    }
    /* ---------- the still part ---------- */
    let fine = 1; function still() {   // fine: how sharp the last picture is; a globe that turns is drawn less sharp, and sharp again when it stands
      const full = ratio; fine = !europe() && busy() ? Math.min(1, ratio) : ratio; ratio = fine; try { picture(); } finally { ratio = full; } }
    function picture() {
      place(); stills++; dirty = false; { const d = cam[2] >= DEEP; if (d !== deep) { deep = d; if (on.deep) setTimeout(() => on.deep(d)); } } b.setTransform(1, 0, 0, 1, 0, 0); b.globalAlpha = 1; b.globalCompositeOperation = 'source-over'; b.fillStyle = SEA; b.fillRect(0, 0, back.width, back.height); written = []; if (!europe()) { earth(); return; }
      b.setTransform(k * ratio, 0, 0, k * ratio, ox * ratio, oy * ratio); if (europe() && around) { b.fillStyle = '#0d1c2b'; b.fill(around); }
      for (const [c, p] of shapes()) { b.fillStyle = S.colours ? S.colours[c] || GREY : S.known.has(c) ? PLAIN : OUTSIDE; b.fill(p); b.strokeStyle = SEA; b.lineWidth = (europe() ? 1.1 : .4) / Math.sqrt(k); b.stroke(p); }
      const mine = shapes().find(l => l[0] === S.selected); if (mine) { b.strokeStyle = '#fff'; b.lineWidth = 2 / k; b.stroke(mine[1]); }
      const L = S.layers; if (!europe()) return; if (!L) { placed(); return; }
      if (S.show.has('pipes')) { const z = size(); b.lineJoin = 'round'; b.strokeStyle = '#ff9a3d33'; b.lineWidth = 4.5 * z / k; b.stroke(pipes); b.globalAlpha = .85; b.strokeStyle = '#ffc27a'; b.lineWidth = Math.max(.7, 1.1 * z) / k; b.stroke(pipes); }
      b.setTransform(ratio, 0, 0, ratio, 0, 0); b.globalCompositeOperation = 'lighter'; const z = Math.sqrt(cam[2]) * size();
      if (S.show.has('plants')) for (const p of L.plants) {
        if (S.only && !S.only.includes(p[3])) continue; const [u, v] = screen(p); if (u < -30 || v < -30 || u > W + 30 || v > H + 30) continue;
        const r = (2.1 + Math.sqrt(p[2]) * .27) * z; b.globalAlpha = S.selected && p[5] !== S.selected ? .16 : S.colours ? .6 : .78; b.drawImage(light[p[3]], u - r, v - r, r * 2, r * 2); }
      if (S.show.has('centres')) for (const p of L.centres) { const r = 6 * z, [u, v] = screen(p); b.globalAlpha = S.selected && p[2] !== S.selected ? .2 : .75; b.drawImage(centre, u - r, v - r, r * 2, r * 2); }
      b.globalAlpha = 1; b.globalCompositeOperation = 'source-over'; placed();
    }
    function earth() {
      b.setTransform(ratio, 0, 0, ratio, 0, 0); let c = b.createRadialGradient(ox, oy, k * .96, ox, oy, k * 1.13); c.addColorStop(0, '#3aa0d855'); c.addColorStop(1, '#3aa0d800'); const round = r => { b.beginPath(); b.arc(ox, oy, r, 0, 7); }; b.fillStyle = c; round(k * 1.13); b.fill();
      c = b.createRadialGradient(ox - k * .35, oy - k * .4, k * .1, ox, oy, k); c.addColorStop(0, '#123150'); c.addColorStop(1, '#0a1a2b'); b.fillStyle = c; round(k); b.fill(); globe = []; const L = S.world; if (!L) return;
      b.save(); round(k); b.clip();
      for (const code in L.land) {
        const p = new Path2D(); let any = false;
        for (const r of L.land[code]) if (trace(p, onBall(r, true), true)) any = true;
        if (!any) continue; globe.push([code, p]); b.fillStyle = S.colours ? S.colours[code] || GREY : S.known.has(code) ? '#1a3a57' : OUTSIDE; b.fill(p); b.strokeStyle = SEA; b.lineWidth = .8; b.stroke(p);
      }
      const mine = globe.find(l => l[0] === S.selected); if (mine) { b.strokeStyle = '#fff'; b.lineWidth = 2; b.stroke(mine[1]); }
      if (S.show.has('pipes')) { b.beginPath(); for (const r of L.pipes) trace(b, onBall(r, true)); b.strokeStyle = '#ffb765'; b.lineWidth = .9; b.globalAlpha = .7; b.stroke(); b.globalAlpha = 1; }
      b.globalCompositeOperation = 'lighter'; const z = Math.sqrt(cam[2]) * size(), dots1 = (rows, r, img, code, only) => { const v = onBall(rows), from = busy() && !only ? Math.max(0, rows.length - FEW) : 0;   // the largest are last in the file
        for (let j = from, i = from * 3; j < rows.length; j++, i += 3) { const p = rows[j]; if (only && !only.includes(p[3])) continue; const f = v[i] * cosL + v[i + 1] * sinL, d = sin * v[i + 2] + cos * f; if (d <= .03) continue; const u = ox + k * (v[i + 1] * cosL - v[i] * sinL), w = oy - k * (cos * v[i + 2] - sin * f); if (u < -20 || w < -20 || u > W + 20 || w > H + 20) continue;
          const e = r(p); b.globalAlpha = (S.selected && p[code] !== S.selected ? .2 : .8) * Math.min(1, .05 + d * 1.15); b.drawImage(img(p, e), u - e, w - e, e * 2, e * 2); } };
      if (S.show.has('plants')) dots1(L.plants, p => (1.35 + Math.sqrt(p[2]) * .11) * z, (p, e) => (e * ratio < 12 ? spark : light)[p[3]], 5, S.only);
      if (S.show.has('centres')) dots1(L.centres, () => 5 * z, () => centre, 2);
      b.restore(); b.globalAlpha = 1; b.globalCompositeOperation = 'source-over'; placed();
    }
    // lines and areas a page has put on the map: one path for each colour and width
    const FLAT = new WeakMap(), flat = o => { let a = FLAT.get(o); if (!a) FLAT.set(o, a = o.path.map(p => project(...p))); return a; };
    const points = o => europe() ? flat(o).map(p => [...screen(p), 1]) : o.path.map(ball);
    const box = a => { let l = 1e9, t = 1e9, r = -1e9, d = -1e9; a.forEach(([u, v]) => { if (u < l) l = u; if (u > r) r = u; if (v < t) t = v; if (v > d) d = v; }); return r > -20 && d > -20 && l < W + 20 && t < H + 20; };
    function laid() {
      if (!areas.length && !ways.length) return; b.setTransform(ratio, 0, 0, ratio, 0, 0); const sums = new Map(), path = q => sums.get(q) || sums.set(q, new Path2D()).get(q);
      for (const o of areas) { const a = points(o); if (a.some(q => q[2] < .04) || !box(a)) continue; const p = path(o.colour); a.forEach((q, i) => i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1])); p.closePath(); }
      b.globalAlpha = .8; sums.forEach((p, c) => { b.fillStyle = c; b.fill(p); }); sums.clear(); b.globalAlpha = 1; b.lineJoin = b.lineCap = 'round'; if (!europe() && busy()) { b.lineJoin = 'bevel'; b.lineCap = 'butt'; }
      const world = !europe(); for (const o of ways) { if (world) { trace(path(o.colour + ' ' + (o.width || 1.5)), onBall(o.path)); continue; } const a = points(o); if (!box(a)) continue; const p = path(o.colour + ' ' + (o.width || 1.5)); let pen = false; a.forEach(q => { if (q[2] < .02) { pen = false; return; } if (pen) p.lineTo(q[0], q[1]); else p.moveTo(q[0], q[1]); pen = true; }); }
      sums.forEach((p, c) => { const i = c.lastIndexOf(' '); b.strokeStyle = c.slice(0, i); b.lineWidth = c.slice(i + 1) * Math.max(.7, size()); b.stroke(p); });
    }
    let written = [];   // the short texts beside marks (o.text): beside the mark, over no other mark or text
    function placed() {   // dots and arrows a page has put on the map
      laid(); b.setTransform(ratio, 0, 0, ratio, 0, 0); const z = Math.sqrt(cam[2]) * size(), say = [];
      for (const o of marks) {
        const [u, v, up0] = where(o.at, o.p); if (up0 < .04 || o.kind === 'ring' || u < -40 || v < -40 || u > W + 40 || v > H + 40) continue; if (o.text) say.push([o, u, v]);
        if (o.kind === 'arrow') { const q = (o.size || 9) * Math.max(.75, size()), up = where([o.at[0], o.at[1] + .5]); b.save(); b.translate(u, v); b.rotate(Math.atan2(up[0] - u, v - up[1]) + (o.deg || 0) * Math.PI / 180);   // north is not straight up everywhere on this map
          b.beginPath(); b.moveTo(0, q); b.lineTo(0, -q); b.moveTo(-q * .55, -q * .35); b.lineTo(0, -q); b.lineTo(q * .55, -q * .35); b.lineCap = b.lineJoin = 'round'; b.strokeStyle = '#04101ccc'; b.lineWidth = 5; b.stroke(); b.strokeStyle = o.colour; b.lineWidth = 2.2; b.stroke(); b.restore(); continue; }
        if (o.kind === 'spot') { b.beginPath(); b.arc(u, v, (o.size || 4) * Math.max(.8, size()), 0, 7); b.fillStyle = o.colour; b.strokeStyle = '#04101ccc'; b.lineWidth = 1.2; b.fill(); b.stroke(); continue; }   // plain, for places with a colour under it
        const r = (o.size || 6) * z * 1.6; b.globalCompositeOperation = 'lighter'; b.drawImage(tint[o.colour] || (tint[o.colour] = glow(o.colour)), u - r, v - r, r * 2, r * 2); b.globalCompositeOperation = 'source-over'; }
      written = say.map(([o, u, v]) => { const q = (o.size || 9) * Math.max(.75, size()); return [u, v, q, q * 1.3]; }); if (!say.length) return;
      b.font = `700 ${narrow() ? 14 : 15}px ${getComputedStyle(canvas).fontFamily}`; b.textAlign = 'center'; b.textBaseline = 'middle'; b.lineJoin = 'round'; b.lineWidth = 4; b.strokeStyle = '#07121ef2';
      for (const [o, u, v] of say) { const w = b.measureText(o.text).width, q = (o.size || 9) * Math.max(.75, size()) + w / 2 + 5; for (const [e, f] of [[q, 0], [-q, 0], [0, 24], [0, -24], [q, 14], [-q, 14]]) if (room(written, u + e, v + f, w, 14, W, H)) { b.strokeText(o.text, u + e, v + f); b.fillStyle = o.colour; b.fillText(o.text, u + e, v + f); break; } }
    }
    /* ---------- what moves, and the texts on top ---------- */
    const bright = f => !S.selected || f.from === S.selected || f.to === S.selected;
    function line(f, t, moves) {
      const mine = bright(f), z = size(); x.globalCompositeOperation = 'source-over'; x.globalAlpha = mine ? 1 : .15; x.lineCap = 'round';
      x.beginPath(); x.moveTo(...screen(f.P)); x.quadraticCurveTo(...screen(f.C), ...screen(f.Q)); x.strokeStyle = '#04101ccc'; x.lineWidth = (5 + f.mw / 420) * z; x.stroke(); x.strokeStyle = '#7fe9ff66'; x.lineWidth = (1.4 + f.mw / 900) * z; x.stroke();
      x.globalCompositeOperation = 'lighter'; const r = (2.6 + f.mw / 1500) * Math.min(1.7, Math.sqrt(cam[2])) * Math.max(.7, z) * 1.6;
      for (let i = 0; i < f.n; i++) { const u = (i / f.n + (moves ? t * .000045 * (110 / f.length + .35) : .5 / f.n)) % 1, q = screen(along(f, u)); x.globalAlpha = (mine ? 1 : .12) * Math.min(1, u * 9, (1 - u) * 9); x.drawImage(dot, q[0] - r, q[1] - r, r * 2, r * 2); }
      if (!mine) return; const a = along(f, .72), c = along(f, .76), q = (5 + f.mw / 700) * Math.max(.75, z); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.save(); x.translate(...screen(c)); x.rotate(Math.atan2(c[1] - a[1], c[0] - a[0]));
      x.beginPath(); x.moveTo(q, 0); x.lineTo(-q * .7, -q * .8); x.lineTo(-q * .7, q * .8); x.closePath(); x.fillStyle = '#f2fdff'; x.strokeStyle = '#04101c'; x.lineWidth = 1.4; x.fill(); x.stroke(); x.restore();
    }
    function several(P, taken) {   // the texts of a country's areas: all that are in the picture, or none
      const mine = taken.slice(), at = P.at.map(q => [screen(project(q[0], q[1])), q[2]]).filter(([p]) => p[0] > 24 && p[1] > 12 && p[0] < W - 24 && p[1] < H - 12); if (at.length < 2 || !at.every(([p, s]) => room(mine, p[0], p[1], x.measureText(s).width, 18, W, H))) return false;
      taken.push(...mine.slice(taken.length)); at.forEach(([p, s]) => { x.strokeText(s, ...p); x.fillText(s, ...p); put++; }); return true;
    }
    function beside(i, w) {   // a small island: its text stands in the sea, under it, to the left or to the right
      const [u, v] = screen([i[0], i[1]]), l = screen([i[2], i[1]])[0], r = screen([i[3], i[1]])[0], up = 14 * k; return [[u, v + 11], [l - w / 2 - 5, v - up], [r + w / 2 + 5, v - up]];
    }
    function texts(flows) {   // a whole continent on a phone: fewer texts, with air around them
      const taken = written.slice(), font = getComputedStyle(canvas).fontFamily, n = narrow(), few = n && cam[2] <= 1.3; put = 0; x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
      if (europe() && S.colours && S.base) { x.font = `600 ${n ? 14 : 15}px ${font}`; x.lineWidth = 4; x.strokeStyle = '#07121ee6'; x.fillStyle = '#fff';
        for (const c of ORDER) { const P = S.parts && S.parts[c], at = S.base.at[c], s = P ? P.all : S.labels[c]; if (P && !(flows && S.selected && c !== S.selected) && several(P, taken)) continue; if (s == null || !at || (flows && S.selected && c !== S.selected)) continue; const w = x.measureText(s).width, p = (ISLE[c] ? beside(ISLE[c], w) : [screen(at)]).find(q => { if (flows && !ISLE[c]) q[1] += 16; return room(taken, q[0], q[1], w + (few ? 14 : 0), few ? 34 : 18, W, H); }); if (!p) continue; x.strokeText(s, ...p); x.fillText(s, ...p); put++; } }
      if (!flows || (few && put && !S.selected)) return; const every = S.numbers === 'all' || cam[2] >= 2.6; x.font = `600 14px ${font}`;
      for (const f of bySize) { if (!(S.selected ? bright(f) : every || f.mw >= (cam[2] > 1.15 && !n ? 900 : 1900))) continue; const w = x.measureText(f.text).width + 14;
        for (const u of [.5, .38, .62, .28, .72, .2, .8]) { const p = screen(along(f, u)); if (!room(taken, p[0], p[1], w, 24, W, H)) continue; x.fillStyle = '#04101cf2'; x.beginPath(); x.roundRect(p[0] - w / 2, p[1] - 12, w, 24, 8); x.fill(); x.fillStyle = '#e8fbff'; x.fillText(f.text, p[0], p[1] + 1); put++; break; } }
    }
    function frame(t) {
      if (!seen || !W) { running = false; return; } const no = calm(); frames++;
      if (goal) { let far = 0; for (let i = 0; i < 3; i++) { const d = goal[i] - cam[i]; cam[i] += d * .085; far = Math.max(far, Math.abs(d) * (i === 2 ? 200 : europe() ? 1 : 6)); } if (far < .4) { cam = goal; goal = null; } dirty = true; }
      if (dirty) still(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; if (fine === ratio) x.drawImage(back, 0, 0); else x.drawImage(back, 0, 0, W * fine, H * fine, 0, 0, canvas.width, canvas.height); x.setTransform(ratio, 0, 0, ratio, 0, 0);
      const flows = europe() && S.show.has('flows') && lines.length > 0, out = rings.length > 0;
      if (flows) lines.forEach(f => line(f, t, !no));
      if (out) for (const o of rings) { const [px, py, deep] = where(o.at, o.p), p = [px, py]; if (deep < .04 || px < -40 || py < -40 || px > W + 40 || py > H + 40) continue; const u = no ? .4 : pulse(t, o.p[0]); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1 - u; x.strokeStyle = o.colour; x.lineWidth = 1.6; x.beginPath(); x.arc(...p, 3 + u * 13 * size(), 0, 7); x.stroke(); x.globalAlpha = 1; x.fillStyle = o.colour; x.beginPath(); x.arc(...p, 3.4 * Math.max(.8, size()), 0, 7); x.fill(); }
      texts(flows); if (goal || dirty || (!no && (flows || out))) requestAnimationFrame(frame); else running = false;
    }
    function paint() { dirty = true; if (!running) { running = true; requestAnimationFrame(frame); } }

    /* ---------- pointer: one finger up or down scrolls the page, two fingers zoom. The wheel zooms; when the whole map is shown it scrolls the page ---------- */
    const down = new Map(); let moved = 0, pinch = 0; const spot = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const country = (sx, sy) => { x.setTransform(1, 0, 0, 1, 0, 0); const l = shapes().find(q => S.known.has(q[0]) && (europe() ? x.isPointInPath(q[1], (sx - ox) / k, (sy - oy) / k) : x.isPointInPath(q[1], sx, sy))); return l ? l[0] : ''; };
    const esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
    function near(sx, sy) {   // the plant or outage under the pointer
      let best = null, d = 121; const L = file(), go = (p, html, flat) => { const q = where(p, flat); if (q[2] < .04) return; const e = (q[0] - sx) ** 2 + (q[1] - sy) ** 2; if (e < d) { d = e; best = html; } };
      if (L && S.show.has('plants') && cam[2] > 1.35) L.plants.forEach(p => { if (!S.only || S.only.includes(p[3])) go(p, () => `<b>${esc(p[4] || 'Power plant')}</b>${L.fuels[p[3]]}, ${p[2].toLocaleString('en-GB')} MW in the ${L.sources.plants.year} list`, p); });
      marks.forEach(o => { if (o.html) go(o.at, () => o.html, o.p); }); if (best) return best();
      d = 65; for (const o of ways) { if (!o.html) continue; const a = points(o); for (let i = 1; i < a.length; i++) { const [p, q] = [a[i - 1], a[i]]; if (p[2] < .04 || q[2] < .04) continue; const dx = q[0] - p[0], dy = q[1] - p[1], u = Math.max(0, Math.min(1, ((sx - p[0]) * dx + (sy - p[1]) * dy) / (dx * dx + dy * dy || 1))), e = (p[0] + u * dx - sx) ** 2 + (p[1] + u * dy - sy) ** 2; if (e < d) { d = e; best = o.html; } } }
      if (best) return best;
      for (const o of areas) { if (!o.html) continue; const a = points(o); if (a.some(q => q[2] < .04)) continue; let inside = false; for (let i = 0, j = a.length - 1; i < a.length; j = i++) if ((a[i][1] > sy) !== (a[j][1] > sy) && sx < (a[j][0] - a[i][0]) * (sy - a[i][1]) / (a[j][1] - a[i][1]) + a[i][0]) inside = !inside; if (inside) return o.html; }
      return null;
    }
    g.addEventListener('scroll', () => { scrolled = performance.now(); }, { passive: true });
    canvas.addEventListener('wheel', e => {
      const z = (goal || cam)[2], low = Math.min(1, first()) * 1.001, d = Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 30 : 1)));
      // the page keeps the wheel when the map cannot go further that way, and while it is already scrolling: a map that passes under the pointer does not stop it
      if (!e.ctrlKey && (!d || (d > 0 ? z <= low : z >= MOST) || performance.now() - scrolled < 250)) return;
      e.preventDefault(); let f = Math.exp(-d * (e.ctrlKey ? .006 : .0022)); if (!e.ctrlKey && z * f < low) f = low / 1.001 / z; zoom(f, ...spot(e)); }, { passive: false });
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); down.set(e.pointerId, spot(e)); moved = 0; pinch = 0; });
    canvas.addEventListener('pointermove', e => {
      const p = down.get(e.pointerId), q = spot(e); if (!p) { const t = near(...q), k = t ? '' : country(...q); canvas.classList.toggle('hit', !!(t || k)); on.tip(t || (k && e.pointerType === 'mouse' && on.about(k)), e.clientX, e.clientY); return; }
      if (down.size === 2) { const o = [...down].find(d => d[0] !== e.pointerId)[1], far = Math.hypot(q[0] - o[0], q[1] - o[1]); if (pinch) zoom(far / pinch, (q[0] + o[0]) / 2, (q[1] + o[1]) / 2); pinch = far; moved = 9; }
      else { moved += Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]); if (moved > 5) { goal = null; cam = europe() ? [cam[0] - (q[0] - p[0]) / k, cam[1] - (q[1] - p[1]) / k, cam[2]] : turned(cam[0] - (q[0] - p[0]) / k / RAD, cam[1] + (q[1] - p[1]) / k / RAD, cam[2]); paint(); } }
      down.set(e.pointerId, q); on.tip(null); });
    const up = e => { const had = down.delete(e.pointerId); pinch = 0; if (had && moved > 5 && !europe()) paint(); if (!had || e.type !== 'pointerup' || moved > 5) return; const q = spot(e), t = S.marks.length && near(...q); if (t) on.tip(t, e.clientX, e.clientY); else on.pick(country(...q)); };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('pointerleave', () => on.tip(null));
    new ResizeObserver(measure).observe(canvas); new IntersectionObserver(e => { seen = e[e.length - 1].isIntersecting; if (seen) paint(); }).observe(canvas);
    if (document.fonts) document.fonts.ready.then(paint); measure();
    // for tests: what is on the map now, and how often it was drawn
    const report = () => ({ area: S.area, zoom: cam[2], moving: !!goal, frames, stills, running, lines: europe() && S.show.has('flows') ? lines.length : 0, bright: lines.filter(bright).length, rings: rings.length, marks: marks.length, beside: written.length - marks.filter(o => o.text).length, ways: ways.length, areas: areas.length, texts: put, shapes: europe() ? land.length : S.world ? Object.keys(S.world.land).length : 0, at0: cam.slice(), globe: europe() ? null : [ox, oy, k], colours: S.colours ? new Set(Object.values(S.colours)).size : 0,
      at: c => { const F = europe() ? S.base : S.world, p = F && F.at[c]; return p ? europe() ? screen(p) : ball(p) : null; } });
    const place1 = p => screen(typeof p === 'string' ? S.base.at[p] : project(...p));   // where a country's label or a [longitude, latitude] stands on the canvas
    return { set, look, home, focus, zoom, paint, report, spot: place1 };
  }
  // how far a ring has grown, 0 to 1. The place can lie left of the map and be negative, and a circle cannot have a negative radius
  const pulse = (t, x) => (((t * .0006 + x * .013) % 1) + 1) % 1;
  const api = { pulse, create, project, dots, curve, along, room, FUEL };
  if (typeof module === 'object' && module.exports) module.exports = api; else g.NordlLivingMap = api;
})(typeof window === 'object' ? window : globalThis);
