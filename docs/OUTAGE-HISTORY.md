# How often and how long the power goes out, per area

Reviewed 23 December 2026. File: `data/outage-history-v1.json`, built by `scripts/outage_history.py`. All figures are yearly averages reported by the authorities. The US state averages are calculated here from each utility's reported figures. No page shows the file yet.

## What is in it

| Where | Areas | Years | What counts as an outage |
|---|---|---|---|
| Norway | 15 counties today (31 with older borders) and the country | 2019-2025, country also 2009-2018 | Over 3 minutes, announced and unannounced, storms included |
| Sweden | 290 municipalities | 2016-2025 | Over 3 minutes, unannounced, storms included |
| Finland | 79 grid companies | 2021-2025 | Unplanned, medium-voltage grid only, weighted by energy use |
| Denmark | The country | 2023-2024 | Unwanted, all grids, storms included |
| Europe | 31 countries | 2019-2024 | Unplanned, with and without exceptional events |
| US | 50 states and Washington DC | 2019-2025 | Not momentary, with and without major event days |

**Do not compare rows with different definitions.** Norway counts announced work and Sweden's rows do not, so the two cannot be put on one colour scale.

## Which areas stand out

"Typical year" is the middle value of the years, so one storm does not decide it.

- **Norway:** Nordland was among the five worst counties for minutes in all seven years, and the worst in three of them. Oslo was the lowest every year. Trøndelag had by far the most in 2025 (681 minutes per customer) but was eighth of 11 in 2020 and 2021 and seventh in 2023. NVE names the storm Amy in October as a large event that year.
- **Sweden:** the highest typical years are inland in the north: Sorsele (453 minutes), Åsele (445), Strömsund (423), Dorotea (328). The middle municipality has 70 minutes. Of the 30 highest, 21 are in the four northernmost counties.
- **Finland:** small companies in rural areas are highest. The highest, Lankosken Sähkö, had between 155 and 1,560 minutes in a year, so its figure is very uneven.
- **US:** West Virginia is highest with and without major events (1,003 and 471 minutes in a typical year). Maine is second with them, Vermont without.
- **Europe:** the highest are Ukraine (war), Georgia, Montenegro, Kosovo, Serbia and Moldova. Germany, Switzerland, Luxembourg and Denmark are among the lowest.

## How sure we are

- **Sweden: high.** The municipalities, weighted by customers, give the same national figure as the European report for 2019-2024 (largest difference 0.06 minutes).
- **US: high.** Our averages match EIA's own table for 2024 and 2025 in 407 of 408 figures; the last differs by 0.002. The sheet "State Totals" in EIA's 2025 workbook leaves out some utilities and is not used.
- **Norway: good.** The county table can only be seen on screen, so it was copied by hand. Every row passes a check against the other columns, and the energy adds up to the printed totals. Figures for number of times have one decimal. County borders changed in 2020 and 2024, so few counties have a full series.
- **Europe: medium for comparing countries.** Each country has its own rules. Greece covers only the transmission grid, Belgium only parts of the country, and France only low voltage in the figures without exceptional events.
- **Finland: medium.** One grid level only. Raseborgs Energi reports zero in all five years, which may mean "nothing to report".
- **Denmark: thin.** No figures per grid company were found. Energinet's figure for 2023 (30 minutes) is about twice the European report's (14.1), and we have not found out why.
- An average hides the spread. In Nordland in 2023, 20,288 MWh was not supplied although the minutes per customer were ordinary. That pattern points to a few very large users, but the source does not say.

## Can this history check a "weak areas" map later?

**Yes, for whole areas, in Sweden, Finland and the US. Not for single lines or stations.** To be useful as a check, the same areas must be high again and again. "Rank match" is 1 when the order of areas is the same in the first and last years, and 0 when there is no connection.

| | Rank match, minutes | Rank match, times | Worst quarter that stayed there (minutes) |
|---|---|---|---|
| Sweden, 290 municipalities (5 years against 5) | 0.82 | 0.77 | 53 of 72 |
| Finland, 75 companies (2 against 2) | 0.80 | 0.91 | 11 of 18 |
| US states, major events left out (3 against 3) | 0.93 | 0.89 | 10 of 12 |
| US states, major events included (3 against 3) | 0.62 | 0.85 | 7 of 12 |

- Use the middle value of several years, never one year. For Swedish municipalities one year against the next gives only 0.54 to 0.66.
- Leave out major events where the source allows it. They show where the storm went, not where the grid is weak.
- Norway has too few counties, with changing borders, to be a strong test. Figures per grid company exist on NVE's screen and would be better, but there is no file to download.
- A match would not prove the cause. Long lines, forest, few customers and weather all give long outages, and so does slow repair.
- A map tested this way may say "this area has had more outages than most". It may not say where the next one comes.

## Terms

| Source | Terms | Clearly allows display? |
|---|---|---|
| Ei, Sweden | CC0 | Yes |
| EIA, US | Public domain, credit asked for | Yes |
| NVE/RME, Norway | None found for this publication; other NVE data sets are under NLOD | **Not clearly** |
| Energiavirasto, Finland | None found for the files; its map of grid areas is CC BY 4.0 | **Not clearly** |
| Energinet, Denmark | None found; the figures come from Green Power Denmark | **Not clearly** |
| CEER, Europe | None found in the report | **Not clearly** |

The owner's rule of 19 December is that collected data may be used with attribution. Each source in the file has a credit line and `licenceClear`, so a page can leave out the unclear ones.

## Joining to a map

`geo` is set only for countries, with the two-letter code used in `data/geo-views-v1.json`. We have no outlines for counties, municipalities, grid companies or states, so theirs is `null`. The ids carry the official codes for a later join: `NO-50` (county), `SE-0188` (municipality), `US-TX` (state). Norwegian codes are those in force in the year of the row.

## Yearly update

Sweden publishes in November or December, NVE on 30 April, EIA in October. Run `python scripts/outage_history.py --cache DIR` with an empty folder, after adding NVE's new year to `scripts/outage_history_norway.py`. `--findings` prints the lists above again.
