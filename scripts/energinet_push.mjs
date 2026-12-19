// CE18: fetch Energinet day-ahead prices (CC BY 4.0) and push them to the Market Data Worker (/import/energinet).
// Energinet answers HTTP 429 to Cloudflare's shared egress, so the Worker cannot fetch it itself; GitHub can.
// The Worker computes the daily means; this script only fetches the raw hourly / 15-minute records.
// CE19: it also sends the settled hourly wind and solar production (ProductionConsumptionSettlement), once per area;
// the Worker weights the prices by it for the capture-price series. Settlement runs about 10 days behind, so the
// default window is 21 days.
// Usage: node scripts/energinet_push.mjs [from YYYY-MM-DD] [to YYYY-MM-DD]   (default: the last 21 days)
// Env: EIA_INGEST_TOKEN (the shared push token); MARKET_API (default https://market-api.nordl.dev).
import {ENERGINET_SERIES, ENERGINET_SWITCH, ENERGINET_CAPTURE_SERIES, ENERGINET_GENERATION_DATASET, ENERGINET_GENERATION_COLUMNS}
  from '../workers/nordl-market-data/worker.js';
import {chunks} from './eia_push.mjs';

const DAY = 86400000;
const iso = d => new Date(d).toISOString().slice(0, 10);
const shift = (d, n) => iso(Date.parse(d) + n * DAY);
const valid = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && iso(Date.parse(s)) === s;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// The same windows the Worker's adapter would request (one extra day each side; it trims to [from, to]).
export function requests(from, to, generation = false) {
  const out = [];
  if (generation) out.push([ENERGINET_GENERATION_DATASET, ENERGINET_GENERATION_COLUMNS, shift(from, -1), shift(to, 2)]);
  if (from < ENERGINET_SWITCH) out.push(['Elspotprices', 'HourUTC,HourDK,PriceArea,SpotPriceEUR', shift(from, -1), shift(to < ENERGINET_SWITCH ? to : '2025-09-30', 2)]);
  if (to >= ENERGINET_SWITCH) out.push(['DayAheadPrices', 'TimeUTC,TimeDK,PriceArea,DayAheadPriceEUR', shift(from > ENERGINET_SWITCH ? from : ENERGINET_SWITCH, -1), shift(to, 2)]);
  return out;
}

export async function fetchDataset(area, [dataset, columns, start, end], fetcher = fetch, wait = sleep) {
  const url = `https://api.energidataservice.dk/dataset/${dataset}?start=${start}&end=${end}` +
    `&filter=${encodeURIComponent(JSON.stringify({PriceArea: [area]}))}&columns=${columns}&limit=0`;
  for (let attempt = 1; ; attempt++) {
    const r = await fetcher(url, {headers: {Accept: 'application/json', 'User-Agent': 'Nordl-Market-Data/3.1 (+https://market-api.nordl.dev)'}});
    if (r.ok) {
      const body = await r.json();
      if (!Array.isArray(body.records)) throw Error(`Energinet ${dataset} ${area}: invalid response`);
      return {records: body.records};
    }
    if (attempt >= 4 || ![429, 500, 502, 503, 504].includes(r.status)) throw Error(`Energinet ${dataset} ${area}: HTTP ${r.status}`);
    await wait(attempt * 60000);
  }
}

async function main() {
  const token = process.env.EIA_INGEST_TOKEN;
  if (!token) throw Error('EIA_INGEST_TOKEN is required');
  const api = process.env.MARKET_API || 'https://market-api.nordl.dev';
  const to = process.argv[3] || iso(Date.now());
  const from = process.argv[2] || iso(Date.now() - 21 * DAY);
  if (!valid(from) || !valid(to) || from > to) throw Error('Invalid range');
  let failed = 0;
  for (const [a, b] of chunks(from, to)) {
    // One area per post (its price series carries the datasets, the capture series share them) keeps a year of
    // 15-minute prices plus hourly production under the Worker's 12 MB limit.
    for (const [id, area] of Object.entries(ENERGINET_SERIES)) {
      const data = {};
      for (const req of requests(a, b, true)) { data[req[0]] = await fetchDataset(area, req); await sleep(3000); }
      const series = {[id]: data};
      for (const [cid, [carea]] of Object.entries(ENERGINET_CAPTURE_SERIES)) if (carea === area) series[cid] = {};
      const r = await fetch(`${api}/import/energinet`, {method: 'POST', headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
        body: JSON.stringify({from: a, to: b, series})});
      const out = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(`Worker HTTP ${r.status}: ${out.error || ''}`);
      for (const x of out.results || []) {
        const d = x.results?.[0] || {};
        console.log(`${a}..${b} ${d.series || id} ${x.status} written=${x.written ?? 0}${d.error ? ' ' + d.error : ''}`);
        if (x.status !== 'success') failed++;
      }
    }
  }
  if (failed) { console.error(`${failed} series failed`); process.exit(1); }
}

if (/energinet_push\.mjs$/.test(process.argv[1] || '')) await main();
