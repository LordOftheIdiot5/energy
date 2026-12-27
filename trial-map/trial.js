// Trial of one map (not on the public site): MapLibre's globe down to street level, our own dark colours, 10,000 plants that glow, moving flow dots.
// What moves is worked out on the graphics chip from data sent once; nothing is sent again for each frame.
(function () {
  'use strict';
  const $ = id => document.getElementById(id), box = $('box'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, touch = matchMedia('(pointer: coarse)').matches;
  const COLORS = ['#4fe3c1', '#ffd84d', '#4aa8ff', '#ff6fc4', '#ff9a4d', '#c98a6a', '#e0604a', '#9ad35a', '#b9c6d6'], rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);
  const SLOW = 15, DOT_FPS = 30, asked = new URLSearchParams(location.search);      // ?still: for taking the still picture; ?slow: as on a slow device
  const VIEWS = { world: { center: [12, 30], zoom: innerWidth < innerHeight ? 1.1 : 2, pitch: 0, bearing: 0 }, europe: { center: [11, 52], zoom: innerWidth < innerHeight ? 2.9 : 3.8, pitch: 0, bearing: 0 },
    street: { center: [10.7461, 59.9106], zoom: 15, pitch: 50, bearing: 0 }, dam: { center: [-114.7377, 36.0161], zoom: 14.2, pitch: 62, bearing: 20 } };
  let map = null, data = null, dots = true, seen = true, base = 'dark', terrain = false, busy = false;

  // ---- the map's own style: few layers, our colours
  const name = ['coalesce', ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']], FONT = ['Noto Sans Regular'];
  const label = (id, classes, min, size, color) => ({ id, type: 'symbol', source: 'base', 'source-layer': 'place', minzoom: min, filter: ['match', ['get', 'class'], classes, true, false], layout: { 'text-field': name, 'text-font': FONT, 'text-size': size, 'text-max-width': 8 }, paint: { 'text-color': color, 'text-halo-color': '#07121e', 'text-halo-width': 1.4 } });
  const S2 = '<a href="https://cloudless.eox.at">EOxCloudless https://cloudless.eox.at</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 &amp; 2017), <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
  const GIBS = (id, date, level, ext) => ['https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/' + id + '/default/' + date + 'GoogleMapsCompatible_Level' + level + '/{z}/{y}/{x}.' + ext];
  const DEM = { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 12, tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], attribution: 'Elevation: Mapzen Terrain Tiles (AWS Open Data)' };
  const off = { visibility: 'none' };
  const STYLE = { version: 8, projection: { type: 'globe' }, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sky: { 'sky-color': '#07121e', 'horizon-color': '#12385a', 'fog-color': '#07121e', 'fog-ground-blend': 0.9, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.7, 5, 0.5, 7, 0] },
    sources: { base: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      blue: { type: 'raster', tileSize: 256, maxzoom: 8, tiles: GIBS('BlueMarble_ShadedRelief_Bathymetry', '', 8, 'jpeg'), attribution: 'Imagery: NASA Blue Marble, via NASA GIBS' },
      s2: { type: 'raster', tileSize: 256, maxzoom: 14, tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg'], attribution: S2 },
      night: { type: 'raster', tileSize: 256, maxzoom: 8, tiles: GIBS('VIIRS_Black_Marble', '2016-01-01/', 8, 'png'), attribution: 'Night lights: NASA Black Marble 2016, via NASA GIBS' }, dem: DEM, hill: DEM },
    layers: [{ id: 'land', type: 'background', paint: { 'background-color': '#1a3a57' } },
      { id: 'water', type: 'fill', source: 'base', 'source-layer': 'water', paint: { 'fill-color': '#0c2136', 'fill-antialias': false } },
      { id: 'blue', type: 'raster', source: 'blue', layout: off, maxzoom: 10 }, { id: 's2', type: 'raster', source: 's2', layout: off, minzoom: 6, maxzoom: 16.5 }, { id: 'night', type: 'raster', source: 'night', layout: off, maxzoom: 11 },
      { id: 'hill', type: 'hillshade', source: 'hill', layout: off, minzoom: 7, paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#04101c' } },
      { id: 'roads', type: 'line', source: 'base', 'source-layer': 'transportation', minzoom: 7, filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'], true, false], paint: { 'line-color': '#2f5576', 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 7, 0.4, 12, 1.4, 16, 8] } },
      { id: 'houses', type: 'fill', source: 'base', 'source-layer': 'building', minzoom: 13, paint: { 'fill-color': '#1f4362', 'fill-outline-color': '#2f5576' } },
      { id: 'borders', type: 'line', source: 'base', 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': '#4a708f', 'line-width': 0.8 } },
      label('towns', ['city', 'town'], 5, ['interpolate', ['linear'], ['zoom'], 5, 11, 12, 15], '#c4d8ea'), label('countries', ['country'], 2, ['interpolate', ['linear'], ['zoom'], 2, 11, 6, 16], '#dcebf8')] };

  // ---- lights and dots: one drawing layer of our own, adding light to light as the canvas preview did
  const xy = ([lon, lat]) => { const m = maplibregl.MercatorCoordinate.fromLngLat([lon, lat]); return [m.x, m.y]; };
  const bend = (a, b) => [(a[0] + b[0]) / 2 - (b[1] - a[1]) * .17, (a[1] + b[1]) / 2 + (b[0] - a[0]) * .17];
  const GLOW = { vert: 'in vec2 a_at; in float a_size; in vec3 a_color; uniform float u_zoom; uniform float u_dpr; out vec3 v_color; void main() { gl_Position = projectTile(a_at); gl_PointSize = min(60.0, (2.0 + a_size * 0.8) * u_zoom) * u_dpr; v_color = a_color; }',
    frag: 'in vec3 v_color; out vec4 color; void main() { float d = length(gl_PointCoord - 0.5) * 2.0, g = max(0.0, 1.0 - d); color = vec4(v_color * (g * g * 0.42), 0.0); }' };
  const DOTS = { vert: 'in vec2 a_from; in vec2 a_mid; in vec2 a_to; in vec3 a_way; uniform float u_time; uniform float u_zoom; uniform float u_dpr; out float v_a; void main() { float t = fract(a_way.x + u_time * a_way.y), s = 1.0 - t; gl_Position = projectTile(a_from * s * s + a_mid * 2.0 * s * t + a_to * t * t); gl_PointSize = a_way.z * min(1.6, u_zoom) * u_dpr; v_a = min(1.0, min(t, s) * 9.0); }',
    frag: 'in float v_a; out vec4 color; void main() { float d = length(gl_PointCoord - 0.5) * 2.0, g = max(0.0, 1.0 - d); color = vec4((vec3(0.45, 0.9, 1.0) * g * 0.5 + vec3(smoothstep(0.45, 0.3, d))) * v_a, 0.0); }' };
  const lights = () => {
    const made = new Map(), sets = {}; let gl;
    const program = (which, src, shader) => { const key = which + shader.variantName; if (made.has(key)) return made.get(key);
      const part = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s)); return s; };
      const p = gl.createProgram(); gl.attachShader(p, part(gl.VERTEX_SHADER, '#version 300 es\n' + shader.vertexShaderPrelude + '\n' + shader.define + '\n' + src.vert)); gl.attachShader(p, part(gl.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float;\n' + src.frag));
      sets[which].parts.forEach(([n], i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
      const at = {}; for (const u of ['u_projection_matrix', 'u_projection_fallback_matrix', 'u_projection_tile_mercator_coords', 'u_projection_clipping_plane', 'u_projection_transition', 'u_time', 'u_zoom', 'u_dpr']) at[u] = gl.getUniformLocation(p, u);
      const r = { p, at }; made.set(key, r); return r; };
    const hold = (parts, values) => { const step = parts.reduce((a, [, n]) => a + n, 0), vao = gl.createVertexArray(), buffer = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
      let at = 0; parts.forEach(([, n], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, step * 4, at * 4); at += n; }); gl.bindVertexArray(null); return { parts, vao, buffer, count: values.length / step }; };
    return { id: 'lights', type: 'custom', renderingMode: '2d',
      onAdd(m, g) { gl = g; made.clear();
        sets.glow = hold([['a_at', 2], ['a_size', 1], ['a_color', 3]], data.plants.rows.flatMap(r => [...xy(r), Math.sqrt(r[2]) * .3, ...rgb(COLORS[r[3]])]));
        sets.dots = hold([['a_from', 2], ['a_mid', 2], ['a_to', 2], ['a_way', 3]], data.flows.links.flatMap(([a, b, mw]) => { const A = xy(data.flows.at[a]), B = xy(data.flows.at[b]), C = bend(A, B), long = Math.hypot(A[0] - B[0], A[1] - B[1]), n = Math.max(2, Math.round(long * 90 * (1 + mw / 1500))), out = [];
          for (let i = 0; i < n; i++) out.push(...A, ...C, ...B, i / n, .0022 / long, 9 + mw / 450); return out; })); },
      render(g, a) { const d = a.defaultProjectionData, zoom = map.getZoom(), dpr = map.getPixelRatio();
        for (const [which, src] of [['glow', GLOW], ['dots', DOTS]]) { if (which === 'dots' ? zoom > 9 : map.getTerrain()) continue;      // the glow does not follow the heights; the plant's own mark does
          const { p, at } = program(which, src, a.shaderData), s = sets[which]; gl.useProgram(p);
          gl.uniformMatrix4fv(at.u_projection_matrix, false, d.mainMatrix); gl.uniformMatrix4fv(at.u_projection_fallback_matrix, false, d.fallbackMatrix); gl.uniform4f(at.u_projection_tile_mercator_coords, ...d.tileMercatorCoords); gl.uniform4f(at.u_projection_clipping_plane, ...d.clippingPlane); gl.uniform1f(at.u_projection_transition, d.projectionTransition);
          gl.uniform1f(at.u_time, performance.now() / 1000 % 3600); gl.uniform1f(at.u_zoom, Math.max(.55, Math.min(2.4, .4 + zoom * .16))); gl.uniform1f(at.u_dpr, dpr);
          gl.bindVertexArray(s.vao); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.drawArrays(gl.POINTS, 0, s.count); }
        gl.bindVertexArray(null); },
      onRemove() { made.forEach(r => gl.deleteProgram(r.p)); made.clear(); Object.values(sets).forEach(s => { gl.deleteVertexArray(s.vao); gl.deleteBuffer(s.buffer); }); } };
  };
  const feature = (type, coordinates, properties) => ({ type: 'Feature', geometry: { type, coordinates }, properties });
  function addOurs() {
    if (map.getLayer('lights')) return;
    const line = ([a, b, mw]) => { const A = xy(data.flows.at[a]), B = xy(data.flows.at[b]), C = bend(A, B), c = []; for (let i = 0; i <= 24; i++) { const t = i / 24, s = 1 - t, l = new maplibregl.MercatorCoordinate(A[0] * s * s + C[0] * 2 * s * t + B[0] * t * t, A[1] * s * s + C[1] * 2 * s * t + B[1] * t * t).toLngLat(); c.push([l.lng, l.lat]); } return feature('LineString', c, { mw, from: data.flows.names[a], to: data.flows.names[b] }); };
    map.addSource('flows', { type: 'geojson', data: { type: 'FeatureCollection', features: data.flows.links.map(line) } });
    map.addLayer({ id: 'flows', type: 'line', source: 'flows', maxzoom: 9, paint: { 'line-color': '#7fe9ff', 'line-opacity': .5, 'line-width': ['interpolate', ['linear'], ['get', 'mw'], 0, .8, 4000, 3.5] } }, 'towns');
    map.addSource('plants', { type: 'geojson', data: { type: 'FeatureCollection', features: data.plants.rows.map(r => feature('Point', [r[0], r[1]], { mw: r[2], f: r[3], name: r[4] })) } });
    map.addLayer({ id: 'plants', type: 'circle', source: 'plants', paint: { 'circle-color': ['match', ['get', 'f'], ...COLORS.slice(0, 8).flatMap((c, i) => [i, c]), COLORS[8]], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['+', .6, ['*', .012, ['sqrt', ['get', 'mw']]]], 6, ['+', 1.6, ['*', .05, ['sqrt', ['get', 'mw']]]], 14, 9] } }, 'towns');
    map.addLayer(lights(), 'towns'); shown();
  }

  // ---- Dark, Satellite, Night lights, Terrain
  function shown() {
    const on = (l, yes) => map.getLayer(l) && map.setLayoutProperty(l, 'visibility', yes ? 'visible' : 'none'), sat = base === 'sat', night = base === 'night';
    on('blue', sat); on('s2', sat); on('night', night); on('water', base === 'dark'); on('hill', terrain); on('houses', !sat); height(); says();
    document.querySelectorAll('[data-base]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.base === base))); $('terrain').setAttribute('aria-pressed', String(terrain));
  }
  // heights are only switched on close up, where they are seen, and never while the map moves: the library cannot take that in the middle of a flight
  const height = () => setTimeout(() => { if (!map || map.isMoving() || !map.isStyleLoaded()) return; const want = terrain && map.getZoom() >= 8; if (want !== !!map.getTerrain()) map.setTerrain(want ? { source: 'dem', exaggeration: 1.3 } : null); }, 0);
  const fly = set => { if (map.getTerrain()) map.setTerrain(null); map.flyTo({ ...set, duration: calm ? 0 : 3500 }); };
  const says = () => { const z = map.getZoom(); let t = '';
    if (base === 'sat' && z >= 6) t = z >= 16.5 ? 'No satellite picture this close.' : 'Satellite pictures from 2016' + (z >= 14 ? ', coarse this close: one dot is about 10 m.' : '.');
    if (base === 'night') t = z >= 11 ? 'No night picture this close.' : 'Night lights: NASA picture from 2016' + (z >= 8.5 ? ', coarse this close: one dot is about 500 m.' : '.');
    if (terrain && z < 8) t += (t ? ' ' : '') + 'Zoom in to see the terrain.'; if ($('note').textContent !== t) $('note').textContent = t; };

  // ---- frames a second: counted from what the map really draws
  let times = [], record = null, last = 0;
  const drawn = () => { const t = performance.now(); times.push(t); while (times[0] < t - 1000) times.shift(); if (record) record.push(t); };
  setInterval(() => { const t = performance.now(); while (times.length && times[0] < t - 1000) times.shift(); $('now').textContent = map ? String(times.length) : '–'; $('nowSays').textContent = !map ? 'still picture' : times.length < 2 ? 'at rest, nothing to draw' : map.isMoving() ? 'frames a second, moving' : map.getZoom() > 9 ? 'frames a second, new pictures arriving' : 'frames a second, dots only (kept low on purpose)'; }, 500);
  const score = r => { if (r.length < 3) return { mean: 0, low: 0 }; const gaps = r.slice(1).map((t, i) => t - r[i]).sort((a, b) => a - b); return { mean: Math.round((r.length - 1) / (r[r.length - 1] - r[0]) * 1000), low: Math.round(1000 / gaps[Math.floor(gaps.length * .95)]) }; };
  // the dots ask for a new frame at most 30 times a second, and not at all when nobody can see them; while the map moves it draws at full speed by itself
  function beat(t) { if (!map) return; if (dots && !calm && seen && !document.hidden && !map.isMoving() && map.getZoom() <= 9 && t - last >= 1000 / DOT_FPS - 3) { last = t; map.triggerRepaint(); } if (seen && !document.hidden) requestAnimationFrame(beat); else beat.off = true; }
  const wake = () => { if (map && beat.off && seen && !document.hidden) { beat.off = false; requestAnimationFrame(beat); } };
  new IntersectionObserver(e => { seen = e[e.length - 1].isIntersecting; if (!seen && map && !busy) map.stop(); wake(); }).observe(box); document.addEventListener('visibilitychange', wake);
  const move = (how, set) => new Promise(done => { map[how]({ essential: true, ...set }); map.once('moveend', done); });

  $('measure').onclick = async () => {
    if (busy) return; if (!map) { await start(true); if (!map) return; } busy = true; $('measure').disabled = true; $('result').textContent = 'Measuring…'; box.scrollIntoView({ block: 'start' });
    terrain = false; base = 'dark'; if (map.getTerrain()) map.setTerrain(null); shown(); map.jumpTo(VIEWS.world); await new Promise(f => setTimeout(f, 1200));
    const parts = []; for (const [what, how, set] of [['globe', 'easeTo', { center: [100, 25], duration: 4500, easing: t => t }], ['to Europe', 'flyTo', { ...VIEWS.europe, duration: 4500 }], ['to street level', 'flyTo', { ...VIEWS.street, duration: 5000 }]]) { record = []; const r = record; await move(how, set); parts.push([what, score(r), r]); }
    const mean = Math.round(parts.reduce((a, p) => a + p[2].length - 1, 0) / parts.reduce((a, p) => a + p[2][p[2].length - 1] - p[2][0], 0) * 1000); record = null; busy = false; $('measure').disabled = false; $('measure').textContent = 'Test again';
    const big = document.createElement('b'); big.textContent = mean; $('result').replaceChildren(big, 'frames a second in the test. ' + parts.map(([w, s]) => `${w} ${s.mean} (slowest ${s.low})`).join(', ') + '.'); window.__result = { mean, parts: parts.map(([w, s]) => [w, s]), size: [map.getCanvas().width, map.getCanvas().height] };
  };
  document.querySelector('.bar').addEventListener('click', async e => { const b = e.target.closest('button'); if (!b || b.id === 'measure' || busy) return; if (!map) { await start(true); if (!map) return; }
    if (b.dataset.base) { base = b.dataset.base; shown(); } else if (b.id === 'terrain') { terrain = !terrain; shown(); }
    else { if (b.dataset.go === 'dam') { base = 'sat'; terrain = true; shown(); } else if (b.dataset.go === 'street') { base = 'dark'; terrain = false; shown(); } fly(VIEWS[b.dataset.go]); } });

  // ---- start: the still picture is there first; the map comes when the page is ready, and leaves again when the device is slow
  const tell = text => { $('tellSays').textContent = text; $('tell').hidden = !text; };
  const stop = why => { box.classList.remove('live'); if (map) { map.remove(); map = null; } times = []; record = null; busy = false; $('note').textContent = ''; tell(why); };
  async function start(own) {
    tell(''); try { data = data || await Promise.all(['plants.json', 'flows.json'].map(async f => { const r = await fetch(f); if (!r.ok) throw Error(f); return r.json(); })).then(([plants, flows]) => ({ plants, flows })); }
    catch (e) { tell('The figures for the map did not load.'); return; }
    $('when').textContent = data.flows.from.slice(0, 16).replace('T', ' ') + ' to ' + data.flows.to.slice(0, 16).replace('T', ' ') + ' UTC';
    try { map = new maplibregl.Map({ container: 'map', style: STYLE, ...VIEWS.world, ...(own || calm || asked.has('still') ? {} : { center: [-14, 30] }), minZoom: .5, maxZoom: 17.5, maxPitch: 70, pixelRatio: Math.min(devicePixelRatio || 1, touch ? 1.5 : 2), attributionControl: { compact: true }, fadeDuration: 0, canvasContextAttributes: { antialias: false, preserveDrawingBuffer: asked.has('still') } }); }
    catch (e) { map = null; tell('This device cannot draw the live map, so you see a still picture.'); return; }
    const m = map; window.__map = m; m.on('render', drawn); m.on('style.load', addOurs); m.on('zoom', says); m.on('idle', height); m.on('error', e => { (window.__errors = window.__errors || []).push(String((e.error && e.error.message) || e.error)); });
    m.on('click', e => { const f = m.queryRenderedFeatures([[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]], { layers: ['plants'] })[0]; if (!f) return; const at = f.geometry.coordinates, says = document.createElement('div'), b = document.createElement('b'), near = document.createElement('button'); b.textContent = f.properties.name;
      near.type = 'button'; near.textContent = 'See it from above'; near.style.cssText = 'display:block;margin-top:8px;min-height:44px;padding:0 14px;border:0;border-radius:10px;background:#0c1f33;color:#fff'; near.onclick = () => { pop.remove(); base = 'sat'; terrain = true; shown(); fly({ center: at, zoom: 14.2, pitch: 55 }); };
      says.append(b, `${data.plants.fuels[f.properties.f]}, ${f.properties.mw.toLocaleString('en-GB')} MW (list from 2021)`, near); const pop = new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(at).setDOMContent(says).addTo(m); });
    await new Promise(done => { m.once('load', done); setTimeout(done, 12000); }); if (map !== m) return; if (!m.getLayer('lights')) { stop('The map did not load, so you see a still picture.'); return; }
    box.classList.add('live'); beat.off = false; requestAnimationFrame(beat);
    if (own || calm || asked.has('still')) return;      // asked for: never taken away again
    record = []; const r = record; await move('easeTo', { ...VIEWS.world, duration: 2500, easing: t => 1 - (1 - t) ** 2 }); if (record === r) record = null; if (map !== m || busy) return;
    const s = score(r); window.__intro = s; if (s.mean < SLOW || asked.has('slow')) stop(`The live map runs slowly on this device (${s.mean} frames a second), so you see a still picture.`);
  }
  $('try').onclick = () => start(true);
  const begin = () => { if (typeof maplibregl === 'undefined') { tell('The map library did not load, so you see a still picture.'); $('try').hidden = true; return; } if (asked.has('wait')) return; start(asked.has('own')); };
  if (document.readyState === 'complete') begin(); else addEventListener('load', begin);
})();
