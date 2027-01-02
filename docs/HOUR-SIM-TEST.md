# Hour simulation of the Nordic power system: does it match real days?

Tested 23 December 2026. Pass marks and test days were written down first: `HOUR-SIM-PASS-MARKS.md`.

## The answer
**Not well enough to show what a new site does to prices, flows or power plants.**

| Output | Areas or borders that passed | May it be shown? |
|---|---|---|
| Price | 3 of 12 (NO2, DK1, DK2) | **No.** NO1 did not pass, and a general pass needed 10 |
| Flows between areas | 0 of 21 tested | **No** |
| Which plants run more (hydro, heat plants) | 0 of 13 | **No** |
| Power balance per area (made minus used) | 6 of 12 (NO1, SE3, SE4, FI, DK1, DK2) | Only in those six, with the usual miss beside it. We advise against it for now, see below |
| The site's own hour-by-hour use or output | not a forecast: the visitor's own number | **Yes**, as "your number" |
| Real use, production and price of a past day | measured | **Yes**, as "measured", if the source terms allow it |

The engine does know something: over the 12 areas its price miss is on average 25% smaller than the better baseline's. But a
100 MW site is a small push. In NO1 the engine misses the price by 16 euro and the balance by 118 MW in an average hour, and the
effect of the site is far smaller than the first and smaller than the second. We cannot show that such a small effect is right.

## The question
"If I add a 100 MW data centre (or wind farm, solar park, battery) in NO1, what changes hour by hour: balance, flows, which plants
run, and price?"

## How the engine works (`world-map-hours.js`)
1. Each of the 12 price areas is one point. Use, wind, sun and nuclear output are given.
2. Hydro and heat plants run more when the price is higher. How much is read from the four weeks before the day.
3. Water has a price: the level at which an area's hydro ran as it did in the last three days.
4. Power goes from cheap to dear until prices meet, the border is full, or the area can send or take no more. The limits are the
   real ones for that hour. Countries around trade at their own real price.
5. The price is the one that makes supply, use and exchange add up in every area.
6. In the shared grid, power takes every way at once. The flow on a border is worked out from what each area sends, with shares
   read from measured hours.

For water there are two answers: `use` (reservoirs give what the price asks for) and `keep` (each area ends the day with as much
water as without the site). The truth lies between them.

One what-if for one day took under 0.2 seconds on this PC, so it can run in a browser.

## Hourly history: what the repo held, what was missing
| What | In the repo | Added for this test |
|---|---|---|
| Price | NO2, SE4, DK1 and DK2 from 17 November 2026; the other areas only today and tomorrow | eSett, all 12 areas, a year |
| Use | Day-ahead forecasts from 16 November 2026, not measured use | eSett |
| Production by type | Denmark (Energinet) December 2024 to 2025 and from October 2026; Finland from November 2026 | eSett; Energinet for Denmark |
| Flows | NO1-SE3, NO4-SE1 and NO2-DK1 from 16 November 2026 (ENTSO-E); snapshots of all borders from 6 December 2026 in git history | Statnett history |
| Limits | None | JAO, hour by hour |
| Reservoirs | Norway, latest week | Weekly history from NVE is fetched, but the engine does not use it |
| Private R2 archive | The energy one described in `deploy/cloudflare-history` is not set up; it holds no hourly power data | |

**Still missing:** measured hourly flows inside Norway and from Norway to Sweden and Finland. ENTSO-E Transparency has them. That
needs the token kept as a GitHub secret, so it must run as a workflow.

## Sources and terms
| Source | Used for | Terms |
|---|---|---|
| eSett Open Data | use, production, price (imbalance price less its published difference from spot; matched a second source to 0.1 euro in the 12 hours checked) | open API without a key; **terms say no, see below** |
| Energinet, Energi Data Service | Danish production by type | CC BY 4.0 |
| JAO Nordic publication tool | limits per border and per area | open API; **showing the data to others needs JAO's written permission, see below** |
| Statnett driftsdata | measured flows | open data service without a key; **no licence or terms found** |
| Energy-Charts | prices in Germany, the Netherlands, Poland, Lithuania, Estonia | public API; some prices are marked for private and internal use |
| Elexon; ECB | British price; pound-euro rate | public APIs, attribution |

No source data is committed: only the scripts and the test results.

### What the three sources say (read 23 December 2026)
- **eSett**: the open data site's "Legal Notice" leads to eSett's [terms and conditions](https://www.esett.com/terms-conditions/), last
  updated 17 April 2026. Without written consent they forbid commercial use, collecting content by automated means, and copying, passing
  on or storing it. They say separate terms may apply to a single service. We found none for the open data API; its own description names no licence.
- **JAO**: [general terms](https://www.jao.eu/terms-conditions). They allow research and a user's own internal use, with JAO named as the
  source. Showing or passing on the data, or anything made from it, needs JAO's written permission, also when it is free. Bots and scraping
  are forbidden. JAO asks people who want other use to write to it. We found no separate terms for the Nordic publication tool.
- **Statnett**: no licence or terms of use on the [data page](https://www.statnett.no/en/for-stakeholders-in-the-power-industry/data-from-the-power-system/)
  or its Norwegian version, and none found by search. The page says numbers can be delayed, estimated and left uncorrected. No text allows
  reuse and none forbids it.

What this means: the test itself is research. Publishing hours from eSett or JAO, or running the download on a schedule, goes against what they
have written, and naming the source does not change that. Ask eSett and JAO first, or use other sources. ENTSO-E Transparency has use,
production, prices and flows for the same areas; its terms must be read before that switch.

## The test
- **84 days**: the 15th to the 21st of each month, December 2025 to November 2026. The engine's settings, and the grid shares, came only
  from the other days. The test days were run once with the frozen engine (commit `015e69d6`). Afterwards only the hiding of failed
  outputs was added, and a re-run gave the same summary.
- **Form tested:** the real hour yesterday plus the change the engine works out. The engine's own level gave the same verdicts for
  the outputs as a whole. Both are in `hour-sim-test-results.json` ("step" and "level").
- **The engine has a head start.** It is told the day's real use, wind, sun, nuclear output, limits and prices abroad. The baselines
  are not. Passing is therefore less than it looks, and failing says more.
- **A fairer check for price**, not a pass mark: yesterday's price plus a fixed part of the change in the German price. This one-line
  rule beats the engine in all five Norwegian areas and equals it in DK1. The engine is better in Sweden, Finland and DK2.

Miss = average size of the error over all test hours. "Size" is the average price or output, average use (balance), or the 95th percentile flow.

### Price, euro per MWh
| Area | Same hour yesterday | Same hour last week | German-price rule | Engine | Engine / better baseline (95% range) | Miss as share of size | Result |
|---|---|---|---|---|---|---|---|
| NO1 | 17.0 | 28.2 | 12.9 | 16.2 | 0.95 (0.80 to 1.13) | 14% | no: not 20% better than the baseline, change test, worse than the baseline in a season, could be chance |
| NO2 | 17.3 | 30.5 | 11.5 | 12.0 | 0.69 (0.60 to 0.79) | 10% | **pass** |
| NO3 | 20.1 | 27.9 | 18.5 | 22.6 | 1.12 (0.95 to 1.31) | 26% | no: not 20% better than the baseline, miss too large, change test, worse than the baseline in a season, could be chance |
| NO4 | 19.0 | 26.1 | 18.6 | 23.4 | 1.23 (0.99 to 1.55) | 71% | no: not 20% better than the baseline, miss too large, change test, worse than the baseline in a season, could be chance |
| NO5 | 13.1 | 25.9 | 11.2 | 14.7 | 1.11 (0.95 to 1.29) | 13% | no: not 20% better than the baseline, change test, worse than the baseline in a season, could be chance |
| SE1 | 26.2 | 34.1 | 25.1 | 18.8 | 0.72 (0.61 to 0.86) | 46% | no: miss too large |
| SE2 | 26.8 | 35.5 | 25.8 | 20.5 | 0.76 (0.65 to 0.94) | 48% | no: miss too large, worse than the baseline in a season |
| SE3 | 32.9 | 39.2 | 27.2 | 21.4 | 0.65 (0.54 to 0.75) | 27% | no: miss too large, change test |
| SE4 | 37.9 | 51.1 | 28.9 | 18.7 | 0.49 (0.42 to 0.56) | 18% | no: miss too large |
| FI | 32.3 | 41.9 | 31.4 | 23.1 | 0.71 (0.57 to 0.90) | 44% | no: miss too large, change test, worse than the baseline in a season |
| DK1 | 30.1 | 46.7 | 8.5 | 8.6 | 0.28 (0.25 to 0.33) | 7% | **pass** |
| DK2 | 32.3 | 49.3 | 12.1 | 10.2 | 0.32 (0.26 to 0.39) | 8% | **pass** |

### Production, MW
Areas where it averages 200 MW or more.

| Area | Same hour yesterday | Same hour last week | Engine | Engine / better baseline (95% range) | Miss as share of size | Result |
|---|---|---|---|---|---|---|
| NO1 hydro | 134 | 236 | 118 | 0.88 (0.82 to 0.96) | 7% | no: not 20% better than the baseline |
| NO2 hydro | 1,043 | 1,455 | 727 | 0.70 (0.64 to 0.77) | 14% | no: miss too large |
| NO3 hydro | 348 | 430 | 311 | 0.90 (0.80 to 0.99) | 16% | no: not 20% better than the baseline, miss too large, worse than the baseline in a season |
| NO4 hydro | 476 | 616 | 372 | 0.78 (0.74 to 0.84) | 14% | no: miss too large |
| NO5 hydro | 562 | 779 | 441 | 0.79 (0.72 to 0.86) | 13% | no: miss too large |
| SE1 hydro | 821 | 864 | 510 | 0.62 (0.57 to 0.67) | 23% | no: miss too large |
| SE2 hydro | 1,039 | 1,076 | 645 | 0.62 (0.56 to 0.69) | 16% | no: miss too large |
| SE3 hydro | 148 | 199 | 119 | 0.80 (0.71 to 0.91) | 10% | no: not 20% better than the baseline, miss too large |
| SE3 heat plants | 63 | 99 | 52 | 0.81 (0.74 to 0.92) | 10% | no: not 20% better than the baseline |
| FI hydro | 214 | 279 | 168 | 0.79 (0.72 to 0.87) | 11% | no: miss too large |
| FI heat plants | 150 | 224 | 116 | 0.77 (0.70 to 0.87) | 11% | no: miss too large, worse than the baseline in a season |
| DK1 heat plants | 130 | 195 | 93 | 0.71 (0.66 to 0.77) | 14% | no: miss too large |
| DK2 heat plants | 98 | 158 | 87 | 0.88 (0.84 to 0.93) | 16% | no: not 20% better than the baseline, miss too large |

### Power balance, MW
| Area | Same hour yesterday | Same hour last week | Engine | Engine / better baseline (95% range) | Miss as share of size | Result |
|---|---|---|---|---|---|---|
| NO1 | 250 | 397 | 118 | 0.47 (0.41 to 0.55) | 3% | **pass** |
| NO2 | 964 | 1,381 | 727 | 0.75 (0.69 to 0.83) | 17% | no: miss too large |
| NO3 | 381 | 506 | 311 | 0.82 (0.70 to 0.97) | 10% | no: not 20% better than the baseline, worse than the baseline in a season |
| NO4 | 388 | 513 | 373 | 0.96 (0.90 to 1.05) | 17% | no: not 20% better than the baseline, miss too large, worse than the baseline in a season, could be chance |
| NO5 | 548 | 775 | 441 | 0.81 (0.74 to 0.88) | 23% | no: not 20% better than the baseline, miss too large |
| SE1 | 693 | 699 | 510 | 0.74 (0.67 to 0.82) | 45% | no: miss too large |
| SE2 | 919 | 1,055 | 649 | 0.71 (0.60 to 0.83) | 41% | no: miss too large |
| SE3 | 829 | 1,014 | 146 | 0.18 (0.15 to 0.20) | 2% | **pass** |
| SE4 | 408 | 516 | 67 | 0.16 (0.13 to 0.20) | 3% | **pass** |
| FI | 1,136 | 1,171 | 231 | 0.20 (0.18 to 0.24) | 2% | **pass** |
| DK1 | 1,109 | 1,239 | 93 | 0.08 (0.07 to 0.10) | 3% | **pass** |
| DK2 | 349 | 435 | 87 | 0.25 (0.20 to 0.29) | 5% | **pass** |

Why we advise against showing it even where it passed: most of a balance is use, wind and nuclear output, which the engine was told.
In the six areas that passed, little is left to work out. What a site changes is exactly the part left over, and that part (the
plants) did not pass.

### Flows, MW
| Border | Same hour yesterday | Same hour last week | Engine | Engine / better baseline (95% range) | Miss as share of size | Result |
|---|---|---|---|---|---|---|
| NO4-SE1 | 209 | 290 | 188 | 0.90 (0.82 to 0.97) | 29% | no: not 20% better than the baseline, miss too large, direction |
| SE1-SE2 | 722 | 768 | 613 | 0.85 (0.76 to 0.94) | 26% | no: not 20% better than the baseline, miss too large |
| SE2-SE3 | 770 | 980 | 746 | 0.97 (0.82 to 1.11) | 10% | no: not 20% better than the baseline, worse than the baseline in a season, could be chance |
| SE3-SE4 | 576 | 758 | 562 | 0.98 (0.88 to 1.08) | 12% | no: not 20% better than the baseline, worse than the baseline in a season, could be chance |
| SE1-FI | 847 | 846 | 653 | 0.77 (0.66 to 0.93) | 34% | no: miss too large, direction, worse than the baseline in a season |
| SE3-FI | 500 | 632 | 510 | 1.02 (0.87 to 1.18) | 42% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season, could be chance |
| NO2-DK1 | 616 | 851 | 487 | 0.79 (0.73 to 0.87) | 29% | no: miss too large, direction |
| SE3-DK1 | 350 | 385 | 368 | 1.05 (0.98 to 1.14) | 50% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season, could be chance |
| SE4-DK2 | 298 | 395 | 296 | 0.99 (0.91 to 1.10) | 23% | no: not 20% better than the baseline, miss too large, worse than the baseline in a season, could be chance |
| DK1-DK2 | 281 | 339 | 243 | 0.86 (0.82 to 0.91) | 44% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season |
| NO2-DE | 589 | 733 | 520 | 0.88 (0.81 to 1.00) | 36% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season |
| NO2-NL | 178 | 227 | 301 | 1.69 (1.40 to 2.08) | 47% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season, could be chance |
| NO2-GB | 515 | 746 | 582 | 1.13 (0.95 to 1.35) | 40% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season, could be chance |
| DK1-DE | 1,192 | 1,378 | 1,034 | 0.87 (0.80 to 0.95) | 36% | no: not 20% better than the baseline, miss too large, direction |
| DK1-NL | 429 | 531 | 396 | 0.92 (0.85 to 1.02) | 57% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season, could be chance |
| DK1-GB | 708 | 926 | 752 | 1.06 (0.92 to 1.23) | 52% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season, could be chance |
| DK2-DE | 359 | 441 | 319 | 0.89 (0.80 to 1.00) | 35% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season |
| SE4-DE | 95 | 150 | 268 | 2.82 (2.39 to 3.55) | 62% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season, could be chance |
| SE4-PL | 149 | 201 | 235 | 1.58 (1.39 to 1.80) | 38% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season, could be chance |
| SE4-LT | 372 | 428 | 488 | 1.31 (1.19 to 1.45) | 66% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season, could be chance |
| FI-EE | 205 | 243 | 582 | 2.83 (2.43 to 3.30) | 56% | no: not 20% better than the baseline, miss too large, direction, worse than the baseline in a season, could be chance |

NO4-SE1 is calculated from Swedish balances, not measured. Not tested: the ten other borders inside Norway and from Norway to
Sweden and Finland, because no measured hours exist for the test days.

## What went wrong, as far as we can see
**One clear cause: the grid part.** After the test, `scripts/hour_sim_cause.cjs` gave the engine the truth about one part at a time, on 58
working days (not the test days):

| Average miss | Engine | Told each day's true water and heat level | Told what every plant really made |
|---|---|---|---|
| Flows, 21 borders | 499 MW | 489 MW | **470 MW** |
| Price, 12 areas | 17.5 euro | 15.9 euro | not a fair test: nothing is left to answer to price |
| Hydro, 10 areas | 327 MW | 268 MW | given |

With every area's surplus right, the flows are still almost as wrong. So the fault lies in how the engine sends power between areas: one limit
per border, always from cheap to dear. The real market works with limits on many lines at once. It also shows in prices: NO1 and NO2 are more
than 5 euro apart in 46% of the real hours, but in 73% of the engine's; NO1 and NO5 in 42% against 80%. A wrong water level is a second,
smaller cause.

A repair would mean using the full flow-based limits. JAO publishes them, and its terms above apply. No repair has been started.

Other things we saw:
- **Small price differences decide large flows.** Even with the real prices put in, the engine's rule for a sea cable misses the real flow by
  hundreds of MW. Likely reasons: ramping, outages and trade after the day-ahead market.
- **Northern and western Norway** (NO3, NO4, NO5) are probably held back by limits inside the grid that one number per border does not catch.
- **The value of water** probably moves with weather forecasts and snow, which the engine does not see.

## Limits of this test
- One year, 12 weeks. Days within a week are alike, so the ranges are somewhat too narrow.
- It tests real days, not real 100 MW sites. No such experiment exists.
- The latest production figures can still be corrected by the sources.

## What would help next
1. Collect ENTSO-E flows for the borders inside Norway, so they can be tested.
2. Use the full flow-based grid limits JAO publishes instead of one limit per border.
3. Give water its value from reservoirs, snow and inflow.

A new version needs new test days. These 84 have now been seen.

## For the map: the function to call
`NordlHours.whatIf(data, at, sites, { water })`
- `data`: file from `scripts/nordic_hours.py`; at least 28 days before the day wanted. `at`: hour number in the file where the day starts.
- `sites`: `[{ area: 'NO1', type: 'use' | 'steady' | 'wind' | 'solar' | 'battery', mw, load, hours }]`
- Returns `real` (measured), `change[area].added` (the visitor's own number), `change[area].balance` with `miss` in the six areas
  that passed, and `notes`. Price, flows and plants are left out because they failed. `research: true` returns them for testing only.

## Run it again
```
python scripts/nordic_hours_fetch.py --cache <folder outside the repo>
python scripts/nordic_hours.py --cache <folder> --out <folder>/full.json
node scripts/hour_sim_test.cjs <folder>/full.json --days test
node tests/test_world_hours.cjs
python tests/test_nordic_hours.py
```
The download takes about 25 minutes at a polite pace.
