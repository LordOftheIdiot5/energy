/* The 2021 plant archive without the US plants that EIA lists as closed. Used by the Overview atlas and the power map. */
(function (root, make) { const api = make(); if (typeof module === 'object' && module.exports) module.exports = api; else root.NordlClosedPlants = api; })(typeof window === 'object' ? window : globalThis, function () {
  'use strict';
  const FILE = 'data/closed-us-plants-v1.json';
  // the archive split in two; without a valid list everything stays and list is null, so that a page can say so
  function split(doc, list) {
    const ok = list && list.schema_version === 1 && Array.isArray(list.rows) && doc && list.wri_source_sha256 === doc.source_sha256;
    if (!ok) return { rows: doc && doc.rows || [], closed: [], release: null };
    const ids = new Set(list.rows.map(r => r[0]));
    return { rows: doc.rows.filter(r => !ids.has(r.id)), closed: doc.rows.filter(r => ids.has(r.id)), release: list.release };
  }
  const gw = rows => { const n = rows.reduce((a, r) => a + (r.capacity_mw || 0), 0) / 1000; return n.toLocaleString('en-GB', { maximumFractionDigits: n < 10 ? 1 : 0 }); };
  // what is left out, in words
  function note(part) {
    if (!part.release) return 'US plants that have closed since 2021 could not be checked just now and may be shown.';
    return part.closed.length ? `Left out: ${part.closed.length.toLocaleString('en-GB')} US plant${part.closed.length === 1 ? '' : 's'} (${gw(part.closed)} GW) that EIA lists as closed, ${part.release}.` : '';
  }
  const ELSEWHERE = 'The list is from 2021 and may hold plants in other countries that have closed since.';
  let asked = null;
  const list = () => asked || (asked = fetch(FILE, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null).then(x => { if (!x) asked = null; return x; }));
  return { split, note, list, ELSEWHERE, open: async doc => split(doc, await list()) };
});
