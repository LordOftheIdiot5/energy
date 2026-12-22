// CE04–CE08: automatic industrial economics overview for the #market panel, from data/economics-v1.json
// (computed by the Market Data Worker's economics engine; every value carries its inputs and sources).
// Results are benchmark contribution spreads and input-cost indices: never profit, EBITDA or forecasts.
(() => {
  'use strict';
  const host = document.getElementById('economicsOverview');
  if (!host) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const PERIOD_RE = new RegExp('[0-9]{4}-(?:[0-9]{2}-[0-9]{2}|S[12]|[0-9]{2})(?![0-9])', 'g');
  const STOCKWATCH = 'https://stocks.nordl.dev/company-preview.html?id=';
  let data = null, company = null;

  function period(p) {
    if (!p) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(p)) return Number(p.slice(8)) + ' ' + MONTHS[Number(p.slice(5, 7)) - 1] + ' ' + p.slice(0, 4);
    if (/^\d{4}-\d{2}$/.test(p)) return MONTHS[Number(p.slice(5)) - 1] + ' ' + p.slice(0, 4);
    if (/^\d{4}-S[12]$/.test(p)) return 'H' + p.slice(6) + ' ' + p.slice(0, 4);
    return p;
  }
  function periodTime(p) {  // end of the period, for charts
    if (/^\d{4}-\d{2}-\d{2}$/.test(p)) return Date.parse(p + 'T00:00:00Z');
    if (/^\d{4}-\d{2}$/.test(p)) return Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5)), 0);
    if (/^\d{4}-S1$/.test(p)) return Date.UTC(Number(p.slice(0, 4)), 5, 30);
    if (/^\d{4}-S2$/.test(p)) return Date.UTC(Number(p.slice(0, 4)), 11, 31);
    return Date.UTC(Number(p.slice(0, 4)), 11, 31);
  }
  function num(v) {
    const a = Math.abs(v);
    return Number(v).toLocaleString('en-GB', {maximumFractionDigits: a >= 1000 ? 0 : a >= 100 ? 1 : a >= 0.01 ? 2 : 4});
  }
  const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v));
  const pct = v => v == null ? '' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%';
  // Engine explanations use ISO periods; show them the way the rest of the page does.
  const readable = t => String(t || '').replace(PERIOD_RE, m => period(m));
  const KIND = {observed: 'Observed benchmark', estimated: 'Estimate from benchmarks', scenario: 'Scenario'};

  function spark(points, label) {
    const vals = points.map(p => p[1]);
    if (vals.length < 2) return '';
    const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
    const W = 120, H = 32;
    const xy = vals.map((v, i) => `${(i * W / (vals.length - 1)).toFixed(1)},${(H - 3 - (v - min) * (H - 6) / span).toFixed(1)}`);
    const zero = min < 0 && max > 0 ? `<line class="ce-zero" x1="0" x2="${W}" y1="${(H - 3 + min * (H - 6) / span).toFixed(1)}" y2="${(H - 3 + min * (H - 6) / span).toFixed(1)}"/>` : '';
    const last = xy.at(-1).split(',');
    return `<svg class="ce-spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}: ${vals.length} periods from ${num(vals[0])} to ${num(vals.at(-1))}">${zero}<polyline points="${xy.join(' ')}"/><circle cx="${last[0]}" cy="${last[1]}" r="2.5"/></svg>`;
  }

  // ---------------------------------------------------------------- benchmark strip
  function strip() {
    const cards = data.overview.benchmarks.filter(b => b.latest).map(b => `
      <li class="ce-bench">
        <div class="ce-bench-label">${esc(b.label)}</div>
        <div class="ce-bench-value">${num(b.latest.value)} <small>${esc(b.unit)}</small></div>
        <div class="ce-bench-meta">${esc(period(b.latest.date))}${b.change_pct == null ? '' : ` · <span title="Change of the ${b.spark_frequency === 'half' ? 'half-year' : 'monthly'} average against the previous one">${pct(b.change_pct)}</span>`}</div>
        ${spark(b.spark, b.label + (b.spark_frequency === 'half' ? ', half-yearly' : ', monthly averages'))}
        <div class="ce-bench-src">${esc(b.source)}</div>
      </li>`).join('');
    return `<h3 class="ce-h">Benchmarks</h3><ul class="ce-strip" aria-label="Benchmark prices used by the models">${cards}</ul>`;
  }

  // ---------------------------------------------------------------- industry monitor
  function inputsTable(m) {
    const rows = (m.latest?.inputs || []).map(i => `<tr><th scope="row">${esc(i.key)}</th><td>${num(i.value)} ${esc(i.unit)}</td>
      <td>${esc(i.source)}</td><td class="ce-series">${esc(i.series_id)}</td><td>${esc(period(i.last_observed))}${i.observations > 1 ? ` · mean of ${i.observations}` : ''}</td></tr>`).join('');
    const assumptions = (m.assumptions || []).map(a => `<li><b>${esc(a.key)}</b> = ${num(a.value)} ${esc(a.unit || '')} <span class="ce-tag">${esc(a.label)}</span>${a.note ? ' — ' + esc(a.note) : ''}</li>`).join('');
    return `<details class="ce-how"><summary>How this is built</summary>
      <p><b>Method:</b> ${esc(m.method)}</p>
      <table class="ce-table"><caption>Inputs for ${esc(period(m.latest?.period))}</caption>
      <thead><tr><th scope="col">Input</th><th scope="col">Value</th><th scope="col">Source</th><th scope="col">Series</th><th scope="col">Last observation</th></tr></thead><tbody>${rows}</tbody></table>
      ${assumptions ? `<p><b>Assumptions</b></p><ul class="ce-list">${assumptions}</ul>` : ''}
      ${m.base_period ? `<p>Index base: ${esc(period(m.base_period))} = 100.</p>` : ''}
      <p><b>Limitations</b></p><ul class="ce-list">${m.limitations.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
      ${m.missing?.length ? `<p><b>Not yet included:</b> ${m.missing.map(esc).join('; ')}.</p>` : ''}
    </details>`;
  }

  function badges(m) {
    const b = [`<span class="ce-badge">${esc(KIND[m.kind] || m.kind)}</span>`];
    if (m.coverage === 'partial') b.push('<span class="ce-badge ce-warn" title="Some cost components are not yet in the model">Partial model</span>');
    if (m.freshness?.state === 'stale') b.push(`<span class="ce-badge ce-warn">Stale · ${m.freshness.age_days} days</span>`);
    if (m.latest && !m.latest.complete) b.push('<span class="ce-badge">Period in progress</span>');
    return b.join('');
  }

  function modelCard(m) {
    return `<article class="ce-model" id="ce-${esc(m.model_id.replace('.', '-'))}">
      <header><h4>${esc(m.label)}</h4><div class="ce-badges">${badges(m)}</div></header>
      <div class="ce-value">${num(m.latest.value)} <small>${esc(m.unit)}</small></div>
      <div class="ce-meta">${esc(period(m.latest.period))}${m.change == null ? '' : ` · ${signed(m.change)} ${esc(m.unit)} vs ${esc(period(m.previous.period))}`}</div>
      ${spark(m.spark, m.label)}
      ${m.explanation ? `<p class="ce-explain">${esc(readable(m.explanation.text))}</p>` : ''}
      ${inputsTable(m)}
    </article>`;
  }

  function industry() {
    const ms = data.overview.models;
    const live = ms.filter(m => m.latest), blocked = ms.filter(m => !m.latest);
    return `<h3 class="ce-h">Industry monitor</h3>
      <div class="ce-models">${live.map(modelCard).join('')}</div>
      ${blocked.length ? `<details class="ce-blocked"><summary>${blocked.length} models waiting for data</summary><ul class="ce-list">${blocked.map(m =>
        `<li><b>${esc(m.label)}</b>: ${esc((m.missing || []).join('; ') || 'inputs not yet published')}</li>`).join('')}</ul></details>` : ''}`;
  }

  // ---------------------------------------------------------------- company monitor
  const modelById = id => data.overview.models.find(m => m.model_id === id);

  function companies() {
    const rows = data.overview.companies.map(c => {
      const ex = c.exposures.length ? c.exposures.map(x => {
        const m = modelById(x.model);
        const val = m?.latest ? `${num(m.latest.value)} ${esc(m.unit)} <span class="ce-muted">${esc(period(m.latest.period))}</span>` : '<span class="ce-muted">waiting for data</span>';
        return `<div class="ce-ex"><span>${esc(x.segment)}</span><span class="ce-muted">${esc(m?.label || x.model)}</span><span>${val}</span></div>`;
      }).join('') : `<div class="ce-ex"><span class="ce-muted">${esc((c.gaps || []).join(' ') || 'No model yet')}</span></div>`;
      const open = data.companies?.[c.id] ? `<button type="button" class="ce-open" data-company="${esc(c.id)}" aria-controls="ceCompanyPanel">Open panel</button>` : '';
      return `<tr><th scope="row">${esc(c.name)}<div class="ce-muted">${esc(c.country)}</div></th><td>${ex}</td>
        <td>${open}<a class="ce-sw" href="${STOCKWATCH + encodeURIComponent(c.id)}">Stockwatch ↗</a></td></tr>`;
    }).join('');
    return `<h3 class="ce-h">Company exposure monitor</h3>
      <p class="sub">Which benchmark economics each company is exposed to, by industry segment. Exposure is not a company result: no volumes, weights, hedges or costs of the company are used.</p>
      <table class="ce-table ce-companies"><caption class="ce-visually-hidden">Company exposures to benchmark economics</caption>
      <thead><tr><th scope="col">Company</th><th scope="col">Segment · model · latest</th><th scope="col"></th></tr></thead><tbody>${rows}</tbody></table>
      <div id="ceCompanyPanel" class="ce-company" aria-live="polite"></div>`;
  }

  function companyPanel(id) {
    const out = document.getElementById('ceCompanyPanel');
    const c = data.companies?.[id];
    if (!out || !c) return;
    company = id;
    for (const b of host.querySelectorAll('.ce-open')) b.setAttribute('aria-pressed', String(b.dataset.company === id));
    out.innerHTML = `<h4>${esc(c.company.name)} · benchmark exposure</h4>` + c.panels.map((p, k) => {
      if (!p.latest) return `<section class="ce-panel"><h5>${esc(p.segment)} · ${esc(p.label)}</h5><p class="ce-muted">Not computable yet: ${esc((p.missing || []).join('; '))}</p></section>`;
      const unitOf = key => p.latest.inputs.find(i => i.key === key)?.unit || '';
      const sens = (p.sensitivity || []).filter(s => s.delta).slice(0, 6).map(s =>
        `<tr><th scope="row">${esc(s.key)} <span class="ce-tag">${s.kind}</span></th><td>${signed(s.delta)} ${esc(p.unit)}</td></tr>`).join('');
      const be = p.break_even && p.break_even.value != null && p.break_even.value > 0
        ? `<p>The value would be zero if <b>${esc(p.break_even.input)}</b> were ${num(p.break_even.value)} ${esc(unitOf(p.break_even.input))}, with everything else at ${esc(period(p.latest.period))} levels.</p>` : '';
      return `<section class="ce-panel"><h5>${esc(p.segment)} · ${esc(p.label)}</h5>
        <div class="ce-value">${num(p.latest.value)} <small>${esc(p.unit)}</small> <span class="ce-muted">${esc(period(p.latest.period))}</span></div>
        <div class="ce-chart" id="ceChart${k}"></div>
        <table class="ce-table ce-sens"><caption>Effect of a 10% rise in one input or assumption</caption><tbody>${sens}</tbody></table>
        ${be}${p.explanation ? `<p class="ce-explain">${esc(readable(p.explanation.text))}</p>` : ''}
      </section>`;
    }).join('') + `<p class="ce-muted"><a href="${STOCKWATCH + encodeURIComponent(id)}">${esc(c.company.name)} on Stockwatch ↗</a></p>`;
    c.panels.forEach((p, k) => {
      const el = document.getElementById('ceChart' + k);
      if (!el || !p.history?.length || !window.NordlCharts) return;
      window.NordlCharts.render(el, {title: `${p.label} · ${p.unit}`, unit: p.unit, exportName: 'nordl-economics-' + p.model_id,
        series: [{rows: p.history.map(([t, v]) => ({t: periodTime(t), value: v})), field: 'value', label: p.label, color: '#3d9be0', connect: true, maxGap: 200 * 86400000}]});
    });
  }

  // ---------------------------------------------------------------- change monitor
  function changes() {
    const list = data.overview.models.filter(m => m.latest && m.previous && m.change)
      .map(m => ({m, rel: Math.abs(m.change) / Math.max(Math.abs(m.previous.value), 1e-9)}))
      .sort((a, b) => b.rel - a.rel);
    if (!list.length) return '';
    return `<h3 class="ce-h">What changed</h3><ol class="ce-changes">${list.map(({m}) => `<li>
      <span class="ce-dir" aria-hidden="true">${m.change > 0 ? '▲' : '▼'}</span>
      <span><a href="#ce-${esc(m.model_id.replace('.', '-'))}">${esc(m.label)}</a>${esc(readable((m.explanation?.text || '').startsWith(m.label) ? m.explanation.text.slice(m.label.length) : ': ' + (m.explanation?.text || '')))}</span></li>`).join('')}</ol>`;
  }

  function render() {
    const o = data.overview;
    const when = new Date(data.generated_at);
    host.innerHTML = `<div class="ce-head"><h3>Industrial economics, computed automatically</h3>
        <p class="sub">${esc(o.notice)} Inputs as of ${esc(period(o.as_of))}; refreshed ${when.toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC'})} UTC.</p></div>
      ${strip()}${industry()}${companies()}${changes()}
      <p class="ce-attr">Sources: U.S. Energy Information Administration; World Bank Commodity Price Data (Pink Sheet), CC BY 4.0; Eurostat energy prices, © European Union, reuse with attribution; ECB and Norges Bank exchange rates. Computed by the Nordl economics engine ${esc(o.engine_version)}.</p>`;
    host.addEventListener('click', e => {
      const b = e.target.closest('.ce-open');
      if (b) companyPanel(b.dataset.company);
    });
    // Deep link from Stockwatch: ?economics_company=<directory id>#market opens that company's panel.
    const linked = new URLSearchParams(location.search).get('economics_company') || '';
    const first = Object.keys(data.companies || {})[0];
    if (linked && data.companies?.[linked]) {
      companyPanel(linked);
      // The page scrolls to #market itself once loaded; scroll to the panel after that.
      const go = () => setTimeout(() => document.getElementById('ceCompanyPanel')?.scrollIntoView({block: 'start'}), 400);
      if (document.readyState === 'complete') go(); else addEventListener('load', go, {once: true});
    } else if (first) companyPanel(company || first);
  }

  // only when the panel is opened
  window.NordlData.when(['market'], () => fetch('data/economics-v1.json', {cache: 'no-cache'})
    .then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))
    .then(d => {
      if (d?.schema !== 'nordl.economics.export.v1' || !d.overview?.models?.length) throw new Error('shape');
      data = d; render();
    })
    .catch(() => { host.innerHTML = '<p class="sub">The automatic economics overview is not available right now. The scenario calculator below still works with the latest published inputs.</p>'; }));
})();
