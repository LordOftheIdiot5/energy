/* Transformers page. Facts come from data/transformers-v1.json (each with its source), prices from the published
   US producer price file and imports from the US Census file. The line-loss example is worked out here, in line(). */
(() => {
  'use strict';
  const VOLTS = [22, 66, 132, 220, 420, 765], OHM = 0.06;      // ohm per km for one thick line wire: the same wire at every voltage
  // three-phase line, power factor 1: current = P / (√3 V), lost share = P R / V²
  const line = (mw, kv, km) => { const amps = mw * 1e3 / (Math.sqrt(3) * kv), lost = mw * OHM * km / (kv * kv); return { amps, share: lost, mw: mw * lost, works: lost < 0.5 }; };
  // both price series start at 100 in the first month they share
  const rebase = series => { const first = series.map(s => s.observations[0].period).sort().pop(); return series.map(s => { const b = s.observations.find(o => o.period === first).value; return { label: s.label, source: s.source, points: s.observations.filter(o => o.period >= first && Number.isFinite(o.value)).map(o => ({ t: o.period.slice(0, 7), v: o.value / b * 100, early: !!o.preliminary })) }; }); };
  const origins = (file, names, code, top = 8) => { const c = file.categories.find(x => x.hs6 === code), all = c.origins.filter(o => o.valueUSD > 0).sort((a, b) => b.valueUSD - a.valueUSD), sum = all.reduce((s, o) => s + o.valueUSD, 0); return { total: sum, count: all.length, rows: all.slice(0, top).map(o => ({ name: (names[o.countryCode] || '').replace(/ \(.*/, '') || 'Country code ' + o.countryCode, usd: o.valueUSD, share: o.valueUSD / sum })), rest: all.slice(top).reduce((s, o) => s + o.valueUSD, 0) }; };
  if (typeof module !== 'undefined' && module.exports) { module.exports = { line, rebase, origins, VOLTS }; return; }

  const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const link = (url, text) => /^https:\/\//.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)} ↗</a>` : esc(text);
  const num = (v, d = 0) => v.toLocaleString('en-GB', { maximumFractionDigits: d, minimumFractionDigits: d });
  const month = p => new Date(p.slice(0, 7) + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const get = async f => { const r = await fetch('data/' + f); if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); };
  const fail = (box, what) => { $(box).innerHTML = `<p class="tf-miss">${esc(what)} could not be loaded. Nothing is shown instead of a guess. Reload to try again.</p>`; };

  // 1. try it
  function example() {
    const kv = VOLTS[+$('#tfVolt').value], mw = +$('#tfPower').value, km = +$('#tfFar').value, r = line(mw, kv, km), pct = r.share * 100;
    $('#tfVoltOut').textContent = `${kv} kV`; $('#tfPowerOut').textContent = `${mw} MW`; $('#tfFarOut').textContent = `${km} km`;
    for (const [id, text] of [['#tfVolt', `${kv} kilovolts`], ['#tfPower', `${mw} megawatts`], ['#tfFar', `${km} kilometres`]]) $(id).setAttribute('aria-valuetext', text);
    const state = !r.works ? 'bad' : pct > 5 ? 'mid' : 'good', pic = $('#tfPicture'); pic.dataset.state = state;
    pic.querySelector('.tf-heat').style.opacity = Math.min(0.9, pct / 30); pic.querySelector('#tfLineLabel').textContent = `${kv} kV`;
    $('#tfAnswer').innerHTML = r.works ? `<strong>${num(pct, pct < 10 ? 1 : 0)}%</strong> of the power is lost on the way: ${num(r.mw, r.mw < 10 ? 1 : 0)} of ${mw} MW.` : '<strong>This does not work.</strong> The line would lose half the power or more. Raise the voltage.';
    $('#tfWhy').textContent = `Current in the wires: ${num(r.amps)} amps. Twice the voltage means half the current, and a quarter of the loss.`;
  }

  // 3. price chart: one axis, both series start at 100
  function chart(file) {
    const S = rebase(file.series), all = S.flatMap(s => s.points), W = 720, H = 300, L = 48, R = 22, T = 14, B = 34, n = S[0].points.length, top = Math.ceil(Math.max(...all.map(p => p.v)) / 50) * 50;
    const x = i => L + i / (n - 1) * (W - L - R), y = v => T + (top - v) / (top - 50) * (H - T - B), at = S[0].points.map(p => p.t);
    const names = ['Power and distribution transformers', 'All transformer making'], order = [S.findIndex(s => /^Power and distribution/.test(s.label)), S.findIndex(s => /manufacturing/.test(s.label))].map(i => S[i]);
    let g = ''; for (let v = 50; v <= top; v += 50) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="tf-grid"/><text x="${L - 6}" y="${y(v) + 6}" text-anchor="end">${v}</text>`;
    at.forEach((t, i) => { if (t.endsWith('-01')) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${t.slice(0, 4)}</text>`; });
    const last = order.map(s => s.points[s.points.length - 1]), up = last.map(p => p.v - 100);
    $('#tfPriceSay').innerHTML = `US prices have <strong>${up[0] >= 95 && up[0] <= 105 ? 'about doubled' : `risen ${num(up[0])}%`}</strong> since ${month(at[0])}.`;
    $('#tfChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Transformer prices, ${month(at[0])} is 100. ${names.map((k, i) => `${k}: ${num(last[i].v)} in ${month(last[i].t)}`).join('. ')}">${g}${order.map((s, i) => `<path class="tf-l${i}" d="${s.points.map((p, j) => `${j ? 'L' : 'M'}${x(j).toFixed(1)} ${y(p.v).toFixed(1)}`).join('')}"/>`).join('')}<line class="tf-cross" y1="${T}" y2="${H - B}" hidden/>${order.map((s, i) => `<circle class="tf-d${i}" r="5" hidden/>`).join('')}</svg><div class="tf-tip" hidden></div>`;
    $('#tfLegend').innerHTML = names.map((k, i) => `<span><i class="tf-k${i}"></i>${k}: <b>${num(last[i].v)}</b></span>`).join('');
    $('#tfPriceRows').innerHTML = at.map((t, i) => i).filter(i => i % 12 === 0 || i === n - 1).map(i => `<tr><td>${month(at[i])}</td>${order.map(s => `<td>${num(s.points[i].v, 1)}${s.points[i].early ? ' (early figure)' : ''}</td>`).join('')}</tr>`).join('');
    $('#tfPriceSource').innerHTML = `US Bureau of Labor Statistics, ${order.map(s => link(s.source, s.source.split('/').pop())).join(' and ')}. Measured price index for US makers, ${month(at[0])} = 100. Not adjusted for inflation; the newest months can change.`;
    const svg = $('#tfChart svg'), tip = $('.tf-tip'), show = i => {
      const c = svg.querySelector('.tf-cross'); c.removeAttribute('hidden'); c.setAttribute('x1', x(i)); c.setAttribute('x2', x(i));
      order.forEach((s, k) => { const d = svg.querySelector('.tf-d' + k); d.removeAttribute('hidden'); d.setAttribute('cx', x(i)); d.setAttribute('cy', y(s.points[i].v)); });
      tip.hidden = false; tip.innerHTML = `<b>${month(at[i])}</b>${order.map((s, k) => `<span><i class="tf-k${k}"></i>${num(s.points[i].v)}</span>`).join('')}`;
      const w = $('#tfChart').clientWidth, px = x(i) / W * w; tip.style.left = Math.max(0, Math.min(w - tip.offsetWidth, px - tip.offsetWidth / 2)) + 'px';
    };
    const hide = () => { tip.hidden = true; svg.querySelectorAll('.tf-cross,circle').forEach(e => e.setAttribute('hidden', '')); };
    svg.addEventListener('pointermove', e => { const b = svg.getBoundingClientRect(); show(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - b.left) / b.width * W - L) / (W - L - R) * (n - 1))))); });
    svg.addEventListener('pointerleave', hide);
  }

  function imports(file, labels) {
    const r = origins(file, labels.countries, '850423'), big = r.rows[0].usd;
    $('#tfFromSay').innerHTML = `In ${month(file.period)} the US imported large transformers for <strong>$${num(r.total / 1e6)} million</strong> from ${r.count} countries.`;
    $('#tfFrom').innerHTML = r.rows.map(o => `<li><span>${esc(o.name)}</span><i style="--w:${(o.usd / big * 100).toFixed(1)}%"></i><b>$${num(o.usd / 1e6, 1)}m</b><small>${num(o.share * 100)}%</small></li>`).join('');
    $('#tfFromSource').innerHTML = `${link(file.source.replace(/\/downloads\/.*/, '/'), 'US Census Bureau')}, oil-filled transformers over 10,000 kVA, one month, by country they came from. The other ${r.count - r.rows.length} countries together: $${num(r.rest / 1e6, 1)}m. Value in dollars, not number of units.`;
  }

  function facts(d) {
    $('#tfFacts').innerHTML = d.facts.map(f => `<article><small>${esc(f.label)}</small><strong>${esc(f.value)}</strong><span class="tf-tag">${esc(f.kind)} · ${esc(f.period)}</span><p>${esc(f.note)}</p><small>${link(f.url, f.source)}</small></article>`).join('');
    $('#tfPlaces').innerHTML = d.places.map((p, i) => `<li><b>${i + 1}</b><div><h3>${esc(p.name)}</h3><p>${esc(p.what)}</p><p class="tf-volt"><span>${esc(p.from)}</span> → <span>${esc(p.to)}</span></p></div></li>`).join('');
    const techs = [...d.technologies].sort((a, b) => b.stage - a.stage);
    $('#tfTech').innerHTML = techs.map(t => `<article data-tech="${esc(t.id)}"><h3>${esc(t.name)}</h3><div class="tf-stage" role="img" aria-label="Stage: ${esc(d.stages[t.stage])}, step ${t.stage + 1} of ${d.stages.length}">${d.stages.map((s, i) => `<i${i <= t.stage ? ' class="on"' : ''}></i>`).join('')}</div><p class="tf-tag">${esc(d.stages[t.stage])}</p><p>${esc(t.what)}</p><dl><dt>Why it matters</dt><dd>${esc(t.why)}</dd><dt>What holds it back</dt><dd>${esc(t.but)}</dd></dl><small>${[t, ...(t.more || [])].map(s => link(s.url, s.source)).join(' · ')}${t.asOf ? ' · ' + month(t.asOf) : ''}</small></article>`).join('');
    $('#tfRules').innerHTML = d.rules.map(r => `<li><b>${esc(r.where)}</b> ${esc(r.what)} <small>${link(r.url, r.source)}</small></li>`).join('');
    $('#tfMakers').innerHTML = d.makers.map(m => `<li><b>${esc(m.name)}</b> ${esc(m.news)} <small>${link(m.url, 'Company news, ' + new Date(m.date + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }))}</small></li>`).join('');
    $('#tfNotice').textContent = `${d.notice} Read ${new Date(d.reviewed + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}.`;
  }

  for (const id of ['#tfVolt', '#tfPower', '#tfFar']) $(id).addEventListener('input', example);
  example();
  get('transformers-v1.json').then(facts).catch(() => { fail('#tfFacts', 'The facts'); fail('#tfTech', 'The list of new kinds'); });
  get('transformer-ppi-v1.json').then(chart).catch(() => fail('#tfChart', 'The price figures'));
  Promise.all([get('equipment-port-imports-v1.json'), get('census-trade-labels-v1.json')]).then(a => imports(...a)).catch(() => fail('#tfFrom', 'The import figures'));
})();
