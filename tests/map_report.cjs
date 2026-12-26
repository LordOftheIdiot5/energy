// What the Simulated map was doing when a browser test stopped waiting: printed on failure only, so that the log says why. It changes nothing on the page
const listen = p => p.evaluate(() => {
  const m = window.__wm, log = window.__told = [], add = (...w) => { log.push([Math.round(performance.now()), ...w]); if (log.length > 60) log.shift(); };
  for (const k of ['pointerdown', 'click', 'keydown']) window.addEventListener(k, e => add(k, String(e.target.id || e.target.className || e.target.tagName).slice(0, 40), Math.round(e.clientX || 0), Math.round(e.clientY || 0)), true);
  m.on('moveend', () => add('map at', +m.getZoom().toFixed(2), ...m.getCenter().toArray().map(v => +v.toFixed(4))));
});
// data files that failed, and those that were asked for and never answered
const files = p => { const bad = p.__bad = [], open = p.__open = new Map(); p.on('request', r => open.set(r, Date.now())); for (const k of ['requestfinished', 'requestfailed']) p.on(k, r => open.delete(r)); p.on('requestfailed', r => bad.push(r.url().split('/').pop() + ' ' + (r.failure() || {}).errorText)); p.on('response', r => { if (r.status() >= 400) bad.push(r.url().split('/').pop() + ' ' + r.status()); }); };
// at: the place that was pressed, or none
const report = (p, at = null) => p.evaluate(at => {
  const m = window.__wm, text = s => { const e = document.querySelector(s); return e && !e.hidden ? e.textContent.trim().slice(0, 160) : ''; }, quiet = f => { try { return f(); } catch (e) { return 'error: ' + e.message; } }, q = at && m.project(at), r = m.getCanvas().getBoundingClientRect(), v = NordlReal.view, d = quiet(() => m.getSource('sim-draft').serialize().data.features[0]);
  return { now: Math.round(performance.now()), status: text('#wmStatus'), connecting: !document.querySelector('#wmPlace').hidden, selected: text('#wmInfo h2'), links: NordlSim.links.length, corners: d && d.geometry ? d.geometry.coordinates.length - 1 : 0, zoom: m.getZoom(), centre: m.getCenter().toArray(),
    real: { on: NordlReal.on, data: !!NordlReal.all, stations: v ? v.station.length : null, says: text('[data-here] [role="status"]'), button: text('[data-real="show"]'), loaded: quiet(() => m.isSourceLoaded('real-here')), layer: !!m.getLayer('real-here-station'), madeErrors: window.__failed },
    ...(at ? { pressed: { at, inView: !!v && v.station.some(s => s.lon === at[0] && s.lat === at[1]), pixel: [Math.round(q.x), Math.round(q.y)], top: quiet(() => { const e = document.elementFromPoint(q.x + r.left, q.y + r.top); return e ? String(e.id || e.className || e.tagName) : 'outside the window'; }), found: quiet(() => m.queryRenderedFeatures([[q.x - 12, q.y - 12], [q.x + 12, q.y + 12]]).map(f => f.layer.id).filter(l => /^(real|sim)/.test(l))) } } : {}), log: window.__told };
}, at).then(o => ({ ...o, files: p.__bad.slice(-25), unanswered: [...p.__open].map(([r, t]) => `${r.url().split('/').pop()} for ${Date.now() - t} ms`).slice(0, 25) }), e => ({ report: 'failed: ' + e.message }));
// waits as before, no longer; on failure the report comes first, then the same error
const waited = (p, wait, at) => wait.catch(async e => { console.error('WHAT THE MAP DID', JSON.stringify(await report(p, at))); throw e; });
module.exports = { listen, files, waited };
