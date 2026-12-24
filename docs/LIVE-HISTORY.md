# History of the live files

The live files show the last day or the last minute and are then overwritten. `scripts/live_history.py` keeps what would be lost, in monthly files under `data/history/`. It runs every 6 hours as the last step of `europe-grid.yml`, after the live data is out. If it fails, the run shows an error but the live data is not affected, and the next run catches up.

## What is kept

| Folder | What | From | Growth per month: file / in git | Per year: files / in git |
|---|---|---|---|---|
| `europe-generation` | Generation per type, demand and net import per country and hour | 20 December 2026 | 4.7 MB / 1.2 MB | 56 MB / 14 MB |
| `europe-flows` | Flow per border and hour | 20 December 2026 | 2.8 MB / 0.7 MB | 34 MB / 8 MB |
| `outages-gb` | Power cuts in Great Britain: when each appeared, changed and ended | 23 December 2026 | 3.9 MB / 0.6 MB | 47 MB / 7 MB |

In total about 29 MB a year in git, against a limit of 50 MB for using R2 instead. Measured on 24 December 2026 by replaying 3.2 days of the Europe file and 1 day of outages with a commit every 6 hours. One day of outages is a small sample, and a storm gives more. The split of the Europe figure in git is by file size.

The files are in the repository, so the nightly R2 copy has them too. They are not on the website.

## How to read the files

- Every file says its source, licence, credit, unit and what a row holds.
- **Hours:** `[country, hour, read at, revision, values]`. The highest revision is the newest; older ones stay. `values` null means that the source withdrew the hour. An hour without a row was not reported. Nothing is filled in.
- A value that was corrected twice between two runs shows only as the last one.
- **Power cuts:** the first row of a cut is complete, later ones hold only what changed. `gone` is the first reading without it, `lastSeen` the last one with it. A `gap` row means that nothing is known about that company in that time. Each month starts with the cuts that are still open (`carried`).
- The cuts have the same rounded places as the live file: a postcode district, and about 10 km when fewer than five customers are affected.

## Where the earlier versions come from

GitHub has every version of `data/europe-grid-v1.json` in the history of main, and lists every commit the branch `live-outages` has pointed at. The script reads all of them since its last run (`upTo` in the newest file). If the history of main is ever trimmed, run the script first. GitHub does not promise how long it keeps the old outage versions; 24 hours back all of them were there.

## Kept elsewhere, so not stored again

| What | Where |
|---|---|
| Denmark: production per type and exchange, per hour (Energinet) | `data/energinet-history/`, from the same operator as the live minute reading |
| Finland: production, demand, net import, every 3 to 15 minutes (Fingrid) | `data/observations/fingrid/` |
| Six flow directions and 15 demand forecasts (ENTSO-E) | `data/archive/entsoe-series/` |

## Rights (checked 24 December 2026)

| Source | Terms | Here |
|---|---|---|
| Energy-Charts (Fraunhofer ISE) | CC BY 4.0, as stated with its data | Kept, with credit |
| UK Power Networks | CC BY 4.0, stated on the dataset | Kept, with credit |
| Northern Powergrid | [Open Data Licence v1.0](https://northernpowergrid.opendatasoft.com/p/opendatalicence/): copy, publish, adapt, also commercially. Must say "Supported by Northern Powergrid Open Data" | Kept, with credit |
| National Grid Electricity Distribution | [Open Data Licence](https://www.nationalgrid.co.uk/open-data-licence): the same rights. Must say "Supported by NGED Open Data" | Kept, with credit |
| SSEN Distribution | CC BY 4.0 as recorded when the feed was added. Its dataset page is marked open but showed no licence text on 24 December | Kept, with credit |
| **Statnett driftsdata** (Nordic and Baltic mix, flows between price areas) | **No terms found** on the service or its page | **No history file.** See below |
| **ENTSO-E generation and demand** (`backup` in the Europe file) | Articles 6.1.A and 16.1.B/C are reported not to be on ENTSO-E's list for free re-use; the list itself was not read | **No history file.** See below |

This repository is public, so a file here is published. For the last two there is therefore no history file. They are not lost: every version of `data/energy.json` (Statnett, since 6 December 2026) and of the Europe file is in the history of main, about one reading each half hour. A private history file can be made from that later. It needs a private place this workflow can write to, or a clear yes from the source.
