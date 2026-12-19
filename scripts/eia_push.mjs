// CE16: fetch EIA Open Data API v2 daily prices and push them to the Market Data Worker (/import/eia).
// The eia.gov edge refuses Cloudflare egress, so the Worker cannot fetch EIA itself; GitHub can.
// Usage: node scripts/eia_push.mjs [from YYYY-MM-DD] [to YYYY-MM-DD]   (default: the last 14 days)
// Env: EIA_API_KEY, EIA_INGEST_TOKEN; MARKET_API (default https://market-api.nordl.dev).
// Ranges longer than a year are sent in yearly chunks. Re-running is safe (rows upsert by date).
import {EIA_SERIES} from '../workers/nordl-market-data/worker.js';

const DAY = 86400000;
const iso = d => new Date(d).toISOString().slice(0, 10);
const valid = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && iso(Date.parse(s)) === s;

export function chunks(from, to, maxDays = 366) {
  const out = [];
  for (let a = Date.parse(from); a <= Date.parse(to); a += maxDays * DAY) {
    out.push([iso(a), iso(Math.min(a + (maxDays - 1) * DAY, Date.parse(to)))]);
  }
  return out;
}

export async function fetchSeries(id, from, to, key, fetcher = fetch) {
  const [route, series] = EIA_SERIES[id];
  const q = new URLSearchParams([['api_key', key], ['frequency', 'daily'], ['data[0]', 'value'], ['facets[series][]', series],
    ['start', from], ['end', to], ['sort[0][column]', 'period'], ['sort[0][direction]', 'asc'], ['length', '5000']]);
  for (let attempt = 1; ; attempt++) {
    const r = await fetcher(`https://api.eia.gov/v2/${route}/data/?${q}`, {headers: {Accept: 'application/json', 'User-Agent': 'Nordl-Market-Data/3.1 (+https://market-api.nordl.dev)'}});
    if (r.ok) return r.json();
    // Status only: the URL carries the key.
    if (attempt >= 3 || ![429, 500, 502, 503, 504].includes(r.status)) throw Error(`EIA ${id}: HTTP ${r.status}`);
    await new Promise(res => setTimeout(res, attempt * 15000));
  }
}

async function main() {
  const key = process.env.EIA_API_KEY, token = process.env.EIA_INGEST_TOKEN;
  if (!key || !token) throw Error('EIA_API_KEY and EIA_INGEST_TOKEN are required');
  const api = process.env.MARKET_API || 'https://market-api.nordl.dev';
  const to = process.argv[3] || iso(Date.now());
  const from = process.argv[2] || iso(Date.now() - 14 * DAY);
  if (!valid(from) || !valid(to) || from > to) throw Error('Invalid range');
  let failed = 0;
  for (const [a, b] of chunks(from, to)) {
    const series = {};
    for (const id of Object.keys(EIA_SERIES)) series[id] = await fetchSeries(id, a, b, key);
    const r = await fetch(`${api}/import/eia`, {method: 'POST', headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
      body: JSON.stringify({from: a, to: b, series})});
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(`Worker HTTP ${r.status}: ${out.error || ''}`);
    for (const x of out.results || []) {
      const d = x.results?.[0] || {};
      console.log(`${a}..${b} ${d.series || x.source} ${x.status} written=${x.written ?? 0}${d.error ? ' ' + d.error : ''}`);
      if (x.status !== 'success') failed++;
    }
  }
  if (failed) { console.error(`${failed} series failed`); process.exit(1); }
}

if (/eia_push\.mjs$/.test(process.argv[1] || '')) await main();
