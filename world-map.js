// World energy infrastructure map (map.html): one worldwide MapLibre globe with every layer we hold.
// Big layers (grid, power plants) come as PMTiles from data/world-map/tiles-v1.json; the rest are our published
// JSON files, loaded only when switched on. Every feature's details name its source.
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 0) => n == null || !isFinite(n) ? '–' : Number(n).toLocaleString('en-GB', { maximumFractionDigits: d, minimumFractionDigits: d });
  const get = u => fetch(u, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);
  const status = t => { $('#wmStatus').textContent = t || ''; };

  // ------------------------------------------------------------------ base map styles
  const FONTS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
  const BASES = {
    dark: 'https://tiles.openfreemap.org/styles/dark',
    relief: 'https://tiles.openfreemap.org/styles/liberty',
    satellite: {
      version: 8, glyphs: FONTS,
      sources: {
        sat: { type: 'raster', tileSize: 256, maxzoom: 8,
          tiles: ['https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg'],
          attribution: 'Imagery: NASA Blue Marble, via NASA GIBS' }
      },
      layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#02060b' } }, { id: 'sat', type: 'raster', source: 'sat' }]
    }
  };
  const DEM = { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 12,
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
    attribution: 'Elevation: Mapzen Terrain Tiles (AWS Open Data)' };

  // ------------------------------------------------------------------ colours
  const KV = [['500+', '#ff4d6d', '500 kV and up'], ['300-499', '#ff8a3d', '300–499 kV'], ['200-299', '#ffd23f', '200–299 kV'],
    ['100-199', '#7bd88f', '100–199 kV'], ['50-99', '#4cc9f0', '50–99 kV'], ['<50', '#9aa8ba', 'under 50 kV'], ['unknown', '#6b7a8c', 'voltage not tagged']];
  const KVCOL = ['match', ['get', 'band'], ...KV.flatMap(([k, c]) => [k, c]), '#6b7a8c'];
  const KVW = ['match', ['get', 'band'], '500+', 2.6, '300-499', 2.1, '200-299', 1.6, '100-199', 1.2, '50-99', 0.9, 0.7];
  const TYPES = [['solar', '#ffd166', 'Solar'], ['wind', '#4cc9f0', 'Wind'], ['hydro', '#3a86ff', 'Hydro'], ['gas', '#ff8a3d', 'Oil and gas'],
    ['coal', '#a1887f', 'Coal'], ['nuclear', '#c77dff', 'Nuclear'], ['bioenergy', '#7bd88f', 'Bioenergy'], ['geothermal', '#ef476f', 'Geothermal']];
  const TYPECOL = ['match', ['get', 'type'], ...TYPES.flatMap(([k, c]) => [k, c]), '#9aa8ba'];
  const STATUSES = [['operating', 'Operating'], ['construction', 'Under construction'], ['planned', 'Planned'], ['retired', 'Retired'],
    ['other', 'Shelved, cancelled or mothballed']];

  // ------------------------------------------------------------------ layer catalogue
  // kind: tiles = from the PMTiles manifest; json = our own file, loaded on first use and turned into GeoJSON
  const CAT = [
    { group: 'Electricity grid', items: [
      { id: 'grid', name: 'Power lines', on: true, kind: 'tiles', file: 'grid.pmtiles', note: 'Overhead lines and cables, coloured by voltage', legend: KV.map(k => [k[1], k[2]]) },
      { id: 'stations', name: 'Substations', on: true, kind: 'tiles', file: 'grid.pmtiles', note: 'Shown from zoom 4 (largest first)' }] },
    { group: 'Power plants', items: [
      { id: 'plants', name: 'Every power plant', on: true, kind: 'tiles', file: 'plants.pmtiles', note: 'Size = capacity; faded = not operating', legend: TYPES.map(t => [t[1], t[2]]) }] },
    { group: 'Oil and gas', items: [
      { id: 'pipes', name: 'Gas pipelines', kind: 'json', url: 'data/gem-gas-202511/gem-gas-pipeline-routes-202511-v1.geojson', color: '#ff9f1c', geom: 'line' },
      { id: 'nacei', name: 'Refineries, LNG and gas processing (N. America, 2017)', kind: 'json', url: 'data/nacei-oilgas-2017-v1.json', color: '#f4a261' }] },
    { group: 'Water', items: [
      { id: 'dams', name: 'Dams and river barriers', kind: 'json', url: 'data/gdw/gdw-barriers-v1.json', color: '#56cfe1' },
      { id: 'reservoirs', name: 'Reservoir levels, Norway', kind: 'json', url: 'data/energy.json', color: '#3ddbb0', live: true, note: 'Percent full by price zone, weekly. Orange = below normal, green = above' }] },
    { group: 'Country detail', items: [
      { id: 'us', name: 'United States: generators (EIA-860M)', kind: 'json', url: 'data/eia860m/operating-v1.json', color: '#90e0ef' },
      { id: 'uk', name: 'Great Britain: renewable projects (REPD)', kind: 'json', url: 'data/uk-repd-projects-v1.json', color: '#b5e48c' },
      { id: 'nve', name: 'Norway: hydro licensing records (NVE)', kind: 'json', url: 'data/energy-projects-v1.json', color: '#a0c4ff' }] },
    { group: 'Digital and industry', items: [
      { id: 'dc', name: 'Data centres', kind: 'json', url: 'data/world-map/data-centres-v1.json', color: '#ff5fa8', note: 'Sites mapped in OpenStreetMap; size = mapped area' },
      { id: 'mfg', name: 'Grid equipment factories', kind: 'json', url: 'data/grid-manufacturing-projects-v1.json', color: '#fee440' }] },
    { group: 'Live market (Europe)', items: [
      { id: 'flows', name: 'Power flows between areas', on: true, kind: 'json', url: 'data/europe-grid-v1.json', color: '#ffffff', live: true, note: 'Latest measured. Arrows show direction, thicker = more power; not cable routes' },
      { id: 'price', name: 'Day-ahead price by zone', on: true, kind: 'json', url: 'data/energy.json', color: '#f2a541', live: true }] }
  ];
  const ITEMS = Object.fromEntries(CAT.flatMap(g => g.items).map(i => [i.id, i]));
  const ZONES = { NO1: [10.75, 59.91], NO2: [8.0, 58.15], NO3: [10.4, 63.43], NO4: [18.96, 69.65], NO5: [5.32, 60.39], SE1: [22.15, 65.58], SE2: [17.31, 62.39],
    SE3: [18.07, 59.33], SE4: [13, 55.6], DK1: [9.9, 56.16], DK2: [12.57, 55.68], FI: [25, 62], GB: [-1.5, 53.4], NL: [5.3, 52.2], BE: [4.7, 50.8], FR: [2.5, 46.6],
    AT: [14.4, 47.5], CH: [8.2, 46.8], ES: [-3.7, 40.4], PL: [19.4, 52.1], 'DE-LU': [10.2, 51.15], 'IT-North': [10.2, 45.5], EE: [25, 58.7], LT: [24, 55.2], LV: [24.6, 56.9] };

  // Approximate centres that flow lines join (areas without a price dot of their own). They are references, not grid nodes.
  const AREAS = { DE: ['Germany', 10.2, 51.15], DK: ['Denmark', 10, 56], NO: ['Norway', 9.5, 61.5], SE: ['Sweden', 16, 61.5], IT: ['Italy', 12.5, 42.8], PT: ['Portugal', -8, 39.6], IE: ['Ireland', -8, 53.2],
    LU: ['Luxembourg', 6.1, 49.75], CZ: ['Czechia', 15.4, 49.8], SK: ['Slovakia', 19.5, 48.7], HU: ['Hungary', 19.4, 47.2], SI: ['Slovenia', 14.8, 46.1], HR: ['Croatia', 16.4, 45.4], BA: ['Bosnia and Herzegovina', 17.8, 44.2],
    RS: ['Serbia', 20.8, 44.2], ME: ['Montenegro', 19.3, 42.8], XK: ['Kosovo', 20.9, 42.6], MK: ['North Macedonia', 21.7, 41.6], AL: ['Albania', 20.1, 41.1], GR: ['Greece', 22.5, 39.4], BG: ['Bulgaria', 25.3, 42.7], RO: ['Romania', 25, 45.9],
    MD: ['Moldova', 28.5, 47.2], UA: ['Ukraine', 31.2, 48.8], TR: ['Türkiye', 35, 39.1], RU: ['Russia', 37.6, 55.7], BY: ['Belarus', 28, 53.5], MT: ['Malta', 14.4, 35.9] };
  const AREA_NAMES = { GB: 'Great Britain', NL: 'Netherlands', BE: 'Belgium', FR: 'France', AT: 'Austria', CH: 'Switzerland', ES: 'Spain', PL: 'Poland', EE: 'Estonia', LT: 'Lithuania', LV: 'Latvia', FI: 'Finland' };
  const areaAt = k => AREAS[k] ? AREAS[k].slice(1) : ZONES[k], areaName = k => AREAS[k] ? AREAS[k][0] : AREA_NAMES[k] || k;
  // Reservoir circles sit in each zone's hydro country, clear of the price dots
  const HYDRO_AT = { NO1: [9.3, 61.2], NO2: [7.5, 59.2], NO3: [9.2, 62.5], NO4: [15.3, 66.8], NO5: [6.9, 60.8] };
  const FLOW_MAX_AGE = 72 * 3600e3;   // the same limit as the overview map: older measurements are not drawn
  const when = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
  // a gentle arc, so lines that share an end stay apart; it always bends to the right of the flow's direction
  function arc(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], m = [(a[0] + b[0]) / 2 + dy * 0.14, (a[1] + b[1]) / 2 - dx * 0.09], out = [];
    for (let i = 1; i < 24; i++) { const t = i / 24, u = 1 - t; out.push([u * u * a[0] + 2 * u * t * m[0] + t * t * b[0], u * u * a[1] + 2 * u * t * m[1] + t * t * b[1]]); }
    return out;
  }

  // ------------------------------------------------------------------ JSON adapters: file -> {features, attribution}
  const pt = (c, p) => Array.isArray(c) && c.length === 2 && c.every(isFinite) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90 ? { type: 'Feature', properties: p, geometry: { type: 'Point', coordinates: c } } : null;
  const fc = fs => ({ type: 'FeatureCollection', features: fs.filter(Boolean) });
  const ADAPT = {
    pipes: async d => ({ data: { type: 'FeatureCollection', features: (d.features || []).map(f => ({ ...f, properties: { name: (f.properties || {}).pipeline_id, id: (f.properties || {}).pipeline_id } })) },
      attribution: d.attribution || 'Global Energy Monitor, Global Gas Infrastructure Tracker (CC BY 4.0)' }),
    nacei: async d => ({ data: fc(Object.values(d.rows || {}).flat().map(r => pt(r.geometry, { name: r.facility, kind: r.type || r.kind, owner: r.owner, country: r.country,
      cap: r.reported_capacity != null ? r.reported_capacity + ' ' + (r.capacity_unit || '') : null }))), attribution: d.attribution || 'NACEI 2017' }),
    dams: async d => ({ data: fc((d.rows || []).map(r => pt(r.geometry, { name: r.dam_name || r.reservoir_name || 'Barrier', kind: r.barrier_type, river: r.river, country: r.country, reservoir: r.reservoir_name }))),
      attribution: d.attribution || 'Global Dam Watch v1.0 (CC BY 4.0)' }),
    us: async d => ({ data: fc((d.rows || []).map(r => pt(r.coordinates, { name: r.plant, kind: r.technology, mw: r.nameplate_mw, owner: r.entity, state: r.state }))),
      attribution: 'U.S. EIA, Preliminary Monthly Electric Generator Inventory (EIA-860M)' }),
    uk: async d => ({ data: fc((d.rows || []).map(r => pt(r.geometry, { name: r.name, kind: r.technology, mw: r.reported_mw, status: r.status_short || r.status, region: r.region }))),
      attribution: d.attribution || 'DESNZ REPD (Open Government Licence)' }),
    nve: async d => ({ data: fc((d.rows || []).flatMap(r => (r.points || []).slice(0, 1).map(p => pt(p, { name: r.name, kind: r.type, status: r.status, place: r.location })))),
      attribution: d.attribution || 'NVE (NLOD)' }),
    dc: async d => { const names = Object.fromEntries((d.countries || []).map(c => [c[0], c[1]]));
      return { data: fc((d.rows || []).map(r => pt([r[0], r[1]], { name: r[2] || (r[3] ? r[3] + ' data centre' : 'Unnamed data centre'), operator: r[3], kind: 'Data centre', country: names[r[4]], area: r[5] }))),
        attribution: d.attribution || '\u00a9 OpenStreetMap contributors (ODbL)' }; },
    // town or region references reviewed in atlas-manufacturing.js (one table, joined on id + place + country), not factory sites
    mfg: async d => { let places = {};
      try { const t = await fetch('atlas-manufacturing.js').then(r => r.text()); const a = t.indexOf('const PLACES={'), b = t.indexOf('\n};', a);
        if (a >= 0 && b > a) places = JSON.parse(t.slice(a + 13, b + 2)); } catch (e) { places = {}; }
      return { data: fc((d.rows || []).map(r => { const pl = places[r.id]; return pl && pl[0] === r.location && pl[1] === r.country
        ? pt(pl[2], { name: r.company + ' · ' + r.location, kind: r.equipment, status: r.status, target: r.target, place: pl[3] + ' reference, not the factory site' }) : null; })),
        attribution: 'Company announcements reviewed by Nordl; places from GeoNames (CC BY 4.0)' }; },
    // Statnett measures the Nordic and Baltic links zone by zone; every other European border comes from Energy-Charts.
    // A border that Statnett covers is not drawn a second time from Energy-Charts.
    flows: async d => { const en = await get('data/energy.json'), g = en && en.grid, now = Date.now(), rows = [], covered = new Set(), seen = new Set();
      const land = z => z === 'EN' ? 'GB' : /^(NO|SE|DK)[0-9]$/.test(z) ? z.slice(0, 2) : z, pair = (a, b) => [a, b].sort().join('-');
      if (g && g.flows && now - Date.parse(g.checkedAt) < FLOW_MAX_AGE) g.flows.forEach(f => {
        if (f.mw == null) return; const a = f.from === 'EN' ? 'GB' : f.from, b = f.to === 'EN' ? 'GB' : f.to;   // Statnett's 'EN' is England
        covered.add(pair(land(a), land(b))); rows.push(f.mw < 0 ? [b, a, -f.mw, g.checkedAt, 'Statnett'] : [a, b, f.mw, g.checkedAt, 'Statnett']); });
      Object.entries(d.flows || {}).forEach(([k, f]) => { const L = f.latest; if (!L || !L.byNeighbourMw || now - Date.parse(L.timeUtc) > FLOW_MAX_AGE) return;
        (f.neighbours || []).forEach(n => { const mw = L.byNeighbourMw[n.id]; if (!n.code || mw == null) return;
          const key = pair(k, n.code); if (covered.has(key) || seen.has(key)) return; seen.add(key);
          rows.push(mw > 0 ? [n.code, k, mw, L.timeUtc, 'Energy-Charts'] : [k, n.code, -mw, L.timeUtc, 'Energy-Charts']); }); });
      const lines = rows.filter(r => areaAt(r[0]) && areaAt(r[1])).sort((a, b) => a[2] - b[2]).map(([a, b, v, t, src]) => { const mw = Math.round(Math.abs(v));
        return { type: 'Feature', geometry: { type: 'LineString', coordinates: arc(areaAt(a), areaAt(b)) },
          properties: { name: areaName(a) + (mw ? ' → ' : ' – ') + areaName(b), from: a, to: b, flow: mw, label: fmt(mw) + ' MW', time: when(t), src } }; });
      // arrow and label sit on one midpoint: placed along the line, MapLibre repeats them in every tile the line crosses
      const north = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI;
      const mid = lines.map(f => { const c = f.geometry.coordinates, i = c.length >> 1, p = c[i - 1], q = c[i + 1];
        return pt(c[i], { ...f.properties, turn: -Math.atan2(north(q[1]) - north(p[1]), q[0] - p[0]) * 180 / Math.PI }); });
      return { data: fc(lines), mid: fc(mid), partial: !g,
        attribution: 'Power flows: Statnett; Energy-Charts.info (Fraunhofer ISE), CC BY 4.0' }; },
    reservoirs: async d => { const R = d.reservoirs || {};
      return { data: fc(Object.entries(R.zones || {}).map(([z, r]) => HYDRO_AT[z] && r.fill != null ? pt(HYDRO_AT[z], { name: z + ' reservoirs', zone: z, fill: r.fill * 100, vs: r.vsNormal != null ? r.vsNormal * 100 : null,
          normal: r.normal != null ? r.normal * 100 : null, change: r.change != null ? r.change * 100 : null, twh: r.twh, cap: r.capacityTwh, week: R.week, year: R.year, label: Math.round(r.fill * 100) + '%' }) : null)),
        attribution: 'Reservoir levels: NVE (NLOD)' }; },
    price: async d => { const rows = [];
      (d.europe || []).forEach(z => { if (!z.stale && z.startsUtc && ZONES[z.zone]) { const i = nowIndex(z.startsUtc); if (i >= 0 && z.cents[i] != null) rows.push([z.zone, z.name, z.cents[i] * 10, z.priceSource]); } });
      (d.zones || []).forEach(z => { const t = z.today; if (!z.stale && t && t.hourStartsUtc && ZONES[z.zone]) { const i = nowIndex(t.hourStartsUtc); if (i >= 0 && t.eur[i] != null) rows.push([z.zone, z.label, t.eur[i] * 1000, z.displaySource]); } });
      return { data: fc(rows.map(([zone, name, eur, src]) => pt(ZONES[zone], { name: zone + (name ? ' · ' + name : ''), zone, eur: Math.round(eur), label: '€' + Math.round(eur), src }))),
        attribution: 'Day-ahead prices: Energy-Charts / SMARD.de, Nord Pool via Hva koster strømmen and Elpriset just nu' }; }
  };
  function nowIndex(starts) { const now = Date.now(); let k = -1; starts.forEach((s, i) => { if (Date.parse(s) <= now) k = i; }); return k; }

  // ------------------------------------------------------------------ state
  const st = { base: 'dark', proj: 'globe', on: new Set(CAT.flatMap(g => g.items).filter(i => i.on).map(i => i.id)), json: {}, tiles: null,
    minKv: 0, types: new Set(TYPES.map(t => t[0])), statuses: new Set(['operating', 'construction']), minMw: 0, search: null };
  let map;

  // ------------------------------------------------------------------ map layers
  function tileUrl(file) {
    const f = st.tiles && st.tiles.files && st.tiles.files[file]; return f && f.url ? 'pmtiles://' + f.url : null;
  }
  function addOverlays() {
    if (!map.getSource('dem')) map.addSource('dem', DEM);
    if (st.base === 'relief' || st.base === 'satellite') {
      if (!map.getLayer('hill')) map.addLayer({ id: 'hill', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': st.base === 'satellite' ? 0.25 : 0.45, 'hillshade-shadow-color': '#0b1620' } });
    }
    const grid = tileUrl('grid.pmtiles'), plants = tileUrl('plants.pmtiles');
    if (grid && !map.getSource('grid')) map.addSource('grid', { type: 'vector', url: grid, attribution: st.tiles.grid.attribution });
    if (plants && !map.getSource('plants')) map.addSource('plants', { type: 'vector', url: plants, attribution: st.tiles.plants.attribution });
    if (grid) {
      map.addLayer({ id: 'grid-glow', type: 'line', source: 'grid', 'source-layer': 'lines', filter: gridFilter(),
        paint: { 'line-color': KVCOL, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, ['*', KVW, 2.2], 10, ['*', KVW, 5]], 'line-blur': 4, 'line-opacity': st.base === 'dark' ? 0.28 : 0.12 } });
      const lw = ['interpolate', ['linear'], ['zoom'], 2, ['*', KVW, 0.45], 8, KVW, 14, ['*', KVW, 2.2]];
      map.addLayer({ id: 'grid', type: 'line', source: 'grid', 'source-layer': 'lines', filter: gridFilter('line'),
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': KVCOL, 'line-width': lw, 'line-opacity': 0.92 } });
      // underground and submarine cables: dashed (MapLibre cannot vary a dash pattern per feature, hence a layer of their own)
      map.addLayer({ id: 'grid-cable', type: 'line', source: 'grid', 'source-layer': 'lines', filter: gridFilter('cable'),
        paint: { 'line-color': KVCOL, 'line-width': lw, 'line-dasharray': [2, 1.5], 'line-opacity': 0.92 } });
      map.addLayer({ id: 'stations', type: 'circle', source: 'grid', 'source-layer': 'substations', minzoom: 4, filter: gridFilter(),
        paint: { 'circle-color': KVCOL, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 1.4, 9, 3, 14, 6], 'circle-stroke-color': '#06101a', 'circle-stroke-width': 0.8 } });
    }
    if (plants) {
      const r = ['sqrt', ['max', ['coalesce', ['get', 'mw'], 1], 1]];
      map.addLayer({ id: 'plants', type: 'circle', source: 'plants', 'source-layer': 'plants', filter: plantFilter(),
        paint: { 'circle-color': TYPECOL,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['min', 9, ['*', r, 0.08]], 5, ['min', 18, ['+', 1.5, ['*', r, 0.22]]], 10, ['min', 34, ['+', 3, ['*', r, 0.5]]]],
          'circle-opacity': ['match', ['get', 'status'], 'operating', 0.82, 'construction', 0.55, 0.3],
          'circle-stroke-color': TYPECOL, 'circle-stroke-width': ['match', ['get', 'status'], 'operating', 0, 1.2], 'circle-stroke-opacity': 0.9 } });
    }
    Object.keys(st.json).forEach(addJsonLayer);
    applyVisibility();
  }
  function gridFilter(cls) {
    const f = ['all'];
    if (cls) f.push(cls === 'cable' ? ['==', ['get', 'cls'], 'cable'] : ['!=', ['get', 'cls'], 'cable']);
    if (st.minKv) f.push(['>=', ['coalesce', ['get', 'kv'], 0], st.minKv]);
    return f;
  }
  function plantFilter() {
    const s = ['match', ['get', 'status'], 'operating', 'operating', 'construction', 'construction', 'planned', 'planned', 'retired', 'retired', 'other'];
    return ['all', ['in', ['get', 'type'], ['literal', [...st.types]]], ['in', s, ['literal', [...st.statuses]]], ['>=', ['coalesce', ['get', 'mw'], 0], st.minMw]];
  }
  function addJsonLayer(id) {
    const it = ITEMS[id], j = st.json[id]; if (!j || map.getLayer(id)) return;
    if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: j.data, attribution: j.attribution });
    if (it.geom === 'line') {
      map.addLayer({ id, type: 'line', source: id, paint: { 'line-color': it.color, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.8, 8, 2.2], 'line-opacity': 0.85 } });
    } else if (id === 'flows') {
      if (!map.hasImage('flow-arrow')) map.addImage('flow-arrow', arrowImage(), { pixelRatio: 2 });
      const w = ['interpolate', ['linear'], ['get', 'flow'], 0, 0.8, 500, 1.8, 2000, 3.6, 8000, 7], order = ['get', 'flow'];
      map.addLayer({ id: 'flows-case', type: 'line', source: id, layout: { 'line-cap': 'round', 'line-sort-key': order }, paint: { 'line-color': '#04101a', 'line-width': ['+', w, 2.4], 'line-opacity': 0.75 } });
      map.addLayer({ id, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-sort-key': order }, paint: { 'line-color': '#f4fbff', 'line-width': w, 'line-opacity': ['interpolate', ['linear'], ['get', 'flow'], 0, 0.45, 800, 0.95] } });
      if (!map.getSource('flows-mid')) map.addSource('flows-mid', { type: 'geojson', data: j.mid });
      map.addLayer({ id: 'flows-arrow', type: 'symbol', source: 'flows-mid', minzoom: 2.6, filter: ['>', ['get', 'flow'], 0], layout: { 'icon-rotate': ['get', 'turn'], 'icon-image': 'flow-arrow', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
        'icon-rotation-alignment': 'map', 'icon-size': ['interpolate', ['linear'], ['get', 'flow'], 0, 0.55, 2000, 0.95, 8000, 1.35] } });
      map.addLayer({ id: 'flows-label', type: 'symbol', source: 'flows-mid', minzoom: 4.2, layout: { 'symbol-sort-key': ['-', 0, order], 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-variable-anchor': ['left', 'right', 'bottom', 'top'], 'text-radial-offset': 1.1, 'text-justify': 'auto' },
        paint: { 'text-color': '#f4fbff', 'text-halo-color': '#04101a', 'text-halo-width': 1.6 } });
    } else if (id === 'reservoirs') {
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': ['case', ['==', ['get', 'vs'], null], '#8fa3b5', ['<', ['get', 'vs'], 0], '#ff9f5a', '#3ddbb0'],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 4, 3.5, 12, 6, 20], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.6, 'circle-opacity': 0.95 } });
      map.addLayer({ id: id + '-label', type: 'symbol', source: id, minzoom: 3.4, layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-allow-overlap': true }, paint: { 'text-color': '#06101a' } });
    } else if (id === 'price') {
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': ['interpolate', ['linear'], ['get', 'eur'], 0, '#3ddbb0', 80, '#ffd166', 160, '#ff8a3d', 260, '#ff4d6d'],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 3.5, 3.5, 9, 6, 15], 'circle-stroke-color': '#06101a', 'circle-stroke-width': 1.5, 'circle-opacity': 0.92 } });
      map.addLayer({ id: id + '-label', type: 'symbol', source: id, minzoom: 3.4, layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true },
        paint: { 'text-color': '#06101a' } });
    } else if (id === 'dc') {
      const big = ['interpolate', ['linear'], ['sqrt', ['coalesce', ['get', 'area'], 0]], 0, 1, 1000, 2.4];   // side length in metres of a square of that area
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': it.color, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['*', big, 1.8], 6, ['*', big, 3.6], 13, ['*', big, 7]],
        'circle-stroke-color': '#ffe3f0', 'circle-stroke-width': 0.6, 'circle-opacity': 0.85 } });
    } else {
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': it.color, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 2, 8, 4, 13, 7],
        'circle-stroke-color': '#06101a', 'circle-stroke-width': 0.8, 'circle-opacity': 0.9 } });
    }
    // live layers stay on top, whatever order the files arrive in: flows, then reservoirs, then prices
    ['flows', 'reservoirs', 'price'].flatMap(k => LAYER_IDS[k]).forEach(l => { if (map.getLayer(l)) map.moveLayer(l); });
  }
  function arrowImage() {   // a small arrowhead pointing along the line, drawn here so no icon file is needed
    const c = document.createElement('canvas'); c.width = c.height = 40; const x = c.getContext('2d');
    x.beginPath(); x.moveTo(36, 20); x.lineTo(8, 5); x.lineTo(15, 20); x.lineTo(8, 35); x.closePath();
    x.lineJoin = 'round'; x.lineWidth = 5; x.strokeStyle = '#04101a'; x.stroke(); x.fillStyle = '#ffffff'; x.fill();
    return x.getImageData(0, 0, 40, 40);
  }
  // A page left open keeps up with the site's data: live layers are read again every ten minutes while the tab is visible.
  async function refreshLive() {
    if (document.hidden) return;
    for (const id of Object.keys(st.json).filter(k => ITEMS[k].live)) {
      const d = await get(ITEMS[id].url); if (!d) continue;   // keep what is shown if a read fails
      try { const j = await ADAPT[id](d); if (!j.data.features.length || (j.partial && !st.json[id].partial)) continue; st.json[id] = j; const s = map.getSource(id); if (s) s.setData(j.data); const m = map.getSource(id + '-mid'); if (m) m.setData(j.mid); } catch { /* keep the last good data */ }
    }
    renderPanel();
  }
  const LAYER_IDS = { flows: ['flows-case', 'flows', 'flows-arrow', 'flows-label'], reservoirs: ['reservoirs', 'reservoirs-label'], grid: ['grid', 'grid-cable', 'grid-glow'], stations: ['stations'], plants: ['plants'], price: ['price', 'price-label'] };
  function applyVisibility() {
    CAT.flatMap(g => g.items).forEach(it => (LAYER_IDS[it.id] || [it.id]).forEach(l => { if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', st.on.has(it.id) ? 'visible' : 'none'); }));
  }
  async function ensureJson(id) {
    if (st.json[id] || ITEMS[id].kind !== 'json') return;
    status('Loading ' + ITEMS[id].name.toLowerCase() + '…');
    const d = await get(ITEMS[id].url);
    if (!d) { status(ITEMS[id].name + ' could not load.'); st.on.delete(id); renderPanel(); return; }
    try { st.json[id] = await ADAPT[id](d); } catch (e) { status(ITEMS[id].name + ' could not be read.'); st.on.delete(id); renderPanel(); return; }
    status('');
    // not isStyleLoaded(): it is false while tiles stream in, and the layer (live prices, for one) was then never added
    try { addJsonLayer(id); applyVisibility(); } catch { /* style not parsed yet: addOverlays adds it on style.load */ }
    renderPanel();
  }

  // ------------------------------------------------------------------ panel
  function renderPanel() {
    const counts = id => st.json[id] ? ` <span class="wm-n">${fmt(st.json[id].data.features.length)}</span>` : '';
    const tileOk = it => it.kind !== 'tiles' || tileUrl(it.file);
    $('#wmLayers').innerHTML = CAT.map(g => `<section class="wm-group"><h2>${esc(g.group)}</h2>${g.items.map(it => `
      <label class="wm-layer${tileOk(it) ? '' : ' off'}"><input type="checkbox" data-layer="${it.id}"${st.on.has(it.id) && tileOk(it) ? ' checked' : ''}${tileOk(it) ? '' : ' disabled'}>
        <span class="wm-sw" style="--c:${esc(it.color || (it.id === 'plants' ? '#ffd166' : '#ff8a3d'))}"></span><span>${esc(it.name)}${counts(it.id)}
        ${it.note ? `<small>${esc(tileOk(it) ? it.note : 'Worldwide tiles are being published; back shortly')}</small>` : ''}</span></label>
      ${it.id === 'grid' && tileOk(it) && st.on.has('grid') ? `<div class="wm-sub"><label>Voltage <select data-kv>${[[0, 'All'], [50, '50 kV+'], [110, '110 kV+'], [220, '220 kV+'], [380, '380 kV+']].map(([v, n]) => `<option value="${v}"${st.minKv === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <ul class="wm-legend">${KV.map(k => `<li><i style="background:${k[1]}"></i>${esc(k[2])}</li>`).join('')}<li><i class="dash"></i>cable</li></ul></div>` : ''}
      ${it.id === 'plants' && tileOk(it) && st.on.has('plants') ? `<div class="wm-sub"><div class="wm-chips">${TYPES.map(t => `<button type="button" class="wm-tchip${st.types.has(t[0]) ? ' on' : ''}" data-type="${t[0]}" aria-pressed="${st.types.has(t[0])}"><i style="background:${t[1]}"></i>${esc(t[2])}</button>`).join('')}</div>
        <div class="wm-chips">${STATUSES.map(s => `<button type="button" class="wm-tchip${st.statuses.has(s[0]) ? ' on' : ''}" data-status="${s[0]}" aria-pressed="${st.statuses.has(s[0])}">${esc(s[1])}</button>`).join('')}</div>
        <label>Size <select data-mw>${[[0, 'Any size'], [10, '10 MW+'], [100, '100 MW+'], [500, '500 MW+'], [1000, '1 GW+']].map(([v, n]) => `<option value="${v}"${st.minMw === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>` : ''}`).join('')}</section>`).join('')
      + (st.tiles ? `<p class="wm-note">Grid: OpenStreetMap via Overture ${esc(st.tiles.grid.release)} · Plants: GEM ${esc(st.tiles.plants.release)} (${fmt(st.tiles.plants.plants)} plants)</p>` : '');
    $('#wmLayers').querySelectorAll('[data-layer]').forEach(c => c.onchange = async () => {
      const id = c.dataset.layer; if (c.checked) st.on.add(id); else st.on.delete(id);
      if (c.checked) await ensureJson(id); applyVisibility(); renderPanel();
    });
    const kv = $('#wmLayers [data-kv]'); if (kv) kv.onchange = () => { st.minKv = +kv.value; [['grid', 'line'], ['grid-cable', 'cable'], ['grid-glow'], ['stations']].forEach(([l, c]) => map.getLayer(l) && map.setFilter(l, gridFilter(c))); };
    const mw = $('#wmLayers [data-mw]'); if (mw) mw.onchange = () => { st.minMw = +mw.value; if (map.getLayer('plants')) map.setFilter('plants', plantFilter()); };
    $('#wmLayers').querySelectorAll('[data-type],[data-status]').forEach(b => b.onclick = () => {
      const set = b.dataset.type ? st.types : st.statuses, k = b.dataset.type || b.dataset.status; set.has(k) ? set.delete(k) : set.add(k);
      if (map.getLayer('plants')) map.setFilter('plants', plantFilter()); renderPanel();
    });
  }

  // ------------------------------------------------------------------ details drawer
  const ROWS = {
    grid: p => [['Voltage', p.kv != null ? fmt(p.kv, p.kv < 10 ? 1 : 0) + ' kV' : 'not tagged'], ['Type', p.cls === 'cable' ? 'Cable (underground or submarine)' : 'Overhead line'], ['Operator', p.op]],
    stations: p => [['Voltage', p.kv != null ? fmt(p.kv, p.kv < 10 ? 1 : 0) + ' kV' : 'not tagged'], ['Kind', p.kind], ['Operator', p.op]],
    plants: p => [['Type', (TYPES.find(t => t[0] === p.type) || [0, 0, p.type])[2] + (p.tech ? ' · ' + p.tech : '')], ['Capacity', fmt(p.mw) + ' MW' + (p.mw_operating && p.mw_operating !== p.mw ? ` (${fmt(p.mw_operating)} MW operating)` : '')],
      ['Status', p.status], ['Units', p.units], ['First unit', p.start], ['Owner', p.owner], ['Country', p.country], ['Location', p.accuracy === 'approximate' ? 'approximate' : null],
      ['More', p.units == null ? 'Zoom in for owner, units and the GEM wiki page' : null]],
    flows: p => [['Power flow', fmt(p.flow) + ' MW'], ['Measured', p.time], ['Source', p.src], ['Line', 'joins area centres, not a cable route']],
    reservoirs: p => [['Filling', fmt(p.fill, 1) + ' %'], ['Normal for the week', p.normal != null ? fmt(p.normal, 1) + ' %' : null],
      ['Against normal', p.vs != null ? fmt(Math.abs(p.vs), 1) + ' points ' + (p.vs < 0 ? 'below' : 'above') : null], ['Change in a week', p.change != null ? (p.change > 0 ? '+' : p.change < 0 ? '−' : '') + fmt(Math.abs(p.change), 1) + ' points' : null],
      ['Stored', p.twh != null ? fmt(p.twh, 1) + ' of ' + fmt(p.cap, 1) + ' TWh' : null], ['Week', p.week + ', ' + p.year], ['Position', 'zone reference, not one reservoir']],
    price: p => [['Day-ahead price', fmt(p.eur) + ' €/MWh, this hour'], ['Source', p.src]],
    _: p => [['Type', p.kind], ['Capacity', p.mw != null ? fmt(p.mw, 1) + ' MW' : p.cap], ['Status', p.status], ['Owner', p.owner || p.operator], ['River', p.river],
      ['Reservoir', p.reservoir], ['Mapped area', p.area ? fmt(p.area) + ' m²' : null], ['Place', p.place || p.region || p.state || p.country], ['Target', p.target]]
  };
  const SRC = { grid: () => st.tiles.grid.attribution, stations: () => st.tiles.grid.attribution, plants: () => st.tiles.plants.attribution };
  function showInfo(f) {
    const id = f.layer.id.replace(/-(label|cable|arrow|case)$/, ''), p = f.properties || {}, rows = (ROWS[id] || ROWS._)(p).filter(r => r[1] != null && r[1] !== '');
    const name = p.name || (id === 'grid' ? (p.kv ? fmt(p.kv) + ' kV ' : '') + (p.cls === 'cable' ? 'cable' : 'power line') : id === 'stations' ? 'Substation' : ITEMS[id] ? ITEMS[id].name : 'Feature');
    const src = SRC[id] ? SRC[id]() : st.json[id] ? st.json[id].attribution : '';
    $('#wmInfo').innerHTML = `<button type="button" class="wm-x" aria-label="Close details">×</button><p class="wm-kicker">${esc(ITEMS[id] ? ITEMS[id].name : '')}</p><h2>${esc(name)}</h2>
      <dl>${rows.map(r => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl>
      ${p.wiki && /^https:\/\/www\.gem\.wiki\//.test(p.wiki) ? `<p><a href="${esc(p.wiki)}" target="_blank" rel="noopener">GEM wiki page</a></p>` : ''}
      <p class="wm-src">Source: ${esc(src)}</p>`;
    $('#wmInfo').hidden = false; $('#wmInfo .wm-x').onclick = closeInfo;
    document.body.classList.add('wm-detail'); document.body.classList.remove('wm-open'); panelState();   // one sheet at a time on a phone
  }

  // ------------------------------------------------------------------ search (plants list loaded on first use, plus loaded layers)
  async function searchIndex() {
    if (st.search) return st.search;
    const f = st.tiles && st.tiles.files && st.tiles.files['plants-search-v1.json'];
    const d = f && f.url ? await get(f.url) : null;
    st.search = d && d.rows ? d.rows.map(r => ({ name: r[1], sub: `${r[3]} · ${fmt(r[5])} MW · ${r[2]}`, ll: [r[6], r[7]], z: 10, key: (r[1] + ' ' + r[2]).toLowerCase() })) : [];
    return st.search;
  }
  function jsonHits(q) {
    const out = [];
    Object.entries(st.json).forEach(([id, j]) => j.data.features.forEach(f => { const n = f.properties && f.properties.name;
      if (n && f.geometry.type === 'Point' && String(n).toLowerCase().includes(q)) out.push({ name: n, sub: ITEMS[id].name, ll: f.geometry.coordinates, z: 10 }); }));
    return out;
  }
  function bindSearch() {
    const box = $('#wmFind'), list = $('#wmHits'); let hits = [], t;
    const go = h => { map.flyTo({ center: h.ll, zoom: h.z, essential: true }); list.hidden = true; };
    box.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
      const q = box.value.trim().toLowerCase(); if (q.length < 3) { list.hidden = true; return; }
      const idx = await searchIndex(); hits = idx.filter(h => h.key.includes(q)).slice(0, 8).concat(jsonHits(q).slice(0, 4));
      list.innerHTML = hits.length ? hits.map((h, i) => `<li role="option" data-i="${i}" tabindex="-1"><b>${esc(h.name)}</b><small>${esc(h.sub)}</small></li>`).join('') : '<li class="none">No match in the loaded layers</li>';
      list.hidden = false; list.querySelectorAll('[data-i]').forEach(li => li.onclick = () => go(hits[+li.dataset.i]));
    }, 180); };
    box.onkeydown = e => { if (e.key === 'Enter' && hits[0]) go(hits[0]); if (e.key === 'Escape') list.hidden = true; };
  }

  // ------------------------------------------------------------------ start
  function setBase(b) {
    st.base = b;
    document.querySelectorAll('[data-base]').forEach(x => { const on = x.dataset.base === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    map.setStyle(BASES[b]);
  }
  function setProj(p) {
    st.proj = p;
    document.querySelectorAll('[data-proj]').forEach(x => { const on = x.dataset.proj === p; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    // isStyleLoaded() is false while tiles still load, so a click then was ignored; apply now, or on the next style.load
    try { map.setProjection({ type: p }); } catch { /* style not parsed yet: the style.load handler applies st.proj */ }
  }
  // The panel starts open on a desktop (wm-closed hides it) and closed on a phone (wm-open shows it).
  const phone = matchMedia('(max-width: 760px)');
  function panelState() {
    const b = document.body.classList, open = phone.matches ? b.contains('wm-open') : !b.contains('wm-closed');
    $('.wm-panel-toggle').setAttribute('aria-expanded', open);
  }
  function closeInfo() { $('#wmInfo').hidden = true; document.body.classList.remove('wm-detail'); }
  function bindPanel() {
    $('.wm-panel-toggle').onclick = () => {
      if (phone.matches) { closeInfo(); document.body.classList.toggle('wm-open'); } else document.body.classList.toggle('wm-closed');
      panelState();
    };
    phone.addEventListener('change', panelState); panelState();
  }
  async function start() {
    // ?show=dc opens the map with that layer over the grid only (links from the Data centres page)
    const show = new URLSearchParams(location.search).get('show'); if (ITEMS[show]) st.on = new Set(['grid', 'stations', show]);
    bindPanel();
    if (!window.maplibregl) { status('The map library could not load.'); return; }
    if (window.pmtiles) { const proto = new pmtiles.Protocol(); maplibregl.addProtocol('pmtiles', proto.tile); }
    st.tiles = await get('data/world-map/tiles-v1.json');
    const q = new URLSearchParams(location.search).get('tiles');   // local review of a tile build: ?tiles=http://127.0.0.1:PORT/
    if (q && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(q)) {
      const m = await get(q + 'manifest.json'); if (m) { Object.entries(m.files).forEach(([n, f]) => { f.url = q + n; }); st.tiles = m; }
    }
    map = new maplibregl.Map({ container: 'wmMap', style: BASES.dark, center: [14, 32], zoom: innerWidth < 760 ? 1.15 : 2.15, hash: 'map', attributionControl: { compact: true }, maxPitch: 70 });
    window.__wm = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    // desktop starts with the credits folded; a phone shows them until the map is first moved
    if (!phone.matches) map.once('load', () => { const a = document.querySelector('.maplibregl-ctrl-attrib'); if (a) a.classList.remove('maplibregl-compact-show'); });
    map.on('style.load', () => { map.setProjection({ type: st.proj }); addOverlays(); });
    setInterval(refreshLive, 600000);
    const clickable = () => ['plants', 'stations', 'grid', 'grid-cable', 'price', 'flows-arrow', ...Object.keys(st.json)].filter(l => map.getLayer(l));
    map.on('click', e => { const f = map.queryRenderedFeatures([[e.point.x - 4, e.point.y - 4], [e.point.x + 4, e.point.y + 4]], { layers: clickable() })[0]; if (f) showInfo(f); });
    map.on('mousemove', e => { map.getCanvas().style.cursor = map.queryRenderedFeatures(e.point, { layers: clickable() }).length ? 'pointer' : ''; });
    document.querySelectorAll('[data-base]').forEach(b => b.onclick = () => setBase(b.dataset.base));
    document.querySelectorAll('[data-proj]').forEach(b => b.onclick = () => setProj(b.dataset.proj));
    renderPanel(); bindSearch();
    for (const id of st.on) await ensureJson(id);
    if (!st.tiles) status('Worldwide grid and plant tiles are being published; the other layers work now.');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
