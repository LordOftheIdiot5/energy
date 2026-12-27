/* Small parts that the new pages share under the large map: a chart that can be read by pointing, touch and keyboard, ranked bars, rows of buttons,
 * tables, and a download. Look: page-parts.css. A page brings figures and words; nothing here fetches anything.
 *   NordlParts.plot(el, { n, series: [{ v: [number or null], c: colour, neg: colour below zero, bars: true, d: '8 6' dashes, w: width }], ticks: [[i, text]],
 *                         label, unit, say: i => html, start: i })   null is an empty place, never zero
 *   NordlParts.rank([[name, value, text, colour, note]])             html of ranked bars; the bar shows the size, the text says the rest
 *   NordlParts.table(caption, [heads], [[cells]])                    html; the first cell of each row is its heading. Cells are html
 *   NordlParts.choose(el, label, [[key, name]], now, pick)           a row of buttons; the keyboard keeps its place
 *   NordlParts.csv(name, [heads], [[cells]])                         saves a file */
(function (g) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg', esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), ok = v => typeof v === 'number' && isFinite(v);
  const nice = r => { const e = Math.pow(10, Math.floor(Math.log10(r / 5 || 1))); return [1, 2, 5, 10].map(m => m * e).find(s => r / s <= 5.2) || 10 * e; };
  const make = (t, a) => { const e = document.createElementNS(NS, t); Object.entries(a).forEach(([k, v]) => e.setAttribute(k, v)); return e; };

  function plot(box, o) {
    const all = o.series.flatMap(s => s.v).filter(ok);
    if (!all.length) { box.innerHTML = `<p class="np-none">${esc(o.none || 'No figures for this chart.')}</p>`; box.onresize = null; return; }
    let at = o.start != null ? o.start : o.series[0].v.reduce((a, v, i) => (ok(v) ? i : a), 0), was = 0;
    box.innerHTML = '<div class="np-chart"></div><p class="np-read" role="status"></p>'; const host = box.firstChild, read = box.lastChild;
    const draw = () => {
      const W = Math.round(host.clientWidth); if (!W || W === was) return; was = W;
      const small = W < 560, H = small ? 260 : 320, L = small ? 46 : 58, T = 14, B = H - 36, hi0 = Math.max(0, ...all), lo0 = Math.min(0, ...all), st = nice(hi0 - lo0 || 1), hi = Math.ceil(hi0 / st - 1e-9) * st || (lo0 < 0 ? 0 : st), lo = Math.floor(lo0 / st + 1e-9) * st, y = v => B - (B - T) * (v - lo) / (hi - lo), bw = (W - L) / o.n, x = i => L + (i + .5) * bw;
      const s = make('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'slider', tabindex: 0, 'aria-label': o.label, 'aria-valuemin': 0, 'aria-valuemax': o.n - 1 });
      for (let v = lo; v <= hi + st / 9; v += st) { const zero = Math.abs(v) < st / 9, t = make('text', { x: L - 8, y: y(v) + 5, 'text-anchor': 'end' }); t.textContent = (zero ? 0 : +v.toPrecision(6)).toLocaleString('en-GB').replace('-', '−'); s.append(make('line', { x1: L, x2: W, y1: y(v), y2: y(v), class: zero ? 'np-zero' : 'np-line' }), t); }
      let end = -99; (o.ticks || []).forEach(([i, words]) => { const half = String(words).length * 4.2, u = Math.max(L + half - 8, Math.min(W - half, x(i))); if (u - half < end + 10) return; end = u + half; const t = make('text', { x: u, y: H - 10, 'text-anchor': 'middle' }); t.textContent = words; s.append(t); });
      const cur = make('rect', { class: 'np-cur', y: T, height: B - T, width: Math.max(2, bw) }); s.append(cur);
      o.series.forEach(q => {
        if (q.bars) q.v.forEach((v, i) => { if (ok(v)) s.append(make('rect', { x: x(i) - bw / 2 + Math.min(2, bw * .1), width: Math.max(1, bw - Math.min(4, bw * .2)), y: Math.min(y(v), y(0)), height: Math.max(1.5, Math.abs(y(v) - y(0))), rx: Math.min(2, bw / 4), fill: v < 0 && q.neg || q.c })); });
        else { let d = '', on = false; q.v.forEach((v, i) => { if (!ok(v)) { on = false; return; } const alone = !on && !ok(q.v[i + 1]); d += `${on ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}${alone ? 'h.01' : ''}`; on = true; }); s.append(make('path', { d, fill: 'none', stroke: q.c, 'stroke-width': q.w || 2.6, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...(q.d ? { 'stroke-dasharray': q.d } : {}) })); }
      });
      const show = i => { at = Math.max(0, Math.min(o.n - 1, i)); cur.setAttribute('x', x(at) - Math.max(2, bw) / 2); const html = o.say(at); if (read.innerHTML !== html) read.innerHTML = html; s.setAttribute('aria-valuenow', at); s.setAttribute('aria-valuetext', read.textContent); };
      const point = e => show(Math.floor((e.clientX - s.getBoundingClientRect().left) / s.getBoundingClientRect().width * W / 1 - L < 0 ? 0 : ((e.clientX - s.getBoundingClientRect().left) / s.getBoundingClientRect().width * W - L) / bw));
      s.addEventListener('pointermove', point); s.addEventListener('pointerdown', point);
      s.addEventListener('keydown', e => { const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10, Home: -1e9, End: 1e9 }[e.key]; if (!by) return; e.preventDefault(); show(at + by); });
      const had = host.contains(document.activeElement); host.replaceChildren(s); if (had) s.focus({ preventScroll: true }); show(at);
    };
    draw(); if (box.npSize) box.npSize.disconnect(); box.npSize = new ResizeObserver(draw); box.npSize.observe(host);
  }
  function rank(rows) {
    const top = Math.max(...rows.map(r => Math.abs(r[1])), 1e-9);
    return `<ol class="np-rank">${rows.map(([name, v, text, colour, note]) => `<li><span>${esc(name)}</span><b>${esc(text)}</b><i><u style="width:${(Math.abs(v) / top * 100).toFixed(1)}%${colour ? ';background:' + colour : ''}"></u></i>${note ? `<small>${esc(note)}</small>` : ''}</li>`).join('')}</ol>`;
  }
  const table = (cap, head, rows) => `<div class="np-table" tabindex="0" role="region" aria-label="${esc(cap)}"><table><caption>${esc(cap)}</caption><thead><tr>${head.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr><th scope="row">${r[0]}</th>${r.slice(1).map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  function choose(el, label, items, now, pick) {
    const had = el.contains(document.activeElement) ? document.activeElement.dataset.k : null; el.className = 'np-pick'; el.setAttribute('role', 'group'); el.setAttribute('aria-label', label);
    el.innerHTML = items.map(([k, t]) => `<button type="button" data-k="${esc(k)}" aria-pressed="${k === now}">${esc(t)}</button>`).join(''); if (had != null) { const b = [...el.children].find(q => q.dataset.k === had); if (b) b.focus({ preventScroll: true }); }
    el.onclick = e => { const b = e.target.closest('button'); if (b) pick(b.dataset.k); };
  }
  function csv(name, head, rows) {   // a text that begins like a formula is kept as text in a spreadsheet
    const cell = v => { let s = v == null ? '' : String(v); if (typeof v !== 'number' && '=+-@'.includes(s[0] || ' ')) s = "'" + s; return '"' + s.split('"').join('""') + '"'; }, a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  g.NordlParts = { plot, rank, table, choose, csv, esc };
})(window);
