// F05: Europe and France pump prices on the #pump panel, from data/intl-fuel-v1.json
// (exported from the Market Data Worker; EU Weekly Oil Bulletin + French government station feed).
(() => {
  'use strict';
  const NAMES = {EU: 'EU average', EUR: 'Euro area average', AT: 'Austria', BE: 'Belgium', BG: 'Bulgaria', CY: 'Cyprus',
    CZ: 'Czechia', DE: 'Germany', DK: 'Denmark', EE: 'Estonia', ES: 'Spain', FI: 'Finland', FR: 'France', GR: 'Greece',
    HR: 'Croatia', HU: 'Hungary', IE: 'Ireland', IT: 'Italy', LT: 'Lithuania', LU: 'Luxembourg', LV: 'Latvia', MT: 'Malta',
    NL: 'Netherlands', PL: 'Poland', PT: 'Portugal', RO: 'Romania', SE: 'Sweden', SI: 'Slovenia', SK: 'Slovakia', UK: 'United Kingdom'};
  const FUELS = {euro95: 'Petrol 95', diesel: 'Diesel'};
  const FR_FUELS = {diesel: 'Diesel (B7)', e10: 'Petrol E10', petrol95: 'Petrol SP95', petrol98: 'Petrol SP98', e85: 'E85', lpg: 'LPG'};
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const eur = v => '€' + v.toFixed(3);
  const day = s => new Date(s.length === 10 ? s + 'T00:00:00Z' : s).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});
  const month = s => new Date(s + '-01T00:00:00Z').toLocaleDateString('en-GB', {month: 'long', year: 'numeric', timeZone: 'UTC'});
  let data = null, fuel = 'euro95', country = 'FR';

  function rows() {
    const by = {};
    for (const r of data.europe.items) {
      if (r.fuel !== fuel || r.unit !== 'litre') continue;
      (by[r.region] ||= {region: r.region})[r.tax_basis] = r.price;
    }
    const list = Object.values(by).filter(r => Number.isFinite(r.inclusive));
    const no = data.norway?.items?.find(x => x.fuel === fuel);
    if (no) list.push({region: 'NO', inclusive: no.price, norway: no});
    return list.sort((a, b) => b.inclusive - a.inclusive);
  }

  function ranking() {
    const list = rows();
    const max = Math.max(...list.map(r => r.inclusive));
    return list.map(r => {
      const name = r.region === 'NO' ? 'Norway' : NAMES[r.region] || r.region;
      const pre = Number.isFinite(r.exclusive) ? r.exclusive : null;
      const tax = pre == null ? null : r.inclusive - pre;
      const w = v => (100 * v / max).toFixed(2) + '%';
      const tip = r.norway
        ? `Norway: ${r.norway.price_nok.toFixed(2)} NOK/l (SSB national average, ${month(r.norway.month)}) at ${data.norway.fx_eur_nok.toFixed(4)} NOK per euro (${day(data.norway.fx_date)}). Monthly average, not the same week or method as the EU bulletin.`
        : `${name}: ${eur(r.inclusive)} per litre including taxes` + (pre == null ? '' : `; ${eur(pre)} before taxes, ${eur(tax)} taxes and duties (${Math.round(100 * tax / r.inclusive)}%)`);
      const bar = r.norway
        ? `<span class="if-seg if-ref" style="width:${w(r.inclusive)}"></span>`
        : pre == null ? `<span class="if-seg if-pre" style="width:${w(r.inclusive)}"></span>`
          : `<span class="if-seg if-pre" style="width:${w(pre)}"></span><span class="if-seg if-tax" style="width:${w(tax)}"></span>`;
      const cls = ['if-row', r.region === 'EU' || r.region === 'EUR' ? 'if-avg' : '', r.norway ? 'if-no' : '', r.region === country ? 'if-sel' : ''].join(' ');
      return `<button type="button" class="${cls}" data-region="${esc(r.region)}" title="${esc(tip)}" aria-label="${esc(tip)}"${r.norway ? ' disabled' : ''}>
        <span class="if-name">${esc(name)}${r.norway ? ' <small>SSB, converted</small>' : ''}</span>
        <span class="if-bar">${bar}</span>
        <span class="if-val">${eur(r.inclusive)}${tax == null ? '' : `<small>${Math.round(100 * tax / r.inclusive)}% tax</small>`}</span>
      </button>`;
    }).join('');
  }

  function chart() {
    const host = document.getElementById('ifChart');
    const series = data.europe_history?.series || {};
    const pick = [country, 'EU'].filter((r, i, a) => series[r]?.[fuel] && a.indexOf(r) === i);
    const label = document.getElementById('ifChartLabel');
    if (label) label.textContent = `${NAMES[country] || country} vs EU average · ${FUELS[fuel]}, weekly, including taxes`;
    if (!window.NordlCharts || !pick.length) { host.innerHTML = '<p class="sub tight">No weekly history for this selection.</p>'; return; }
    host.innerHTML = '';
    window.NordlCharts.render(host, {
      title: `${FUELS[fuel]} pump price · EUR per litre`, unit: 'EUR/l', exportName: 'nordl-eu-fuel-' + fuel,
      series: pick.map((r, i) => ({rows: series[r][fuel].map(([d, v]) => ({t: Date.parse(d + 'T00:00:00Z'), value: v})), field: 'value',
        label: NAMES[r] || r, color: i ? '#b8812f' : '#3d9be0', dash: i ? '6 3' : '', connect: true, maxGap: 21 * 86400000}))
    });
  }

  function france() {
    const f = data.france;
    if (!f?.items?.length) return '';
    const cards = f.items.filter(x => FR_FUELS[x.fuel]).sort((a, b) => Object.keys(FR_FUELS).indexOf(a.fuel) - Object.keys(FR_FUELS).indexOf(b.fuel)).map(x => `
      <article class="pump-observed-card">
        <div class="pump-observed-label">${esc(FR_FUELS[x.fuel])}</div>
        <div class="pump-observed-value">${eur(x.median)} <small>EUR/litre median</small></div>
        <div class="pump-observed-meta">Middle 80% of stations: ${eur(x.p10)}–${eur(x.p90)}</div>
        <div class="pump-observed-note">${x.stations.toLocaleString('en-GB')} stations reporting in the last ${f.window_days} days · lowest ${eur(x.min)}, highest ${eur(x.max)}</div>
      </article>`).join('');
    return `<h4 class="if-h4">France, station by station</h4>
      <p class="sub tight">Prices each station reported to the French government feed, latest per station within ${f.window_days} days up to ${esc(day(f.latest_reported_at))}. Observed prices, not modelled.</p>
      <div class="pump-observed-grid if-fr-grid">${cards}</div>`;
  }

  function render() {
    const root = document.getElementById('intlFuel');
    if (!root || !data) return;
    const regions = Object.keys(data.europe_history?.series || {}).filter(r => r !== 'EU');
    if (!regions.includes(country)) country = regions.includes('FR') ? 'FR' : regions[0];
    root.innerHTML = `
      <h3 class="pump-model-heading">Pump prices across Europe</h3>
      <p class="sub tight">Observed national averages from the European Commission Weekly Oil Bulletin, week of ${esc(day(data.europe.observed_date))}. The bar splits each price into the part before taxes and the taxes and duties on top, the same split as the Norwegian model above. Select a country to see its last three years against the EU average.</p>
      <div class="if-controls" role="group" aria-label="Fuel">${Object.entries(FUELS).map(([k, v]) => `<button type="button" class="if-fuel" data-fuel="${k}" aria-pressed="${k === fuel}">${v}</button>`).join('')}</div>
      <div class="if-legend" aria-hidden="true"><span><i class="if-pre"></i>Before taxes</span><span><i class="if-tax"></i>Taxes and duties</span>${data.norway ? '<span><i class="if-ref"></i>Norway, SSB monthly average (reference)</span>' : ''}</div>
      <div class="if-rank">${ranking()}</div>
      <div class="if-chart-wrap"><div class="if-chart-head"><strong id="ifChartLabel"></strong>
        <label>Country <select id="ifCountry">${regions.map(r => `<option value="${esc(r)}"${r === country ? ' selected' : ''}>${esc(NAMES[r] || r)}</option>`).join('')}</select></label></div>
        <div id="ifChart" class="if-chart"></div></div>
      ${france()}
      <p class="if-source">Source: European Commission, Weekly Oil Bulletin (reuse under Commission Decision 2011/833/EU). France: Ministère de l'Économie, prix-carburants open data, Licence Ouverte 2.0. ${data.norway ? 'Norway: Statistics Norway (SSB), converted at the latest EUR/NOK reference rate; a monthly average, so not directly comparable week for week.' : ''} Updated ${esc(day(data.generated_at))}.</p>`;
    chart();
  }

  document.addEventListener('click', e => {
    const f = e.target.closest?.('#intlFuel .if-fuel');
    if (f) { fuel = f.dataset.fuel; render(); return; }
    const r = e.target.closest?.('#intlFuel .if-row');
    if (r && !r.disabled && data.europe_history?.series?.[r.dataset.region] && r.dataset.region !== 'EU') {
      country = r.dataset.region; render();
      document.getElementById('ifChart')?.scrollIntoView({block: 'nearest', behavior: 'smooth'});
    }
  });
  document.addEventListener('change', e => { if (e.target.id === 'ifCountry') { country = e.target.value; render(); } });

  function load() {
    fetch('data/intl-fuel-v1.json?cb=' + Date.now(), {cache: 'no-cache'})
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(d => { if (d?.europe?.items?.length) { data = d; render(); } })
      .catch(() => {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load); else load();
})();
