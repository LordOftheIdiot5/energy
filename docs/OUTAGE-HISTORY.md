# How often and how long the power goes out, per area

Reviewed 24 December 2026. File: `data/outage-history-v1.json`, built by `scripts/outage_history.py`. All figures are yearly averages reported by the authorities. The US state averages are calculated here from each utility's reported figures. The layer "How often the power goes out" on the infrastructure map (`outage-history.js`) shows Sweden, Norway's grid companies (2025) and the US.

## What is in it

| Where | Areas | Years | What counts as an outage |
|---|---|---|---|
| Norway | 15 counties today (31 with older borders) and the country | 2019-2025, country also 2009-2018 | Over 3 minutes, announced and unannounced, storms included |
| Norway, grid companies | 80 in 2025, 105 in 2019 | 2019-2025 | The same, per customer of the company |
| Sweden | 290 municipalities | 2016-2025 | Over 3 minutes, unannounced, storms included |
| Finland | 79 grid companies | 2021-2025 | Unplanned, medium-voltage grid only, weighted by energy use |
| Denmark | The country | 2023-2024 | Unwanted, all grids, storms included |
| Europe | 31 countries | 2019-2024 | Unplanned, with and without exceptional events |
| US | 50 states and Washington DC | 2019-2025 | Not momentary, with and without major event days |

**Do not compare rows with different definitions.** Norway counts announced work and Sweden's rows do not, so the two cannot be put on one colour scale.

## Which areas stand out

"Typical year" is the middle value of the years, so one storm does not decide it.

- **Norway:** Nordland was among the five worst counties for minutes in all seven years, and the worst in three of them. Oslo was the lowest every year. Trøndelag had by far the most in 2025 (681 minutes per customer) but was eighth of 11 in 2020 and 2021 and seventh in 2023. NVE names the storm Amy in October as a large event that year.
- **Norway, grid companies:** of the 44 names with every year, Bindal Kraftlag (391 minutes), Uvdal Kraftforsyning (227), Elmea (226) and Linea (217) are highest. In 2025 Røros E-verk Nett was highest (1,227 minutes), Klive and Tensio TN next.
- **Sweden:** the highest typical years are inland in the north: Sorsele (453 minutes), Åsele (445), Strömsund (423), Dorotea (328). The middle municipality has 70 minutes. Of the 30 highest, 21 are in the four northernmost counties.
- **Finland:** small companies in rural areas are highest. The highest, Lankosken Sähkö, had between 155 and 1,560 minutes in a year, so its figure is very uneven.
- **US:** West Virginia is highest with and without major events (1,003 and 471 minutes in a typical year). Maine is second with them, Vermont without.
- **Europe:** the highest are Ukraine (war), Georgia, Montenegro, Kosovo, Serbia and Moldova. Germany, Switzerland, Luxembourg and Denmark are among the lowest.

## How sure we are

- **Sweden: high.** The municipalities, weighted by customers, give the same national figure as the European report for 2019-2024 (largest difference 0.06 minutes).
- **US: high.** Our averages match EIA's own table for 2024 and 2025 in 407 of 408 figures; the last differs by 0.002. The sheet "State Totals" in EIA's 2025 workbook leaves out some utilities and is not used.
- **Norway: good.** The county table can only be seen on screen, so it was copied by hand. Every row passes a check against the other columns, and the energy adds up to the printed totals. Figures for number of times have one decimal. County borders changed in 2020 and 2024, so few counties have a full series.
- **Norway, grid companies: good for a year, weak over time.** Also copied by hand. Every row fits the report's other columns, the averages match the county table, and nearly every published digit was compared with the screenshot by a program; the unclear ones were checked by eye. Companies merge and change name: 151 names, only 44 with every year. A new name starts a new series, and we have not joined them. The list also holds industrial grids and the transmission grid (Hydro Aluminium, Herøya, Svabo, Statkraft, Statnett), which have few or no ordinary customers; their very low figures say little.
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
| Norway, 40 grid companies (3 against 3) | 0.59 | 0.65 | 7 of 10 |
| US states, major events left out (3 against 3) | 0.93 | 0.89 | 10 of 12 |
| US states, major events included (3 against 3) | 0.62 | 0.85 | 7 of 12 |

- Use the middle value of several years, never one year. For Swedish municipalities one year against the next gives only 0.54 to 0.66.
- Leave out major events where the source allows it. They show where the storm went, not where the grid is weak.
- Norway is a weak test. It has few counties, with changing borders, and only 40 ordinary grid companies kept their name in all seven years. Their order is less steady than in Sweden or Finland.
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

**Norway on the map:** on 24 December 2026 the owner decided to show NVE's figures with credit, although the terms are not clear. The map names NVE/RME and says that the reuse terms are not clearly stated. The decision is for the source `nve` only and stands by name in `outage-history.js`; `licenceClear` stays false. Finland, Denmark and Europe stay off the map.

## Outlines and colours for a map

`geo` in the history file is the same code as `id` in the outline files. Load an outline file only when the layer is on.

| File in `data/world-map/` | Areas | Compressed | Source and licence |
|---|---|---|---|
| `outage-areas-se-v1.json` | 290 municipalities | 42 kB | Statistics Sweden (SCB), CC0 |
| `outage-areas-us-v1.json` | 50 states and DC | 71 kB | U.S. Census Bureau, public domain |
| `outage-areas-no-v1.json` | 44 counties: 18 for 2019, 11 for 2020-2023, 15 from 2024 | 252 kB | Kartverket, CC BY 4.0, credit "© Kartverket"; coast from Natural Earth, public domain |
| `outage-areas-no-companies-v1.json` | 71 grid companies, for 2025 only | 113 kB | NVE, NLOD 1.0; Rakkestad's border from Kartverket, CC BY 4.0; coast from Natural Earth |
| `outage-areas-no-gaps-v1.json` | 4 places in Norway where no company is drawn, each with the reason | 3 kB | Made from the two files above by `scripts/outage_gaps_norway.py`; run it again when they change |

- Built by `scripts/outage_areas.py`. The outlines are simplified, for an overview only.
- **Norway:** borders changed, so show only the counties where `from` <= year <= `to` (`to` is empty for today's). Do not take a middle value across the changes. The coast leaves out small islands, Tromsøya among them, so a click there needs the nearest county.
- **Finland, not included:** Energiavirasto has an official open file of the grid companies' areas (CC BY 4.0, WFS at verkkotietopiste.fi). The server did not answer from this PC on 23 December, on either address type. The rows have no `geo` until it does.
- **Norway, grid companies: 2025 only.** NVE publishes the areas as they are now, and no older copy was found. Rows for 2019-2024 have no `geo`: companies have merged since, and we do not know the old borders. 71 of the 80 companies in 2025 are drawn.
  - Five have another name on the map but the same organisation number or place: Røros E-verk Nett (Viermie), Telemark Nett (Tnett), Meløy Energi (Meløy Nett), Mostraum Nett (Modalen Kraftlag), Saudefaldene.
  - Glitre Nett is one name on the map and three in the figures (Glitre Nett Øst, Glitre Nett Sør, Norgesnett). We split its pieces by where they lie. This is our reading, not NVE's. One piece in the mountains between Hol and Aurland is not placed.
  - Grey because the companies are merged on the map: Føie, Hallingdal Kraftnett, Hemsil Nett. Rakkestad Energi lies inside Elvia's area on the map, so the municipality is cut out and left grey.
  - Not drawn: Statnett, Statkraft, and the industrial grids Herøya, Hydro Aluminium and Svabo.
  - NVE changed a few records in 2026 (Straumnett, R-Nett, Tnett, Glitre Nett). What changed is not stated, so those borders may differ a little from 2025.
- **Countries** use the codes in `data/geo-views-v1.json`. Malta has no outline there.
- An outline with clear terms does not make the outage figures clear: Norway's outlines are open, its outage figures are still marked `licenceClear: false`.

**Colours** are in `scales` in the history file, one per definition: a short label, five colours and the four values between them, for minutes and for times.

- One hue per group: Norway violet, Sweden blue, Finland teal, Europe magenta, US ochre. No red or green. Brighter means more outages, not a worse country.
- Unknown is grey (`unknownColour`).
- Show the label beside the map whenever a scale is in use. Never show Europe with and without extreme events, or the US with and without storms, at the same time. Norway's counties and grid companies share a hue but have different steps, so show one of them at a time.
- Denmark, and Norway for 2009-2018, have no scale. Each is one country figure, to be shown as a number.
- For a "typical year" use the middle value of the years. The five steps were chosen so each holds 5 to 40% of the yearly figures. The colour steps pass a contrast check on the dark map.

## Yearly update

Sweden publishes in November or December, NVE on 30 April, EIA in October. Run `python scripts/outage_history.py --cache DIR` with an empty folder, after adding NVE's new year to `scripts/outage_history_norway.py` and `scripts/outage_history_norway_companies.py`. `--findings` prints the lists above again.
