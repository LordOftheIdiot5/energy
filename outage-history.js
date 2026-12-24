// How often and how long the power goes out, per area: the layer "How often the power goes out" of the world map.
// Data: data/outage-history-v1.json (docs/OUTAGE-HISTORY.md). Only sources whose terms clearly allow display are shown.
// Each country counts power cuts in its own way, so each has its own colours and its own key: they are never put on one scale.
(function (root) {
  'use strict';
  const SHOWN = [
    { country: 'SE', name: 'Sweden', what: 'municipality', url: 'data/world-map/outage-areas-se-v1.json', box: [10.5, 55, 24.3, 69.2], at: [16.5, 62.4], z: 3.9 },
    { country: 'US', name: 'United States', what: 'state', url: 'data/world-map/outage-areas-us-v1.json', box: [-179, 18, -66, 72], at: [-97, 39], z: 3 }];
  const LAYERS = ['cuthistory', 'cuthistory-edge'], LEAST = 3;      // a typical year needs at least this many years
  const pick = { of: 'minutes', year: 'typical', storms: 'all' };
  const definition = c => c.country === 'SE' ? 'se-long-unplanned' : pick.storms === 'all' ? 'us-all' : 'us-normal';
  const num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  const fmt = (v, digits = 0) => v.toLocaleString('en-GB', { maximumFractionDigits: digits });
  const amount = (v, of = pick.of) => v == null ? 'no figure' : of === 'minutes' ? `${fmt(v)} minutes` : `${fmt(v, 1)} ${fmt(v, 1) === '1' ? 'cut' : 'cuts'}`;
  const middle = l => { const s = [...l].sort((a, b) => a - b), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };
  let kept = null;      // { history, outlines: { SE, US } }

  const clear = d => new Set((d.sources || []).filter(s => s.licenceClear === true).map(s => s.id));
  // the rows of one country in the chosen way of counting: Map of area code -> [{ year, minutes, times }]
  function rows(d, c) {
    const ok = clear(d), def = definition(c), out = new Map();
    d.areas.forEach(r => { if (r.country !== c.country || r.definition !== def || !r.geo || !ok.has(r.source)) return;
      if (!out.has(r.geo)) out.set(r.geo, []); out.get(r.geo).push({ year: r.year, minutes: num(r.minutes), times: num(r.times), source: r.source }); });
    return out;
  }
  function value(list, of = pick.of, year = pick.year) {
    if (year !== 'typical') { const r = list.find(x => x.year === +year); return r ? r[of] : null; }
    const all = list.map(r => r[of]).filter(v => v != null); return all.length >= LEAST ? middle(all) : null;
  }
  const step = (v, breaks) => breaks.filter(b => v >= b).length;
  const years = d => [...new Set(d.areas.filter(r => SHOWN.some(c => c.country === r.country) && clear(d).has(r.source)).map(r => r.year))].sort((a, b) => b - a);
  const span = list => { const y = list.map(r => r.year).sort((a, b) => a - b); return y.length > 1 ? `${y[0]}–${y[y.length - 1]}` : String(y[0] || ''); };

  function shapes() {
    const d = kept.history, features = [], credits = [];
    SHOWN.forEach(c => {
      const o = kept.outlines[c.country], R = rows(d, c), scale = d.scales[definition(c)]; if (!o || !scale) return;
      const from = new Set(); R.forEach(l => l.forEach(r => from.add(r.source)));
      credits.push([...d.sources.filter(s => from.has(s.id)), ...o.sources].map(s => s.credit.replace(/^Source: /, '')).join(' and '));
      o.features.forEach(f => { const list = R.get(f.properties.id) || [], v = value(list);
        features.push({ type: 'Feature', geometry: f.geometry, properties: { id: f.properties.id, name: f.properties.name, country: c.country, value: v, color: v == null ? d.unknownColour : scale.colours[step(v, scale[pick.of])] } }); });
    });
    return { data: { type: 'FeatureCollection', features }, count: features.filter(f => f.properties.value != null).length, attribution: 'Power cut history: ' + credits.join('; ') };
  }
  // get(url) gives the parsed file, or null
  async function layer(d, get) {
    if (!d || d.schemaVersion !== 1 || !Array.isArray(d.areas) || !d.scales) throw Error('history');
    const got = await Promise.all(SHOWN.map(c => get(c.url))), outlines = {};
    SHOWN.forEach((c, i) => { if (got[i] && Array.isArray(got[i].features)) outlines[c.country] = got[i]; });
    if (!Object.keys(outlines).length) throw Error('outlines');
    kept = { history: d, outlines }; return shapes();
  }
  function set(k, v) { pick[k] = v; return shapes(); }

  function addLayers(map, source) {
    map.addLayer({ id: 'cuthistory', type: 'fill', source, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['==', ['get', 'value'], null], 0.55, 0.92] } });
    map.addLayer({ id: 'cuthistory-edge', type: 'line', source, paint: { 'line-color': '#06101a', 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.3, 7, 1.2] } });
  }

  // under the background's place names, so that the colours can be as strong as in the key and the names still read
  function under(map) { const name = map.getStyle().layers.find(l => l.type === 'symbol'); if (name) LAYERS.forEach(l => { if (map.getLayer(l)) map.moveLayer(l, name.id); }); }

  // ---------------------------------------------------------------- words
  const esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
  const title = () => `${pick.of === 'minutes' ? 'Minutes without power' : 'Number of power cuts'} per customer, ${pick.year === 'typical' ? 'typical year' : pick.year}`;
  function keyOf(c) {      // one country's own key
    const s = kept.history.scales[definition(c)], b = s[pick.of], n = v => fmt(v, 2);
    const words = s.colours.map((_, i) => i === 0 ? `under ${n(b[0])}` : i === b.length ? `${n(b[i - 1])} or more` : `${n(b[i - 1])}–${n(b[i])}`);
    return `<span class="hist-key"><b>${esc(s.label)}</b><span class="hist-steps">${s.colours.map((k, i) => `<span><i style="background:${k}"></i>${words[i]}</span>`).join('')}</span></span>`;
  }
  const only = `Only ${SHOWN.map(c => c.name).join(' and the ')}: no figures here for other places, which does not mean few power cuts`;
  const lost = () => SHOWN.filter(c => kept && !kept.outlines[c.country]).map(c => `${c.name} could not be loaded. `).join('');
  function panel() {      // the choices and keys in the list of layers
    if (!kept) return '';
    const sel = (k, label, list) => `<label>${label} <select data-hist="${k}">${list.map(([v, n]) => `<option value="${v}"${String(pick[k]) === String(v) ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
    return `<div class="wm-sub">${sel('of', 'Show', [['minutes', 'Minutes without power'], ['times', 'Number of power cuts']])}
      ${sel('year', 'Year', [['typical', 'Typical year'], ...years(kept.history).map(y => [y, y])])}
      ${sel('storms', 'US major storms', [['all', 'Counted'], ['normal', 'Left out']])}
      <div class="wm-chips">${SHOWN.map(c => `<button type="button" class="wm-tchip" data-histgo="${c.country}">Go to ${esc(c.name)}</button>`).join('')}</div></div>`;
  }
  const words = () => kept ? `<span class="wm-hist"><b>${esc(title())}</b> ${esc(lost())}${esc(only)}. Countries count in different ways, so do not compare their colours.</span>` : '';
  // is some of the country on the screen? Zoomed out the globe's own bounds reach far beyond what one sees, so points are tried there
  function inView(map, c) {
    const [w, s, e, n] = c.box, m = map.getCenter(), lng = ((m.lng + 540) % 360) - 180, r = map.getCanvas().getBoundingClientRect(), rad = Math.PI / 180;
    if (lng > w && lng < e && m.lat > s && m.lat < n) return true;
    if (map.getZoom() >= 5) { const b = map.getBounds(); return b.getSouth() < n && b.getNorth() > s && [-360, 0, 360].some(o => b.getWest() < e + o && b.getEast() > w + o); }
    for (let i = 0; i <= 8; i++) for (let k = 0; k <= 8; k++) { const x = w + (e - w) * i / 8, y = s + (n - s) * k / 8;
      if (Math.sin(y * rad) * Math.sin(m.lat * rad) + Math.cos(y * rad) * Math.cos(m.lat * rad) * Math.cos((x - lng) * rad) < .5) continue;      // behind the globe, or a sliver near its rim (more than 60 degrees away)
      const q = map.project([x, y]); if (q.x > 0 && q.y > 0 && q.x < r.width && q.y < r.height) return true; }
    return false;
  }
  // the source line at the bottom of the map can be open, on one row or more: the key and the scale then stand above it
  let watch = null;
  function clearOf(place) {
    place.style.marginBottom = ''; if (!place.querySelector('.hist-onmap')) return;
    const line = place.parentElement.querySelector('.maplibregl-ctrl-attrib'); if (!line) return;
    const a = line.getBoundingClientRect(), k = place.getBoundingClientRect(); if (a.left < k.right && a.top < k.bottom && k.top < a.top) place.style.marginBottom = `${Math.ceil(k.bottom - a.top)}px`;
    if (!watch && typeof ResizeObserver === 'function') { watch = new ResizeObserver(() => clearOf(place)); watch.observe(line); watch.observe(place.parentElement); }
  }
  // the key that lies on the map, so that the colours are explained also when the list of layers is closed
  function mapKey(map, on) {
    const place = map && map.getContainer().querySelector('.maplibregl-ctrl-bottom-left'); if (!place) return;
    let box = place.querySelector('.hist-onmap'); if (!on || !kept) { if (box) { box.remove(); clearOf(place); } return; }
    const here = SHOWN.filter(c => kept.outlines[c.country] && inView(map, c));
    const html = `<b class="hist-title">${esc(title())}</b>${here.map(keyOf).join('')}${here.length ? '<span class="hist-none"><i></i>no figure</span>' : `<span>${esc(lost() + only)}.</span>`}`;
    if (!box) { box = document.createElement('div'); box.className = 'hist-onmap'; place.prepend(box); }
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
    clearOf(place); requestAnimationFrame(() => clearOf(place));      // again when the bar with the hours has come or gone
  }
  // the details of one area
  function details(p) {
    const c = SHOWN.find(x => x.country === p.country), list = rows(kept.history, c).get(p.id) || [], src = kept.history.sources.find(s => list[0] && s.id === list[0].source);
    const line = of => { const v = value(list, of), all = list.filter(r => r[of] != null), low = Math.min(...all.map(r => r[of])), high = Math.max(...all.map(r => r[of]));
      return pick.year !== 'typical' || v == null ? amount(v, of) + (v == null ? '' : ' per customer') : `${amount(v, of)} per customer (${fmt(low, of === 'times' ? 1 : 0)} to ${fmt(high, of === 'times' ? 1 : 0)} in single years)`; };
    return [['Year', pick.year === 'typical' ? `typical: the middle one of ${span(list)}` : pick.year], ['No power', line('minutes')], ['How often', line('times')],
      ['Counted', kept.history.definitions[definition(c)].replace(/^[^:]+: /, '')], ['Area', `a whole ${c.what}: this says nothing about a single address, line or station, or about the next power cut`], ['Figures', src ? `${src.name} (${src.licence.replace(/ \(http.*\)$/, '')})` : null]];
  }
  if (typeof document !== 'undefined') { const s = document.createElement('style');
    s.textContent = `.wm-hist{display:block}.wm-hist b{color:#eaf3ff}.hist-onmap{clear:both;margin:0 0 6px 10px;padding:7px 9px;width:max-content;max-width:min(250px,calc(100vw - 80px));border-radius:9px;background:rgba(9,20,31,.9);color:#d5e2ee;font:12px/1.35 "DM Sans",system-ui,sans-serif}.hist-title{display:block;color:#fff}.hist-key{display:block;margin-top:5px}.hist-key>b{display:block;font-weight:500}.hist-steps{display:flex;margin-top:3px}.hist-steps>span{flex:1;font-size:10.5px;line-height:1.2;padding-right:3px}.hist-steps i{display:block;height:9px;margin-right:-3px;margin-bottom:2px}.hist-none{display:block;margin-top:4px}.hist-none i{display:inline-block;width:12px;height:9px;margin-right:5px;background:#5b6673}`;
    document.head.append(s); }
  const api = { SHOWN, LAYERS, pick, layer, set, shapes, value, step, rows, addLayers, under, panel, words, mapKey, details };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NordlOutageHistory = api;
})(typeof window === 'undefined' ? globalThis : window);
