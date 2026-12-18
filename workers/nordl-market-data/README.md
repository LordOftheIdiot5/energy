# Nordl Market Data Worker

This file tracks the deployed `nordl-market-data` Cloudflare Worker.

## SSB fuel observations

Version 3.0.0 adds Statistics Norway table 09654 as a provider:
- `SSB-FUEL-PETROL95`: unleaded 95 petrol, NOK/litre, monthly.
- `SSB-FUEL-DIESEL`: dutiable diesel, NOK/litre, monthly.

The series are official national average retail observations, not station-level live quotes. Source: [SSB table 09654](https://www.ssb.no/en/statbank/table/09654), CC BY 4.0. The Worker stores only the selected 13-month window and retains the existing D1 source-permission gate. Publication remains subject to `market_sources` flags and the Energy read-token series allowlist.

The independent station-level feeds are intentionally not enabled here: the Drivstoffpriser public export was observed with an August 2026 export timestamp, while DrivstoffAppen states that reuse requires written consent.

## Norwegian community station prices

Version 3.1.0 adds an optional adapter for the public Drivstoffpriser export:
- Station directory from `stations.json`.
- User-reported petrol 95, petrol 98 and diesel prices from `prices.json`.
- Source database licence: ODbL 1.0. Any redistributed or adapted database must retain attribution and comply with the ODbL share-alike requirements.
- Each price retains its station ID, fuel type, report timestamp, report count and source snapshot hash.
- API rows are explicitly labelled `community_reported`; they are not represented as official station quotes or a live station feed.
- Only price reports no older than 48 hours enter the current-price table. Older reports are counted as stale and are never displayed as current prices.
- Station metadata may be refreshed independently of price observations.
- The worker never replaces a newer price with an older report and never deletes the last good price on source failure.
- Public endpoints: `/api/v1/fuel/stations` and `/api/v1/fuel/prices`, protected by the existing Energy read token and gated by the source permission flags.
- Existing twice-daily Worker triggers are reused; no new schedule or paid service is added.

The export currently has a fresh station-directory export but its latest observed price reports are months old. The adapter will therefore refresh the station directory and report `stations_only_no_fresh_prices` until genuinely fresh user reports arrive. Export timestamps are not treated as price timestamps.

Apply `register-drivstoffpriser.sql` after reviewing the migration. It registers the source under ODbL 1.0 and creates isolated station and price tables. Do not deploy this Worker version before the D1 migration has succeeded.
