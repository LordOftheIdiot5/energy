# Norwegian fuel cost evidence

Reviewed 2026-12-18. Keep benchmark, cost scenario and retail nowcast distinct.

- Competition Authority 2026: https://konkurransetilsynet.no/prismonsteret-pa-drivstoff-gir-hoyere-marginer/ — gross margin deducts Platts reference and statutory taxes; includes discounts, distribution, biofuel costs and profit. EIA is not Platts; Nordl residual is a proxy, not measured gross margin.
- Industry association 2026-09-17: https://www.drivkraftnorge.no/nyheter/2026/drivkraft-norge-prisvariasjoner-er-et-tegn-pa-god-konkurranse/ — approximate shares 40–45% taxes, 40–45% purchase cost, 10–20% combined costs and margin. Not a verified operating-cost split.
- https://www.drivkraftnorge.no/Tall-og-fakta/dette-bestemmer-drivstoffprisen/ — cost categories include shipping, road transport, terminals, station maintenance, administration and marketing.

Do not publish default profit-free operating costs without evidence. Explicit user assumptions only. Show VAT-inclusive benchmark gap separately from pre-VAT residual (observed / 1.25 minus benchmark / 1.25). Do not infer net profit from either.

## Initial retrospective calibration
Existing D1 data, Jan–Oct 2026, four initial training months, six held-out months per fuel. Same-week benchmark, no future month in training; not a real-time forecast. MAE NOK/l: diesel uncalibrated 4.78437, expanding median 0.60137, rolling median 0.72779, persistence 2.245; petrol 4.85553, 1.06487, 1.11401, 1.58167 respectively. Small sample, historical release vintages not reconstructed. No production change.
