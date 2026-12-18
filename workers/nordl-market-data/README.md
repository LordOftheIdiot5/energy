# Nordl Market Data Worker

This file tracks the deployed `nordl-market-data` Cloudflare Worker.

## SSB fuel observations

Version 3.0.0 adds Statistics Norway table 09654 as a provider:
- `SSB-FUEL-PETROL95`: unleaded 95 petrol, NOK/litre, monthly.
- `SSB-FUEL-DIESEL`: dutiable diesel, NOK/litre, monthly.

The series are official national average retail observations, not station-level live quotes. Source: [SSB table 09654](https://www.ssb.no/en/statbank/table/09654), CC BY 4.0. The Worker stores only the selected 13-month window and retains the existing D1 source-permission gate. Publication remains subject to `market_sources` flags and the Energy read-token series allowlist.

The independent station-level feeds are intentionally not enabled here: the Drivstoffpriser public export was observed with an August 2026 export timestamp, while DrivstoffAppen states that reuse requires written consent.
