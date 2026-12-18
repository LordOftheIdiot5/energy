# CE01–CE12 Industrial economics dashboard: audit and implementation matrix

**Status:** audit only, no code change. Audited 19 Dec 2026 against:

- energy `main` a78a75ea;
- open PR #185 (F05);
- live D1 `nordl-market-data`;
- nordl-platform `COVERAGE-REGISTER.json`;
- Stockwatch `data/company-directory-v1.json`;
- Nordl One `apps/nordl-one`.

**Goal:** the default company-economics page fills itself automatically. The physical-margin calculator moves to a secondary *Advanced Scenario Analysis* panel, pre-filled with the latest permitted inputs.

**Rule for every step:** reuse what runs today, and add no paid service and no new provider without approval. Each step below is its own PR, and merging or deploying it needs the owner's OK.

## 1. What already exists (reuse, do not rebuild)

| Piece | Where | State | Reuse as |
|---|---|---|---|
| Physical-margin calculator, 6 models (refining 3:2:1, upstream, aluminium, clean spark, fertiliser, custom) | `company-economics.js`; reads `data/economic-reference-v1.json` | Live. Only refining and upstream have inputs. The company→model map is hardcoded (`COMPANY_MODEL`). | CE08 Advanced Scenario Analysis. Its formulas move into the shared engine (CE02). |
| Economic reference export (Brent, WTI, Henry Hub, gasoline, heating oil, EUR/USD since 2017) | `scripts/economic_reference.py` via `nordl_market_export.py`, called from `fetch.py` | Live, daily | Benchmark source for CE04 and CE02 |
| Market Data Engine D1 `market_observations` | Worker `nordl-market-data`, `/api/v1/history`, `/api/v1/batch/latest` | Live: OIL-BRENT, OIL-WTI, GAS-HENRY-HUB, FUEL-GASOLINE, FUEL-HEATING-OIL (EIA, 2017-01 → 2026-12-15); about 50 FX pairs (ECB, Norges Bank); SSB pump averages | Daily benchmarks |
| Market Data Engine D1 `statistical_observations` | `/api/v1/statistical/{catalogue,latest,history,batch/latest,coverage,freshness}` | **Live and published, but admin-token only.** Datasets below. | Monthly, annual and semi-annual benchmarks: the key unlock for CE11 |
| — World Bank Pink Sheet monthly `WB-MONTHLY` | 87 series, CC BY 4.0, each cleared in `commodity_series_permissions` | 63,435 observations, 1960-01 → 2026-11 | Aluminium, copper, nickel, zinc, lead, tin, gold, silver, platinum, iron ore, coal (Australian, South African), natural gas Europe/US/Japan LNG, urea, DAP, TSP, potassium chloride, phosphate rock, crude averages |
| — Eurostat `nrg_pc_202..205` | Household and **industrial** gas and electricity prices by country, with and without taxes | 2025-S1 → 2026-S1 | Industrial power and gas cost inputs (aluminium, steel, fertiliser, data centres) |
| — Eurostat `nrg_cb_oilm/gasm/pem`, `nrg_ind_ren` | Monthly oil, gas and electricity supply; renewables share | 2026-08 → 2026-11 | Industry monitor context |
| — USGS MCS 2026, EIA uranium | Annual production, reserves, prices | 2021 → 2025 | Mining context; annual fallback prices |
| International fuel (F04/F05) | `intl_fuel_*`, PR #185 `/api/v1/fuel/international/*` | Live data, PR open | Diesel and jet-proxy cost context; pattern for the read API and site export |
| Day-ahead power prices | Energy collectors: NO1–NO5 (hvakosterstrommen), SE1–SE4, Energy-Charts CC BY zones, SE3 EDS | Live on the Energy site (`energy.json`) | Power generation and renewables capture prices, power-intensive input costs |
| Gas storage, Sodir production, SSB energy tables, Fingrid/Energinet/Statnett | Energy collectors | Live. Sodir and EDS public display = **unknown** in the register. | Industry monitor; Sodir production for upstream needs a rights check |
| Carbon (EEX auction tables), TTF daily (EEX), BDRY/KRBN ETFs | D1 tables `carbon_*`, `GAS-TTF-*`, `ETF-*` | Registered, **0 rows; under rights review** | CE11: stays blocked until reviewed |
| Company directory | Stockwatch `data/company-directory-v1.json` (555 companies, stable `id`, coarse `sector`), `onboarding-registry.json` | Live, with automatic onboarding | CE09 identity. All 10 example companies are present (see §4). |
| Company operating metrics, driver profiles, SEC companyfacts | Stockwatch `company-operating-metrics.json` (2 companies), `company-driver-profiles-v1.json` (4), `data/sec-companyfacts` | Partial | CE05 disclosures (sparse: Nordic segment data is a gap) |
| Nordl One | nordl-platform `apps/nordl-one/public` (`energy.mjs`, `equity.mjs`, `markets.mjs`, the V0.2 adapter view contract) | Preview | CE10 widgets bind through its adapter contract |
| Approval, audit, scheduling | WORK-REGISTER, COVERAGE-REGISTER, nordl-scheduler | Live | Unchanged |

## 2. CE matrix

| CE | Exists | Missing | Required change (one PR each) | Depends on |
|---|---|---|---|---|
| **CE01 Data inventory** | Everything in §1 | One machine-readable inventory that joins benchmark → source → licence → coverage → consumers | `models/economics/benchmarks.json`: one row per benchmark (id, source series ids, licence, frequency, units, latest, consumers). Generated and checked by a test against `/api/v1/*/catalogue` and the coverage register. No new collector. | — |
| **CE02 Calculation engine** | Formulas inside `company-economics.js` | A pure, versioned engine shared by the browser, Worker and export; provenance envelope; frequency alignment; FX conversion | `economics-engine.mjs`, a pure ES module with no I/O. Input: series rows. Output: `{model_id, version, period, value, unit, inputs[{series_id, source, observed, unit, value}], assumptions[{id, value, label:'industry reference'\|'user'}], coverage, computed_at, freshness, limitations, kind:'observed'\|'estimated'\|'scenario'}`. Aligns to the coarsest input frequency, so it never interpolates silently. Uses only observations whose date ≤ the period end, so no look-ahead. Names results "contribution spread" or "benchmark margin", never profit or EBITDA. | CE01 |
| **CE03 Model registry** | 6 informal models | Versioned definitions; models that rights-cleared data now supports | `models/economics/models.json` (see §3), with each model's status: `ready`, `partial` (named missing inputs) or `blocked` | CE01, CE02 |
| **CE04 Dashboard** | One calculator panel | Automatic overview: benchmark strip (value, change, sparkline, date, freshness); industry monitor; company exposure monitor; change monitor | Redesign of the `#economics` section. Reads a precomputed `data/economics-v1.json` written by `fetch.py`, the same last-good pattern as `intl-fuel-v1.json`. | CE02, CE03, CE09 |
| **CE05 Company panels** | Company list (hardcoded) | Multi-segment panels with charts, sensitivity, sources, limitations and a Stockwatch link | Panel per company, built from CE09 mappings. Sensitivity is a deterministic ±10% move in each input. | CE09 |
| **CE06 History** | Daily EIA history in the reference file | Aggregation (daily → annual); date selection; comparisons | Engine computes per-period values from aligned inputs. Chart via `NordlCharts`. Observation date and publication or retrieval date are kept apart (`statistical_observations.retrieved_at`, `revision`). | CE02 |
| **CE07 Explanations** | — | Reproducible text | Rule templates, e.g. "Spread fell X% because input A rose Y% while product B rose Z%". Contribution ranking from the engine's input deltas. No AI. | CE02 |
| **CE08 Scenario workspace** | The existing calculator | Pre-fill, baseline vs scenario, break-even, reset | Move the calculator under *Advanced Scenario Analysis*. Default it to the latest engine inputs. Add break-even (solve one input for spread = 0) and a reset button. | CE02 |
| **CE09 Stockwatch link** | Directory IDs, onboarding | Industry and segment classification; company→model map | Stockwatch publishes `data/company-economic-segments-v1.json`, keyed by directory `id`: segments, model ids, weights only where disclosed (with source and date), else `unweighted`. Onboarding adds a row with an empty mapping, so new companies appear as "not yet mapped" with no code change. Energy reads that file; the hardcoded `COMPANY_MODEL` goes. | CE03 |
| **CE10 Nordl One widgets** | Nordl One V0.2 adapters | Economics widgets | `apps/nordl-one/public/economics.mjs` binds `/api/v1/economics/*` through the existing adapter view contract (dataset or entity id, known-at, unit, `observation\|scenario`). Existing dashboards and preferences untouched. | CE12 |
| **CE11 Missing benchmarks** | Most are in WB-MONTHLY or Eurostat (§1) | Daily TTF, EUA carbon, ammonia, alumina, steel (HRC), coking coal, jet fuel, bunker, freight | See §5. Build with WB monthly and Eurostat now. Daily TTF and EUA wait for the existing EEX reviews. | — |
| **CE12 Nexus-ready interfaces** | — | Stable read interfaces | Worker module `economics.mjs`, read token, GET only. Routes: `/api/v1/economics/{overview,company,industry,history,scenario,coverage,model_status}`, mapping 1:1 to `nordl.economics.*` for a later Nexus. Bounded queries plus Cache API (1 h). `scenario` returns the baseline inputs only; scenario maths runs client-side. **No MCP server is built or deployed.** | CE02, CE03 |

## 3. Model registry: what current rights-cleared data supports

| Model id | Industry | Inputs available now | Status | Missing / note |
|---|---|---|---|---|
| `refining.crack321.v1` | Refining | Brent, gasoline, heating oil (EIA daily) | **ready** | Yields, energy, freight excluded (stated) |
| `upstream.benchmark_revenue.v1` | Oil and gas | Brent daily; gas Europe, US, Japan LNG monthly (WB); USD/NOK | **ready** (benchmark index per boe) | Company volumes: Sodir rights unknown. Disclosures needed for weights. |
| `fertiliser.urea_gas.v1` | Fertiliser | Urea, DAP, potash (WB monthly), gas Europe (WB monthly), Eurostat industrial gas | **ready**, monthly | Ammonia price missing. Gas per tonne is an *industry reference* assumption. |
| `aluminium.smelter_power.v1` | Aluminium | Aluminium (WB monthly), Nordic day-ahead and Eurostat industrial power, EUR/USD | **partial** | Alumina and carbon missing, so this is a power-only contribution proxy. MWh/t is an *industry reference*. |
| `steel.input_cost.v1` | Steel | Iron ore, coal Australian (WB), Eurostat power and gas | **partial** (input-cost index only) | Steel price and coking coal missing, so no margin is shown |
| `mining.metal_basket.v1` | Mining | Copper, zinc, lead, nickel, gold, silver (WB), power | **ready** (revenue basket and power cost) | Basket weights from disclosures, else equal and labelled |
| `power.capture_price.v1` | Power and renewables | Nordic and CC BY zone day-ahead, gas Europe (WB) | **ready** (capture and baseload; uncorrected spark spread) | Clean spark spread **blocked** until EUA carbon is cleared |
| `datacentre.power_cost.v1` | Data centres | Day-ahead, Eurostat industrial power | **ready** | — |
| `chemicals.gas_feedstock.v1` | Chemicals | Gas Europe/US (WB), Eurostat gas | **partial** (input cost only) | Product prices missing |
| `shipping.*`, `airlines.*` | Shipping, airlines | — | **blocked** | Freight, bunker and jet fuel missing (§5) |
| `elec_infra.*`, `telecom_infra.*` | Infrastructure | Power prices only | **partial** (context only) | No margin model; exposure notes only |

Every result carries `kind`. Margins are never shown as profit, EBITDA or a forecast.

## 4. Example companies: Stockwatch IDs and first mapping

| Company | Stockwatch `id` (directory) | Directory sector | Proposed models |
|---|---|---|---|
| Equinor | `ref:XOSL:EQNR` | Energy producers | upstream, refining, power.capture_price (renewables) |
| Aker BP | `AKRBP.OL` | Energy producers | upstream |
| Vår Energi | `ref:XOSL:VAR` | Energy producers | upstream |
| Yara | `YAR.OL` | *Original ten* (too coarse) | fertiliser |
| Norsk Hydro | `NHY.OL` | — | aluminium, power.capture_price (hydro) |
| Boliden | `BOL.ST` | — | mining.metal_basket |
| SSAB | `registry:XSTO:BBG000BGD8Q1` | Materials | steel.input_cost |
| Elkem | `registry:XOSL:BBG00K64JXC4` | Materials | chemicals (silicones), power-intensive input cost |
| Fortum | `ref:XHEL:FORTUM` | Grid & energy | power.capture_price |
| Ørsted | `ORSTED.CO` | — | power.capture_price (offshore wind) |

The IDs use three different schemes (`ticker`, `ref:`, `registry:`), so CE09 must key on the directory `id` exactly as published and never re-derive it from a ticker. The directory sector is too coarse for economics, so CE09 adds the segment layer, not a second company list.

## 5. CE11: benchmarks still missing

| Benchmark | Current best available | Free candidate needing review | Action |
|---|---|---|---|
| TTF daily | WB "Natural gas, Europe" (monthly) | EEX gas (`GAS-TTF-NGP`, registered, 0 rows, under review) | Use monthly now; daily after the EEX decision |
| EUA carbon | — | EEX auction results (`carbon_*` tables exist, 0 rows) | Owner decision on the existing review; clean spark spread waits |
| Ammonia | Urea as proxy (labelled) | None free found | Keep labelled proxy |
| Alumina | — | USGS MCS annual unit values (already in D1) as annual fallback | Annual context only |
| Steel (HRC), coking coal | — | No free daily source known; USGS annual values | Input-cost index only |
| Jet fuel | — | EIA spot "U.S. Gulf Coast kerosene-type jet fuel" (public domain, **same EIA collector**) | Add one series to the existing EIA collector: no new provider |
| Bunker fuel, freight | — | BDRY ETF (registered, under review) is an ETF, not a freight index | Blocked; document |

## 6. Delivery order (each its own PR; merge and deploy on the owner's OK)

0. **energy#185 (F05)**: international fuel read API and #pump panel. This folds in as CE step 0, because it established the read-API and site-export pattern reused below.
1. **CE01–CE03**: the benchmark inventory, `economics-engine.mjs` and the model registry, with tests. Also a read-token allowlist for the **specific** WB-MONTHLY and Eurostat series the models use (bounded, GET only). Worker change, so it needs a deploy.
2. **CE12**: the Worker `economics.mjs` read routes, plus `scripts/economics_export.py`, which writes `data/economics-v1.json` from `fetch.py`.
3. **CE04–CE08**: the page redesign. Automatic overview first; calculator moves to Advanced Scenario Analysis.
4. **CE09** (Stockwatch PR): `company-economic-segments-v1.json`, onboarding hook, and a link back to the Energy company panel.
5. **CE10** (nordl-platform PR): Nordl One `economics.mjs` widgets.
6. **CE11**: the EIA jet fuel series in the existing collector, plus rights notes. EEX and EUA stay with the owner.

## 7. Tests required per step

- **Engine:** model fixtures with hand-computed results; unit and FX conversion; frequency alignment; no look-ahead (an input dated after the period is rejected); stale and missing inputs leading to `partial` or `blocked`; reproducibility (same inputs give a byte-identical envelope).
- **API:** auth, GET only, the publication gate, bounded `limit`, query plans that use the indexes; latency budget checked against live D1 after deploy.
- **Page:** headless desktop and mobile, light and dark; empty, stale and rights-held states; demo fixtures carry a visible "demo" label.
- **Regression:** full Energy Python and Node suites and the allowlisted public build; Stockwatch directory contract tests; Nordl One `node --test` suites.
