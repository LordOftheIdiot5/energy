/* The living map: draws and moves, and knows nothing about where figures come from or what they mean.
 * map-frame.js gives it everything through set(), so this file can be exchanged for another map with the same few functions.
 *
 *   const map = NordlLivingMap.create(canvas, { pick(code), about(code), tip(html, x, y), still() });
 *   map.set({ base, world, layers, area, selected, colours, labels, flows, marks, show, only })
 *     base      data/living-map-v1.json         layers   data/living-map-layers-v1.json, or null until it is here
 *     world     { code: path } of the world     area     'europe' or 'world'
 *     colours   { code: colour }; a country without one is grey ("no figure"). null: this map has no colours
 *     labels    { code: text }                  known    codes that can be chosen
 *     flows     [{ from, to, mw, text }]        only     [fuel numbers] of the plants that are drawn, or null for all
 *     marks     [{ at: [lon, lat], kind: 'dot' | 'ring' | 'arrow', size, deg, colour, html }]: a glowing dot (size: radius in pixels), a ring that
 *               spreads, or an arrow that points where deg says (0 north, 90 east). html is shown when it is pointed at
 *     show      Set of 'plants', 'pipes', 'centres', 'flows'
 *   map.look([x, y, zoom]), map.home(), map.zoom(factor), map.focus(code), map.report()
 *
 * Two canvases: the still map is drawn again only when it moves or changes; dots and outage rings are drawn each frame, and only while
 * something moves, the map is on the screen and the visitor accepts motion. The page's own scroll is never trapped. */
(function (g) {
  'use strict';
  const SEA = '#07121e', FUEL = ['#4fe3c1', '#ffd84d', '#4aa8ff', '#ff6fc4', '#ff9a4d', '#c98a6a', '#e0604a', '#9ad35a', '#b9c6d6'], GREY = '#22303f', PLAIN = '#14304a', OUTSIDE = '#122234';
  const ORDER = ['NO', 'SE', 'FI', 'FR', 'ES', 'DE', 'PL', 'IT', 'RO', 'IE', 'GB', 'GR', 'PT', 'AT', 'BG', 'CZ', 'HU', 'LT'], NARROW = 1080, MOST = 14, LEAST = .7;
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
  function glow(colour) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, '#fff'); r.addColorStop(.12, colour); r.addColorStop(.3, colour + '88'); r.addColorStop(1, colour + '00'); x.fillStyle = r; x.fillRect(0, 0, 64, 64); return c;
  }

  function create(canvas, on) {
    const x = canvas.getContext('2d'), back = document.createElement('canvas'), b = back.getContext('2d'), light = FUEL.map(glow), centre = glow('#d59bff'), dot = glow('#bff6ff');
    const S = { base: null, world: null, layers: null, area: 'europe', selected: '', colours: null, labels: {}, known: new Set(), flows: [], marks: [], show: new Set(), only: null };
    let W = 0, H = 0, ratio = 1, cam = [430, 500, .9], goal = null, k = 1, ox = 0, oy = 0, dirty = true, running = false, seen = true, frames = 0, stills = 0, lines = [], rings = [], marks = [], put = 0, scrolled = 0; const tint = {};
    let land = [], globe = [], around = null, pipes = null;
    const narrow = () => g.innerWidth <= NARROW, calm = () => on.still(), europe = () => S.area === 'europe', shapes = () => europe() ? land : globe;

    function set(next) {
      const was = S.area; Object.assign(S, next);
      if (next.base && next.base !== set.base) { set.base = next.base; land = next.base.land.map(l => [l[0], new Path2D(l[2])]); around = new Path2D(next.base.around); }
      if (next.world && next.world !== set.world) { set.world = next.world; globe = Object.entries(next.world).map(([c, d]) => [c, new Path2D(d)]); }
      if (next.layers && next.layers !== set.layers) { set.layers = next.layers; pipes = new Path2D(); next.layers.pipes.forEach(r => { pipes.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) pipes.lineTo(r[i], r[i + 1]); }); }
      const at = S.base ? S.base.at : {}; lines = S.flows.filter(f => at[f.from] && at[f.to]).map(f => { const c = curve(at[f.from], at[f.to]); return Object.assign(c, f, { n: dots(f.mw, c.length) }); });
      marks = S.marks.map(o => ({ ...o, p: project(...o.at) })); rings = marks.filter(o => o.kind === 'ring');
      if (was !== S.area) { home(); if (goal) { cam = goal; goal = null; } }
      paint();
    }
    /* ---------- where the map stands ---------- */
    function place() {
      const n = narrow(), e = europe(); k = (e ? n ? Math.min(W / 740, H / 800) : Math.min((W - 700) / 760, (H - 60) / 900) * 1.1 : n ? W / 960 : Math.min((W - 470) / 960, H / 520)) * cam[2]; k = Math.max(k, .05);
      ox = (n ? W / 2 : e ? W * .53 : W / 2 + 200) - cam[0] * k; oy = H * (n || !e ? .5 : .48) - cam[1] * k;
    }
    const size = () => Math.max(.45, Math.min(1.15, k / cam[2] / .93)), screen = p => [p[0] * k + ox, p[1] * k + oy];
    const near1 = z => narrow() ? europe() ? Math.max(1, z * .85) : 1.35 : z;   // phones start closer in
    function look(to) { goal = [to[0], to[1], near1(to[2])]; if (calm()) { cam = goal; goal = null; } paint(); }
    let start = [430, 500, 1]; const first = () => near1(europe() ? start[2] : 1); function home(to) { if (to) start = to; look(europe() ? start : [500, 215, 1]); }
    function focus(code) { const p = europe() && S.base && S.base.at[code]; if (p) look([p[0], p[1], 1.9]); }
    function zoom(f, sx = W / 2, sy = H / 2) {
      const c = goal || cam, z = Math.max(LEAST, Math.min(MOST, c[2] * f)), px = (sx - ox) / k, py = (sy - oy) / k, r = cam[2] / z; goal = null; cam = [px + (cam[0] - px) * r, py + (cam[1] - py) * r, z]; paint(); }
    function measure() {
      const r = canvas.getBoundingClientRect(), d = Math.min(2, g.devicePixelRatio || 1); if (!r.width || (W === r.width && H === r.height && d === ratio)) return;
      W = r.width; H = r.height; ratio = d; [canvas, back].forEach(c => { c.width = Math.round(W * d); c.height = Math.round(H * d); }); paint();
    }
    /* ---------- the still part ---------- */
    function still() {
      place(); stills++; dirty = false; b.setTransform(1, 0, 0, 1, 0, 0); b.globalAlpha = 1; b.globalCompositeOperation = 'source-over'; b.fillStyle = SEA; b.fillRect(0, 0, back.width, back.height);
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
    function placed() {   // dots and arrows a page has put on the map
      b.setTransform(ratio, 0, 0, ratio, 0, 0); const z = Math.sqrt(cam[2]) * size();
      for (const o of marks) {
        const [u, v] = screen(o.p); if (o.kind === 'ring' || u < -40 || v < -40 || u > W + 40 || v > H + 40) continue;
        if (o.kind === 'arrow') { const q = (o.size || 9) * Math.max(.75, size()), up = screen(project(o.at[0], o.at[1] + .5)); b.save(); b.translate(u, v); b.rotate(Math.atan2(up[0] - u, v - up[1]) + (o.deg || 0) * Math.PI / 180);   // north is not straight up everywhere on this map
          b.beginPath(); b.moveTo(0, q); b.lineTo(0, -q); b.moveTo(-q * .55, -q * .35); b.lineTo(0, -q); b.lineTo(q * .55, -q * .35); b.lineCap = b.lineJoin = 'round'; b.strokeStyle = '#04101ccc'; b.lineWidth = 5; b.stroke(); b.strokeStyle = o.colour; b.lineWidth = 2.2; b.stroke(); b.restore(); continue; }
        const r = (o.size || 6) * z * 1.6; b.globalCompositeOperation = 'lighter'; b.drawImage(tint[o.colour] || (tint[o.colour] = glow(o.colour)), u - r, v - r, r * 2, r * 2); b.globalCompositeOperation = 'source-over'; }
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
    function texts(flows) {
      const taken = [], font = getComputedStyle(canvas).fontFamily, n = narrow(); put = 0; x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
      if (europe() && S.colours && S.base) { x.font = `600 ${n ? 14 : 15}px ${font}`; x.lineWidth = 4; x.strokeStyle = '#07121ee6'; x.fillStyle = '#fff';
        for (const c of ORDER) { const s = S.labels[c], at = S.base.at[c]; if (s == null || !at) continue; const p = screen(at); if (flows) p[1] += 16; if (!room(taken, p[0], p[1], x.measureText(s).width, 18, W, H)) continue; x.strokeText(s, ...p); x.fillText(s, ...p); put++; } }
      if (!flows) return; x.font = `600 14px ${font}`;
      for (const f of lines) { if (!(S.selected ? bright(f) : f.mw >= (cam[2] > 1.15 && !n ? 900 : 1900))) continue; const w = x.measureText(f.text).width + 14;
        for (const u of [.5, .38, .62, .28]) { const p = screen(along(f, u)); if (!room(taken, p[0], p[1], w, 24, W, H)) continue; x.fillStyle = '#04101cf2'; x.beginPath(); x.roundRect(p[0] - w / 2, p[1] - 12, w, 24, 8); x.fill(); x.fillStyle = '#e8fbff'; x.fillText(f.text, p[0], p[1] + 1); put++; break; } }
    }
    function frame(t) {
      if (!seen || !W) { running = false; return; } const no = calm(); frames++;
      if (goal) { let far = 0; for (let i = 0; i < 3; i++) { const d = goal[i] - cam[i]; cam[i] += d * .085; far = Math.max(far, Math.abs(d) * (i === 2 ? 200 : 1)); } if (far < .4) { cam = goal; goal = null; } dirty = true; }
      if (dirty) still(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.drawImage(back, 0, 0); x.setTransform(ratio, 0, 0, ratio, 0, 0);
      const flows = europe() && S.show.has('flows') && lines.length > 0, out = europe() && rings.length > 0;
      if (flows) lines.forEach(f => line(f, t, !no));
      if (out) for (const o of rings) { const p = screen(o.p), u = no ? .4 : (t * .0006 + o.p[0] * .013) % 1; x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1 - u; x.strokeStyle = o.colour; x.lineWidth = 1.6; x.beginPath(); x.arc(...p, 3 + u * 13 * size(), 0, 7); x.stroke(); x.globalAlpha = 1; x.fillStyle = o.colour; x.beginPath(); x.arc(...p, 3.4 * Math.max(.8, size()), 0, 7); x.fill(); }
      texts(flows); if (goal || dirty || (!no && (flows || out))) requestAnimationFrame(frame); else running = false;
    }
    function paint() { dirty = true; if (!running) { running = true; requestAnimationFrame(frame); } }

    /* ---------- pointer: one finger up or down scrolls the page, two fingers zoom. The wheel zooms; when the whole map is shown it scrolls the page ---------- */
    const down = new Map(); let moved = 0, pinch = 0; const spot = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const country = (sx, sy) => { x.setTransform(1, 0, 0, 1, 0, 0); const l = shapes().find(q => S.known.has(q[0]) && x.isPointInPath(q[1], (sx - ox) / k, (sy - oy) / k)); return l ? l[0] : ''; };
    const esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
    function near(sx, sy) {   // the plant or outage under the pointer
      let best = null, d = 121; if (!europe()) return null; const go = (p, html) => { const q = screen(p), e = (q[0] - sx) ** 2 + (q[1] - sy) ** 2; if (e < d) { d = e; best = html; } };
      if (S.layers && S.show.has('plants') && cam[2] > 1.35) S.layers.plants.forEach(p => { if (!S.only || S.only.includes(p[3])) go(p, () => `<b>${esc(p[4])}</b>${S.layers.fuels[p[3]]}, ${p[2].toLocaleString('en-GB')} MW in the ${S.layers.sources.plants.year} list`); });
      marks.forEach(o => { if (o.html) go(o.p, () => o.html); }); return best && best();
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
      else { moved += Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]); if (moved > 5) { goal = null; cam = [cam[0] - (q[0] - p[0]) / k, cam[1] - (q[1] - p[1]) / k, cam[2]]; paint(); } }
      down.set(e.pointerId, q); on.tip(null); });
    const up = e => { const had = down.delete(e.pointerId); pinch = 0; if (!had || e.type !== 'pointerup' || moved > 5) return; const q = spot(e), t = marks.length && near(...q); if (t) on.tip(t, e.clientX, e.clientY); else on.pick(country(...q)); };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('pointerleave', () => on.tip(null));
    new ResizeObserver(measure).observe(canvas); new IntersectionObserver(e => { seen = e[e.length - 1].isIntersecting; if (seen) paint(); }).observe(canvas);
    if (document.fonts) document.fonts.ready.then(paint); measure();
    // for tests: what is on the map now, and how often it was drawn
    const report = () => ({ area: S.area, zoom: cam[2], moving: !!goal, frames, stills, running, lines: europe() && S.show.has('flows') ? lines.length : 0, bright: lines.filter(bright).length, rings: europe() ? rings.length : 0, marks: europe() ? marks.length : 0, texts: put, shapes: shapes().length, colours: S.colours ? new Set(Object.values(S.colours)).size : 0,
      at: c => { const p = S.base && S.base.at[c]; return p ? screen(p) : null; } });
    return { set, look, home, focus, zoom, paint, report };
  }
  const api = { create, project, dots, curve, along, room, FUEL };
  if (typeof module === 'object' && module.exports) module.exports = api; else g.NordlLivingMap = api;
})(typeof window === 'object' ? window : globalThis);
