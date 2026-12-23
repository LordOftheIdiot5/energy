/* The background of the maps inside the pages (gas storage, power plants, plant profile): dark on the dark site, light on the light one,
   and never an empty field. When the background tiles do not arrive, our own outlines of land and borders (Natural Earth, public domain)
   are drawn instead, and the page says so.
     NordlMapBase.style()            the style for the theme now
     NordlMapBase.keep(map, layers)  follow the theme and watch the tiles. layers: ids (or starts of ids) of the page's own layers and
                                     sources, carried over to the other theme */
(function (root) {
  'use strict';
  const URL_OF = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };
  const INK = { dark: { sea: '#0b1724', land: '#26394a', line: '#5a7288' }, light: { sea: '#cfdbe3', land: '#f3f4f2', line: '#8b9aa8' } };
  const SEA = 'nordl-outline-sea', LAND = 'nordl-outline-land', LINE = 'nordl-outline-borders', OURS = [SEA, LAND, LINE];
  const theme = () => document.body.dataset.theme === 'light' ? 'light' : 'dark', style = () => URL_OF[theme()];
  const WORLD = [[[-180, -85.05], [180, -85.05], [180, 85.05], [-180, 85.05], [-180, -85.05]]];
  // the style to use when even the style file does not come: only a sea colour; the outlines are laid on it
  const bare = () => ({ version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': INK[theme()].sea } }] });
  let outlines = null;
  function load() {
    const get = u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); });
    return outlines || (outlines = Promise.all([get('data/atlas-world-land-v512.json'), get('data/atlas-world-borders-v512.json')]).then(([land, borders]) => ({
      land: { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: land.polygons } },
      borders: { type: 'FeatureCollection', features: borders.features } })).catch(e => { outlines = null; throw e; }));
  }
  const PATIENCE = 6000;   // after this long without one background tile the outlines are drawn; the tiles still take over when they come
  function keep(map, layers = []) {
    let now = theme(), came = false, styled = false, missing = false, gone = false, timer = 0, last = null;   // last: the style before a change, with the page's own layers
    const note = document.createElement('p'); note.className = 'map-base-note'; note.setAttribute('role', 'status'); note.hidden = true;
    note.textContent = 'The background map did not load. Simple outlines are shown.'; map.getContainer().append(note);
    const tell = v => { missing = v; note.hidden = !v; };
    const background = id => !OURS.includes(id) && !layers.some(m => String(id).startsWith(m)) && map.getSource(id) && map.getSource(id).type === 'vector';
    // the dark style draws land and sea in almost the same black: give them the colours of our own outlines, and names one can read
    function shade() {
      if (theme() !== 'dark') return;
      const ink = INK.dark, set = (l, k, v) => { try { map.setPaintProperty(l.id, k, v); } catch { /* the style changed: it keeps its own colour */ } };
      for (const l of map.getStyle().layers) {
        const of = l['source-layer'];
        if (l.type === 'background') set(l, 'background-color', ink.land);
        else if (l.type === 'fill' && of === 'water') set(l, 'fill-color', ink.sea);
        else if (l.type === 'fill' && (of === 'landcover' || of === 'landuse')) set(l, 'fill-opacity', 0);
        else if (l.type === 'line' && of === 'waterway') set(l, 'line-color', ink.sea);
        else if (l.type === 'line' && of === 'boundary') set(l, 'line-color', ink.line);
        else if (l.type === 'line' && of === 'transportation') set(l, 'line-opacity', .3);
        else if (l.id === 'place_state') map.setLayoutProperty(l.id, 'visibility', 'none');      // region names crowd out the countries
        else if (l.type === 'symbol' && of === 'place') { set(l, 'text-color', '#d3dee8'); set(l, 'text-halo-color', ink.sea); }
      }
    }
    // the page's own sources and layers of the style before, put on the new one: pictures from above under the names, the page's shapes on top.
    // By hand, because the library's own way (transformStyle) waits for ever when the style before never came
    function put(before) {
      const own = id => layers.some(m => id.startsWith(m)), names = map.getStyle().layers.find(l => l.type === 'symbol');
      for (const [id, source] of Object.entries(before.sources)) if (own(id)) map.addSource(id, source);
      for (const l of before.layers) if (own(l.id)) map.addLayer(l, names && (l.type === 'raster' || l.type === 'hillshade') ? names.id : undefined);
    }
    async function draw() {
      let o; try { o = await load(); } catch { return; }
      if (gone || came || !styled || map.getLayer(LAND)) return;
      const ink = INK[theme()], first = map.getStyle().layers.find(l => l.type !== 'background'), under = first && first.id;
      map.addSource(SEA, { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: WORLD } } });
      map.addSource(LAND, { type: 'geojson', data: o.land, attribution: 'Outlines: Natural Earth' }); map.addSource(LINE, { type: 'geojson', data: o.borders });
      map.addLayer({ id: SEA, type: 'fill', source: SEA, paint: { 'fill-color': ink.sea } }, under);
      map.addLayer({ id: LAND, type: 'fill', source: LAND, paint: { 'fill-color': ink.land } }, under);
      map.addLayer({ id: LINE, type: 'line', source: LINE, paint: { 'line-color': ink.line, 'line-width': 1 } }, under);
    }
    const clear = () => { for (const id of OURS) if (map.getLayer(id)) map.removeLayer(id); for (const id of OURS) if (map.getSource(id)) map.removeSource(id); };
    const fail = () => { if (gone || came || !styled) return; tell(true); draw(); };
    const wait = () => { clearTimeout(timer); timer = setTimeout(fail, PATIENCE); };
    map.on('style.load', () => {
      const mine = last; last = null; styled = true; shade();
      if (mine) put(mine);
      if (missing) draw(); else wait();
    });
    map.on('error', e => {
      if (e.sourceId) { if (styled && background(e.sourceId)) fail(); return; }
      if (!styled && !gone) { tell(true); setTimeout(() => { if (!gone && !styled) map.setStyle(bare(), { diff: false }); }); }      // the style file itself did not come
    });
    map.on('sourcedata', e => { if (came || !e.tile || e.tile.state !== 'loaded' || !background(e.sourceId)) return; came = true; clearTimeout(timer); clear(); tell(false); });
    const again = () => { if (styled) last = map.getStyle(); came = styled = false; map.setStyle(style(), { diff: false }); };
    map.on('webglcontextrestored', again);      // the browser took the graphics away and gave them back empty
    const eye = new MutationObserver(() => { if (theme() !== now) { now = theme(); again(); } });
    eye.observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });
    map.on('remove', () => { gone = true; clearTimeout(timer); eye.disconnect(); });
  }
  root.NordlMapBase = { style, keep };
})(window);
