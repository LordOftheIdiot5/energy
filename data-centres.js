// Data centres page (grid-supply.html#data-centres): sites mapped in OpenStreetMap, from data/world-map/data-centres-v1.json.
// Loads only when the page is opened. The interactive version is the Data centres layer on map.html.
(() => {
  'use strict';
  const host = document.getElementById('dcLive'); if (!host) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = v => v.toLocaleString('en-GB');
  const area = v => v >= 1e5 ? (v / 1e6).toLocaleString('en-GB', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' km²' : fmt(v) + ' m²';
  const W = 1000, TOP = 78, BOTTOM = -57, H = Math.round((TOP - BOTTOM) / 360 * W);
  const X = lon => ((lon + 180) / 360 * W).toFixed(1), Y = lat => ((TOP - lat) / 360 * W).toFixed(1);
  const get = u => fetch(u, { cache: 'no-cache' }).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)));

  function map(d, land) {
    const shape = land ? land.polygons.map(p => p.map(r => 'M' + r.map(c => X(c[0]) + ' ' + Y(c[1])).join('L') + 'Z').join('')).join('') : '';
    const dots = d.rows.map(r => 'M' + X(r[0]) + ' ' + Y(r[1]) + 'h0').join('');   // one path, one round dot per site
    return `<a class="dc-map" href="map.html?show=dc" aria-label="Open the interactive data centre map"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="World map with ${fmt(d.sites)} mapped data centre sites">
      <path class="dc-land" d="${shape}"/><path class="dc-glow" d="${dots}"/><path class="dc-dots" d="${dots}"/></svg><span>Open the interactive map ↗</span></a>`;
  }
  function bars(title, rows) {
    const max = Math.max(1, ...rows.map(r => r[1]));
    return `<article class="exp-compare"><h3>${esc(title)}</h3>${rows.map(([n, v]) => `<div class="exp-barline"><span>${esc(n)}</span><div class="exp-track"><i style="width:${(v / max * 100).toFixed(1)}%"></i></div><b>${fmt(v)}</b></div>`).join('')}</article>`;
  }
  function table(d, code, q) {
    const names = Object.fromEntries(d.countries.map(c => [c[0], c[1]])), find = q.trim().toLowerCase();
    const rows = d.rows.filter(r => (!code || r[4] === code) && (!find || (r[2] || '').toLowerCase().includes(find) || (r[3] || '').toLowerCase().includes(find)))
      .sort((a, b) => (b[2] || b[3] ? 1 : 0) - (a[2] || a[3] ? 1 : 0) || (b[5] || 0) - (a[5] || 0));
    return `<p class="exp-note" role="status">${fmt(rows.length)} ${rows.length === 1 ? 'site' : 'sites'}${rows.length > 25 ? ', largest 25 shown' : ''}</p>
      <div class="dc-scroll"><table><thead><tr><th>Site</th><th>Operator</th><th>Country</th><th>Mapped area</th><th>Map</th></tr></thead><tbody>${rows.slice(0, 25).map(r =>
        `<tr><td>${esc(r[2] || 'Unnamed site')}</td><td>${esc(r[3] || 'Not mapped')}</td><td>${esc(names[r[4]] || 'Unknown')}</td><td>${r[5] ? area(r[5]) : 'Not mapped'}</td><td><a href="map.html?show=dc#map=14/${r[1]}/${r[0]}">Show ↗</a></td></tr>`).join('')}</tbody></table></div>`;
  }
  function render(d, land) {
    const top = d.countries[0], withOp = d.rows.filter(r => r[3]).length;
    host.innerHTML = `<div class="exp-kpis"><article><small>Mapped sites worldwide</small><strong>${fmt(d.sites)}</strong><small>${fmt(d.objects)} mapped buildings and campuses</small></article>
        <article><small>Countries and territories</small><strong>${fmt(d.countries.filter(c => c[0] !== '??').length)}</strong><small>with at least one mapped site</small></article>
        <article><small>Most mapped sites</small><strong>${esc(top[1])}</strong><small>${fmt(top[2])} sites, ${Math.round(top[2] / d.sites * 100)}% of all</small></article>
        <article><small>Operator known</small><strong>${Math.round(withOp / d.sites * 100)}%</strong><small>${fmt(withOp)} sites</small></article></div>
      ${map(d, land)}
      <div class="dc-cols">${bars('Sites by country', d.countries.filter(c => c[0] !== '??').slice(0, 12).map(c => [c[1], c[2]]))}${bars('Sites by operator', d.operators.slice(0, 12))}</div>
      <h3>Find a site</h3><div class="dc-find"><label>Country <select id="dcCountry"><option value="">All countries</option>${d.countries.map(c => `<option value="${esc(c[0])}">${esc(c[1])} (${fmt(c[2])})</option>`).join('')}</select></label>
      <label>Name or operator <input id="dcFind" type="search" placeholder="For example Equinix"></label></div><div id="dcTable"></div>
      <p class="exp-note">Sites mapped by OpenStreetMap volunteers, so coverage differs by country and this is not a full census. Some are still being built. Buildings of one operator within 300 metres count as one site. Mapped area is the building or the whole campus, whichever is drawn. Electricity use is not recorded, so none is shown. Collected ${esc(d.retrieved.slice(0, 10))}. ${esc(d.attribution)}. <a href="${esc(d.license)}">ODbL licence</a> · <a href="data/world-map/data-centres-v1.json">Download the data</a></p>`;
    const c = document.getElementById('dcCountry'), f = document.getElementById('dcFind'), draw = () => { document.getElementById('dcTable').innerHTML = table(d, c.value, f.value); };
    c.addEventListener('change', draw); f.addEventListener('input', draw); draw();
  }
  let started = false;
  function start() {
    if (started || !host.getClientRects().length) return; started = true;
    Promise.all([get('data/world-map/data-centres-v1.json'), get('data/atlas-world-land-v512.json').catch(() => null)]).then(([d, land]) => {
      if (d.schemaVersion !== 1 || !Array.isArray(d.rows) || !d.rows.length) throw new Error('shape');
      render(d, land); if (location.hash === '#data-centres') document.getElementById('data-centres').scrollIntoView({ block: 'start' });
    }).catch(() => { host.innerHTML = '<p class="exp-note">The data centre list could not load. Try again in a moment.</p>'; });
  }
  addEventListener('hashchange', () => requestAnimationFrame(start)); requestAnimationFrame(start);
})();
