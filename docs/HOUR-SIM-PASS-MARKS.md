# Hour simulation: test days and pass marks, written down before the test

Written 23 December 2026, before the engine existed and before any result was seen. `docs/HOUR-SIM-TEST.md` holds the results.

## Which days
- **Test days:** the 15th to the 21st of every month, December 2025 to December 2026: 13 weeks, 91 days, all seasons,
  every weekday equally often. Times are UTC.
- **Working days:** every other day from 1 December 2025. Rules and settings may be chosen on these only.
- A test day may use what was known before it began (earlier days, also earlier test days), always by the same fixed recipe.
  Nothing is adjusted after looking at test days. If a fault in the code is found after the test has run, the fix and both
  results are reported.

## What the engine is told, and what it must work out
It answers "what if", so it is told the conditions of the day: use, wind, sun and nuclear output per area, border limits, and
prices in the countries around. It must work out: hydro and heat-plant output, flows between areas, and price.
The two baselines are not told those conditions. That helps the engine, and the report must say so.

## Baselines
"Same hour yesterday" and "same hour last week". The better of the two, per area or border, is the one to beat.

## Pass marks
Error = average size of the miss over all test hours (mean absolute error).

| Output | Passes for one area or border when all are true |
|---|---|
| Price | error at most 80% of the better baseline; error at most 15% of the area's average price; the change test below |
| Production (hydro; heat plants), areas where it averages 200 MW or more | error at most 80% of the better baseline; error at most 10% of average output |
| Power balance (made minus used), per area | error at most 80% of the better baseline; error at most 10% of average use |
| Flow, per border | error at most 80% of the better baseline; error at most 15% of the largest flow (95th percentile); right direction in 90% of hours when the real flow is above a tenth of that |

- **Change test (price):** a what-if is about change, not level. Real change from the same hour yesterday set against the
  engine's change: the fitted slope must be between 0.7 and 1.3 and the correlation at least 0.7.
- **Every season:** no season may be worse than the better baseline.
- **Sure enough:** resampling whole days, the 95% range of "error divided by baseline error" must stay below 1.
- **An output is good enough to show in general** when at least 10 of the 12 areas, or 80% of the borders, pass. Otherwise it
  may be shown only for the areas or borders that passed, or not at all.
- **Price has a stricter rule**, agreed with the owner: if it does not pass in general, no price effect is shown.
- Borders inside Norway and from Norway to Sweden and Finland have measured hourly flows only from 6 December 2026. They are
  tested on 15 to 21 December 2026 alone, and a pass there covers winter only.

## Change made before the test was run (23 December 2026)
- The use and production of the latest days are not settled yet: the source runs about two weeks behind. The week of 15 to 21
  December 2026 therefore cannot be tested. That leaves 12 weeks, 84 days, from December 2025 to November 2026.
- With that week goes the only week with measured flows on the borders inside Norway. Those borders cannot be tested now.
  Two borders can be worked out from the measured balance of the Swedish areas and the other measured flows (NO1-SE3 and
  NO4-SE1). They are tested as "calculated", with the same marks.
- NO1-SE3 is not tested after all: worked out from the balance it was 904 MW away from ENTSO-E's measured flow over 48 hours.
  NO4-SE1 was 73 MW away and stays, as "calculated".
- **Settings, frozen on the working days** (`RULES` in `world-map-hours.js`): four weeks of learning, water level from the last
  three days, 70% of the published border limits in the shared grid, a border full at a 15 euro price difference.
- **What is judged is the change form:** the real hour yesterday plus the change the engine works out from yesterday to today.
  A what-if is a change too, and on the working days this form did better for flows, a little better for production and equally
  well for price. Both are reported.
- On the working days no output passed in general. The test is run once, as it stands.
