/* The background of a large map comes from OpenFreeMap. When it does not answer, the page's own layers must show all the same:
     const start = NordlMapStart(map, { get, change, say })
     start.show(style, options)   style: an address, or a style of our own (drawn at once)
   get: reads one of our own files; change(style): last changes to a style that came; say(text): what the visitor reads, '' when all is well.
   No answer within some seconds, or a refusal: our outlines of land and borders (Natural Earth, public domain) without letters, a line that says so,
   and a new try after 10, 20, 40 and then every 60 seconds. A map that already shows a background keeps it meanwhile. */
(function (root) {
  'use strict';
  const PATIENCE = 6000, GIVE_UP = 30000, PAUSE = [10000, 20000, 40000, 60000], INK = { sea: '#0b1724', land: '#26394a', line: '#5a7288' };
  const NONE = 'nordl-no-letters', MISSING = 'The background map did not load. Simple outlines are shown; names and numbers on the map are missing until it comes.', BEFORE = 'The new background did not load yet. The one before stays until it comes.';
  root.NordlMapStart = function (map, { get, change = s => s, say = () => {} }) {
    const kept = {}; let turn = 0, timer = 0, shown = false, bare = false, source = '', came = true, miss = 0, wanted = null, tries = 0;
    // a letter that never comes holds back the whole tile it is in, colours and points too: answer at once, with nothing
    // (the address that ends in "wait" is a style that is on its way: until the real one comes the map can be asked for its layers and says that it has none)
    maplibregl.addProtocol(NONE, r => r.url.endsWith('//wait') ? new Promise(() => {}) : Promise.resolve({ data: new ArrayBuffer(0) }));
    const ask = (url, letters) => { const c = new AbortController(), t = setTimeout(() => c.abort(), GIVE_UP), read = (u, as = 'json') => fetch(u, { signal: c.signal }).then(r => { if (!r.ok) throw new Error(u); return r[as](); });
      return read(url).then(async s => { if (letters) await Promise.all([...Object.values(s.sources).filter(x => x.url).map(x => read(x.url)), read(s.glyphs.replace('{fontstack}', 'Noto Sans Bold').replace('{range}', '0-255'), 'arrayBuffer')]); return s; }).finally(() => clearTimeout(t)); };
    const lay = async mine => { const [land, borders] = await Promise.all([get('data/atlas-world-land-v512.json'), get('data/atlas-world-borders-v512.json')]); if (mine !== turn || !bare) return;
      const put = () => { if (mine !== turn || !bare || map.getSource('start-land')) return; const first = map.getStyle().layers[1], under = first && first.id;
        if (land) { map.addSource('start-land', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: land.polygons } }, attribution: 'Outlines: Natural Earth' }); map.addLayer({ id: 'start-land', type: 'fill', source: 'start-land', paint: { 'fill-color': INK.land } }, under); }
        if (borders) { map.addSource('start-borders', { type: 'geojson', data: { type: 'FeatureCollection', features: borders.features } }); map.addLayer({ id: 'start-borders', type: 'line', source: 'start-borders', paint: { 'line-color': INK.line, 'line-width': 1 } }, under); } };
      try { put(); } catch { map.once('style.load', put); } };
    const draw = (style, options) => { shown = true; came = false; miss = 0; map.setStyle(style, options); };
    function without() {
      if (shown && !bare) { say(BEFORE); return; }
      say(MISSING); if (bare) return; bare = true; source = '';
      draw({ version: 8, glyphs: NONE + '://{fontstack}/{range}', sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': INK.sea } }] }, { diff: false }); lay(turn);
    }
    function attempt() {
      const mine = turn, url = wanted; clearTimeout(timer); timer = setTimeout(() => { if (mine === turn) without(); }, PATIENCE);
      (kept[url] && !tries ? Promise.resolve(kept[url]) : ask(url, tries > 0)).then(s => { if (mine !== turn) return; clearTimeout(timer); kept[url] = s; bare = false; say('');
        source = Object.keys(s.sources).find(k => s.sources[k].type === 'vector') || ''; draw(change(s), { diff: false });
      }).catch(() => { if (mine === turn) later(); });
    }
    function later() { without(); const mine = turn; clearTimeout(timer); timer = setTimeout(() => { if (mine === turn) attempt(); }, PAUSE[Math.min(tries++, PAUSE.length - 1)]); }
    // the style came, its tiles do not: the same. One tile that fails is no reason, nor is a slow connection
    map.on('sourcedata', e => { if (e.sourceId === source && e.tile && e.tile.state === 'loaded') { came = true; tries = 0; } });
    map.on('error', e => { if (!source || e.sourceId !== source || came || e.tile && ++miss < 3) return; source = ''; shown = false; turn++; later(); });
    return { show(style, options = {}) { turn++; clearTimeout(timer); tries = 0; if (options.diff === false) shown = false;
      if (typeof style === 'string') { wanted = style; if (options.diff === false) bare = false; if (!shown) map.setStyle(NONE + '://wait', { diff: false }); attempt(); } else { bare = false; source = ''; say(''); draw(style, options); } } };
  };
})(window);
