/* Hourly prices for Ukraine and Moldova in their own money, one rule for every page and map: NordlLocalPrices.now(d, place, at), where d is data/energy.json
 * and place is 'UA' or 'MD'. Gives { place, name, currency, unit, tz, t, price, today, tomorrow, lo, hi, mean, credit, url, licence, at } or null.
 *   null       no price for this hour: then the country is grey, never zero
 *   today      [{ t, price }], the day's hours on the country's own clock; tomorrow is the same, or [] before it is published
 * There is no euro figure: the European Central Bank has no rate for hryvnia or lei. So never colour these on the euro scale, rank them or put them in an average.
 * Show credit (with url) and licence wherever a figure stands. line() and csv() do. */
(function (g) {
  'use strict';
  const HOUR = 3600e3, num = v => typeof v === 'number' && isFinite(v), PLACES = ['UA', 'MD'];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clock = (t, tz) => new Date(t).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  const money = v => (v < 0 ? '\u2212' : '') + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const list = r => (r && Array.isArray(r.prices) ? r.prices : []).map((price, i) => ({ t: Date.parse(r.startUtc) + i * HOUR, price })).filter(x => num(x.t) && num(x.price));
  function now(d, place, at) {
    const m = d && d.localPrices && d.localPrices[place], days = m && Array.isArray(m.days) ? m.days.map(r => ({ r, h: list(r) })) : [];
    const i = days.findIndex(x => x.h.some(h => h.t <= at && at < h.t + HOUR)); if (i < 0) return null;
    const today = days[i].h, v = today.map(h => h.price), h = today.find(x => x.t <= at && at < x.t + HOUR), next = days.find(x => x.h.length && x.h[0].t === today[today.length - 1].t + HOUR);
    return { place, name: m.name, currency: m.currency, unit: m.unit, tz: m.timezone, t: h.t, price: h.price, today, tomorrow: next ? next.h : [], lo: Math.min(...v), hi: Math.max(...v),
      mean: v.reduce((a, b) => a + b, 0) / v.length, credit: m.source, url: m.sourceUrl, licence: m.licence, at: days[i].r.retrievedAt };
  }
  // One country as HTML, credit and licence always with it
  function line(d, place, at) {
    const x = now(d, place, at), m = d && d.localPrices && d.localPrices[place]; if (!x) return `<p><b>${esc(m ? m.name : place === 'UA' ? 'Ukraine' : 'Moldova')}:</b> we have no price for this hour.</p>`;
    return `<p><b>${esc(x.name)}: ${money(x.price)} ${esc(x.unit)}</b> now, ${clock(x.t, x.tz)}–${clock(x.t + HOUR, x.tz)} local time. Today from ${money(x.lo)} to ${money(x.hi)}, ${money(x.mean)} on average.${
      x.tomorrow.length ? ` Tomorrow ${money(x.tomorrow.reduce((a, b) => a + b.price, 0) / x.tomorrow.length)} on average.` : ''}</p><p class="sub">Source: <a href="${esc(x.url)}">${esc(x.credit)}</a>. ${esc(x.licence)}</p>`;
  }
  const html = (d, at) => PLACES.map(p => line(d, p, at)).join('');
  // Every hour we hold, with credit and licence on each row
  function csv(d) {
    const q = s => `"${String(s == null ? '' : s).replace(/"/g, '""')}"`, rows = [['country', 'hour_start_utc', 'price', 'unit', 'source', 'source_url', 'licence', 'retrieved_at'].join(',')];
    PLACES.forEach(p => { const m = d && d.localPrices && d.localPrices[p]; (m && m.days || []).forEach(r => list(r).forEach(h =>
      rows.push([q(m.name), new Date(h.t).toISOString(), h.price, q(m.unit), q(m.source), q(m.sourceUrl), q(m.licence), q(r.retrievedAt)].join(',')))); });
    return rows.length > 1 ? rows.join('\r\n') + '\r\n' : '';
  }
  function show(box, d, at) {
    if (!box) return; box.innerHTML = html(d, at); const text = csv(d); if (!text) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pa-again'; b.textContent = 'Download these prices (CSV)';
    b.onclick = () => { const u = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a'); a.href = u; a.download = 'prices-ukraine-moldova.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
    box.append(b);
  }
  const api = { PLACES, now, line, html, csv, show }; if (typeof module === 'object' && module.exports) module.exports = api; else g.NordlLocalPrices = api;
})(typeof window === 'undefined' ? globalThis : window);
