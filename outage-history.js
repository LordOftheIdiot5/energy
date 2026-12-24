// How often and how long the power goes out, per area: the layer "How often the power goes out" of the world map.
// Data: data/outage-history-v1.json (docs/OUTAGE-HISTORY.md). Only sources whose terms clearly allow display are shown,
// and the one source in AGREED.
// Each country counts power cuts in its own way, so each has its own colours and its own key: they are never put on one scale.
(function (root) {
  'use strict';
  const SHOWN = [
    { country: 'SE', name: 'Sweden', what: 'municipality', url: 'data/world-map/outage-areas-se-v1.json', at: [16.5, 62.4], z: 3.9 },
    // The areas are known for 2025 only: companies merge, and a company with the same name may have had another area before. So no typical year.
    { country: 'NO', name: 'Norway', what: 'grid company’s area', url: 'data/world-map/outage-areas-no-companies-v1.json', gaps: 'data/world-map/outage-areas-no-gaps-v1.json', year: 2025, at: [12.5, 65.3], wide: [-3, 63.5], z: 3.6 },
    { country: 'US', name: 'United States', what: 'state', url: 'data/world-map/outage-areas-us-v1.json', at: [-97, 39], z: 3 }];
  // NVE states no clear reuse terms for its outage figures. The owner decided on 24 December 2026 to show Norway all the same, with credit
  // and with that said on the page. The decision is for this one source; the others without clear terms (Finland, Denmark, Europe) stay off.
  const AGREED = ['nve'];
  const LAYERS = ['cuthistory', 'cuthistory-edge'], LEAST = 3;      // a typical year needs at least this many years
  const pick = { of: 'minutes', year: 'typical', storms: 'all' };
  const definition = c => c.country === 'SE' ? 'se-long-unplanned' : c.country === 'NO' ? 'no-long-all-company' : pick.storms === 'all' ? 'us-all' : 'us-normal';
  const num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  const fmt = (v, digits = 0) => v.toLocaleString('en-GB', { maximumFractionDigits: digits });
  const amount = (v, of = pick.of) => v == null ? 'no figure' : of === 'minutes' ? `${fmt(v)} minutes` : `${fmt(v, 1)} ${fmt(v, 1) === '1' ? 'cut' : 'cuts'}`;
  const middle = l => { const s = [...l].sort((a, b) => a - b), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };
  let kept = null;      // { history, outlines: { SE, NO, US }, gaps: { NO }, spots: { country: [[west, south, east, north]] } }

  const clear = d => new Set((d.sources || []).filter(s => s.licenceClear === true || AGREED.includes(s.id)).map(s => s.id));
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
  // the figure to show for an area: a country whose areas are known for one year only has that year in place of a typical one
  const shown = (c, list, of = pick.of) => value(list, of, c.year && pick.year === 'typical' ? c.year : pick.year);
  const hasYear = c => !c.year || pick.year === 'typical' || +pick.year === c.year;
  // the Norwegian report writes company names in capitals
  const KEEP = /^(AS|SA|BKK|KE|RK|TN|TS|DE)$/;
  const called = (c, name) => c.country !== 'NO' ? name : name.split(' ').map(w => KEEP.test(w) ? w : w === 'OG' ? 'og' : w === 'E-VERK' ? 'E-verk' : w.split('-').map(x => x.charAt(0) + x.slice(1).toLowerCase()).join('-')).join(' ');
  const step = (v, breaks) => breaks.filter(b => v >= b).length;
  const years = d => [...new Set(d.areas.filter(r => SHOWN.some(c => c.country === r.country) && r.geo && clear(d).has(r.source)).map(r => r.year))].sort((a, b) => b - a);
  const span = list => { const y = list.map(r => r.year).sort((a, b) => a - b); return y.length > 1 ? `${y[0]}–${y[y.length - 1]}` : String(y[0] || ''); };

  function shapes() {
    const d = kept.history, features = [], credits = [];
    SHOWN.forEach(c => {
      const o = kept.outlines[c.country], R = rows(d, c), scale = d.scales[definition(c)]; if (!o || !scale) return;
      const from = new Set(); R.forEach(l => l.forEach(r => from.add(r.source)));
      credits.push([...d.sources.filter(s => from.has(s.id)), ...o.sources].map(s => s.credit.replace(/^Source: /, '') + (s.licenceClear === false ? ' (reuse terms not clearly stated)' : '')).join(' and '));
      o.features.forEach(f => { const list = R.get(f.properties.id) || [], v = shown(c, list);
        features.push({ type: 'Feature', geometry: f.geometry, properties: { id: f.properties.id, name: called(c, f.properties.name), country: c.country, value: v, color: v == null ? d.unknownColour : scale.colours[step(v, scale[pick.of])] } }); });
      ((kept.gaps[c.country] || {}).features || []).forEach(f => features.push({ type: 'Feature', geometry: f.geometry, properties: { id: f.properties.id, name: f.properties.name, why: f.properties.why, country: c.country, value: null, color: d.unknownColour } }));
    });
    return { data: { type: 'FeatureCollection', features }, count: features.filter(f => f.properties.value != null).length, attribution: 'Power cut history: ' + credits.join('; ') };
  }
  // the box around the largest piece of an area (Alaska's islands reach across the date line, so not around all of it)
  function spot(f) {
    let best = null; (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).forEach(([ring]) => { const x = ring.map(q => q[0]), y = ring.map(q => q[1]), b = [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
      if (!best || (b[2] - b[0]) * (b[3] - b[1]) > (best[2] - best[0]) * (best[3] - best[1])) best = b; }); return best;
  }
  // get(url) gives the parsed file, or null
  async function layer(d, get) {
    if (!d || d.schemaVersion !== 1 || !Array.isArray(d.areas) || !d.scales) throw Error('history');
    const [got, holes] = await Promise.all([SHOWN.map(c => get(c.url)), SHOWN.map(c => c.gaps ? get(c.gaps).catch(() => null) : null)].map(l => Promise.all(l))), outlines = {}, gaps = {}, spots = {};
    SHOWN.forEach((c, i) => { if (!got[i] || !Array.isArray(got[i].features)) return; outlines[c.country] = got[i]; spots[c.country] = got[i].features.map(spot); if (holes[i] && Array.isArray(holes[i].features)) gaps[c.country] = holes[i]; });
    if (!Object.keys(outlines).length) throw Error('outlines');
    kept = { history: d, outlines, gaps, spots }; return shapes();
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
    const label = s.label + (c.year ? `, ${c.year} only` : '');
    if (!hasYear(c)) return `<span class="hist-key"><b>${esc(label)}</b><span>All grey: the companies’ areas in ${pick.year} are not known.</span></span>`;
    return `<span class="hist-key"><b>${esc(label)}</b><span class="hist-steps">${s.colours.map((k, i) => `<span><i style="background:${k}"></i>${words[i]}</span>`).join('')}</span></span>`;
  }
  const only = 'Only Sweden, Norway (2025) and the United States: no figures here for other places, which does not mean few power cuts';
  const differ = 'Do not compare the countries: Norway counts planned cuts too, Sweden only unannounced ones, and the US starts at about 5 minutes';
  const undrawn = 'Norway: 9 of the 80 grid companies are not drawn. Three have merged on NVE’s map and one lies inside another company’s area; those places are grey. Five run the national grid or industrial sites. NVE’s reuse terms for the figures are not clearly stated';
  const lost = () => SHOWN.filter(c => kept && !kept.outlines[c.country]).map(c => `${c.name} could not be loaded. `).join('');
  function panel() {      // the choices and keys in the list of layers
    if (!kept) return '';
    const sel = (k, label, list) => `<label>${label} <select data-hist="${k}">${list.map(([v, n]) => `<option value="${v}"${String(pick[k]) === String(v) ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
    return `<div class="wm-sub">${sel('of', 'Show', [['minutes', 'Minutes without power'], ['times', 'Number of power cuts']])}
      ${sel('year', 'Year', [['typical', 'Typical year'], ...years(kept.history).map(y => [y, y])])}
      ${sel('storms', 'US major storms', [['all', 'Counted'], ['normal', 'Left out']])}
      <div class="wm-chips">${SHOWN.map(c => `<button type="button" class="wm-tchip" data-histgo="${c.country}">Go to ${esc(c.name)}</button>`).join('')}</div><small class="hist-undrawn">${esc(undrawn)}.</small></div>`;
  }
  const words = () => kept ? `<span class="wm-hist"><b>${esc(title())}</b> ${esc(lost())}${esc(only)}. ${esc(differ)}.</span>` : '';
  // is some of the country on the screen? Zoomed out the globe's own bounds reach far beyond what one sees, so the middle of each area is tried there
  function inView(map, c) {
    const m = map.getCenter(), lng = ((m.lng + 540) % 360) - 180, r = map.getCanvas().getBoundingClientRect(), rad = Math.PI / 180, b = map.getZoom() >= 5 ? map.getBounds() : null;
    for (const [w, s, e, n] of kept.spots[c.country]) {
      if (lng > w && lng < e && m.lat > s && m.lat < n) return true;
      if (b) { if (b.getSouth() < n && b.getNorth() > s && [-360, 0, 360].some(o => b.getWest() < e + o && b.getEast() > w + o)) return true; continue; }
      const x = (w + e) / 2, y = (s + n) / 2;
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
    let here = SHOWN.filter(c => kept.outlines[c.country] && inView(map, c));
    // a low map (a phone with the details open) has room for one key: the country in the middle of the map
    if (here.length > 1 && map.getContainer().clientHeight < 560) { const m = map.getCenter(), far = c => Math.min(...kept.spots[c.country].map(([w, s, e, n]) => Math.hypot((((w + e) / 2 - m.lng + 540) % 360 - 180) * Math.cos(m.lat * Math.PI / 180), (s + n) / 2 - m.lat)));
      here = [here.reduce((a, b) => far(b) < far(a) ? b : a)]; }
    const html = `<b class="hist-title">${esc(title())}</b>${here.map(keyOf).join('')}${here.length > 1 ? '<span class="hist-differ">The countries count differently: do not compare them.</span>' : ''}${here.length ? '<span class="hist-none"><i></i>no figure</span>' : `<span>${esc(lost() + only)}.</span>`}`;
    if (!box) { box = document.createElement('div'); box.className = 'hist-onmap'; place.prepend(box); }
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
    clearOf(place); requestAnimationFrame(() => clearOf(place));      // again when the bar with the hours has come or gone
  }
  // the details of one area
  function details(p) {
    const c = SHOWN.find(x => x.country === p.country), list = rows(kept.history, c).get(p.id) || [], def = kept.history.definitions[definition(c)].replace(/^[^:]+: /, ''), src = kept.history.sources.find(s => list[0] && s.id === list[0].source);
    if (p.why) return [['No figure', p.why], ['Grey', 'does not mean few power cuts']];
    const line = of => { const v = shown(c, list, of), all = list.filter(r => r[of] != null), low = Math.min(...all.map(r => r[of])), high = Math.max(...all.map(r => r[of]));
      return pick.year !== 'typical' || c.year || v == null ? amount(v, of) + (v == null ? '' : ' per customer') : `${amount(v, of)} per customer (${fmt(low, of === 'times' ? 1 : 0)} to ${fmt(high, of === 'times' ? 1 : 0)} in single years)`; };
    const when = !hasYear(c) ? `${pick.year}: not shown. Companies have merged, and their areas are known for ${c.year} only` : c.year ? `${c.year} only: the companies’ areas in other years are not known, so there is no typical year` : '';
    return [['Year', when || (pick.year === 'typical' ? `typical: the middle one of ${span(list)}` : pick.year)], ['No power', line('minutes')], ['How often', line('times')],
      ['Counted', c.country === 'NO' ? `${def.split('. ')[0]}. Planned work counts too, so do not compare with Sweden` : def], ['Area', `a whole ${c.what}: this says nothing about a single address, line or station, or about the next power cut`], ['Figures', src ? src.licenceClear ? `${src.name} (${src.licence.replace(/ \(http.*\)$/, '')})` : `${src.name}. The reuse terms for these figures are not clearly stated` : null],
      ['Outline', c.country === 'NO' ? 'NVE’s map of 24 December 2026 (NLOD 1.0) and Kartverket (CC BY 4.0), simplified; the borders in 2025 may differ a little' + (/^(Glitre Nett|Norgesnett)/.test(p.name) ? '. The map has one area for Glitre Nett and Norgesnett; which part belongs to whom is our reading' : '') : null]];
  }
  if (typeof document !== 'undefined') { const s = document.createElement('style');
    s.textContent = `.wm-hist,.hist-undrawn{display:block}.wm-hist b{color:#eaf3ff}.hist-onmap{clear:both;margin:0 0 6px 10px;padding:7px 9px;width:max-content;max-width:min(250px,calc(100vw - 80px));border-radius:9px;background:rgba(9,20,31,.9);color:#d5e2ee;font:12px/1.35 "DM Sans",system-ui,sans-serif}.hist-title{display:block;color:#fff}.hist-key{display:block;margin-top:5px}.hist-key>b{display:block;font-weight:500}.hist-steps{display:flex;margin-top:3px}.hist-steps>span{flex:1;font-size:10.5px;line-height:1.2;padding-right:3px}.hist-steps i{display:block;height:9px;margin-right:-3px;margin-bottom:2px}.hist-none,.hist-differ{display:block;margin-top:4px}.hist-none i{display:inline-block;width:12px;height:9px;margin-right:5px;background:#5b6673}`;
    document.head.append(s); }
  const api = { SHOWN, LAYERS, pick, layer, set, shapes, value, step, rows, addLayers, under, panel, words, mapKey, details };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NordlOutageHistory = api;
})(typeof window === 'undefined' ? globalThis : window);
