// World energy infrastructure map (map.html): one worldwide MapLibre globe with every layer we hold.
// Big layers (grid, power plants) come as PMTiles from data/world-map/tiles-v1.json; the rest are our published
// JSON files, loaded only when switched on. Every feature's details name its source.
// The files are read and prepared in the background (world-map-data.js); only the small live ones and the factories are read here.
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 0) => n == null || !isFinite(n) ? '–' : Number(n).toLocaleString('en-GB', { maximumFractionDigits: d, minimumFractionDigits: d });
  // null when it fails, or when no answer has begun after 20 seconds; a large file may take its time once it is on its way
  const get = async (u, as = 'json', answered) => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
    try { const r = await fetch(u, { cache: 'no-cache', signal: stop.signal }); clearTimeout(timer); if (answered) answered(r.status); return r.ok ? await r[as]() : null; } catch { return null; } finally { clearTimeout(timer); }
  };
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
  // How close the satellite picture can be used: from "soft" on it is coarse and the page says so, from "end" on there is none, instead of one flat colour
  const SAT = { soft: 8, end: 10.5, dot: 'about 500 m' };
  BASES.satellite.layers[1].maxzoom = SAT.end; BASES.satellite.layers[0].paint['background-color'] = ['step', ['zoom'], '#02060b', SAT.end, '#16232e'];
  // Closer in: Sentinel-2 cloudless by EOX, about 10 m a dot. Only the pictures from 2016 are free for every use (CC BY 4.0); those of later years are not, so the address is fixed.
  // Its public service promises nothing and may slow down or refuse: see watchS2
  const S2 = { from: 6, soft: 14, end: 16.5, dot: 'about 10 m' };
  BASES.satellite.sources.s2 = { type: 'raster', tileSize: 256, minzoom: 0, maxzoom: 14, tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg'],
    attribution: '<a href="https://cloudless.eox.at">EOxCloudless https://cloudless.eox.at</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 &amp; 2017), <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>' };
  BASES.satellite.layers.push({ id: 's2', type: 'raster', source: 's2', minzoom: S2.from, maxzoom: S2.end });
  const DEM = { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 12,
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
    attribution: 'Elevation: Mapzen Terrain Tiles (AWS Open Data)' };

  // ------------------------------------------------------------------ colours
  const KV = [['500+', '#ff4d6d', '500 kV and up'], ['300-499', '#ff8a3d', '300–499 kV'], ['200-299', '#ffd23f', '200–299 kV'],
    ['100-199', '#7bd88f', '100–199 kV'], ['50-99', '#4cc9f0', '50–99 kV'], ['<50', '#9aa8ba', 'under 50 kV'], ['unknown', '#6b7a8c', 'voltage not tagged']];
  const NVE_KV = [['#ff3131', '400–525 kV'], ['#1e6fdc', '200–399 kV'], ['#00a884', '100–199 kV'], ['#a87000', '32–99 kV']];   // the colours in NVE's own legend
  const KVCOL = ['match', ['get', 'band'], ...KV.flatMap(([k, c]) => [k, c]), '#6b7a8c'];
  const KVW = ['match', ['get', 'band'], '500+', 2.6, '300-499', 2.1, '200-299', 1.6, '100-199', 1.2, '50-99', 0.9, 0.7];
  const TYPES = [['solar', '#ffd84d', 'Solar'], ['wind', '#4fe3c1', 'Wind'], ['hydro', '#4aa8ff', 'Hydro'], ['gas', '#ff9a4d', 'Oil and gas'],   // as on the other maps (living-map.js)
    ['coal', '#c98a6a', 'Coal'], ['nuclear', '#ff6fc4', 'Nuclear'], ['bioenergy', '#9ad35a', 'Bioenergy'], ['geothermal', '#ef476f', 'Geothermal']];
  const TYPECOL = ['match', ['get', 'type'], ...TYPES.flatMap(([k, c]) => [k, c]), '#9aa8ba'];
  const STATUSES = [['operating', 'Operating'], ['construction', 'Under construction'], ['planned', 'Planned'], ['retired', 'Retired'],
    ['other', 'Shelved, cancelled or mothballed']];

  const LEVELS = [['Advanced', '#c4f5ea'], ['Secondary', '#4fb0ae'], ['Primary', '#2c6e7f']];   // wastewater treatment, one hue: lighter = cleaner

  const CANALS = [['ship', '#8fd0ff', 'Ship canal'], ['boat', '#4d8dff', 'Open to boats'], ['', '#3560a8', 'Other or not stated']];

  // ------------------------------------------------------------------ layer catalogue
  // kind: tiles = from the PMTiles manifest; json = our own file, loaded on first use and turned into GeoJSON
  // A script can get lost on the way. What needs it is then left out and named in the line over the map (sayLost); the rest works.
  // The Simulated map needs all four of its scripts
  const SIM = window.NordlSim && window.NordlFind && window.NordlReal && window.NordlResult ? window.NordlSim : null;
  const NO_PART = () => [!window.pmtiles && TILE_NAMES, !window.NordlOutages && 'Power outages now', !window.NordlLargeOutages && 'Large outages in Europe', !window.NordlOutageHistory && 'How often the power goes out', !SIM && 'the Simulated map'].filter(Boolean);
  const CAT = [
    { group: 'Electricity grid', items: [
      { id: 'grid', name: 'Power lines', on: true, kind: 'tiles', file: 'grid.pmtiles', note: 'Overhead lines and cables, coloured by voltage', legend: KV.map(k => [k[1], k[2]]) },
      { id: 'stations', name: 'Substations', kind: 'tiles', file: 'grid.pmtiles', note: 'Shown from zoom 4 (largest first)' },
      ...(window.NordlOutages ? [{ id: 'outages', name: 'Power outages now', kind: 'json', url: NordlOutages.URL, color: NordlOutages.COLORS.fault, live: true, note: 'Large parts of the UK and four grid companies in Norway, read every 15 minutes. Norway by municipality only. Finland is grey until its map can be read. No live source elsewhere' }] : []),
      ...(window.NordlLargeOutages ? [{ id: 'large', name: 'Large outages in Europe', kind: 'json', url: NordlLargeOutages.URL, color: NordlLargeOutages.COLORS.live, live: true, note: 'What companies report to ENTSO-E, read about every hour' }] : []),
      ...(window.NordlOutageHistory ? [{ id: 'cuthistory', mb: 0.3, name: 'How often the power goes out', kind: 'json', url: 'data/outage-history-v1.json', color: '#75baff', note: 'Sweden, Norway (2025) and the United States, per area, from the authorities. No figures for other places' }] : [])] },
    { group: 'Power plants', items: [
      { id: 'plants', name: 'Every power plant', on: true, kind: 'tiles', file: 'plants.pmtiles', note: 'Size = capacity; faded = not operating', legend: TYPES.map(t => [t[1], t[2]]) }] },
    { group: 'Oil and gas', items: [
      { id: 'pipes', mb: 1.0, name: 'Gas pipelines', kind: 'json', url: 'data/gem-gas-202511/gem-gas-pipeline-routes-202511-v1.geojson', color: '#ff9f1c', geom: 'line' },
      { id: 'refineries', name: 'Oil refineries', kind: 'json', url: 'data/world-map/refineries-v1.json', color: '#ff7b54', note: 'Size = crude capacity; hollow = capacity not reported. The source does not say which are closed' },
      { id: 'nacei', name: 'LNG and gas processing (N. America, 2017)', kind: 'json', url: 'data/nacei-oilgas-2017-v1.json', color: '#f4a261' }] },
    { group: 'Water', items: [
      { id: 'waterworks', mb: 0.7, name: 'Drinking-water works', one: 'Drinking-water works', kind: 'json', url: 'data/world-map/waterworks-v1.json', color: '#4cc9f0', note: 'Mapped in OpenStreetMap; coverage differs by country. Size = mapped area' },
      { id: 'wastewater', mb: 1.4, name: 'Wastewater treatment', one: 'Wastewater treatment plant', kind: 'json', url: 'data/world-map/wastewater-v1.json', color: '#c08552', note: 'Mapped in OpenStreetMap; coverage differs by country. Size = mapped area' },
      { id: 'hydrowaste', mb: 1.1, name: 'Wastewater: people served (2021)', one: 'Wastewater treatment plant', kind: 'json', url: 'data/world-map/hydrowaste-v1.json', color: '#4fb0ae',
        note: 'A research list. Size = people served, partly estimated; colour = treatment; faded = not operating. Positions can be off' },
      { id: 'desalination', name: 'Desalination plants', one: 'Desalination plant', kind: 'json', url: 'data/world-map/desalination-v1.json', color: '#f9f871', note: 'Only those marked or named so in OpenStreetMap: far from all' },
      { id: 'canals', name: 'Canals', one: 'Canal', kind: 'tiles', file: 'water.pmtiles', color: '#4d8dff', note: 'Long and ship canals first; zoom in for the rest. Ditches and drains are left out' },
      { id: 'towers', name: 'Water towers', one: 'Water tower', kind: 'tiles', file: 'water.pmtiles', color: '#d0a8ff', note: 'Zoomed out, one dot stands for several; every tower from zoom 9' },
      { id: 'pumping', mb: 0.6, name: 'Pumping stations', one: 'Pumping station', kind: 'json', url: 'data/world-map/pumping-v1.json', color: '#7ee787', note: 'Water and sewage, as mapped in OpenStreetMap; coverage differs by country' },
      { id: 'dams', mb: 0.7, name: 'Dams and river barriers', kind: 'json', url: 'data/gdw/gdw-barriers-v1.json', color: '#56cfe1' },
      { id: 'reservoirs', name: 'Reservoir levels, Norway', kind: 'json', url: 'data/energy.json', color: '#3ddbb0', live: true, note: 'Percent full by price zone, weekly. Orange = below normal, green = above' }] },
    { group: 'Country detail', items: [
      { id: 'us', mb: 1.1, name: 'United States: generators (EIA-860M)', kind: 'json', url: 'data/eia860m/operating-v1.json', color: '#90e0ef' },
      { id: 'uk', mb: 0.6, name: 'Great Britain: renewable projects (REPD)', kind: 'json', url: 'data/uk-repd-projects-v1.json', color: '#b5e48c' }] },
    { group: 'Norway in detail', items: [
      { id: 'nvestations', name: 'Hydro power stations (NVE)', kind: 'json', url: 'data/nve-stations-v1.json', color: '#5b9dff', note: 'Size = maximum output' },
      { id: 'magasin', name: 'Reservoir outlines', kind: 'json', url: 'data/nve-reservoirs-v1.json', color: '#58b9ff', geom: 'fill', opacity: 0.55, note: 'Simplified outlines; zoom in' },
      { id: 'catchments', name: 'Regulated catchments', kind: 'json', url: 'data/nve-catchments-v1.json', color: '#64c1a4', geom: 'fill', opacity: 0.14, note: 'Land that drains to regulated hydro power; simplified outlines' },
      { id: 'transfers', name: 'Water transfers', kind: 'json', url: 'data/hydro-transfer-network-v1.json', color: '#caa1f2', geom: 'line', dash: [2, 2], note: 'Which catchment feeds which; not tunnel routes' },
      { id: 'hydrology', name: 'River and lake stations', kind: 'json', url: 'data/hydapi-stations-v1.json', color: '#7fe0ff', live: true, note: 'Flow, level and water temperature. Bright = daily value published in the last week' },
      { id: 'nve', name: 'Hydro licensing records (NVE)', kind: 'json', url: 'data/energy-projects-v1.json', color: '#a0c4ff' },
      { id: 'nvegrid', name: 'Official power grid (NVE)', kind: 'raster', color: '#ff5a5a', note: 'A picture from NVE: more detail as you zoom in, no details on tap' },
      { id: 'topo', name: 'Topographic map (Kartverket)', kind: 'raster', color: '#cfe38a' }] },
    { group: 'Digital and industry', items: [
      { id: 'dc', name: 'Data centres', kind: 'json', url: 'data/world-map/data-centres-v1.json', color: '#ff5fa8', note: 'Sites mapped in OpenStreetMap; size = mapped area' },
      { id: 'mfg', name: 'Grid equipment factories', kind: 'json', url: 'data/grid-manufacturing-projects-v1.json', color: '#fee440' }] },
    { group: 'Live market (Europe)', items: [
      { id: 'flows', name: 'Power flows between areas', kind: 'json', url: 'data/europe-grid-v1.json', color: '#ffffff', live: true, note: 'Latest measured, or any of the last 24 hours. Arrows show direction, thicker = more power; not cable routes. Fainter = measured over 2 hours ago. Grey and broken = direction not confirmed' },
      { id: 'price', name: 'Day-ahead price by zone', kind: 'json', url: 'data/energy.json', color: '#f2a541', live: true }] },
    { group: 'Weather (Norway and Sweden)', items: [
      { id: 'weather', name: 'Temperature and wind', kind: 'json', url: 'data/energy.json', color: '#ffd166', live: true, note: 'Forecast for this hour in nine cities. The pointer shows where the wind blows to' },
      { id: 'snow', name: 'Snow water, five mountain points', kind: 'json', url: 'data/weather-geography-v1.json', color: '#ffffff', live: true, note: 'Modelled mm of water in the snow at single points' }] }
  ];
  // ready-made sets of layers; one takes the place of the one before. One that covers part of the world also moves the map there when it is looking elsewhere
  const VIEWS = [
    { id: 'grid', name: 'Power grid', layers: ['grid', 'stations', 'plants'] },
    { id: 'market', name: 'Prices and flows', layers: ['grid', 'flows', 'price'], area: [-11, 35, 32, 71], at: [11, 53], z: 3.3 },
    { id: 'water', name: 'Water', layers: ['dams', 'canals', 'waterworks'] },
    { id: 'oil', name: 'Oil and gas', layers: ['pipes', 'refineries', 'nacei'] },
    { id: 'outages', name: 'Power outages now', layers: ['grid', 'outages'], area: [-9, 49, 3, 61.5], at: [-2.6, 54.2], z: 4.9 },
    { id: 'large', name: 'Large outages (Europe)', layers: ['large'], area: [-11, 35, 32, 71], at: [13, 51], z: 3.4 },
    { id: 'weather', name: 'Nordic weather', layers: ['weather', 'snow', 'price'], area: [4, 54, 31, 72], at: [15, 63], z: 3.9 }];
  // layers with a file that runs out: when it is too old they say that we don't know
  const OUT = { ...(window.NordlOutages && { outages: NordlOutages }), ...(window.NordlLargeOutages && { large: NordlLargeOutages }) };
  const ITEMS = Object.fromEntries(CAT.flatMap(g => g.items).map(i => [i.id, i])), SETS = VIEWS.filter(v => v.layers.every(id => ITEMS[id]));
  const ZONES = { NO1: [10.75, 59.91], NO2: [8.0, 58.15], NO3: [10.4, 63.43], NO4: [18.96, 69.65], NO5: [5.32, 60.39], SE1: [22.15, 65.58], SE2: [17.31, 62.39],
    SE3: [18.07, 59.33], SE4: [13, 55.6], DK1: [9.9, 56.16], DK2: [11.3, 55], FI: [25, 62], GB: [-1.5, 53.4], NL: [5.3, 52.2], BE: [4.7, 50.8], FR: [2.5, 46.6],
    AT: [14.4, 47.5], CH: [8.2, 46.8], ES: [-3.7, 40.4], PL: [19.4, 52.1], 'DE-LU': [10.2, 51.15], 'IT-North': [10.2, 45.5], EE: [25, 58.7], LT: [24, 55.2], LV: [24.6, 56.9],
    'IT-Centre-North': [11.25, 43.8], 'IT-Centre-South': [13.2, 41.7], 'IT-South': [16.2, 40.9], 'IT-Calabria': [16.4, 39], 'IT-Sicily': [14.1, 37.5], 'IT-Sardinia': [9, 40.1] };

  // Approximate centres that flow lines join. They are references, not grid nodes. A country that is one price zone has its price here too.
  const AREAS = { DE: ['Germany', 10.2, 51.15], DK: ['Denmark', 10, 56], NO: ['Norway', 9.5, 61.5], SE: ['Sweden', 16, 61.5], IT: ['Italy', 12.5, 42.8], PT: ['Portugal', -8, 39.6], IE: ['Ireland', -8, 53.2],
    LU: ['Luxembourg', 6.1, 49.75], CZ: ['Czechia', 15.4, 49.8], SK: ['Slovakia', 19.5, 48.7], HU: ['Hungary', 19.4, 47.2], SI: ['Slovenia', 14.8, 46.1], HR: ['Croatia', 16.4, 45.4], BA: ['Bosnia and Herzegovina', 17.8, 44.2],
    RS: ['Serbia', 20.8, 44.2], ME: ['Montenegro', 19.3, 42.8], XK: ['Kosovo', 20.9, 42.6], MK: ['North Macedonia', 21.7, 41.6], AL: ['Albania', 20.1, 41.1], GR: ['Greece', 22.5, 39.4], BG: ['Bulgaria', 25.3, 42.7], RO: ['Romania', 25, 45.9],
    MD: ['Moldova', 28.5, 47.2], UA: ['Ukraine', 31.2, 48.8], TR: ['Türkiye', 35, 39.1], RU: ['Russia', 37.6, 55.7], BY: ['Belarus', 28, 53.5], MT: ['Malta', 14.4, 35.9], CY: ['Cyprus', 33.1, 35.1] };
  const AREA_NAMES = { GB: 'Great Britain', NL: 'Netherlands', BE: 'Belgium', FR: 'France', AT: 'Austria', CH: 'Switzerland', ES: 'Spain', PL: 'Poland', EE: 'Estonia', LT: 'Lithuania', LV: 'Latvia', FI: 'Finland' };
  const areaAt = k => AREAS[k] ? AREAS[k].slice(1) : ZONES[k], areaName = k => AREAS[k] ? AREAS[k][0] : AREA_NAMES[k] || k;
  const ONE_ZONE = ['PT', 'IE-SEM', 'CZ', 'SK', 'HU', 'SI', 'HR', 'RS', 'ME', 'MK', 'AL', 'GR', 'BG', 'RO', 'XK', 'CY'], priceAt = k => ZONES[k] || areaAt(k === 'IE-SEM' ? 'IE' : k);
  // Reservoir circles sit in each zone's hydro country, clear of the price dots
  const HYDRO_AT = { NO1: [9.3, 61.2], NO2: [7.5, 59.2], NO3: [9.2, 62.5], NO4: [15.3, 66.8], NO5: [6.9, 60.8] };
  const FLOW_MAX_AGE = 72 * 3600e3;   // the same limit as the overview map: older measurements are not drawn
  const FLOW_OLD = 2 * 3600e3;        // older than this an arrow is fainter and says its age
  const when = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
  // a gentle arc, so lines that share an end stay apart; it always bends to the right of the flow's direction
  function arc(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], m = [(a[0] + b[0]) / 2 + dy * 0.14, (a[1] + b[1]) / 2 - dx * 0.09], out = [];
    for (let i = 1; i < 24; i++) { const t = i / 24, u = 1 - t; out.push([u * u * a[0] + 2 * u * t * m[0] + t * t * b[0], u * u * a[1] + 2 * u * t * m[1] + t * t * b[1]]); }
    return out;
  }

  // ------------------------------------------------------------------ the background reader (world-map-data.js)
  // A layer it prepares is held here as { count, attribution, data: an address }, never as a list of sites: MapLibre copies such a
  // list each time any layer or source is added, and that made the page stand still.
  const reader = { worker: null, inMap: null, asked: 0, open: new Map() };
  const DATA_JS = new URL('world-map-data.js?v=2', document.baseURI).href;
  function ask(what) {
    if (!reader.worker) {
      try { reader.worker = new Worker(DATA_JS); } catch { return Promise.resolve({ error: 'load' }); }
      reader.worker.onmessage = e => { const done = reader.open.get(e.data.n); reader.open.delete(e.data.n); if (done) done(e.data.answer); };
      reader.worker.onerror = () => { reader.worker = null; reader.open.forEach(done => done({ error: 'load' })); reader.open.clear(); };   // the next request starts it again
    }
    return new Promise(done => { reader.open.set(++reader.asked, done); reader.worker.postMessage({ n: reader.asked, ...what }); });
  }
  // one layer's data: { data, count, attribution, ... } or { error: 'load' | 'read' }
  async function readLayer(id) {
    if (ADAPT[id]) {
      let lost = false; const ask = (u, as) => get(u, as).then(x => { if (!x) lost = true; return x; });
      const d = await ask(ITEMS[id].url); if (!d && !OUT[id]) return { error: 'load' };   // no outage file: the layer itself says that we don't know
      try { const j = await ADAPT[id](d, ask); return { count: j.data.features.length, ...j, lost }; } catch { return { error: lost ? 'load' : 'read' }; }
    }
    if (!reader.inMap) reader.inMap = maplibregl.importScriptInWorkers(DATA_JS);
    try { await reader.inMap; } catch { reader.inMap = null; return { error: 'load' }; }
    return ask({ ask: 'load', id, url: ITEMS[id].url, keep: st.json[id] && st.json[id].data });
  }

  // ------------------------------------------------------------------ JSON adapters: file -> {data, attribution}
  const pt = (c, p) => Array.isArray(c) && c.length === 2 && c.every(isFinite) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90 ? { type: 'Feature', properties: p, geometry: { type: 'Point', coordinates: c } } : null;
  const fc = fs => ({ type: 'FeatureCollection', features: fs.filter(Boolean) });
  const ADAPT = {
    // town or region references reviewed in atlas-manufacturing.js (one table, joined on id + place + country), not factory sites
    mfg: async (d, ask) => { let places = {}; const t = await ask('atlas-manufacturing.js', 'text'); if (!t) throw Error('places');
      try { const a = t.indexOf('const PLACES={'), b = t.indexOf('\n};', a);
        if (a >= 0 && b > a) places = JSON.parse(t.slice(a + 13, b + 2)); } catch (e) { places = {}; }
      return { data: fc((d.rows || []).map(r => { const pl = places[r.id]; return pl && pl[0] === r.location && pl[1] === r.country
        ? pt(pl[2], { name: r.company + ' · ' + r.location, kind: r.equipment, status: r.status, target: r.target, place: pl[3] + ' reference, not the factory site' }) : null; })),
        attribution: 'Company announcements reviewed by Nordl; places from GeoNames (CC BY 4.0)' }; },
    // Statnett measures the Nordic and Baltic links zone by zone; every other European border comes from Energy-Charts, or from its backup
    // (d.backup: ENTSO-E, and Elexon for Great Britain) for a country Energy-Charts is hours behind on. A border is drawn once: Statnett, backup, Energy-Charts.
    flows: async (d, ask) => { const en = await ask('data/energy.json'), g = en && en.grid, now = Date.now(), rows = [], covered = new Set(), seen = new Set();
      const land = z => z === 'EN' ? 'GB' : /^(NO|SE|DK)[0-9]$/.test(z) ? z.slice(0, 2) : z, pair = (a, b) => [a, b].sort().join('-');
      if (g && g.flows && now - Date.parse(g.checkedAt) < FLOW_MAX_AGE) g.flows.forEach(f => {
        if (f.mw == null) return; const a = f.from === 'EN' ? 'GB' : f.from, b = f.to === 'EN' ? 'GB' : f.to;   // Statnett's 'EN' is England
        covered.add(pair(land(a), land(b))); rows.push(f.mw < 0 ? [b, a, -f.mw, g.checkedAt, 'Statnett'] : [a, b, f.mw, g.checkedAt, 'Statnett']); });
      // two sources that do not agree on the direction: a grey line without an arrow, and no second opinion drawn over it
      if (g && g.flowsUnconfirmed && now - Date.parse(g.checkedAt) < FLOW_MAX_AGE) g.flowsUnconfirmed.forEach(f => { const [a, b] = (f.areas || []).map(z => z === 'EN' ? 'GB' : z);
        if (!a || !b || f.mw == null) return; covered.add(pair(land(a), land(b))); rows.push([a, b, f.mw, g.checkedAt, 'Statnett', false, f.comparedWith || 'another source']); });
      [...backupFlows(d), ...Object.entries(d.flows || {})].forEach(([k, f]) => { const L = f.latest; if (!L || !L.byNeighbourMw || now - Date.parse(L.timeUtc) > FLOW_MAX_AGE) return;
        (f.neighbours || []).forEach(n => { const mw = L.byNeighbourMw[n.id]; if (!n.code || mw == null) return;
          const key = pair(k, n.code); if (covered.has(key) || seen.has(key)) return; seen.add(key);
          const src = flowSource(f, n), mean = !!f.source; rows.push(mw > 0 ? [n.code, k, mw, L.timeUtc, src, mean] : [k, n.code, -mw, L.timeUtc, src, mean]); }); });   // the backup holds hourly means
      return { ...flowsNow({ rows }), hist: flowHistory(d), partial: !g,
        attribution: 'Power flows: Statnett; Energy-Charts.info (Fraunhofer ISE), CC BY 4.0' + (backupFlows(d).length ? '; ENTSO-E Transparency Platform, CC BY 4.0; Contains BMRS data © Elexon Limited copyright and database right' : '') }; },
    reservoirs: async d => { const R = d.reservoirs || {};
      return { data: fc(Object.entries(R.zones || {}).map(([z, r]) => HYDRO_AT[z] && r.fill != null ? pt(HYDRO_AT[z], { name: z + ' reservoirs', zone: z, fill: r.fill * 100, vs: r.vsNormal != null ? r.vsNormal * 100 : null,
          normal: r.normal != null ? r.normal * 100 : null, change: r.change != null ? r.change * 100 : null, twh: r.twh, cap: r.capacityTwh, week: R.week, year: R.year, label: Math.round(r.fill * 100) + '%' }) : null)),
        attribution: 'Reservoir levels: NVE (NLOD)' }; },
    // atlas-wind-vectors.js checks every wind point (source, licence, range, times); the temperature is from the same forecast
    weather: async d => ({ data: fc(NordlWindVectors.normalize(d).map(w => { const t = d.weather[w.zone], old = w.stale || Math.abs(Date.now() - Date.parse(w.valid)) > 3 * 3600e3;
        const temp = typeof t.tempNow === 'number' ? t.tempNow : null, deg = temp == null ? '' : String(Math.round(temp)).replace('-', '−').replace(/^−0$/, '0') + '° · ';
        return pt(w.point, { name: w.place, zone: w.zone, temp, min: t.tempMin, max: t.tempMax, speed: w.speed, from: w.from, turn: w.to, time: when(w.valid), updated: when(w.updated), rain: t.precipMm, old: old ? 1 : 0, label: deg + Math.round(w.speed) + ' m/s' }); })),
      attribution: 'Weather: MET Norway (CC BY 4.0)' }),
    snow: async d => ({ data: fc((d.snow || []).filter(r => isFinite(r.value_mm) && r.value_mm >= 0 && r.date).map(r => pt(r.geometry, { name: r.id === 'Sjusjoen' ? 'Sjusjøen' : r.id, mm: r.value_mm, date: r.date, alt: r.altitude_m, stale: r.stale ? 1 : 0, label: Math.round(r.value_mm) + ' mm' }))),
      attribution: 'Snow model: NVE (NLOD)' }),
    ...Object.fromEntries(Object.entries(OUT).map(([id, o]) => [id, async (d, ask) => o.layer(await o.load(u => u === o.URL ? d : ask(u)))])),
    cuthistory: (d, ask) => NordlOutageHistory.layer(d, ask),
    price: async d => priceLayer(d)
  };
  // the latest rows as they are now: their age grows while the page is open, and past the limit they are not drawn
  function flowsNow(j) { const rows = j.rows.filter(r => Date.now() - Date.parse(r[3]) < FLOW_MAX_AGE), s = flowShapes(rows, true); return { ...j, rows, ...s, count: s.data.features.length }; }
  // The times behind the arrows that are drawn: words for the bar, and for the old ones
  const hoursOld = f => f.map(x => x.properties.old).filter(x => x != null), spanOf = h => { const a = Math.min(...h), b = Math.max(...h); return a === b ? `${a} hours` : `${a} to ${b} hours`; };
  function flowTimes() {
    const f = st.json.flows.data.features, t = f.map(x => x.properties.at); if (!t.length) return 'No measurement from the last 3 days';
    const a = when(Math.min(...t)), b = when(Math.max(...t)), day = a.split(', ')[0]; return 'Measured ' + (a === b ? a : `${a.replace(' UTC', '')} – ${b.startsWith(day + ',') ? b.slice(day.length + 2) : b}`);
  }
  function oldFlows() { const f = st.at == null && st.json.flows ? st.json.flows.data.features : [], h = hoursOld(f); return !h.length ? '' : h.length === f.length ? `All arrows are faint: ${spanOf(h)} old` : `Fainter arrows are ${spanOf(h)} old`; }
  // rows: [from, to, MW, time, source, true for an hourly mean]. live: also say how old each one is
  function flowShapes(rows, live) {
    const lines = rows.filter(r => areaAt(r[0]) && areaAt(r[1])).sort((a, b) => a[2] - b[2]).map(([a, b, v, t, src, hour, unsure]) => { const mw = Math.round(Math.abs(v)), age = Date.now() - Date.parse(t), old = live && age > FLOW_OLD ? Math.round(age / 3600e3) : null;
      return { type: 'Feature', geometry: { type: 'LineString', coordinates: arc(areaAt(a), areaAt(b)) },
        properties: { name: areaName(a) + (mw && !unsure ? ' → ' : ' – ') + areaName(b), from: a, to: b, flow: mw, at: Date.parse(t), label: (unsure ? 'direction not confirmed' : fmt(mw) + ' MW') + (old == null ? '' : ` · ${old} h ago`), ...(unsure ? { unsure } : {}), ...(old == null ? {} : { old }), time: hour ? hourText(Date.parse(t)) + ', hourly average' : when(t), src } }; });
    // arrow and label sit on one midpoint: placed along the line, MapLibre repeats them in every tile the line crosses
    const north = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI;
    const mid = lines.map(f => { const c = f.geometry.coordinates, i = c.length >> 1, p = c[i - 1], q = c[i + 1];
      return pt(c[i], { ...f.properties, turn: -Math.atan2(north(q[1]) - north(p[1]), q[0] - p[0]) * 180 / Math.PI }); });
    return { data: fc(lines), mid: fc(mid) };
  }
  const backupFlows = d => Object.entries((d.backup && d.backup.flows) || {}), flowSource = (f, n) => n.source || f.source || 'Energy-Charts';
  // The last 24 hours, country to country, from the hourly means in the same file: Energy-Charts first, its backup where that has no value. A border without a value in
  // an hour is left out of that hour, and an hour that fewer than half of the borders reported is not offered at all.
  function flowHistory(d) {
    const at = {};
    [...Object.entries(d.flows || {}), ...backupFlows(d)].forEach(([k, f]) => (f.hourly || []).forEach(row => { const t = Date.parse(row[0]), P = at[t] = at[t] || {};
      (f.neighbours || []).forEach((n, i) => { const mw = row[i + 1]; if (!n.code || mw == null) return; const key = [k, n.code].sort().join('-');
        const src = flowSource(f, n); if (!P[key]) P[key] = mw > 0 ? [n.code, k, mw, row[0], src, true] : [k, n.code, -mw, row[0], src, true]; }); }));
    const most = Math.max(0, ...Object.values(at).map(P => Object.keys(P).length));
    const hours = Object.keys(at).map(Number).filter(t => t > Date.now() - 27 * 3600e3 && Object.keys(at[t]).length >= most / 2).sort((a, b) => a - b).slice(-24);
    return { hours, at: Object.fromEntries(hours.map(t => [t, Object.values(at[t])])) };
  }
  // The price of each zone in one hour (t = null: the hour that runs now), as the overview reads it: the mean of the hour's quarters, from
  // yesterday's, today's or tomorrow's day, whichever holds the hour. Around midnight "today" in the file can still be yesterday.
  // Each day has its own source. A zone without a price for the hour is grey and named, never zero and never left out.
  function pricesAt(d, t) {
    const from = Math.floor((t == null ? Date.now() : t) / 3600e3) * 3600e3, out = {}, name = {};
    const read = (z, label, days, starts, vals, times, src) => { name[z.zone] = label; if (z.stale) return;
      days.forEach(y => { if (!y || !Array.isArray(y[starts]) || !Array.isArray(y[vals])) return;
        const a = y[vals].filter((v, i) => { const s = Date.parse(y[starts][i]); return v != null && isFinite(v) && s >= from && s < from + 3600e3; });
        if (a.length) out[z.zone] = { eur: a.reduce((x, v) => x + v, 0) / a.length * times, src: y.priceSource || src }; }); };
    (d.europe || []).forEach(z => read(z, z.name, [z.previousDay, z, z.nextDay], 'startsUtc', 'cents', 10, z.priceSource));
    // the Nordic files come second: where both have the hour there is one price, this one
    (d.zones || []).forEach(z => read(z, z.label, [z.yesterday, z.today, z.tomorrow], 'hourStartsUtc', 'eur', 1000, z.displaySource));
    return { out, name };
  }
  function priceShapes(d, t) {
    const { out, name } = pricesAt(d, t), all = [...new Set([...Object.keys(ZONES), ...ONE_ZONE, ...Object.keys(name)])], time = t == null ? 'this hour' : hourText(t), none = [], unplaced = [];
    const rows = all.filter(k => priceAt(k) || (out[k] && unplaced.push(k), false)).map(k => { const p = out[k], full = name[k] || areaName(k === 'IE-SEM' ? 'IE' : k); if (!p) none.push(full);
      return pt(priceAt(k), { name: k + (full !== k ? ' · ' + full : ''), zone: k, ...(p ? { eur: Math.round(p.eur) + 0, label: '€' + (Math.round(p.eur) + 0), src: p.src } : { label: '–' }), time }); });
    return { data: fc(rows.sort((a, b) => ('eur' in a.properties) - ('eur' in b.properties))), count: rows.length - none.length, none, unplaced };      // prices lie on top of the grey ones
  }
  function priceLayer(d) {
    const src = new Set(); (d.europe || []).forEach(z => [z.previousDay, z, z.nextDay].forEach(y => { if (y && !z.stale && (y.priceSource || z.priceSource)) src.add(y.priceSource || z.priceSource); }));
    (d.zones || []).forEach(z => { if (!z.stale && z.displaySource) src.add('Nord Pool via ' + z.displaySource); });
    return { ...priceShapes(d, null), raw: d, attribution: 'Day-ahead prices: ' + [...src].map(esc).join(', ') };
  }
  function noPrice() {
    const v = st.json.price && view('price'); if (!v) return '';
    return [v.none.length ? `No price for ${st.at == null ? 'this hour' : 'the chosen hour'} (grey): ${v.none.join(', ')}` : '', v.unplaced.length ? `Has a price, but no place on this map yet: ${v.unplaced.join(', ')}` : ''].filter(Boolean).join('. ');
  }
  const hourText = t => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) + ', ' + new Date(t).toISOString().slice(11, 16) + '–' + new Date(t + 3600e3).toISOString().slice(11, 16) + ' UTC';
  // what a layer shows at the selected time (st.at = null: the latest)
  function view(id) {
    const j = st.json[id]; if (st.at == null || !TIMED.includes(id)) return j;
    if (id === 'price') return priceShapes(j.raw, st.at);
    return flowShapes((j.hist && j.hist.at[st.at]) || []);
  }
  const TIMED = ['flows', 'price'];

  // ------------------------------------------------------------------ state
  const START = CAT.flatMap(g => g.items).filter(i => i.on).map(i => i.id), KEEP = 'nordl-map-layers';
  const st = { open: new Set(), base: 'dark', proj: 'globe', on: new Set(START), own: new Set(), json: {}, tiles: null,
    minKv: 0, types: new Set(TYPES.map(t => t[0])), statuses: new Set(['operating', 'construction']), minMw: 0, nveGrid: 'all', at: null, info: null };
  let map;

  // ------------------------------------------------------------------ map layers
  function tileUrl(file) {
    const f = st.tiles && st.tiles.files && st.tiles.files[file]; return f && f.url ? 'pmtiles://' + f.url : null;
  }
  // power lines, plants, canals and water towers: the lowest of our own layers, also when their list comes after the others
  let under = null;      // the top layer of the background map
  function addTiles() {
    const order = map.getStyle().layers.map(l => l.id), above = order[order.indexOf(under) + 1], add = l => { if (!map.getLayer(l.id)) map.addLayer(l, order.includes(under) ? above : undefined); };
    const grid = tileUrl('grid.pmtiles'), plants = tileUrl('plants.pmtiles'), water = tileUrl('water.pmtiles');
    if (water && !map.getLayer('towers')) {
      if (!map.getSource('water')) map.addSource('water', { type: 'vector', url: water, attribution: st.tiles.water.attribution });
      const wide = ['match', ['get', 'use'], 'ship', 1.8, 'boat', 1.2, 0.8];
      add({ id: 'canals', type: 'line', source: 'water', 'source-layer': 'canals', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['match', ['get', 'use'], 'ship', CANALS[0][1], 'boat', CANALS[1][1], CANALS[2][1]], 'line-width': ['interpolate', ['linear'], ['zoom'], 1, ['*', wide, 0.6], 6, wide, 13, ['*', wide, 2.6]], 'line-opacity': 0.9 } });
      add({ id: 'towers', type: 'circle', source: 'water', 'source-layer': 'towers',
        paint: { 'circle-color': ITEMS.towers.color, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, 0.8, 6, 1.5, 10, 3.2, 14, 6], 'circle-stroke-color': '#06101a', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 6, 0, 9, 0.8] } });
    }
    if (grid && !map.getSource('grid')) map.addSource('grid', { type: 'vector', url: grid, attribution: st.tiles.grid.attribution });
    if (plants && !map.getSource('plants')) map.addSource('plants', { type: 'vector', url: plants, attribution: st.tiles.plants.attribution });
    if (grid && !map.getLayer('stations')) {
      add({ id: 'grid-glow', type: 'line', source: 'grid', 'source-layer': 'lines', filter: gridFilter(),
        paint: { 'line-color': KVCOL, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, ['*', KVW, 2.2], 10, ['*', KVW, 5]], 'line-blur': 4, 'line-opacity': st.base === 'dark' ? 0.28 : 0.12 } });
      const lw = ['interpolate', ['linear'], ['zoom'], 2, ['*', KVW, 0.45], 8, KVW, 14, ['*', KVW, 2.2]];
      add({ id: 'grid', type: 'line', source: 'grid', 'source-layer': 'lines', filter: gridFilter('line'),
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': KVCOL, 'line-width': lw, 'line-opacity': 0.92 } });
      // underground and submarine cables: dashed (MapLibre cannot vary a dash pattern per feature, hence a layer of their own)
      add({ id: 'grid-cable', type: 'line', source: 'grid', 'source-layer': 'lines', filter: gridFilter('cable'),
        paint: { 'line-color': KVCOL, 'line-width': lw, 'line-dasharray': [2, 1.5], 'line-opacity': 0.92 } });
      add({ id: 'stations', type: 'circle', source: 'grid', 'source-layer': 'substations', minzoom: 4, filter: gridFilter(),
        paint: { 'circle-color': KVCOL, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 1.4, 9, 3, 14, 6], 'circle-stroke-color': '#06101a', 'circle-stroke-width': 0.8 } });
    }
    if (plants && !map.getLayer('plants')) {
      const r = ['sqrt', ['max', ['coalesce', ['get', 'mw'], 1], 1]];
      // a light around each plant from afar; close in, only the plain circle
      add({ id: 'plants-glow', type: 'circle', source: 'plants', 'source-layer': 'plants', maxzoom: 9, filter: plantFilter(), paint: { 'circle-color': TYPECOL, 'circle-blur': 1,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['min', 14, ['+', 1.5, ['*', r, 0.13]]], 5, ['min', 30, ['+', 3.5, ['*', r, 0.36]]], 9, ['min', 50, ['+', 6, ['*', r, 0.7]]]],
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 0, ['match', ['get', 'status'], 'operating', 0.55, 0.08], 7, ['match', ['get', 'status'], 'operating', 0.4, 0.06], 9, 0] } });
      add({ id: 'plants', type: 'circle', source: 'plants', 'source-layer': 'plants', filter: plantFilter(),
        paint: { 'circle-color': TYPECOL,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['min', 6, ['+', 0.4, ['*', r, 0.045]]], 5, ['min', 14, ['+', 1.2, ['*', r, 0.15]]], 10, ['min', 34, ['+', 3, ['*', r, 0.5]]]],
          'circle-opacity': ['match', ['get', 'status'], 'operating', 0.82, 'construction', 0.55, 0.3],
          'circle-stroke-color': TYPECOL, 'circle-stroke-width': ['match', ['get', 'status'], 'operating', 0, 1.2], 'circle-stroke-opacity': 0.9 } });
    }
  }
  function addOverlays() {
    if (!map.getSource('dem')) map.addSource('dem', DEM);
    // lines and plants lie under the names of the background map, so that the names can be read
    const ground = () => map.getStyle().layers.map(l => l.id), first = ground().find(id => /^(place|label)_/.test(id));
    if (st.base === 'relief' || st.base === 'satellite') {
      if (!map.getLayer('hill')) map.addLayer({ id: 'hill', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': st.base === 'satellite' ? 0.25 : 0.45, 'hillshade-shadow-color': '#0b1620' } }, first);
    }
    { const L = ground(), i = first ? L.indexOf(first) : L.length; under = L[i - 1]; } addTiles();
    Object.keys(st.json).forEach(addJsonLayer);
    RASTERS.forEach(id => { if (st.on.has(id)) addRaster(id); });
    if (SIM) SIM.add();
    if (window.NordlMap3D) NordlMap3D.add();
    applyVisibility();
  }
  const sift = () => ['plants', 'plants-glow'].forEach(l => map.getLayer(l) && map.setFilter(l, plantFilter()));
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
    // no circle-sort-key with many different values: MapLibre then draws every site in a call of its own, 60,000 for one frame.
    // world-map-data.js puts the sites in drawing order instead.
    const v = view(id); if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: v.data, attribution: j.attribution });
    if (it.geom === 'fill') {
      map.addLayer({ id, type: 'fill', source: id, paint: { 'fill-color': it.color, 'fill-opacity': it.opacity } });
      map.addLayer({ id: id + '-edge', type: 'line', source: id, paint: { 'line-color': it.color, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.3, 9, 1.1], 'line-opacity': 0.85 } });
    } else if (it.geom === 'line') {
      map.addLayer({ id, type: 'line', source: id, paint: { ...(it.dash ? { 'line-dasharray': it.dash } : {}), 'line-color': it.color, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.8, 8, 2.2], 'line-opacity': 0.85 } });
    } else if (id === 'flows') {
      if (!map.hasImage('flow-arrow')) map.addImage('flow-arrow', arrowImage(), { pixelRatio: 2 });
      const w = ['interpolate', ['linear'], ['get', 'flow'], 0, 0.8, 500, 1.8, 2000, 3.6, 8000, 7], old = (a, b) => ['case', ['has', 'old'], a, b], order = ['-', ['get', 'flow'], old(1e6, 0)];   // the old ones lie under the fresh ones
      map.addLayer({ id: 'flows-case', type: 'line', source: id, layout: { 'line-cap': 'round', 'line-sort-key': order }, paint: { 'line-color': '#04101a', 'line-width': ['+', w, 2.4], 'line-opacity': old(0.3, 0.75) } });
      map.addLayer({ id: 'flows-unsure', type: 'line', source: id, filter: ['has', 'unsure'], paint: { 'line-color': '#9aa8ba', 'line-opacity': old(0.5, 1), 'line-width': ['max', 2, w], 'line-dasharray': [2, 1.5] } });
      map.addLayer({ id, type: 'line', source: id, filter: ['!', ['has', 'unsure']], layout: { 'line-cap': 'round', 'line-sort-key': order }, paint: { 'line-color': old('#a9bccd', '#f4fbff'), 'line-width': w, 'line-opacity': ['interpolate', ['linear'], ['get', 'flow'], 0, old(0.35, 0.45), 800, old(0.45, 0.95)] } });
      if (!map.getSource('flows-mid')) map.addSource('flows-mid', { type: 'geojson', data: v.mid });
      map.addLayer({ id: 'flows-arrow', type: 'symbol', source: 'flows-mid', minzoom: 2.6, filter: ['all', ['!', ['has', 'unsure']], ['>', ['get', 'flow'], 0]], layout: { 'icon-rotate': ['get', 'turn'], 'icon-image': 'flow-arrow', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': order,
        'icon-rotation-alignment': 'map', 'icon-size': ['interpolate', ['linear'], ['get', 'flow'], 0, 0.55, 2000, 0.95, 8000, 1.35] }, paint: { 'icon-opacity': old(0.5, 1) } });
      map.addLayer({ id: 'flows-label', type: 'symbol', source: 'flows-mid', minzoom: 4.2, layout: { 'symbol-sort-key': ['-', 0, order], 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-variable-anchor': ['left', 'right', 'bottom', 'top'], 'text-radial-offset': 1.1, 'text-justify': 'auto' },
        paint: { 'text-color': old('#b9c7d4', '#f4fbff'), 'text-halo-color': '#04101a', 'text-halo-width': 1.6 } });
    } else if (id === 'reservoirs') {
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': ['case', ['==', ['get', 'vs'], null], '#8fa3b5', ['<', ['get', 'vs'], 0], '#ff9f5a', '#3ddbb0'],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 4, 3.5, 12, 6, 20], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.6, 'circle-opacity': 0.95 } });
      map.addLayer({ id: id + '-label', type: 'symbol', source: id, minzoom: 3.4, layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-allow-overlap': true }, paint: { 'text-color': '#06101a' } });
    } else if (id === 'price') {
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': ['case', ['has', 'eur'], ['interpolate', ['linear'], ['get', 'eur'], 0, '#3ddbb0', 80, '#ffd166', 160, '#ff8a3d', 260, '#ff4d6d'], NO_PRICE],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 3.5, 3.5, 7, 6, 8], 'circle-stroke-color': '#06101a', 'circle-stroke-width': 1.5, 'circle-opacity': 0.92 } });
      // closer, the price stands on a plate in its own colour that is as wide as the text; the circle is under it
      ['none', ...PLATES].forEach(eur => { if (!map.hasImage('price-' + eur)) map.addImage('price-' + eur, pricePlate(eur), { pixelRatio: 2, stretchX: [[18, 22]], stretchY: [[18, 22]], content: [10, 6, 30, 34] }); });
      map.addLayer({ id: id + '-label', type: 'symbol', source: id, minzoom: 3.4, layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 3.4, 11, 6, 13], 'text-allow-overlap': true, 'icon-allow-overlap': true,
        'icon-image': ['case', ['has', 'eur'], ['concat', 'price-', ['to-string', ['*', 20, ['round', ['/', ['max', 0, ['min', 260, ['get', 'eur']]], 20]]]]], 'price-none'], 'icon-text-fit': 'both', 'icon-text-fit-padding': [0, 1, 0, 1], 'symbol-z-order': 'source' },
        paint: { 'text-color': '#06101a' } });
    } else if (id === 'cuthistory') {
      NordlOutageHistory.addLayers(map, id);
    } else if (OUT[id]) {
      OUT[id].addLayers(map, id);
    } else if (id === 'nvestations') {
      const r = ['sqrt', ['max', ['coalesce', ['get', 'mw'], 0], 1]];
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': it.color, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, ['+', 0.8, ['*', r, 0.12]], 8, ['+', 2.5, ['*', r, 0.45]], 13, ['+', 5, ['*', r, 0.7]]],
        'circle-stroke-color': '#eaf3ff', 'circle-stroke-width': 0.8, 'circle-opacity': 0.85 } });
    } else if (id === 'hydrology') {
      map.addLayer({ id, type: 'circle', source: id, layout: { 'circle-sort-key': ['get', 'fresh'] }, paint: { 'circle-color': ['case', ['==', ['get', 'fresh'], 1], it.color, '#5d7385'],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, ['case', ['==', ['get', 'fresh'], 1], 2, 1.2], 9, 5, 13, 7], 'circle-stroke-color': '#06101a', 'circle-stroke-width': 0.8, 'circle-opacity': 0.92 } });
    } else if (id === 'weather') {
      if (!map.hasImage('wind-pointer')) map.addImage('wind-pointer', windImage(), { pixelRatio: 2 });
      if (!map.hasImage('wx-plate')) map.addImage('wx-plate', plateImage(), { pixelRatio: 2, stretchX: [[14, 26]], stretchY: [[14, 26]], content: [4, 4, 36, 36] });
      const size = ['interpolate', ['linear'], ['zoom'], 1, 0.45, 3.5, 0.9, 6, 1.35];
      // sits around the price dot of the same city: a temperature ring, a pointer outside it, and the numbers below
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': ['case', ['==', ['get', 'old'], 1], '#7d8b99', ['==', ['get', 'temp'], null], '#7d8b99', ['interpolate', ['linear'], ['get', 'temp'], -20, '#4f7dff', -5, '#8fc7ff', 5, '#eef2d8', 15, '#ffc857', 28, '#ff6b4a']],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 5.5, 3.5, 14.5, 6, 23], 'circle-stroke-color': '#06101a', 'circle-stroke-width': 1 } });
      map.addLayer({ id: 'weather-arrow', type: 'symbol', source: id, filter: ['>', ['get', 'speed'], 0], layout: { 'icon-image': 'wind-pointer', 'icon-size': size, 'icon-rotate': ['get', 'turn'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
      map.addLayer({ id: 'weather-label', type: 'symbol', source: id, minzoom: 3.2, layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': ['interpolate', ['linear'], ['zoom'], 3.5, ['literal', [0, 2.1]], 6, ['literal', [0, 3]]], 'text-allow-overlap': true,
        'icon-image': 'wx-plate', 'icon-text-fit': 'both', 'icon-text-fit-padding': [2, 6, 2, 6], 'icon-allow-overlap': true },
        paint: { 'text-color': '#ffffff', 'text-halo-color': '#04101a', 'text-halo-width': 1.8 } });
    } else if (id === 'snow') {
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': '#ffffff', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 3, 6, 9], 'circle-stroke-color': '#5b9dff', 'circle-stroke-width': 2 } });
      map.addLayer({ id: 'snow-label', type: 'symbol', source: id, minzoom: 3.2, layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'left', 'text-offset': [1, 0], 'text-allow-overlap': true }, paint: { 'text-color': '#ffffff', 'text-halo-color': '#04101a', 'text-halo-width': 1.8 } });
    } else if (id === 'refineries') {
      const none = ['==', ['get', 'bpd'], null], r = ['sqrt', ['/', ['coalesce', ['get', 'bpd'], 0], 1000]];   // 100,000 barrels a day = 10, the largest = 37
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': ['case', none, 'rgba(0,0,0,0)', it.color],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['+', 1.4, ['*', r, 0.13]], 5, ['+', 2.6, ['*', r, 0.32]], 11, ['+', 5, ['*', r, 0.6]]],
        'circle-stroke-color': ['case', none, it.color, '#2b0f06'], 'circle-stroke-width': ['case', none, 1.4, 0.8], 'circle-opacity': 0.88 } });
    } else if (id === 'hydrowaste') {
      const r = ['sqrt', ['/', ['coalesce', ['get', 'people'], 0], 1000]];   // 100,000 people = 10, 5 million = 71
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': ['match', ['get', 'level'], ...LEVELS.slice(0, 2).flat(), LEVELS[2][1]],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['+', 0.5, ['*', r, 0.06]], 5, ['+', 1.1, ['*', r, 0.2]], 10, ['+', 3.5, ['*', r, 0.45]]],
        'circle-stroke-color': '#06101a', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 3, 0, 6, 0.7],
        'circle-opacity': ['match', ['get', 'status'], ['Operational', 'Not Reported', 'Construction Completed'], 0.88, 0.35] } });
    } else if (id === 'waterworks' || id === 'wastewater' || id === 'desalination' || id === 'pumping') {
      const few = id === 'desalination', big = ['interpolate', ['linear'], ['sqrt', ['get', 'area']], 0, 1, 700, 2.6];   // side length in metres of a square of that area
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': it.color,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['*', big, few ? 2 : 0.55], 5, ['*', big, few ? 3.2 : 1.3], 9, ['*', big, few ? 4.5 : 3], 14, ['*', big, 6]],
        'circle-stroke-color': '#06101a', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, few ? 0.8 : 0, 8, 0.8], 'circle-opacity': 0.88 } });
    } else if (id === 'dc') {
      const big = ['interpolate', ['linear'], ['sqrt', ['coalesce', ['get', 'area'], 0]], 0, 1, 1000, 2.4];   // side length in metres of a square of that area
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': it.color, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['*', big, 1.8], 6, ['*', big, 3.6], 13, ['*', big, 7]],
        'circle-stroke-color': '#ffe3f0', 'circle-stroke-width': 0.6, 'circle-opacity': 0.85 } });
    } else {
      map.addLayer({ id, type: 'circle', source: id, paint: { 'circle-color': it.color, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 2, 8, 4, 13, 7],
        'circle-stroke-color': '#06101a', 'circle-stroke-width': 0.8, 'circle-opacity': 0.9 } });
    }
    orderLayers();
  }
  // Whatever order the files arrive in: pictures and areas lie under the lines and dots, live layers on top.
  const RASTERS = ['topo', 'nvegrid'], BELOW = ['topo', 'cuthistory', 'catchments', 'magasin', 'nvegrid', 'large-cover', 'large-gap', 'large-edge', 'outages-cover', 'outages-gap', 'outages-edge'], ABOVE = ['flows', 'large', 'outages', 'snow', 'reservoirs', 'weather', 'price'];
  function orderLayers() {
    const ids = k => LAYER_IDS[k] || [k], live = l => map.getLayer(l);
    ABOVE.flatMap(ids).filter(live).forEach(l => map.moveLayer(l));
    const below = BELOW.flatMap(ids).filter(live), own = new Set(CAT.flatMap(g => g.items).flatMap(i => ids(i.id)));
    const first = map.getStyle().layers.map(l => l.id).find(l => own.has(l) && !below.includes(l));
    if (first) below.forEach(l => map.moveLayer(l, first));
    if (window.NordlOutageHistory) NordlOutageHistory.under(map);
  }
  function addRaster(id) {
    if (id === 'nvegrid') {
      window.NordlPublicGrid.setGrid(map, st.nveGrid);   // the atlas's own module: same service, same zoom limits
      // zoomed out it shows one national picture, and MapLibre pictures carry no credit: this empty layer does
      if (!map.getSource('nvegrid-credit')) map.addSource('nvegrid-credit', { type: 'geojson', data: fc([]), attribution: 'Official power grid: NVE (NLOD)' });
      if (!map.getLayer('nvegrid-credit')) map.addLayer({ id: 'nvegrid-credit', type: 'circle', source: 'nvegrid-credit' });
    }
    else if (!map.getLayer(id)) {
      if (!map.getSource(id)) map.addSource(id, { type: 'raster', tileSize: 256, minzoom: 3, maxzoom: 16, bounds: [3, 57, 32, 72], attribution: '© <a href="https://www.kartverket.no/">Kartverket</a>',
        tiles: ['https://cache.kartverket.no/v1/wmts/1.0.0/topo/default/webmercator/{z}/{y}/{x}.png'] });
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0.92 } });
    }
    orderLayers();
  }
  // the plates under the prices: one for every 20 €/MWh, in the colours of the circles
  const NO_PRICE = '#8a94a3', PLATES = Array.from({ length: 14 }, (_, i) => i * 20);
  function pricePlate(eur) {      // 'none' = grey: no price for this hour
    const S = [[0, 61, 219, 176], [80, 255, 209, 102], [160, 255, 138, 61], [260, 255, 77, 109]], i = Math.max(1, S.findIndex(x => x[0] >= eur)), [a, b] = [S[i - 1], S[i]], t = (eur - a[0]) / (b[0] - a[0]);
    const c = document.createElement('canvas'); c.width = c.height = 40; const x = c.getContext('2d'); x.beginPath(); x.roundRect(2, 2, 36, 36, 15);
    x.fillStyle = eur === 'none' ? NO_PRICE : `rgb(${[1, 2, 3].map(k => Math.round(a[k] + (b[k] - a[k]) * t)).join(',')})`; x.fill(); x.lineWidth = 3; x.strokeStyle = '#06101a'; x.stroke(); return x.getImageData(0, 0, 40, 40);
  }
  function plateImage() {   // dark rounded plate behind the weather numbers, so flow lines do not cross them out
    const c = document.createElement('canvas'); c.width = c.height = 40; const x = c.getContext('2d');
    x.beginPath(); x.roundRect(1, 1, 38, 38, 12); x.fillStyle = 'rgba(6,16,26,.88)'; x.fill(); x.lineWidth = 1.5; x.strokeStyle = 'rgba(200,220,240,.35)'; x.stroke();
    return x.getImageData(0, 0, 40, 40);
  }
  function windImage() {   // a pointer on an invisible ring, so it turns around the city's dot
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    x.beginPath(); x.moveTo(64, 3); x.lineTo(79, 27); x.lineTo(64, 21); x.lineTo(49, 27); x.closePath();
    x.lineJoin = 'round'; x.lineWidth = 5; x.strokeStyle = '#04101a'; x.stroke(); x.fillStyle = '#ffffff'; x.fill();
    return x.getImageData(0, 0, 128, 128);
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
      let j = await readLayer(id); if (!j.error && !j.lost) missing(id, false); else if (OUT[id] && !gone.has(id)) missing(id, true);
      if (id === 'flows' && (j.error || !j.count || (j.partial && !st.json.flows.partial))) j = flowsNow(st.json.flows);   // the same figures, now older
      if (id === 'price') { if (j.error) j = priceLayer(st.json.price.raw); }      // the hour moves on, also when the file cannot be read: never an old price as this hour's
      else
      if (OUT[id]) { if (!j.cuts) j = OUT[id].layer(st.json[id].cuts); if (!j.count && st.info === id) closeInfo(); if (!j.count) document.querySelectorAll(`#wmInfo [data-also=${id}]`).forEach(x => x.remove()); }   // an old file runs out, even when no new one can be read
      else if (j.error || !j.count || (j.partial && !st.json[id].partial)) { if (id !== 'flows') continue; }   // keep what is shown if a read fails
      try { st.json[id] = j; if (st.at != null && !hours().includes(st.at)) setTime(null); showData(id); } catch { /* the map is changing its base: addOverlays draws the new data */ }
    }
    renderPanel();
  }
  // a page that was in the background for long must not show old power cuts when it comes back
  document.addEventListener('visibilitychange', () => { if (!document.hidden && st.json.flows) { st.json.flows = flowsNow(st.json.flows); showData('flows'); renderPanel(); }   // the arrows are older now
    const past = Object.keys(OUT).filter(id => st.json[id] && !OUT[id].usable(st.json[id].cuts)); if (document.hidden || !past.length) return;
    past.forEach(id => { st.json[id] = OUT[id].layer(st.json[id].cuts); showData(id); }); renderPanel(); refreshLive(); });
  function showData(id) { const v = view(id), s = map.getSource(id), m = map.getSource(id + '-mid'); if (s) s.setData(v.data); if (m) m.setData(v.mid); }

  // ------------------------------------------------------------------ time bar: flows and prices over the last 24 hours
  const hours = () => (st.json.flows && st.json.flows.hist ? st.json.flows.hist.hours : []);
  let timer = null;
  function setTime(t) {
    st.at = t; TIMED.filter(id => st.json[id]).forEach(showData);
    if (TIMED.includes(st.info)) closeInfo();   // its numbers belong to the hour before
    timeBar();
  }
  function stopPlay() { clearInterval(timer); timer = null; timeBar(); }
  function timeBar() {
    const none = $('#wmLayers [data-no-price]'); if (none) none.textContent = noPrice();
    const aged = st.on.has('flows') ? oldFlows() : '', row = $('#wmLayers [data-flow-age]'); if (row) row.textContent = aged;
    const bar = $('#wmTime'), H = hours(), on = H.length > 1 && st.on.has('flows');
    if (!on && timer) { clearInterval(timer); timer = null; }
    if (!on && st.at != null) { setTime(null); return; }
    bar.hidden = !on; document.body.classList.toggle('wm-timed', on); if (!on) { $('#wmStatus').dataset.time = aged; return; }
    const r = bar.querySelector('input'), i = st.at == null ? H.length : H.indexOf(st.at), n = st.at == null ? st.json.flows.data.features.length : view('flows').data.features.length;
    const p = st.at != null && st.json.price && st.on.has('price') ? view('price').count : null;
    r.max = H.length; r.value = i; const text = st.at == null ? flowTimes() : hourText(st.at); r.setAttribute('aria-valuetext', text);
    bar.querySelector('b').textContent = text;
    bar.querySelector('small').textContent = st.at == null ? aged || `Slide back for the last ${H.length} hours` : `${n} borders, country to country` + (p == null ? '' : p ? ` · ${p} prices` : ' · no prices held for this hour');
    const b = bar.querySelector('[data-play]'); b.textContent = timer ? '❚❚' : '▶'; b.setAttribute('aria-label', timer ? 'Pause' : `Play the last ${H.length} hours`);
    bar.querySelector('[data-latest]').disabled = st.at == null && !timer;
    // with the sheet closed a phone does not show the bar, so the map itself says that it is not showing now, or that some arrows are old
    $('#wmStatus').dataset.time = st.at == null ? aged : 'Flows and prices: ' + text;
  }
  function bindTime() {
    const bar = $('#wmTime'), r = bar.querySelector('input');
    r.oninput = () => { if (timer) { clearInterval(timer); timer = null; } const H = hours(); setTime(+r.value >= H.length ? null : H[+r.value]); };
    bar.querySelector('[data-latest]').onclick = () => { clearInterval(timer); timer = null; setTime(null); r.focus(); };
    bar.querySelector('[data-play]').onclick = () => {
      if (timer) { stopPlay(); return; }
      const step = () => { const H = hours(), i = H.indexOf(st.at) + 1; if (st.at != null && i >= H.length) { clearInterval(timer); timer = null; setTime(null); } else setTime(H[i]); };
      timer = setInterval(step, 1100); step();
    };
    // desktop: over the map; phone: held at the bottom of the Layers sheet. Above the list it pushed every button down as it appeared, under the finger
    const place = () => (phone.matches ? $('#wmPanel') : document.body).append(bar);
    phone.addEventListener('change', place); place();
  }
  const viewOn = v => v.layers.every(id => st.on.has(id));
  // the layers after a press on a view: it replaces whatever a view shows; what the visitor ticked (st.own), or no view has, stays. Pressed again it goes away
  function pressView(v) {
    const inView = new Set(VIEWS.flatMap(x => x.layers)), kept = [...st.on].filter(id => st.own.has(id) || !inView.has(id));
    if (!viewOn(v)) return new Set([...kept, ...v.layers]);
    const rest = [...st.on].filter(id => !v.layers.includes(id) || st.own.has(id)); return new Set(v.layers.every(id => rest.includes(id)) ? rest.filter(id => !v.layers.includes(id)) : rest);
  }
  const LAYER_IDS = { flows: ['flows-case', 'flows-unsure', 'flows', 'flows-arrow', 'flows-label'], reservoirs: ['reservoirs', 'reservoirs-label'], grid: ['grid', 'grid-cable', 'grid-glow'], stations: ['stations'], plants: ['plants', 'plants-glow'], price: ['price', 'price-label'],
    weather: ['weather', 'weather-arrow', 'weather-label'], snow: ['snow', 'snow-label'], catchments: ['catchments', 'catchments-edge'], magasin: ['magasin', 'magasin-edge'], outages: (window.NordlOutages || {}).LAYERS || [], large: (window.NordlLargeOutages || {}).LAYERS || [], cuthistory: (window.NordlOutageHistory || {}).LAYERS || [], nvegrid: ['nvegrid-credit', 'nve-grid-national-image', 'nve-published-grid-overlay'] };
  // the visitor's own choice: remembered on this device only
  async function setLayers(next) {
    const fresh = [...next].filter(id => !st.on.has(id));
    st.on = next; st.own.forEach(id => { if (!next.has(id)) st.own.delete(id); }); try { localStorage.setItem(KEEP, JSON.stringify([...next])); } catch { /* storage is off */ }
    renderPanel(); applyVisibility();
    for (const id of fresh) await ensureJson(id);
    applyVisibility(); renderPanel();
  }
  // which layers show their key on the map. On a phone with a sheet open the map is low: one key, that of what is open
  const keysOn = () => { const on = ['cuthistory', ...Object.keys(OUT)].filter(id => st.on.has(id) && st.json[id] && !simulated()), low = phone.matches && ['wm-detail', 'wm-open'].some(c => document.body.classList.contains(c));
    return low && on.length > 1 ? [on.includes(st.info) ? st.info : on[0]] : on; };
  const cutKey = () => { const on = keysOn(); if (window.NordlOutageHistory) NordlOutageHistory.mapKey(map, on.includes('cuthistory'));
    Object.entries(OUT).forEach(([id, o]) => o.mapKey(map, on.includes(id), (st.json[id] || {}).cuts)); tidy(); };
  // on a phone the keys and the open credits can meet, sooner with a wide font: the credits fold. When the visitor opens them, a key that they reach steps aside until they are closed
  let asked = false;
  // the line about files that did not come stands beside the outage keys on a wide screen, and above the open credits on a phone.
  // With the list open a phone has only half a map: the line is then the first thing in the list. With details open it steps aside when there is no room for it and a key
  const placeLost = () => {
    const el = $('#wmLost'), box = map && map.getContainer(), list = phone.matches && document.body.classList.contains('wm-open'); el.removeAttribute('style');
    if (list !== (el.parentElement === $('#wmPanel'))) { if (list) $('#wmPanel').prepend(el); else $('#wmStatus').after(el); }
    if (!box || list || !el.firstElementChild) return;
    const me = el.getBoundingClientRect(), rect = q => [...box.querySelectorAll(q)].map(k => k.getBoundingClientRect());
    if (phone.matches) { const c = rect('.maplibregl-ctrl-attrib, .wm-sat').filter(k => k.width && k.left < me.right).sort((a, b) => a.top - b.top)[0]; if (c && c.top < me.bottom + 6 && c.top - 6 - me.height > 110 + el.parentElement.getBoundingClientRect().top) el.style.bottom = `${Math.ceil(innerHeight - c.top + 6)}px`;
      const now = el.getBoundingClientRect(); if (rect('.cut-onmap, .large-onmap, .hist-onmap').some(k => k.width && k.bottom > now.top && k.top < now.bottom)) el.style.visibility = 'hidden'; return; }
    const right = Math.max(0, ...rect('.cut-onmap, .large-onmap').filter(k => k.top < me.bottom + 60 && k.right > me.left).map(k => k.right));
    const info = $('#wmInfo').getBoundingClientRect(), from = right ? Math.ceil(right + 8) : me.left, room = (info.width ? info.left - 8 : innerWidth - 12) - from;
    if (right) el.style.left = `${from}px`; el.style.maxWidth = `${Math.min(440, Math.floor(room))}px`; if (room < 200) el.style.visibility = 'hidden';      // too narrow to read beside open details
  };
  // the details end above the zoom and compass buttons, wherever the credits and the time bar have put those
  const spareButtons = box => { const b = box.querySelector('.maplibregl-ctrl-bottom-right .maplibregl-ctrl-group'), i = $('#wmInfo'), high = phone.matches || !b ? '' : `${Math.max(120, Math.floor(b.getBoundingClientRect().top - i.parentElement.getBoundingClientRect().top - 90))}px`; if (i.style.maxHeight !== high) i.style.maxHeight = high; };
  const tidy = () => { placeLost(); const box = map && map.getContainer(), line = box && box.querySelector('.maplibregl-ctrl-attrib'); if (!line) return; spareButtons(box);
    // on a wide screen the satellite note stands above the credits, however many lines they have
    { const n = $('#wmSat'), up = Math.ceil(box.getBoundingClientRect().bottom - line.getBoundingClientRect().top + 6), low = !phone.matches && up > (document.body.classList.contains('wm-timed') ? 100 : 44) ? `${up}px` : ''; if (n.style.bottom !== low) n.style.bottom = low; }
    const keys = [...box.querySelectorAll('.hist-onmap, .cut-onmap, .large-onmap, .wm-sat')], top = line.getBoundingClientRect().top, met = phone.matches && line.classList.contains('maplibregl-compact-show') ? keys.filter(k => k.getBoundingClientRect().bottom > top) : [];
    if (met.length && !asked) { line.classList.remove('maplibregl-compact-show'); placeLost(); }
    keys.forEach(k => { k.style.visibility = asked && met.includes(k) ? 'hidden' : ''; }); };
  const simulated = () => !!(SIM && SIM.on);   // the Simulated map never shows real layers
  function applyVisibility() {
    cutKey(); if (map.getLayer('s2')) map.setLayoutProperty('s2', 'visibility', simulated() ? 'none' : 'visible'); satNote();
    CAT.flatMap(g => g.items).forEach(it => (LAYER_IDS[it.id] || [it.id]).forEach(l => { if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', st.on.has(it.id) && !simulated() ? 'visible' : 'none'); }));
    sayLost();
  }
  // ------------------------------------------------------------------ files that did not come
  // The layer stays on and is asked for again a few times with growing waits, not while the tab is hidden. One line on the map says
  // which layers are missing; at the end it offers "Try again". (data-cache.js does the same for the other pages. It keeps a file
  // once read, while the live layers here are read again every ten minutes, and the large ones in the background.)
  const WAITS = [3000, 10000, 30000, 90000], gone = new Map();      // layer: { tries, timer, over }
  // The list of tile files belongs to no single layer: five layers and the search need it. Only an answer that there is no list (404) means "being published"
  const TILES = 'tiles', TILE_NAMES = 'Power lines, power plants, canals and water towers', isOn = id => id === TILES || st.on.has(id);
  const readTiles = async () => { let code = 0; const d = await get('data/world-map/tiles-v1.json', 'json', c => { code = c; }); return { d, none: code === 404 }; };
  const tilesWait = () => gone.has(TILES) ? 'Not loaded' : st.tiles || st.noTiles ? 'Worldwide tiles are being published; back shortly' : 'Loading…';
  function takeTiles({ d, none }) {
    if (d && !st.tiles) st.tiles = d;
    st.noTiles = none && !st.tiles; missing(TILES, !st.tiles && !none); if (!map) return;
    try { addTiles(); orderLayers(); applyVisibility(); } catch { /* style not parsed yet: addOverlays adds them on style.load */ }
    if (st.noTiles) status(NO_TILES); renderPanel(); if (st.tiles && $('#wmFind').value) $('#wmFind').oninput();      // a search that was made without the plants
  }
  const NO_TILES = 'Worldwide grid and plant tiles are being published; the other layers work now.';
  function missing(id, lost) {
    const x = gone.get(id) || { tries: 0 }; clearTimeout(x.timer);
    if (!lost) gone.delete(id);
    else { gone.set(id, x); x.over = x.tries >= WAITS.length; if (!x.over) x.timer = setTimeout(askAgain, WAITS[x.tries++] * (.8 + Math.random() * .4), id); }
    sayLost();
  }
  async function askAgain(id) {
    const x = gone.get(id); if (!x || x.busy) return;
    if (!isOn(id)) { x.over = true; return; }
    if (document.hidden) { document.addEventListener('visibilitychange', () => askAgain(id), { once: true }); return; }
    clearTimeout(x.timer); x.busy = true; sayLost(); const j = await (id === TILES ? readTiles() : readLayer(id)); x.busy = false; if (gone.get(id) !== x) return;
    if (id === TILES) { takeTiles(j); return; }
    if (st.json[id] && (j.error || j.lost)) { missing(id, true); return; }      // what is drawn stays
    const drawn = !!st.json[id]; take(id, j); if (!drawn || j.error) return;
    try { if (st.at != null && !hours().includes(st.at)) setTime(null); showData(id); } catch { /* the map is changing its base: addOverlays draws it */ }
  }
  function tryAgain() { gone.forEach((x, id) => { x.tries = 0; x.over = false; askAgain(id); }); }
  window.addEventListener('online', tryAgain);
  function sayLost() {
    const el = $('#wmLost'), ids = [...gone.keys()].filter(id => simulated() ? id === TILES : isOn(id)), over = ids.some(id => gone.get(id).over), parts = simulated() ? [] : NO_PART(), files = ids.filter(id => id !== TILES || !parts.includes(TILE_NAMES));
    const html = !files.length && !parts.length ? '' : `<div class="wm-lostnote" role="status" tabindex="-1"><span>Could not be loaded: ${parts.concat(files.map(id => id === TILES ? (simulated() ? 'the power plants in the search' : TILE_NAMES) : esc((st.json[id] && !OUT[id] ? 'part of ' : '') + ITEMS[id].name))).join('; ')}. ${parts.length ? 'A part of this page did not arrive.' : over ? 'The data exist, but did not reach this page.' : 'The page is trying again by itself.'}</span>${parts.length || over ? `<button type="button" class="wm-btn" data-lost-again>${parts.length ? 'Load the page again' : 'Try again'}</button>` : ''}</div>`;
    if (el.dataset.says === html) return;
    const had = el.contains(document.activeElement); el.innerHTML = el.dataset.says = html; placeLost(); const b = el.querySelector('button'); if (b) b.onclick = parts.length ? () => location.reload() : tryAgain; if (had && el.firstElementChild) el.firstElementChild.focus({ preventScroll: true });
  }
  async function ensureJson(id) {
    if (ITEMS[id].kind === 'raster') { try { addRaster(id); } catch { /* style not parsed yet: addOverlays adds it on style.load */ } return; }
    if (ITEMS[id].kind !== 'json') return;
    if (gone.has(id)) { const x = gone.get(id); if (x.over) { x.tries = 0; x.over = false; await askAgain(id); } return; }      // switched on again: a new round
    if (st.json[id]) return;
    status('Loading ' + ITEMS[id].name.toLowerCase() + '…');
    const j = await readLayer(id);
    status(''); take(id, j);
  }
  function take(id, j) {
    if (j.error === 'load') { missing(id, true); renderPanel(); return; }
    missing(id, j.lost);
    if (j.error) { status(ITEMS[id].name + ' could not be read.'); st.on.delete(id); renderPanel(); return; }
    st.json[id] = j;
    // not isStyleLoaded(): it is false while tiles stream in, and the layer (live prices, for one) was then never added
    try { addJsonLayer(id); applyVisibility(); } catch { /* style not parsed yet: addOverlays adds it on style.load */ }
    renderPanel();
  }

  // ------------------------------------------------------------------ panel
  // The list is rebuilt as each layer arrives. Never between press and release: the button under the finger would be gone and the press lost.
  let pressed = 0, owed = false;
  const release = () => { clearTimeout(pressed); pressed = 0; if (owed) renderPanel(); };
  $('#wmLayers').addEventListener('pointerdown', () => { clearTimeout(pressed); pressed = setTimeout(release, 2000); });
  window.addEventListener('pointerup', () => { if (pressed) { clearTimeout(pressed); pressed = setTimeout(release, 300); } });   // a tap's click follows a little later
  window.addEventListener('pointercancel', release);
  window.addEventListener('click', () => { clearTimeout(pressed); pressed = 0; if (owed) setTimeout(() => { if (owed) renderPanel(); }); }, true);
  function renderPanel() {
    if (pressed) { owed = true; return; }
    owed = false; cutKey();
    const counts = id => OUT[id] && st.json[id] && !OUT[id].usable(st.json[id].cuts) ? '' : st.json[id] ? ` <span class="wm-n">${fmt(st.json[id].count)}</span>` : gone.has(id) && st.on.has(id) ? ' <span class="wm-n">not loaded</span>' : '';
    const tileOk = it => it.kind !== 'tiles' || tileUrl(it.file);
    const wait = tilesWait(), can = it => tileOk(it) || gone.has(TILES), sw = it => `<span class="wm-sw" style="--c:${esc(it.color || (it.id === 'plants' ? '#ffd84d' : '#ff8a3d'))}"></span>`;
    const chosen = CAT.flatMap(g => g.items).filter(it => st.on.has(it.id)), held = document.activeElement && document.activeElement.closest('#wmLayers') ? document.activeElement : null;
    const back = held && ['layer', 'view', 'remove', 'kv', 'mw', 'nve', 'type', 'status', 'hist', 'histgo'].filter(k => k in held.dataset).map(k => `[data-${k}${held.dataset[k] ? `="${held.dataset[k]}"` : ''}]`)[0];
    const extra = it => `
      ${it.id === 'grid' && tileOk(it) && st.on.has('grid') ? `<div class="wm-sub"><label>Voltage <select data-kv>${[[0, 'All'], [50, '50 kV+'], [110, '110 kV+'], [220, '220 kV+'], [380, '380 kV+']].map(([v, n]) => `<option value="${v}"${st.minKv === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <ul class="wm-legend">${KV.map(k => `<li><i style="background:${k[1]}"></i>${esc(k[2])}</li>`).join('')}<li><i class="dash"></i>cable</li></ul></div>` : ''}
      ${it.id === 'nvegrid' && st.on.has('nvegrid') ? `<div class="wm-sub"><label>Show <select data-nve>${[['all', 'Everything'], ['transmission', 'Transmission'], ['regional', 'Regional'], ['cables', 'Sea cables'], ['stations', 'Transformer stations']].map(([v, n]) => `<option value="${v}"${st.nveGrid === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <ul class="wm-legend">${NVE_KV.map(k => `<li><i style="background:${k[0]}"></i>${esc(k[1])}</li>`).join('')}</ul></div>` : ''}
      ${it.id === 'large' && st.on.has(it.id) && st.json.large ? NordlLargeOutages.lists(st.json.large.cuts) : ''}
      ${it.id === 'cuthistory' && st.on.has(it.id) ? NordlOutageHistory.panel() : ''}
      ${it.id === 'canals' && tileOk(it) && st.on.has(it.id) ? `<div class="wm-sub"><ul class="wm-legend">${CANALS.map(k => `<li><i style="background:${k[1]}"></i>${esc(k[2])}</li>`).join('')}</ul></div>` : ''}
      ${it.id === 'hydrowaste' && st.on.has(it.id) ? `<div class="wm-sub"><ul class="wm-legend">${LEVELS.map(k => `<li><i style="background:${k[1]}"></i>${esc(k[0])}</li>`).join('')}</ul></div>` : ''}
      ${it.id === 'plants' && tileOk(it) && st.on.has('plants') ? `<div class="wm-sub"><div class="wm-chips">${TYPES.map(t => `<button type="button" class="wm-tchip${st.types.has(t[0]) ? ' on' : ''}" data-type="${t[0]}" aria-pressed="${st.types.has(t[0])}"><i style="background:${t[1]}"></i>${esc(t[2])}</button>`).join('')}</div>
        <div class="wm-chips">${STATUSES.map(s => `<button type="button" class="wm-tchip${st.statuses.has(s[0]) ? ' on' : ''}" data-status="${s[0]}" aria-pressed="${st.statuses.has(s[0])}">${esc(s[1])}</button>`).join('')}</div>
        <label>Size <select data-mw>${[[0, 'Any size'], [10, '10 MW+'], [100, '100 MW+'], [500, '500 MW+'], [1000, '1 GW+']].map(([v, n]) => `<option value="${v}"${st.minMw === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>` : ''}`;
    // colours and filters stay folded until asked for, so that the list of layers is short
    const more = it => { const x = extra(it).trim(); return x ? `<details class="wm-more" data-group="more-${it.id}"${st.open.has('more-' + it.id) ? ' open' : ''}><summary>${it.id === 'large' ? NordlLargeOutages.fold((st.json.large || {}).cuts) : it.id === 'canals' || it.id === 'hydrowaste' ? 'Colours' : 'Colours and filters'}</summary>${x}</details>` : ''; };
    $('#wmLayers').innerHTML = `<div class="wm-views" role="group" aria-label="Ready-made views">${SETS.map(v => { const on = viewOn(v); return `<button type="button" class="wm-tchip${on ? ' on' : ''}" data-view="${v.id}" aria-pressed="${on}">${esc(v.name)}</button>`; }).join('')}</div>
      <section class="wm-on"><div class="wm-head"><h2>On your map</h2>${chosen.length ? '<button type="button" class="wm-btn" data-clear>Clear all</button>' : ''}</div>${chosen.length ? chosen.map(it => `<div class="wm-row" data-on="${it.id}">${sw(it)}<span>${esc(it.name)}${counts(it.id)}${tileOk(it) ? '' : `<small>${wait}</small>`}${OUT[it.id] && st.json[it.id] ? `<small class="wm-cuts">${OUT[it.id].html(st.json[it.id].cuts)}</small>` : ''}${it.id === 'cuthistory' ? `<small>${NordlOutageHistory.words()}</small>` : ''}${it.id === 'flows' && st.json.flows ? `<small data-flow-age>${esc(oldFlows())}</small>` : ''}${it.id === 'price' && st.json.price ? `<small data-no-price>${esc(noPrice())}</small>` : ''}</span><button type="button" class="wm-rm" data-remove="${it.id}" aria-label="Remove ${esc(it.name)}" title="Remove">×</button></div>${more(it)}`).join('') : '<p class="wm-note">Nothing yet. Pick a view above or a layer below.</p>'}</section>
      <h2 class="wm-add">Add a layer</h2>`
      + CAT.map(g => { const n = g.items.filter(it => st.on.has(it.id)).length; return `<details class="wm-group" data-group="${esc(g.group)}"${st.open.has(g.group) ? ' open' : ''}><summary><h2>${esc(g.group)}</h2><span class="wm-n">${n ? n + ' of ' : ''}${g.items.length}</span></summary>${g.items.map(it => `
      <label class="wm-layer${can(it) ? '' : ' off'}"><input type="checkbox" data-layer="${it.id}"${st.on.has(it.id) && can(it) ? ' checked' : ''}${can(it) ? '' : ' disabled'}>
        ${sw(it)}<span>${esc(it.name)}${counts(it.id)}${it.mb && !st.json[it.id] ? ` <span class="wm-mb">${it.mb} MB</span>` : ''}
        ${it.note || !tileOk(it) ? `<small>${esc(tileOk(it) ? it.note : wait)}</small>` : ''}</span></label>`).join('')}</details>`; }).join('')
      + `<div class="wm-acts"><button type="button" class="wm-btn" data-copy>Copy link to this view</button><button type="button" class="wm-btn" data-reset>Start over</button></div>`
      + (st.tiles ? `<p class="wm-note">Grid: OpenStreetMap via Overture ${esc(st.tiles.grid.release)} · Plants: GEM ${esc(st.tiles.plants.release)} (${fmt(st.tiles.plants.plants)} plants)</p>` : '');
    timeBar();
    $('#wmLayers').querySelectorAll('[data-layer]').forEach(c => c.onchange = async () => {
      const next = new Set(st.on); if (c.checked) { next.add(c.dataset.layer); st.own.add(c.dataset.layer); } else next.delete(c.dataset.layer); await setLayers(next);
    });
    $('#wmLayers').querySelectorAll('[data-remove]').forEach(b => b.onclick = () => { const next = new Set(st.on); next.delete(b.dataset.remove); setLayers(next); });
    $('#wmLayers').querySelectorAll('[data-view]').forEach(b => b.onclick = () => {
      const v = VIEWS.find(x => x.id === b.dataset.view), c = map.getCenter(), a = v.area;
      const off = viewOn(v); setLayers(pressView(v));
      if (!off && a && (c.lng < a[0] || c.lat < a[1] || c.lng > a[2] || c.lat > a[3] || map.getZoom() < 2.4)) map.flyTo({ center: v.at, zoom: v.z, essential: false });
    });
    $('#wmLayers').querySelectorAll('.wm-group, .wm-more').forEach(d => d.ontoggle = () => { d.open ? st.open.add(d.dataset.group) : st.open.delete(d.dataset.group); });
    const clear = $('#wmLayers [data-clear]'); if (clear) clear.onclick = () => { setLayers(new Set()); $('#wmLayers [data-view]').focus({ preventScroll: true }); };
    $('#wmLayers [data-reset]').onclick = () => { st.own.clear(); setLayers(new Set(START)); try { localStorage.removeItem(KEEP); } catch { /* storage is off */ } };
    $('#wmLayers [data-copy]').onclick = async e => {
      const b = e.currentTarget, u = location.origin + location.pathname + '?layers=' + [...st.on].join(',') + location.hash;
      try { await navigator.clipboard.writeText(u); b.textContent = 'Link copied'; } catch { prompt('Copy this link', u); }
      setTimeout(() => { b.textContent = 'Copy link to this view'; }, 2000);
    };
    if (back) { const f = $('#wmLayers ' + back); if (f) f.focus({ preventScroll: true }); }   // the list was rebuilt: keep the keyboard's place
    const kv = $('#wmLayers [data-kv]'); if (kv) kv.onchange = () => { st.minKv = +kv.value; [['grid', 'line'], ['grid-cable', 'cable'], ['grid-glow'], ['stations']].forEach(([l, c]) => map.getLayer(l) && map.setFilter(l, gridFilter(c))); };
    $('#wmLayers').querySelectorAll('[data-hist]').forEach(s => s.onchange = () => { st.json.cuthistory = NordlOutageHistory.set(s.dataset.hist, s.value); if (st.info === 'cuthistory') closeInfo(); showData('cuthistory'); renderPanel(); });
    $('#wmLayers').querySelectorAll('[data-histgo]').forEach(b => b.onclick = () => { const c = NordlOutageHistory.SHOWN.find(x => x.country === b.dataset.histgo); map.flyTo({ center: phone.matches ? c.at : c.wide || c.at, zoom: phone.matches ? c.z - .8 : c.z, essential: false }); });
    const nve = $('#wmLayers [data-nve]'); if (nve) nve.onchange = () => { st.nveGrid = nve.value; addRaster('nvegrid'); };
    const mw = $('#wmLayers [data-mw]'); if (mw) mw.onchange = () => { st.minMw = +mw.value; sift(); };
    $('#wmLayers').querySelectorAll('[data-type],[data-status]').forEach(b => b.onclick = () => {
      const set = b.dataset.type ? st.types : st.statuses, k = b.dataset.type || b.dataset.status; set.has(k) ? set.delete(k) : set.add(k);
      sift(); renderPanel();
    });
  }

  // ------------------------------------------------------------------ details drawer
  const served = (v, unit, mark) => v == null ? 'not reported' : v === 0 ? '0 in the source' : fmt(v, v < 10 ? 1 : 0) + unit + mark;
  const waterRows = p => [['Operator', p.operator], ['Mapped area', p.area ? fmt(p.area) + ' m²' : 'mapped as a point'], ['Amount treated', 'not recorded in OpenStreetMap']];
  const ROWS = {
    grid: p => [['Voltage', p.kv != null ? fmt(p.kv, p.kv < 10 ? 1 : 0) + ' kV' : 'not tagged'], ['Type', p.cls === 'cable' ? 'Cable (underground or submarine)' : 'Overhead line'], ['Operator', p.op]],
    stations: p => [['Voltage', p.kv != null ? fmt(p.kv, p.kv < 10 ? 1 : 0) + ' kV' : 'not tagged'], ['Kind', p.kind], ['Operator', p.op]],
    plants: p => [['Type', (TYPES.find(t => t[0] === p.type) || [0, 0, p.type])[2] + (p.tech ? ' · ' + p.tech : '')], ['Capacity', fmt(p.mw) + ' MW' + (p.mw_operating && p.mw_operating !== p.mw ? ` (${fmt(p.mw_operating)} MW operating)` : '')],
      ['Status', p.status], ['Also here', ['construction', 'planned', 'mothballed', 'shelved', 'cancelled', 'retired', 'other'].filter(s => p['mw_' + s]).map(s => fmt(p['mw_' + s]) + ' MW ' + ({ construction: 'under construction', other: 'status unknown' }[s] || s)).join(', ')], ['Units', p.units], ['First unit', p.start], ['Owner', p.owner], ['Country', p.country], ['Location', p.accuracy === 'approximate' ? 'approximate' : null],
      ['More', p.units == null ? 'Zoom in for owner, units and the GEM wiki page' : null]],
    flows: p => [['Power flow', p.unsure ? `about ${fmt(p.flow)} MW, direction not confirmed` : fmt(p.flow) + ' MW'], ['Why', p.unsure ? `${p.src} and ${p.unsure} do not show the same direction` : null], ['Measured', p.time + (p.old == null ? '' : ` · ${p.old} hours ago`)], ['Source', p.src], ['Line', 'joins area centres, not a cable route']],
    reservoirs: p => [['Filling', fmt(p.fill, 1) + ' %'], ['Normal for the week', p.normal != null ? fmt(p.normal, 1) + ' %' : null],
      ['Against normal', p.vs != null ? fmt(Math.abs(p.vs), 1) + ' points ' + (p.vs < 0 ? 'below' : 'above') : null], ['Change in a week', p.change != null ? (p.change > 0 ? '+' : p.change < 0 ? '−' : '') + fmt(Math.abs(p.change), 1) + ' points' : null],
      ['Stored', p.twh != null ? fmt(p.twh, 1) + ' of ' + fmt(p.cap, 1) + ' TWh' : null], ['Week', p.week + ', ' + p.year], ['Position', 'zone reference, not one reservoir']],
    nvestations: p => [['Maximum output', p.mw != null ? fmt(p.mw, 1) + ' MW' : null], ['Head', p.head != null ? fmt(p.head) + ' m' : null], ['Energy in the water', p.energy != null ? fmt(p.energy, 2) + ' kWh per m³' : null], ['In service since', p.year], ['Owner', p.owner]],
    magasin: p => [['Area when full', p.area != null ? fmt(p.area, 2) + ' km²' : null], ['Regulated volume', p.volume != null ? fmt(p.volume, 1) + ' million m³' : null], ['Power station', p.plant], ['NVE reservoir', p.reservoirId], ['Outline', 'simplified']],
    catchments: p => [['Area', p.area != null ? fmt(p.area, 1) + ' km²' : null], ['Normal inflow', p.inflow != null ? fmt(p.inflow, 1) + ' million m³ a year (1991–2020)' : null], ['Power station', p.plant], ['NVE catchment', p.catchmentId], ['Outline', 'simplified']],
    transfers: p => [['From', p.fromName], ['To', p.toName], ['Line', 'joins catchment centres; not a tunnel route or a measured flow']],
    hydrology: p => [['River flow', p.discharge], ['Water level', p.stage], ['Water temperature', p.watertemp], ['Values', p.discharge || p.stage || p.watertemp ? 'daily means, may be revised' : 'none published here'], ['River', p.river], ['Place', p.place], ['NVE station', p.station]],
    weather: p => [['Temperature', p.temp != null ? fmt(p.temp, 1) + ' °C' : null], ['Wind', fmt(p.speed, 1) + ' m/s from ' + compass(p.from)], ['Next 48 hours', p.min != null && p.max != null ? fmt(p.min, 1) + ' to ' + fmt(p.max, 1) + ' °C' : null], ['Rain and snow, 7 days', p.rain != null ? fmt(p.rain, 1) + ' mm' : null],
      ['Forecast for', p.time + (p.old ? ' (older forecast)' : '')], ['Model run', p.updated], ['Kind', 'forecast, not a measurement']],
    snow: p => [['Water in the snow', fmt(p.mm, 1) + ' mm'], ['Date', p.date + (p.stale ? ' (last known)' : '')], ['Altitude', p.alt != null ? fmt(p.alt) + ' m' : null], ['Kind', 'modelled for this one point, not an area average']],
    refineries: p => [['Capacity', p.bpd != null ? fmt(p.bpd) + ' barrels a day' : 'not reported'], ['Type', p.kind], ['Owner', p.owner], ['Country', p.country], ['Open or closed', 'not stated by the source']],
    hydrowaste: p => [['People served', served(p.people, '', ['', ' (population equivalent, so industry counts too)', ' (estimate)', ' (estimate)'][p.peopleQ - 1])],
      ['Water treated', served(p.flow, ' m³ a day', ['', ' (design capacity)', ' (kind of figure unclear)', ' (estimate)'][p.flowQ - 1])],
      ['Treatment', p.level + (p.levelQ === 2 ? ' (estimate)' : '')], ['Status', p.status === 'Not Reported' ? 'not reported; the study assumes it operates' : p.status], ['Country', p.country],
      ['Position', ['tested as mostly right in this country', 'in this country 50 to 80% of tested positions were right', 'in this country under half of tested positions were right', 'not tested in this country'][p.posQ - 1]], ['Data from', 'December 2021']],
    canals: p => [['Use', { ship: 'ships (class or ship tag)', boat: 'open to boats' }[p.use] || p.use || 'not stated'], ['Ship class (CEMT)', p.cemt], ['Width', p.width != null ? fmt(p.width, 1) + ' m' : null], ['Operator', p.op], ['More', map.getZoom() < 8 ? 'Zoom in for ship class, width and operator' : null]],
    towers: p => [['Height', p.height != null ? fmt(p.height, 1) + ' m' : null], ['Built', p.built], ['Operator', p.op], ['In use', 'not stated; many old towers are kept as landmarks'], ['More', map.getZoom() < 8 ? 'Zoom in for height and operator' : null]],
    pumping: p => [['Pumps', p.pumps || 'not stated'], ['Operator', p.operator], ['Mapped area', p.area ? fmt(p.area) + ' m²' : 'mapped as a point']],
    waterworks: waterRows, wastewater: waterRows, desalination: waterRows,
    outages: p => NordlOutages.details(p), large: p => NordlLargeOutages.details(p),
    cuthistory: p => NordlOutageHistory.details(p),
    price: p => [['Day-ahead price', p.eur != null ? fmt(p.eur) + ' €/MWh' : 'no price for this hour'], ['Hour', p.time], ['Source', p.src]],
    _: p => [['Type', p.kind], ['Capacity', p.mw != null ? fmt(p.mw, 1) + ' MW' : p.cap], ['Status', p.status], ['Owner', p.owner || p.operator], ['River', p.river],
      ['Reservoir', p.reservoir], ['Mapped area', p.area ? fmt(p.area) + ' m²' : null], ['Place', p.place || p.region || p.state || p.country], ['Target', p.target]]
  };
  const compass = d => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(d / 45) % 8];
  const SRC = { grid: () => st.tiles.grid.attribution, stations: () => st.tiles.grid.attribution, plants: () => st.tiles.plants.attribution, canals: () => st.tiles.water.attribution, towers: () => st.tiles.water.attribution };
  const rowsOf = (id, p) => (ROWS[id] || ROWS._)(p).filter(r => r[1] != null && r[1] !== '');
  const listOf = rows => `<dl>${rows.map(r => { const w = Array.isArray(r[1]) ? ' class="wm-wide"' : ''; return `<dt${w}>${esc(r[0])}</dt>${[].concat(r[1]).map(v => `<dd${w}>${esc(v)}</dd>`).join('')}`; }).join('')}</dl>`;
  // the larger areas around a smaller one, folded, each with its own source
  const below = ({ id, f }) => `<details class="wm-also" data-also="${id}"><summary>${esc(ITEMS[id].name)}: ${esc(f.properties.name)}</summary>${listOf(rowsOf(id, f.properties))}<p class="wm-src">Source: ${esc(st.json[id].attribution)}</p></details>`;
  function showInfo(f, around = []) {
    const id = f.layer.id.replace(/-(label|cable|arrow|case|area|cover|gap|unsure)$/, ''), p = f.properties || {}, rows = rowsOf(id, p);
    const name = p.name || (id === 'grid' ? (p.kv ? fmt(p.kv) + ' kV ' : '') + (p.cls === 'cable' ? 'cable' : 'power line') : id === 'stations' ? 'Substation' : ITEMS[id] ? ITEMS[id].one ? ITEMS[id].one + ' (no name mapped)' : ITEMS[id].name : 'Feature');
    st.info = id; const src = SRC[id] ? SRC[id]() : st.json[id] ? st.json[id].attribution : '';
    $('#wmInfo').innerHTML = `<button type="button" class="wm-x" aria-label="Close details">×</button><p class="wm-kicker">${esc(ITEMS[id] ? ITEMS[id].name : '')}</p><h2>${esc(name)}</h2>
      ${listOf(rows)}
      ${p.wiki && /^https:\/\/www\.gem\.wiki\//.test(p.wiki) ? `<p><a href="${esc(p.wiki)}" target="_blank" rel="noopener">GEM wiki page</a></p>` : ''}
      <p class="wm-src">Source: ${esc(src)}</p>${around.map(below).join('')}`;
    $('#wmInfo').hidden = false; $('#wmInfo .wm-x').onclick = closeInfo;
    document.body.classList.add('wm-detail'); document.body.classList.remove('wm-open'); panelState();   // one sheet at a time on a phone
    if (phone.matches) document.querySelectorAll('.maplibregl-ctrl-attrib').forEach(a => a.classList.remove('maplibregl-compact-show'));   // room for the map; the i button opens the credits again
  }

  // ------------------------------------------------------------------ search (plants list loaded on first use, plus loaded layers), in the background reader
  async function search(q) {
    const f = st.tiles && st.tiles.files && st.tiles.files['plants-search-v1.json'], ids = Object.keys(st.json);
    const r = await ask({ ask: 'find', q, url: f && f.url, ids: ids.filter(id => !ADAPT[id]) });
    const here = id => st.json[id].data.features.filter(x => x.geometry.type === 'Point' && String(x.properties.name || '').toLowerCase().includes(q)).map(x => ({ name: x.properties.name, ll: x.geometry.coordinates }));
    const hits = (r.plants || []).map(p => ({ name: p[1], sub: `${p[3]} · ${fmt(p[5])} MW · ${p[2]}`, ll: [p[6], p[7]], z: 10 }))
      .concat(ids.flatMap(id => (ADAPT[id] ? here(id) : (r.sites || {})[id] || []).map(h => ({ ...h, sub: ITEMS[id].name, z: 10 }))).slice(0, 4));
    hits.short = r.lost || (!st.tiles && !st.noTiles); return hits;
  }
  function bindSearch() {
    const box = $('#wmFind'), list = $('#wmHits'); let hits = [], t;
    const go = h => { map.flyTo({ center: h.ll, zoom: h.z, essential: true }); list.hidden = true; };
    box.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
      const q = box.value.trim().toLowerCase(); if (q.length < 3) { list.hidden = true; return; }
      const found = await search(q); if (q !== box.value.trim().toLowerCase()) return;   // typed on meanwhile
      hits = found;
      list.innerHTML = hits.length ? hits.map((h, i) => `<li role="option" data-i="${i}" tabindex="-1"><b>${esc(h.name)}</b><small>${esc(h.sub)}</small></li>`).join('') : `<li class="none">No match in the loaded layers${hits.short ? '. The list of power plants has not loaded' : ''}</li>`;
      list.hidden = false; list.querySelectorAll('[data-i]').forEach(li => li.onclick = () => go(hits[+li.dataset.i]));
    }, 180); };
    box.onkeydown = e => { if (e.key === 'Enter' && hits[0]) go(hits[0]); if (e.key === 'Escape') list.hidden = true; };
  }

  // ------------------------------------------------------------------ start
  // Countries, states, cities and seas in Latin letters only. The background map writes each of them twice, in local
  // letters too, which made the first view fetch fonts for a dozen alphabets. Streets and small places keep local names.
  // The dark map gets the colours of the other maps: dark blue sea, blue land. Names have room around them, so that none touches another;
  // states and provinces come when the visitor is close, and small towns after the large ones.
  const NAMES_FROM = { place_state: 6, place_city: 4.6, place_city_large: 3.2, place_town: 7.5, label_state: 6, label_city: 4.6, label_town: 7.5 }, SEA = '#0d2338', LAND = '#1b4264';
  function named(l) {
    if (l.type !== 'symbol' || !/^(place|label)_/.test(l.id)) return l; const n = { ...l, layout: { ...l.layout, 'text-padding': 9 } }, from = NAMES_FROM[l.id]; if (from) n.minzoom = Math.max(from, l.minzoom || 0);
    if (/country|state|city/.test(l.id)) n.layout['text-size'] = /state/.test(l.id) ? 12 : 14;
    return n;
  }
  function blue(l) {
    const p = l.paint || {}, set = more => ({ ...l, paint: { ...p, ...more } });
    if (l.type === 'background') return set({ 'background-color': LAND }); if (l.type === 'symbol') return l.layout && l.layout['text-field'] ? set({ 'text-color': /country|city_large/.test(l.id) ? '#dbe8f4' : '#a9bfd4', 'text-halo-color': SEA, 'text-halo-width': 1.4 }) : l;
    if (l.type === 'fill') return /water/.test(l.id) ? set({ 'fill-color': SEA }) : set({ 'fill-color': /building/.test(l.id) ? '#2a5478' : '#1f4a6e' });
    if (l.type === 'line') return /water/.test(l.id) ? set({ 'line-color': '#0c2136' }) : /boundary/.test(l.id) ? set({ 'line-color': /country|_2/.test(l.id) ? '#5b7fa3' : '#2c4f70' }) : set({ 'line-color': /casing/.test(l.id) ? '#102a42' : '#23476a' });
    return l;
  }
  // The soft blue rim of the globe, as in living-map.js. It lies behind the map, so the sphere's edge is worked out from the camera: the sphere touches the middle
  // of the view and lies behind it.
  function rim() {
    const box = map.getContainer(), z = map.getZoom(); if (st.proj !== 'globe' || z > 6) { if (box.style.backgroundImage) box.style.backgroundImage = ''; return; }
    const c = map.getCenter(), far = box.clientHeight / 2 / Math.tan((map.getVerticalFieldOfView ? map.getVerticalFieldOfView() : 36.87) * Math.PI / 360), r = 512 * 2 ** z / (2 * Math.PI) / Math.cos(c.lat * Math.PI / 180);
    const tilt = map.getPitch() * Math.PI / 180, deep = far + r * Math.cos(tilt), at = map.project(c), k = far * r / Math.sqrt(Math.max(1, deep * deep - r * r)), y = at.y + far * r * Math.sin(tilt) / deep, px = n => n.toFixed(1) + 'px';
    box.style.backgroundImage = `radial-gradient(circle ${px(k * 1.13)} at ${px(at.x)} ${px(y)}, #3aa0d899 0, #3aa0d899 88%, #3aa0d83d 92%, #3aa0d800 100%)`;
  }
  function latin(before, style) {
    const name = ['coalesce', ['get', 'name_en'], ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
    return { ...style, ...(st.base === 'relief' ? {} : { sky: { 'atmosphere-blend': 0 } }), layers: style.layers.map(l => named(st.base === 'dark' ? blue(l) : l)).map(l => l.type === 'symbol' && /country|state|city|water_name/.test(l.id) && /name/.test(JSON.stringify(l.layout && l.layout['text-field'] || '')) ? { ...l, layout: { ...l.layout, 'text-field': name } } : l) };
  }
  function setBase(b) {
    st.base = b; s2Calm(); s2.seen = s2.slow = false; s2.miss = 0;
    document.querySelectorAll('[data-base]').forEach(x => { const on = x.dataset.base === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    drawBase(); satNote();
  }
  // The sharper pictures: asked for only while Satellite is chosen, from zoom 6 on, and never on the Simulated map (its report carries the picture with another credit).
  // When they do not answer, the coarse picture stays and they are left alone for ten minutes, until the visitor chooses Satellite again.
  const s2 = { off: 0, seen: false, slow: false, miss: 0, wait: 0, quit: 0 }, s2On = () => st.base === 'satellite' && Date.now() > s2.off && !simulated();
  const baseStyle = () => { const b = BASES[st.base]; if (st.base !== 'satellite' || Date.now() > s2.off) return b; const { s2: _, ...sources } = b.sources; return { ...b, sources, layers: b.layers.filter(l => l.id !== 's2') }; };
  // the background as chosen; what the map says while it does not come is shown in the same place as the notes on the satellite picture (map-start.js)
  // on a phone it waits until the credits have had their first seconds: both stand in the same place
  let back = null, away = '', credits = false;
  const drawBase = (options = {}) => { const s = baseStyle(); back.show(s, typeof s === 'string' ? options : { ...options, transformStyle: latin }); };
  const s2Calm = () => { clearTimeout(s2.wait); clearTimeout(s2.quit); s2.wait = s2.quit = 0; };
  function s2Stop() { s2Calm(); if (!map.getSource('s2')) return; s2.off = Date.now() + 600000; if (map.getLayer('s2')) map.removeLayer('s2'); map.removeSource('s2'); satNote(); }
  function watchS2() {
    map.on('dataloading', e => { if (e.sourceId !== 's2' || !e.tile) return; if (!s2.wait) s2.wait = setTimeout(() => { s2.slow = true; satNote(); }, 8000);
      if (!s2.quit && !s2.seen) s2.quit = setTimeout(() => { if (map.getZoom() >= S2.from && s2On()) s2Stop(); else s2Calm(); }, 20000); });
    map.on('data', e => { if (e.sourceId === 's2' && e.tile) { s2Calm(); s2.seen = true; s2.slow = false; s2.miss = 0; satNote(); } });
    map.on('error', e => { if (e.sourceId === 's2' && ([429, 503].includes(e.error && e.error.status) || ++s2.miss >= 3)) s2Stop(); });
    map.on('zoom', satNote);
  }
  function satNote() {
    const n = $('#wmSat'), z = map.getZoom(), sharp = s2On(), end = sharp ? S2.end : SAT.end, soft = sharp && s2.seen ? S2.soft : SAT.soft;
    let t = st.base === 'satellite' || credits ? '' : away;
    if (st.base === 'satellite' && z >= S2.from) t = z >= end ? 'No satellite picture this close.' + (sharp || simulated() ? '' : ' The sharper pictures do not answer now.')
      : sharp && s2.seen ? 'Satellite pictures from 2016' + (z >= soft ? `, coarse this close: one dot is ${S2.dot}.` : '') : sharp && s2.slow ? 'The sharper pictures are slow to come. Until then this one is coarse.'
      : !sharp && !simulated() ? `The sharper pictures do not answer now. This one is coarse: one dot is ${SAT.dot}.` : z >= soft ? `The satellite picture is coarse here: one dot is ${SAT.dot}.` : '';
    n.classList.toggle('wm-away', st.base !== 'satellite'); const s = n.querySelector('span'); if (s.textContent !== t) s.textContent = t; n.querySelector('button').hidden = z < soft || st.base !== 'satellite'; n.querySelector('small').hidden = !(sharp && s2.seen && t && z < end); if (n.hidden !== !t) { n.hidden = !t; tidy(); }
  }
  function setProj(p) {
    st.proj = p; setTimeout(rim);
    document.querySelectorAll('[data-proj]').forEach(x => { const on = x.dataset.proj === p; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    // isStyleLoaded() is false while tiles still load, so a click then was ignored; apply now, or on the next style.load
    try { map.setProjection({ type: p }); } catch { /* style not parsed yet: the style.load handler applies st.proj */ }
  }
  // The panel starts open on a desktop (wm-closed hides it) and closed on a phone (wm-open shows it).
  const phone = matchMedia('(max-width: 760px), (max-width: 1020px) and (max-height: 500px) and (pointer: coarse)');   // the same words as in world-map.css
  function panelState() {
    const b = document.body.classList, open = phone.matches ? b.contains('wm-open') : !b.contains('wm-closed');
    $('.wm-panel-toggle').setAttribute('aria-expanded', open); cutKey();
  }
  function closeInfo() { st.info = null; $('#wmInfo').hidden = true; document.body.classList.remove('wm-detail'); cutKey(); if (SIM) SIM.deselect(); }
  function bindPanel() {
    $('.wm-panel-toggle').onclick = () => {
      if (phone.matches) { closeInfo(); document.body.classList.toggle('wm-open'); } else document.body.classList.toggle('wm-closed');
      panelState();
    };
    phone.addEventListener('change', panelState); panelState();
  }
  async function start() {
    // ?show=dc opens the map with that layer over the grid only (links from the Data centres page)
    // ?layers=a,b opens a shared view; neither changes what this device remembers until the visitor changes a layer
    const query = new URLSearchParams(location.search), show = query.get('show'), known = l => new Set(l.filter(id => ITEMS[id]));
    if (ITEMS[show]) st.on = new Set(['grid', 'stations', show]);
    else if (query.has('layers')) st.on = known(query.get('layers').split(','));
    else try { const mine = JSON.parse(localStorage.getItem(KEEP)); if (Array.isArray(mine)) st.on = known(mine); } catch { /* storage is off or unreadable: the normal start */ }
    bindPanel();
    if (!window.maplibregl) { status('The map library could not load.'); $('#wmLayers').textContent = 'The map library could not load. Load the page again to try once more.'; return; }
    if (window.pmtiles) { const proto = new pmtiles.Protocol(); maplibregl.addProtocol('pmtiles', proto.tile); }
    // the map waits four seconds for the list at most: when it comes later, or not at all, everything else is there
    { const list = readTiles(), soon = await Promise.race([list, new Promise(done => setTimeout(done, 4000))]); if (soon) takeTiles(soon); else list.then(takeTiles); }
    const q = new URLSearchParams(location.search).get('tiles');   // local review of a tile build: ?tiles=http://127.0.0.1:PORT/
    if (q && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(q)) {
      const m = await get(q + 'manifest.json'); if (m) { Object.entries(m.files).forEach(([n, f]) => { f.url = q + n; }); st.tiles = m; }
    }
    map = new maplibregl.Map({ container: 'wmMap', center: [14, 32], zoom: !phone.matches ? 2.5 : innerHeight > 500 ? 1.4 : 0.75, hash: 'map', attributionControl: { compact: true }, maxPitch: 70, canvasContextAttributes: { antialias: !phone.matches } });
    window.__wm = map;
    if (window.NordlMap3D) NordlMap3D.attach(map, { get, onChange: n => { $('#wm3dNote').hidden = !n; } });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    { const line = document.querySelector('.maplibregl-ctrl-attrib'), left = document.querySelector('.maplibregl-ctrl-bottom-left');
      if (line) line.addEventListener('click', () => { asked = line.classList.contains('maplibregl-compact-show'); tidy(); });
      if (line && left && typeof ResizeObserver === 'function') { const watch = new ResizeObserver(tidy); [line, left, map.getContainer(), $('#wmInfo'), $('#wmSat')].forEach(x => watch.observe(x));
        new MutationObserver(placeLost).observe(left, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] }); } }      // a key that comes, goes or moves
    // MapLibre sizes itself again 50 ms after a change, with the room it finds at that moment. When the details close and the list opens just around it, that is the
    // full height, and the browser reports no change afterwards because the room is half again: look once more in the next frame
    map.on('resize', () => requestAnimationFrame(() => { const c = map.getCanvas(), b = map.getContainer(); if (b.clientWidth && b.clientHeight && (c.clientWidth !== b.clientWidth || c.clientHeight !== b.clientHeight)) { map.resize(); map.triggerRepaint(); } }));
    // Desktop starts with the credits folded. A phone shows them until the map is touched, or for five seconds: that is what OpenStreetMap asks for. The i button opens them again
    if (phone.matches) { credits = true; const foldCredits = () => { const a = document.querySelector('.maplibregl-ctrl-attrib'); if (a && !asked) a.classList.remove('maplibregl-compact-show'); credits = false; satNote(); };
      map.getCanvasContainer().addEventListener('pointerdown', foldCredits, { once: true }); const seen = () => { const a = document.querySelector('.maplibregl-ctrl-attrib'); if (a && a.textContent.includes('OpenStreetMap')) { map.off('sourcedata', seen); setTimeout(foldCredits, 5000); } };
      map.on('sourcedata', seen); }
    if (!phone.matches) map.once('load', () => { const a = document.querySelector('.maplibregl-ctrl-attrib'); if (a) a.classList.remove('maplibregl-compact-show'); });
    // without map-start.js the map starts as it always did: with its background, or not at all
    back = window.NordlMapStart ? NordlMapStart(map, { get, change: s => latin(null, s), say: t => { away = t; satNote(); if (t && credits) setTimeout(() => { credits = false; satNote(); }, 9000); } }) : { show: (style, options) => map.setStyle(style, { ...options, transformStyle: latin }) };
    map.on('style.load', () => { map.setProjection({ type: st.proj }); addOverlays(); rim(); }); map.on('move', rim); map.on('resize', rim);
    // The browser may take the graphics away (little memory, a computer that slept) and give them back empty: build the map again, or it stays blank
    if (window.NordlMapLost) NordlMapLost.watch(map, () => drawBase({ diff: false }));
    map.getContainer().append($('#wmSat')); $('#wmSat button').onclick = () => setBase('relief'); watchS2(); drawBase();
    map.on('error', e => { const id = { topo: 'topo', 'nve-published-grid': 'nvegrid', 'nve-grid-national-overview': 'nvegrid' }[e.sourceId]; if (id && st.on.has(id)) status(ITEMS[id].name + ' could not load completely.'); });
    map.on('moveend', () => { cutKey(); map.once('render', cutKey); });      // the key follows the country in view
    setInterval(refreshLive, 600000);
    const clickable = () => ['plants', 'towers', 'canals', 'stations', 'grid', 'grid-cable', 'price', 'price-label', 'flows-arrow', 'flows-unsure', 'weather-label', 'snow-label', 'outages-area', 'outages-cover', 'outages-gap', 'large-cover', 'large-gap', ...Object.keys(st.json)].filter(l => map.getLayer(l));
    // What a press opens: a mark or line near the finger, else the area under it. Then come the area of a grid company
    // (Power outages now) and last a whole country; both stay reachable below the smaller area's details.
    const whole = f => ['large-cover', 'large-gap'].includes(f.layer.id), firm = f => ['outages-cover', 'outages-gap'].includes(f.layer.id), sure = f => !whole(f) && !firm(f), smallest = a => a.find(sure) || a.find(firm) || a[0];
    // the country or grid company at a place, from the outlines themselves: they can be drawn seconds later than the smaller areas
    const inRing = (ring, x, y) => ring.reduce((n, [a, b], i) => { const [c, d] = ring[(i || ring.length) - 1]; return (b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a ? !n : n; }, false);
    const coverAt = (id, { lng, lat }) => st.on.has(id) && st.json[id] ? st.json[id].data.features.find(f => f.properties.is === 'cover' && (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).some(([out, ...holes]) => inRing(out, lng, lat) && !holes.some(h => inRing(h, lng, lat)))) : null;
    // For a moment after the map has moved, MapLibre still answers with the places where the marks stood before. So a power cut or a large plant is
    // looked up in its own data, where it stands now; and an answer with a mark that is no longer there is not used.
    const off = (at, q) => { const c = map.project(at); return Math.hypot(c.x - q.x, c.y - q.y); }, isMark = f => !!OUT[f.layer.id];
    const markAt = e => { const z = map.getZoom(), size = z < 5 ? .45 + .55 * Math.max(0, z - 1) / 4 : 1 + .5 * Math.min(5, z - 5) / 5, here = e.lngLat.wrap(); let best = null, d = 4 + 6.6 * size;
      Object.keys(OUT).forEach(id => { const l = map.getLayer(id); if (!l || !st.on.has(id) || !st.json[id] || z < (l.minzoom || 0) || z >= (l.maxzoom || 24)) return;
        st.json[id].data.features.forEach(f => { if (f.geometry.type !== 'Point' || here.distanceTo(new maplibregl.LngLat(...f.geometry.coordinates)) > 2e6) return;      // not one behind the globe
          const n = off(f.geometry.coordinates, e.point); if (n <= d) { d = n; best = { layer: { id, type: 'symbol' }, properties: f.properties, geometry: f.geometry }; } }); });
      return best; };
    const onTop = f => f.layer.type !== 'fill' && ABOVE.slice(1).includes(f.layer.id.split('-')[0]);      // drawn as high as the marks, or higher
    map.on('click', e => {
      const mine = ++pressed, end = performance.now() + 300;
      const again = q => { if (mine !== pressed || simulated()) return; try { press(q); } catch (x) { if (!swapping(x)) throw x; if (performance.now() < end) requestAnimationFrame(() => again({ point: map.project(e.lngLat), lngLat: e.lngLat })); } };      // the place that was pressed, also when the map has moved since
      again(e);
    });
    // for a moment after a layer gets new figures the map cannot say what lies at a place
    let pressed = 0; const swapping = x => /feature index out of bounds/.test(String(x && x.message || x));
    const press = e => {
      const solid = window.NordlMap3D && NordlMap3D.hit(e.point); if (solid) { showInfo(solid); return; }
      const layers = clickable(), ask = where => map.queryRenderedFeatures(where, { layers }).filter(f => !isMark(f) || off(f.geometry.coordinates, e.point) < 40), near = ask([[e.point.x - 4, e.point.y - 4], [e.point.x + 4, e.point.y + 4]]);
      let f = near.find(sure), around = []; if (!f || !onTop(f)) f = markAt(e) || f;
      if (!f || f.layer.type === 'fill') { const at = ask(e.point); f = smallest(at) || f || smallest(near);
        if (f && !whole(f)) around = (f.layer.id.startsWith('outages') ? ['large'] : ['outages', 'large']).map(id => ({ id, f: coverAt(id, e.lngLat.wrap()) })).filter(x => x.f); }
      if (f) showInfo(f, around);
    };
    map.on('mousemove', e => { if (simulated()) return; let on = false; try { on = map.queryRenderedFeatures(e.point, { layers: clickable() }).length > 0; } catch (x) { if (!swapping(x)) throw x; } map.getCanvas().style.cursor = on || (window.NordlMap3D && NordlMap3D.hit(e.point)) ? 'pointer' : ''; });
    const tilt = document.querySelector('[data-tilt]');
    tilt.onclick = () => map.easeTo({ pitch: map.getPitch() > 10 ? 0 : 60, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700 });
    const leaning = () => { const on = map.getPitch() > 10; tilt.classList.toggle('on', on); tilt.setAttribute('aria-pressed', on); }; map.on('pitchend', leaning); leaning();
    document.querySelectorAll('[data-base]').forEach(b => b.onclick = () => setBase(b.dataset.base));
    document.querySelectorAll('[data-proj]').forEach(b => b.onclick = () => setProj(b.dataset.proj));
    bindTime(); renderPanel(); bindSearch();
    if (!SIM) $('[data-mode=sim]').disabled = true; else SIM.attach(map, { get, esc, fmt, status, closeInfo, panelState, onMode: on => { if (on && timer) stopPlay(); applyVisibility(); } });
    for (const id of st.on) await ensureJson(id);
    if (st.noTiles) status(NO_TILES);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
