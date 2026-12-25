/* The ship count in the Strait of Hormuz next to what a Gulf country reports, for the oil page and the Overview.
 * PortWatch counts ships that send a position signal. A ship that sends none is not counted, so a count near zero is not "no traffic".
 * Kuwait is the comparison: all its oil ports lie inside the Gulf. The sentence follows from the figures and goes away by itself. */
(function (g) {
  'use strict';
  const month = (m, y) => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-GB', Object.assign({ month: 'long', timeZone: 'UTC' }, y ? { year: 'numeric' } : {}));
  function months(days, i) {   // the mean of each month with at least 10 days
    const m = {}; (days || []).forEach(r => { if (typeof r[i] === 'number') (m[r[0].slice(0, 7)] = m[r[0].slice(0, 7)] || []).push(r[i]); });
    return Object.fromEntries(Object.entries(m).filter(e => e[1].length >= 10).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]));
  }
  // The newest month both sources have, against the month with the most ships. null when there is nothing to compare.
  // disagree: under a quarter of the ships counted, then and now, while the reported exports are over half
  function hormuz(doc) {
    const P = doc && doc.portwatch, c = P && (P.chokepoints || []).find(x => x.name === 'Strait of Hormuz'), i = P ? (P.chokepoint_fields || []).indexOf('tanker transits') : -1; if (!c) return null;
    const ships = months(c.days, i < 0 ? 1 : i), kw = ((doc.jodi && doc.jodi.countries) || []).find(x => x.area === 'KW'), out = {};
    ((kw && kw.series && kw.series.crude_exports_kbd) || []).forEach(r => { if (typeof r[1] === 'number') out[r[0]] = r[1]; });
    const both = Object.keys(ships).filter(m => out[m] != null).sort(), last = both[both.length - 1], busy = both.slice().sort((a, b) => ships[b] - ships[a])[0], now = Object.keys(ships).sort().pop();
    if (!last || last === busy) return null;
    return { now, ships: ships[now], last, out: out[last], busy, shipsBusy: ships[busy], outBusy: out[busy], exports: out,
      disagree: ships[last] < ships[busy] / 4 && ships[now] < ships[busy] / 4 && out[last] > out[busy] / 2 };
  }
  function say(h) {
    if (!h || !h.disagree) return '';
    const mb = v => (v / 1000).toFixed(2) + ' million', n = v => v.toFixed(1), y = h.busy.slice(0, 4) !== h.now.slice(0, 4);
    return `Few tankers counted in Hormuz does not mean no traffic. About ${n(h.ships)} a day were counted in ${month(h.now)}, against ${n(h.shipsBusy)} in ${month(h.busy, y)}, but only ships that send a position signal are counted. ` +
      `Kuwait, whose oil ports all lie inside the Gulf, reported crude exports of ${mb(h.out)} barrels a day in ${month(h.last)}, against ${mb(h.outBusy)} in ${month(h.busy, y)}. The two sources disagree, so at least one of them is probably wrong. Sources: IMF PortWatch and JODI.`;
  }
  const api = { hormuz, say };
  if (typeof module === 'object' && module.exports) module.exports = api; else g.ShipCount = api;
})(typeof window === 'undefined' ? globalThis : window);
