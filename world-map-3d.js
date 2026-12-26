/* 3D symbols on the World map: power plants of every type, dams, refineries, gas and LNG plants, water sites, data centres,
   substations and more (modelled in Blender, scripts/blender_map_models.py and blender_map_models_more.py).
   They stand on a site's own dot once the map is close enough, and say what kind of site it is. They are not copies of the
   real site and are drawn larger than life until the map is very close. Each model file loads only when a site of that kind first comes close.
   Drawn with plain WebGL in a MapLibre custom layer, so the map needs no extra 3D library. */
(function () {
  'use strict';
  const MIN_ZOOM = 12.2, MAX_MODELS = 40;
  const SIZE = { turbine: 125, dam: 165, refinery: 170, solar: 135, nuclear: 175, tower: 72, substation: 105,
    offshore: 125, hydro: 150, gas: 160, coal: 175, bio: 145, geothermal: 150, lng: 175, gasplant: 145, waterworks: 135, wastewater: 145, desalination: 145,
    pumping: 85, datacentre: 160, gauge: 80, battery: 120, hydrogen: 140, tidal: 110, pylon: 78 };   // smallest size on screen, px
  const apart = (a, b) => Math.max(80, (wide(a) + wide(b)) * .6), wide = s => TALL.has(s.kind) ? 80 : SIZE[s.kind];   // px between two models, so they never pile up
  const TALL = new Set(['turbine', 'offshore', 'tower', 'pylon']);               // SIZE is their height; for the others it is the width
  // these are everywhere: they wait until the map is closer, give way to the larger sites and stay few
  const MINOR = { tower: 14, substation: 13.6, pumping: 14, gauge: 13.6 }, MAX_MINOR = 14, SUBSTATION_KV = 100;
  const PLANNED = 0.42;                                     // opacity of a power plant that is not operating
  const VS = `attribute vec3 p; attribute vec3 n; attribute vec3 c; uniform mat4 m; uniform vec2 spin; varying vec3 v; uniform vec3 at;
    vec3 turn(vec3 q) { return vec3(q.x * spin.x + q.z * spin.y, q.y, q.z * spin.x - q.x * spin.y); }
    void main() { vec3 k = turn(n); float sun = max(dot(k, normalize(vec3(-.45, -.6, .75))), 0.); float sky = .5 + .5 * k.z;
      v = c * (.34 + .3 * sky + .5 * sun); gl_Position = m * vec4(turn(p) + at, 1.); }`;
  const FS = `precision mediump float; varying vec3 v; uniform float a; void main() { gl_FragColor = vec4(min(v, 1.) * a, a); }`;

  const files = {}, loading = {};
  let map, opts, chosen = [], timer = 0, spinning = false, last = null, sim = null, turn = 0;   // sim: the visitor's own things on the Simulated map, instead of real sites
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), small = matchMedia('(max-width: 760px), (max-width: 1020px) and (max-height: 500px) and (pointer: coarse)');

  // one flat normal and one colour per triangle, so points are not shared
  function vertices(part, colors) {
    const n = part.colors.length, out = new Float32Array(n * 27);
    for (let t = 0, o = 0; t < n; t++) {
      const q = [0, 1, 2].map(k => { const i = part.triangles[t * 3 + k] * 3; return [part.points[i] / 10, part.points[i + 1] / 10, part.points[i + 2] / 10]; });
      const u = q[1].map((x, i) => x - q[0][i]), w = q[2].map((x, i) => x - q[0][i]);
      const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...nn) || 1;
      const h = colors[part.colors[t]], c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
      for (const x of q) { out.set(x, o); out.set(nn.map(z => z / l), o + 3); out.set(c, o + 6); o += 9; }
    }
    return out;
  }

  function multiply(a, b) {      // column-major, in doubles: map coordinates are too fine for 32-bit numbers
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }

  const layer = {
    id: 'models3d', type: 'custom', renderingMode: '3d',
    onAdd(m, gl) {
      const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
      const g = this.g = { prog: gl.createProgram(), parts: {} };
      gl.attachShader(g.prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(g.prog, shader(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(g.prog);
      g.ok = gl.getProgramParameter(g.prog, gl.LINK_STATUS);
      for (const k of ['p', 'n', 'c']) g[k] = gl.getAttribLocation(g.prog, k);
      for (const k of ['m', 'spin', 'at', 'a']) g['u_' + k] = gl.getUniformLocation(g.prog, k);
    },
    onRemove(m, gl) { if (!this.g) return; Object.values(this.g.parts).flat().forEach(p => gl.deleteBuffer(p.buffer)); gl.deleteProgram(this.g.prog); this.g = null; },
    parts(gl, kind) {
      return this.g.parts[kind] || (this.g.parts[kind] = files[kind].parts.map(p => {
        const data = vertices(p, files[kind].colors), buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        return { buffer, count: data.length / 9, at: p.at, rotor: p.name === 'rotor' };
      }));
    },
    render(gl, args) {
      last = null; spinning = false;
      const pd = args.defaultProjectionData;
      if (!chosen.length || !this.g || !this.g.ok || map.getZoom() < MIN_ZOOM || pd.projectionTransition > 0) return;   // still a round globe: wait
      const g = this.g, world = Array.from(pd.mainMatrix), now = performance.now() / 1000;
      gl.useProgram(g.prog); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const k of ['p', 'n', 'c']) gl.enableVertexAttribArray(g[k]);
      last = [];
      for (const s of chosen) {
        if (!files[s.kind]) continue;
        const k = scaleOf(s) * s.unit;      // map units per metre
        const c = k * Math.cos(s.angle || 0), d = k * Math.sin(s.angle || 0);
        const m = multiply(world, [c, d, 0, 0, d, -c, 0, 0, 0, 0, k, 0, s.x, s.y, 0, 1]);
        last.push({ s, m });
        gl.uniformMatrix4fv(g.u_m, false, new Float32Array(m)); gl.uniform1f(g.u_a, s.faded ? PLANNED : 1);
        for (const part of this.parts(gl, s.kind)) {
          const move = part.rotor && !s.faded && !calm.matches && !small.matches, turn = part.rotor ? s.x * 1e5 % 6.28 + (move ? now * .9 : 0) : 0;
          if (move) spinning = true;
          gl.uniform2f(g.u_spin, Math.cos(turn), Math.sin(turn)); gl.uniform3fv(g.u_at, part.at);
          gl.bindBuffer(gl.ARRAY_BUFFER, part.buffer);
          gl.vertexAttribPointer(g.p, 3, gl.FLOAT, false, 36, 0); gl.vertexAttribPointer(g.n, 3, gl.FLOAT, false, 36, 12); gl.vertexAttribPointer(g.c, 3, gl.FLOAT, false, 36, 24);
          gl.drawArrays(gl.TRIANGLES, 0, part.count);
        }
      }
      if (spinning && !document.hidden) map.triggerRepaint();
    },
  };

  // real size once the map is very close; before that, enlarged so that it can be read, growing in over half a zoom level
  function scaleOf(s) {
    const z = map.getZoom(), metresPerPx = 78271.517 * Math.cos(s.lat * Math.PI / 180) / 2 ** z, model = files[s.kind];
    const real = (TALL.has(s.kind) ? model.height : model.width) / metresPerPx, want = (SIZE[s.kind] || 130) * (small.matches ? .8 : 1) * (sim ? .6 : 1);
    return Math.max(1, want / real) * Math.min(1, .35 + (z - (MINOR[s.kind] || MIN_ZOOM)) * 1.3);
  }

  const PLANT = { wind: 'turbine', solar: 'solar', nuclear: 'nuclear', hydro: 'hydro', gas: 'gas', coal: 'coal', bioenergy: 'bio', geothermal: 'geothermal' };
  // the technology names of the British and American project lists; one that fits none of these keeps its dot
  const TECH = [[/offshore/i, 'offshore'], [/wind/i, 'turbine'], [/photovoltaic|solar/i, 'solar'], [/batter/i, 'battery'], [/nuclear/i, 'nuclear'], [/tidal stream/i, 'tidal'],
    [/^hydrogen$/i, 'hydrogen'], [/hydro/i, 'hydro'], [/geothermal|hot dry rock/i, 'geothermal'], [/coal/i, 'coal'], [/biomass|digestion/i, 'bio'], [/natural gas|petroleum/i, 'gas']];
  const DROPPED = /refused|withdrawn|abandoned|expired|decommissioned/i;   // British projects that will not be there
  const LAYERS = ['plants', 'refineries', 'nacei', 'dams', 'nvestations', 'dc', 'waterworks', 'wastewater', 'hydrowaste', 'desalination', 'us', 'uk', 'towers', 'stations', 'pumping', 'hydrology'];
  const standing = f => { const s = f.properties.status; return f.layer.id === 'plants' ? s === 'operating' : f.layer.id === 'uk' ? /^operational/i.test(s || '') : f.layer.id === 'hydrowaste' ? !NOT_RUNNING.test(s || '') : true; };
  const NOT_RUNNING = /closed|decommissioned|non-operational|under construction|projected|proposed/i;
  function kindOf(f) {
    const p = f.properties;
    switch (f.layer.id) {
      case 'plants': return p.type === 'wind' && /offshore/i.test(p.tech || '') ? 'offshore' : PLANT[p.type] || null;
      case 'us': case 'uk': { if (DROPPED.test(p.status || '')) return null; const t = TECH.find(x => x[0].test(p.kind || '')); return t ? t[1] : null; }
      case 'nacei': return /import|export|lng/i.test(p.kind || '') ? 'lng' : 'gasplant';
      case 'nvestations': return 'hydro';
      case 'dc': return 'datacentre';
      case 'waterworks': case 'desalination': case 'pumping': return f.layer.id;
      case 'wastewater': case 'hydrowaste': return 'wastewater';
      case 'hydrology': return 'gauge';
      case 'refineries': return 'refinery';
      case 'dams': return p.kind === 'Dam' ? 'dam' : null;
      case 'towers': return 'tower';
      case 'stations': return p.kv >= SUBSTATION_KV ? 'substation' : null;
      default: return null;
    }
  }

  async function ready(list) {
    const need = [...new Set(list.map(s => s.kind))].filter(k => !files[k]);
    if (need.length) await Promise.all(need.map(k => loading[k] || (loading[k] = opts.get(`data/world-map/model-${k}-v1.json`).then(d => { if (d && d.parts) files[k] = d; else delete loading[k]; }))));
    return list.filter(s => files[s.kind]);
  }
  // the Simulated map: everything stands exactly where the visitor put it, the nearest to the middle first
  function own() {
    const mid = map.project(map.getCenter()), { clientWidth: w, clientHeight: h } = map.getCanvas();
    const list = sim.map(i => { const q = map.project([i.lon, i.lat]), c = maplibregl.MercatorCoordinate.fromLngLat([i.lon, i.lat]);
      return { key: [i.id, i.kind, i.lon, i.lat, i.turn].join(), kind: i.kind, lon: i.lon, lat: i.lat, q, x: c.x, y: c.y, unit: c.meterInMercatorCoordinateUnits(), angle: i.turn * Math.PI / 180, faded: false, extra: !!i.extra, feature: { properties: { id: i.id, name: i.name } } }; });   // extra: pylons along a line, after everything else
    const near = s => Math.hypot(s.q.x - mid.x, s.q.y - mid.y);
    return ready(list.filter(s => s.q.x > -300 && s.q.y > -300 && s.q.x < w + 300 && s.q.y < h + 300).sort((a, b) => a.extra - b.extra || near(a) - near(b)).slice(0, MAX_MODELS + 20));
  }

  async function choose() {
    clearTimeout(timer); timer = 0;
    if (!map.getLayer(layer.id)) return;
    const mine = ++turn; let next = [];
    const zoom = map.getZoom(), layers = LAYERS.filter(l => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none');
    if (sim) next = zoom >= MIN_ZOOM ? await own() : [];
    else if (zoom >= MIN_ZOOM && layers.length) {
      const seen = new Set(chosen.map(s => s.key)), found = new Map(); let shown;
      try { shown = map.queryRenderedFeatures({ layers }); } catch (x) { if (!/feature index out of bounds/.test(String(x && x.message || x))) throw x; timer = setTimeout(choose, 150); return; }      // the map is taking in new figures: what stands stays, and it is asked again
      for (const f of shown) {
        const kind = kindOf(f); if (!kind || f.geometry.type !== 'Point' || zoom < (MINOR[kind] || 0)) continue;
        const [lon, lat] = f.geometry.coordinates, key = kind + lon.toFixed(4) + ',' + lat.toFixed(4);
        if (!found.has(key)) found.set(key, { key, kind, lon, lat, feature: f, minor: kind in MINOR, faded: !standing(f), size: +(f.properties.mw || f.properties.bpd || f.properties.kv || 0) });
      }
      // a dam and its power station often stand side by side, with room for one: always the dam, whichever file arrives first (the station keeps its dot)
      const at = s => map.project([s.lon, s.lat]), dams = [...found.values()].filter(s => s.kind === 'dam').map(s => [s, at(s)]);
      const byDam = s => { if (s.kind !== 'hydro' || !dams.length) return false; const q = at(s); return dams.some(([d, o]) => Math.hypot(o.x - q.x, o.y - q.y) < apart(d, s)); };
      // those already standing stay; then the larger sites first
      const list = [...found.values()].filter(s => !byDam(s)).sort((a, b) => a.minor - b.minor || seen.has(b.key) - seen.has(a.key) || b.size - a.size || (a.key < b.key ? -1 : 1));
      for (const s of list) {
        const q = map.project([s.lon, s.lat]);
        if (next.length >= MAX_MODELS || (s.minor && next.filter(o => o.minor).length >= MAX_MINOR) || next.some(o => Math.hypot(o.q.x - q.x, o.q.y - q.y) < apart(o, s))) continue;
        const c = maplibregl.MercatorCoordinate.fromLngLat([s.lon, s.lat]);
        next.push(Object.assign(s, { q, x: c.x, y: c.y, unit: c.meterInMercatorCoordinateUnits() }));
      }
      next = await ready(next);
    }
    if (mine !== turn) return;      // a later round has started meanwhile
    const changed = next.map(s => s.key).sort().join() !== chosen.map(s => s.key).sort().join();
    if (!changed) return;
    chosen = next; opts.onChange(sim ? 0 : chosen.length);
    // on top of everything, except the names on the Simulated map
    const names = map.getLayer('sim-label') ? 'sim-label' : undefined, order = map.getLayersOrder().filter(l => l !== names); if (order[order.length - 1] !== layer.id || (names && map.getLayersOrder().at(-1) !== names)) { map.moveLayer(layer.id); if (names) map.moveLayer(names); }
    map.triggerRepaint();
  }

  // the site whose model is under the pointer: a box around each drawn model
  function hit(point) {
    if (!last) return null;
    const { clientWidth: w, clientHeight: h } = map.getCanvas();
    const on = (m, x, y, z) => { const d = m[3] * x + m[7] * y + m[11] * z + m[15]; return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / d + 1) / 2 * w, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / d) / 2 * h, d]; };
    let best = null;
    for (const { s, m } of last) {
      const { height, width } = files[s.kind], r = s.kind === 'turbine' || s.kind === 'offshore' ? 14 : width / 2.4, pts = [];
      for (const x of [-r, r]) for (const y of [-r * .7, r * .7]) for (const z of [0, height]) pts.push(on(m, x, y, z));
      if (pts.some(p => p[2] <= 0)) continue;
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      if (point.x >= Math.min(...xs) && point.x <= Math.max(...xs) && point.y >= Math.min(...ys) && point.y <= Math.max(...ys) && (!best || pts[0][2] < best.d)) best = { d: pts[0][2], f: s.feature };
    }
    return best && best.f;
  }

  window.NordlMap3D = {
    attach(m, o) { map = m; opts = o; map.on('render', () => { if (!timer) timer = setTimeout(choose, 250); }); },
    add() { if (map && !map.getLayer(layer.id)) map.addLayer(layer); },
    sim(list) { const other = !sim !== !list; sim = list; if (!map) return; if (other) { chosen = []; last = null; opts.onChange(0); map.triggerRepaint(); } choose(); },
    hit, get shown() { return chosen.map(s => ({ kind: s.kind, name: s.feature.properties.name || null, ...(s.extra ? { extra: true } : {}), faded: s.faded, lon: s.lon, lat: s.lat })); }, MIN_ZOOM,
  };
})();
