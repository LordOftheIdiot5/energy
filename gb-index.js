/* Great Britain's market index, one rule for every page and map: NordlBritain.now(d, now), where d is data/energy.json.
 * Gives { t, gbp, eur, rateDate, mean, n, note, credit, url } or null. gbp and eur are per MWh for the newest half-hour; mean is in pounds over n half-hours.
 *   null   no figure, or the newest half-hour began more than 3 hours ago: then the country is grey, never zero
 *   eur    null when the European Central Bank's rate is more than 7 days old: then only pounds are shown
 * It is an index of short-term trades, not a day-ahead price. Never put it among the cheapest and dearest areas or in an average for Europe, and show note beside it. */
(function (g) {
  'use strict';
  const HOUR = 3600e3, num = v => typeof v === 'number' && isFinite(v);
  function now(d, at) {
    const m = d && d.marketIndex, a = m && Array.isArray(m.halfHours) ? m.halfHours.map(r => ({ t: Date.parse(r.startUtc), gbp: r.gbpMwh })).filter(r => num(r.t) && num(r.gbp) && r.t <= at) : [], x = a[a.length - 1];
    if (!x || m.unit !== 'GBP/MWh' || at - x.t > 3 * HOUR) return null;
    const e = m.ecb, old = e ? at - Date.parse(e.date + 'T00:00:00Z') : NaN, ok = e && num(e.gbpPerEur) && e.gbpPerEur > 0 && old >= 0 && old < 8 * 24 * HOUR;   // the 7th day counts to its end
    return { t: x.t, gbp: x.gbp, eur: ok ? x.gbp / e.gbpPerEur : null, rateDate: ok ? e.date : null, mean: a.reduce((s, r) => s + r.gbp, 0) / a.length, n: a.length, note: m.note, credit: m.source, url: m.sourceUrl };
  }
  // The same in words, for a page: no HTML
  function say(d, at) {
    const x = now(d, at); if (!x) return 'We have no index price from the last three hours.';
    const time = t => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' }), n = (v, c) => (v < 0 ? '−' : '') + c + Math.abs(v).toFixed(2), day = s => new Date(s + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });
    return `${n(x.gbp, '£')} per MWh from ${time(x.t)} to ${time(x.t + HOUR / 2)} British time.${x.eur == null ? '' : ` That is ${n(x.eur, '€')}, converted with the ECB rate of ${day(x.rateDate)}.`} Average of the last ${x.n} half-hours: ${n(x.mean, '£')}.`;
  }
  // For a map and a country's card: { map: '£54 (€65) index', eur (for the colour, or null), fig: [number, unit, text], notes: [texts] } or null
  function mark(d, at) {
    const x = now(d, at); if (!x) return null; const r = (v, c) => (Math.round(v) < 0 ? '−' : '') + c + Math.abs(Math.round(v));
    return { map: `${r(x.gbp, '£')}${x.eur == null ? '' : ` (${r(x.eur, '€')})`} index`, eur: x.eur, fig: [r(x.gbp, '£'), '', 'per MWh, index'], notes: [say(d, at), `${x.note || 'Index of short-term trades, not a day-ahead price'}. It is not in our lists or averages. Contains BMRS data © Elexon Limited copyright and database right.`] };
  }
  const api = { now, say, mark }; if (typeof module === 'object' && module.exports) module.exports = api; else g.NordlBritain = api;
})(typeof window === 'undefined' ? globalThis : window);
