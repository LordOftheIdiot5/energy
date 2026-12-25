/* "The last weeks": two folds, one on Prices (the zone chosen there) and one on Gas storage. Day by day, from the archives this site
 * keeps itself; scripts/last_weeks.py makes the small file at each build. The archives are only weeks old, so nothing here is called
 * usual or unusual. A day without a figure is a gap in the chart and is named below it. The functions at the top draw nothing. */
(function (g) {
  'use strict';
  const MONTH = 'January February March April May June July August September October November December'.split(' ');
  const num = v => typeof v === 'number' && isFinite(v), day = iso => `${+iso.slice(8, 10)} ${MONTH[+iso.slice(5, 7) - 1]}`;
  const date = iso => `${day(iso)} ${iso.slice(0, 4)}`;
  const minus = s => String(s).replace(/^-/, '\u2212'), n1 = v => minus(v.toFixed(1)).replace(/^\u2212(0\.0)$/, '$1');
  const join = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  // The part between the first and the last day that has a figure: { days, vals, gaps }
  function part(days, vals) {
    const have = vals.map((v, i) => (num(v) ? i : -1)).filter(i => i >= 0); if (!have.length) return null;
    const a = have[0], b = have[have.length - 1] + 1, D = days.slice(a, b), V = vals.slice(a, b);
    return { days: D, vals: V, gaps: D.filter((_, i) => !num(V[i])) };
  }
  const short = iso => `${+iso.slice(8, 10)} ${MONTH[+iso.slice(5, 7) - 1].slice(0, 3)}`;
  const mean = v => v.reduce((s, x) => s + x, 0) / v.length;
  function weeks(P) {   // the last seven days and the seven before, only when none of the days is missing
    const cut = (a, b) => { const v = P.vals.slice(a, b); return v.length === 7 && v.every(num) ? mean(v) : null; }, n = P.vals.length;
    return n < 14 ? { now: null, before: null } : { now: cut(n - 7, n), before: cut(n - 14, n - 7) };
  }
  function priceText(P) {
    if (P.vals.length < 7) return `The average price was ${join(P.vals.map((v, i) => (num(v) ? `<b>${n1(v)}</b> EUR/MWh on ${day(P.days[i])}` : '')).filter(Boolean))}.`;
    const has = P.vals.map((v, i) => [v, P.days[i]]).filter(x => num(x[0])), lo = has.reduce((a, b) => (b[0] < a[0] ? b : a)), hi = has.reduce((a, b) => (b[0] > a[0] ? b : a)), W = weeks(P), d = num(W.now) && num(W.before) ? W.now - W.before : null;
    return [`The cheapest day was ${day(lo[1])}, with <b>${n1(lo[0])}</b> EUR/MWh on average; the dearest was ${day(hi[1])}, with <b>${n1(hi[0])}</b>.`,
      d === null ? '' : `The last seven days, to ${day(P.days[P.days.length - 1])}, averaged <b>${n1(W.now)}</b>, ${Math.abs(d) < 1 ? 'about the same as' : `${n1(Math.abs(d))} ${d < 0 ? 'lower' : 'higher'} than`} the seven before.`].filter(Boolean).join(' ');
  }
  function gasText(p, P, T) {   // Europe: from, to, and the gas that went out or in
    const a = P.vals[0], b = P.vals[P.vals.length - 1], out = T && T.vals.length === P.vals.length && num(T.vals[0]) && num(T.vals[T.vals.length - 1]) ? T.vals[T.vals.length - 1] - T.vals[0] : null, same = Math.abs(b - a) < .05;
    return `${p.name}\u2019s storage ${same ? 'stands where it stood' : `went from <b>${n1(a)} %</b> full`} on ${day(P.days[0])} ${same ? `at <b>${n1(b)} %</b> full` : `to <b>${n1(b)} %</b> on ${day(P.days[P.days.length - 1])}`}.${out === null || Math.abs(out) < .5 ? '' : ` That is ${Math.round(Math.abs(out)).toLocaleString('en-GB')} TWh ${out < 0 ? 'less' : 'more'} gas in store.`}`;
  }
  const gapText = P => (P.gaps.length ? `No figure for ${join(P.gaps.map(day))}.` : '');
  // The source of each day: { main, others: [[source, days]] }; main is the one most days came from
  function origin(days, from) {
    const by = {}; (from || []).forEach((s, i) => { if (s !== null && s !== undefined) (by[s] = by[s] || []).push(days[i]); });
    const L = Object.entries(by).sort((a, b) => b[1].length - a[1].length || a[0] - b[0]); return L.length ? { main: +L[0][0], others: L.slice(1).map(([s, d]) => [+s, d]) } : null;
  }
  const api = { origin, part, weeks, priceText, gasText, gapText, day };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  const $ = id => document.getElementById(id), FILE = 'data/last-weeks-v1.json', S = { doc: undefined };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Bars from zero; the words around it are page text, so they keep their size on a phone
  function bars(P, unit, label, top) {
    const v = P.vals.filter(num), hi = Math.max(top || 0, 0, ...v), lo = Math.min(0, ...v), span = hi - lo || 1, w = 100 / P.vals.length, y = x => 100 * (hi - x) / span;
    return `<figure class="lw-chart"><figcaption>${esc(label)}</figcaption><div class="lw-top">${n1(hi)} ${unit}</div><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="${esc(label)}. All figures are in the table below.">${P.vals.map((x, i) => (num(x) ? `<rect x="${(i * w + w * .1).toFixed(2)}" width="${(w * .8).toFixed(2)}" y="${Math.min(y(x), y(0)).toFixed(2)}" height="${Math.max(.6, Math.abs(y(x) - y(0))).toFixed(2)}"><title>${day(P.days[i])}: ${n1(x)} ${unit}</title></rect>` : '')).join('')}<line x1="0" x2="100" y1="${y(0).toFixed(2)}" y2="${y(0).toFixed(2)}"/></svg><div class="lw-days"><span>${day(P.days[0])}</span><span>${lo < 0 ? `lowest ${n1(lo)} ${unit}` : `from 0 ${unit}`}</span><span>${day(P.days[P.days.length - 1])}</span></div></figure>`;
  }
  const table = (caption, head, rows) => `<div class="wa-scroll" tabindex="0" role="region" aria-label="${esc(caption)}"><table><caption>${esc(caption)}</caption><thead><tr>${head.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
  const source = L => L.map(([who, how]) => { const u = /https?:\/\/[^\s),]+|creativecommons\.org\/[\w./-]+/.exec(how); return `${esc(who)}${u ? ` (<a href="${esc(u[0].startsWith('http') ? u[0] : 'https://' + u[0])}">terms</a>)` : ''}`; }).join('; ');
  const wait = () => (S.doc === null ? '<p><b>These figures could not be loaded.</b></p><button type="button" class="pa-again" data-load-again>Try again</button>' : '<p>Loading\u2026</p>');

  function price() {
    const sel = $('paZone'), z = sel ? sel.value : '', D = S.doc && S.doc.prices, name = sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.replace(' \u00b7 ', ', ') : z; if (!S.doc) return wait();
    const known = Object.keys(D.zones), O = origin(D.days, D.from && D.from[z]), P = D.zones[z] && part(D.days, D.zones[z]);
    if (!P) return `<p><b>We have not kept the prices for ${esc(name)} day by day.</b> We keep them for ${esc(join(known))}. Choose one of these at the top of the page to see its last weeks.</p>`;
    return `<p>${esc(name)}, ${day(P.days[0])} to ${day(P.days[P.days.length - 1])}. ${priceText(P)}</p>${bars(P, 'EUR/MWh', 'Average price of each day', 0)}<p class="pa-small">${P.days[0] > D.since ? `We have kept this zone since ${date(P.days[0])}.` : `Our own archive begins on ${date(D.since)}.`} That is too short to say what is usual for the season. ${gapText(P)}${O ? O.others.map(([s, d]) => ` ${d.length > 6 ? `${d.length} of the days` : join(d.map(day))} came from another source, because the usual one gave no price: ${source([D.sources[s]])}.`).join('') : ''}</p>
${table(`${name}: average price of each day`, ['Day', 'EUR/MWh', 'Cents/kWh'], P.days.map((d, i) => [day(d), ...(num(P.vals[i]) ? [n1(P.vals[i]), minus((P.vals[i] / 10).toFixed(2))] : ['no figure', 'no figure'])]).reverse())}
<p class="pa-small">The average of all hours of the day, wholesale day-ahead price. Source: ${source(O ? [D.sources[O.main]] : D.sources)}, averaged by Nordl. A cent is a euro cent.</p>`;
  }
  function gas() {
    const D = S.doc && S.doc.gas; if (!S.doc) return wait();
    const L = D.places.map(p => ({ p, P: part(D.days, p.pct), T: part(D.days, p.twh) })).filter(x => x.P), E = L.find(x => x.p.code === 'EU') || L[0]; if (!E) return '<p>We have no days of gas storage in our archive yet.</p>';
    const gaps = L.filter(x => x.P.gaps.length).map(x => `${esc(x.p.name)}: no figure for ${join(x.P.gaps.map(day))}.`).join(' ');
    return `<p>${gasText(E.p, E.P, E.T)}</p>${bars(E.P, '%', `${E.p.name}: how full the storage was each day`, 100)}
${table('How full, %, on the first and the last day', ['Place', short(D.days[0]), short(D.days[D.days.length - 1]), 'Change'], L.map(({ p }) => { const a = p.pct[0], b = p.pct[p.pct.length - 1]; return [p.name, num(a) ? n1(a) : 'no figure', num(b) ? n1(b) : 'no figure', num(a) && num(b) ? (b > a ? '+' : '') + n1(b - a) : '\u2013']; }))}
<p class="pa-small">Our own archive begins on ${date(D.since)}. That is too short to say what is usual for the season. ${gaps}</p>
${table('How full, %, day by day', ['Day', ...L.map(x => x.p.name)], D.days.map((d, i) => [day(d), ...L.map(x => (num(x.p.pct[i]) ? n1(x.p.pct[i]) : 'no figure'))]).reverse())}
<p class="pa-small">Each day is a gas day, as the storage companies report it. Europe is its own figure in the source, not a sum of these countries. Source: ${source(D.sources)}.</p>`;
  }
  function put(e, html) { if (e.dataset.was === html) return; const again = e.contains(document.activeElement); e.innerHTML = html; e.dataset.was = html; if (again) { const b = e.querySelector('button,[tabindex]'); if (b) b.focus({ preventScroll: true }); } }
  function draw() {
    const a = $('paWeeks'), b = $('gasWeeks'), open = [a, b].filter(d => d && d.open); if (!open.length) return;
    if (S.doc === undefined) { S.doc = false; const got = d => { S.doc = d && d.schema_version === 1 && d.prices && d.gas ? d : null; draw(); }; NordlData.load(FILE, got).then(got); }
    if (open.includes(a)) put(a.querySelector('div'), price()); if (open.includes(b)) put(b.querySelector('div'), gas());
  }
  for (const id of ['paWeeks', 'gasWeeks']) { const d = $(id); if (d) d.addEventListener('toggle', draw); }
  addEventListener('nordl:price-zone', draw); draw();
})(typeof window === 'object' ? window : globalThis);
