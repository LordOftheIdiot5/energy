// Power cuts now: reads the file that scripts/power_outages.py makes every 15 minutes, for the overview map and the world map.
// The file says itself how long it is good (goodUntil). After that, or when it cannot be read, nothing is known:
// a page must then say so, and never show old power cuts or "no power cuts".
(function (root) {
  'use strict';
  const URL = 'https://raw.githubusercontent.com/LordOftheIdiot5/energy/live-outages/outages-live-v1.json';
  const COLORS = { fault: '#ff3b30', planned: '#ffb703' };
  const KINDS = { fault: 'Fault', planned: 'Planned work' };
  const time = t => typeof t === 'string' ? Date.parse(t) : NaN;
  const fmt = n => n.toLocaleString('en-GB');
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join('; ') + '; and ' + a[a.length - 1];

  // still good? A file from the future means that this device's clock is wrong, so nothing can be said either.
  function usable(d, now = Date.now()) {
    if (!d || d.schemaVersion !== 1 || !Array.isArray(d.sources) || !Array.isArray(d.outages) || !Array.isArray(d.notRead)) return false;
    return now < time(d.goodUntil) && time(d.generatedAt) < now + 10 * 60e3 && d.sources.some(s => s.status === 'ok');
  }
  async function load(get) {
    try {
      if (get) return await get(URL);
      const r = await fetch(URL, { cache: 'no-cache' }); return r.ok ? await r.json() : null;
    } catch { return null; }
  }
  // the power cuts of the companies that answered, with a point on the map
  function rows(d, now) {
    if (!usable(d, now)) return [];
    const S = Object.fromEntries(d.sources.filter(s => s.status === 'ok').map(s => [s.id, s]));
    return d.outages.filter(o => S[o.source] && KINDS[o.kind]).map(o => ({ kind: o.kind, name: KINDS[o.kind], place: o.place, customers: o.customers > 0 ? o.customers : null, start: o.start, end: o.expectedEnd,
      rough: o.precision === 'region', company: S[o.source].name, asOf: S[o.source].asOf,
      at: Number.isFinite(o.lon) && Number.isFinite(o.lat) && Math.abs(o.lon) <= 180 && Math.abs(o.lat) <= 90 ? [o.lon, o.lat] : null }));
  }
  // what can be said in words: { known, line, gaps }
  function summary(d, now) {
    if (!usable(d, now)) return { known: false, line: 'Power cuts: we don’t know right now. The live file is missing or too old.', gaps: '' };
    const all = rows(d, now), planned = all.filter(o => o.kind === 'planned').length, people = all.reduce((n, o) => n + (o.customers || 0), 0), silent = all.filter(o => o.customers == null).length, off = all.filter(o => !o.at).length;
    const line = all.length ? `${fmt(all.length)} power cut${all.length === 1 ? '' : 's'} now in the parts of the UK we can read${planned ? ` (${fmt(planned)} planned work)` : ''}. Customers without power: ${people ? 'at least ' + fmt(people) : 'not given'}`
      + (people && silent ? `; ${fmt(silent)} give no number` : '') + '.' + (off ? ` ${fmt(off)} ha${off === 1 ? 's' : 've'} no position, so ${off === 1 ? 'it is' : 'they are'} not on the map.` : '') : 'No power cuts reported now in the parts of the UK we can read.';
    const gaps = [...d.sources.filter(s => s.status !== 'ok' && s.country === 'GB'), ...d.notRead.filter(s => s.country === 'GB')].map(s => s.area);
    return { known: true, line, gaps: gaps.length ? 'Not known: ' + list(gaps) + '.' : '' };
  }
  const credit = d => 'Power cuts: ' + d.sources.map(s => s.credit).join('; ');
  const api = { URL, COLORS, KINDS, usable, load, rows, summary, credit };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NordlOutages = api;
})(typeof window === 'undefined' ? globalThis : window);
