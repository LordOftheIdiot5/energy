// F05: read routes for the international fuel tables (EU Weekly Oil Bulletin, French station prices).
// Served under /api/v1/ with the same read token as the other Energy routes; only sources marked
// retention_allowed=1 AND publication_allowed=1 in intl_fuel_sources are returned.
export const ROUTES = new Set(['/api/v1/fuel/international/latest', '/api/v1/fuel/international/europe']);
const EU_FUELS = ['euro95', 'diesel', 'heating_oil', 'fuel_oil_1', 'fuel_oil_2', 'LPG'];
const FR_FUELS = ['diesel', 'petrol95', 'petrol98', 'e10', 'e85', 'lpg'];
const WINDOW_DAYS = 7;
const reply = (status, data) => new Response(JSON.stringify(data), {status, headers: {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=300'}});
const price = micro => Math.round(micro) / 1e6;

async function allowed(db, id) {
  const p = await db.prepare('SELECT license,source_url,retention_allowed,publication_allowed FROM intl_fuel_sources WHERE source_id=?').bind(id).first();
  return p && p.retention_allowed === 1 && p.publication_allowed === 1 ? {license: p.license, url: p.source_url} : null;
}

// Nearest-rank quantile over a sorted array.
export function quantile(sorted, q) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

export function summariseFrance(rows) {
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.fuel)) by.set(r.fuel, []);
    by.get(r.fuel).push(r.price_microunits);
  }
  return FR_FUELS.filter(f => by.has(f)).map(fuel => {
    const v = by.get(fuel).sort((a, b) => a - b);
    return {fuel, stations: v.length, median: price(quantile(v, .5)), p10: price(quantile(v, .1)),
      p90: price(quantile(v, .9)), min: price(v[0]), max: price(v[v.length - 1])};
  });
}

export async function readInternational(url, db) {
  if (url.pathname === '/api/v1/fuel/international/latest') {
    const out = {europe: null, france: null};
    const eu = await allowed(db, 'EU-WOB');
    if (eu) {
      const last = await db.prepare("SELECT MAX(observed_date) d FROM intl_fuel_benchmarks WHERE source_id='EU-WOB'").first();
      if (last?.d) {
        const {results} = await db.prepare("SELECT region,fuel,tax_basis,unit,currency,price_microunits FROM intl_fuel_benchmarks WHERE source_id='EU-WOB' AND observed_date=? ORDER BY region,fuel,tax_basis").bind(last.d).all();
        out.europe = {source: 'European Commission Weekly Oil Bulletin', license: eu.license, source_url: eu.url,
          observed_date: last.d, observation_type: 'official_weekly_national_average',
          items: results.map(r => ({region: r.region, fuel: r.fuel, tax_basis: r.tax_basis, unit: r.unit, currency: r.currency, price: price(r.price_microunits)}))};
      }
    }
    const fr = await allowed(db, 'FR-GOV');
    if (fr) {
      const last = await db.prepare("SELECT MAX(reported_at) t FROM intl_fuel_observations WHERE source_id='FR-GOV'").first();
      if (last?.t) {
        const since = new Date(Date.parse(last.t) - WINDOW_DAYS * 86400000).toISOString().replace('.000Z', '+00:00');
        // Latest price per station and fuel inside the window.
        const {results} = await db.prepare("SELECT o.fuel,o.price_microunits FROM intl_fuel_observations o JOIN (SELECT station_id,fuel,MAX(reported_at) r FROM intl_fuel_observations WHERE source_id='FR-GOV' AND reported_at>=? GROUP BY station_id,fuel) l ON l.station_id=o.station_id AND l.fuel=o.fuel AND l.r=o.reported_at WHERE o.source_id='FR-GOV'").bind(since).all();
        out.france = {source: 'French government fuel price feed (prix-carburants)', license: fr.license, source_url: fr.url,
          latest_reported_at: last.t, window_days: WINDOW_DAYS, currency: 'EUR', unit: 'litre',
          observation_type: 'official_reported_station_prices', items: summariseFrance(results)};
      }
    }
    return reply(200, out);
  }
  // /api/v1/fuel/international/europe?region=FR&fuel=euro95&tax_basis=inclusive&since=2024-01-01
  const region = url.searchParams.get('region') || '';
  const fuel = url.searchParams.get('fuel') || '';
  const tax = url.searchParams.get('tax_basis') || 'inclusive';
  const since = url.searchParams.get('since') || '2005-01-01';
  if (!/^[A-Z]{2,3}$/.test(region) || !EU_FUELS.includes(fuel) || !['inclusive', 'exclusive'].includes(tax) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(since)) return reply(400, {error: 'region, fuel, tax_basis and since (YYYY-MM-DD) required'});
  if (!await allowed(db, 'EU-WOB')) return reply(403, {error: 'Not published'});
  const {results} = await db.prepare("SELECT observed_date,unit,currency,price_microunits FROM intl_fuel_benchmarks WHERE source_id='EU-WOB' AND region=? AND fuel=? AND tax_basis=? AND observed_date>=? ORDER BY observed_date DESC LIMIT 1200").bind(region, fuel, tax, since).all();
  return reply(200, {region, fuel, tax_basis: tax, items: results.map(r => ({date: r.observed_date, unit: r.unit, currency: r.currency, price: price(r.price_microunits)}))});
}
