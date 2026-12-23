# Which way the power flows: check of Statnett's live feed

Checked 23 December 2026. Statnett's live flow feed signs five of its links the opposite way to all the others, so the site drew them backwards. `flow_links` in `scripts/fetch.py` turns them; the list is `FLOW_SIGN_TURNED` in `scripts/flow_direction.py`. Four were found first, Lithuania-Poland later the same day.

The check used what the site published from 6 to 23 December 2026 (864 snapshots, averaged per hour).

## The five links that were backwards

| Border | Compared with | Hours | Match | Same direction before |
|---|---|---|---|---|
| SE4-DK2 | Energinet | 340 | -0.999 | 0% |
| SE3-DK1 | Energinet | 336 | -1.000 | 0% |
| SE4-DE | Energy-Charts | 268 | -0.989 | 0% |
| SE4-LT | Energy-Charts | 386 | -0.999 | 0% |
| LT-PL | Energy-Charts | 392 (18 days) | -0.969 | 0% |

Match is the correlation: 1 is the same, -1 is exactly the opposite. Direction is counted only in hours above 50 MW. When the sign is turned the average miss falls from 385 to 16 MW (SE4-DE), 900 to 10 MW (SE4-LT) and 308 to 23 MW (LT-PL). LT-PL gives the same answer from the Lithuanian and the Polish figures.

After the fix, on 23 December at about 04:41 UTC: SE4 to DK2 1,092 MW here, 1,095 MW at Energinet (with Bornholm).

## Links that were right and are not changed

- Against Energinet: NO2-DK1, DK1-DE, DK2-DE, DK1-NL, DK1-GB, DK1-DK2 (match 0.998 or better).
- Against ENTSO-E: NO1-SE3, NO4-SE1, NO2-DK1 (0.998 or better).
- Against Energy-Charts: SE4-PL (0.999), EE-LV (0.991) and LT-LV (0.982), 18 days, 100% the same way.
- The other Nordic links fit the settled production minus use (eSett) of the areas they join. Turning any of them makes the fit worse.

## The watch

Every fetch compares 17 links with an independent source (`scripts/flow_direction.py`):

- Energinet, same minute: SE4-DK2, SE3-DK1, NO2-DK1, DK1-DE, DK2-DE, DK1-NL, DK1-GB, DK1-DK2.
- Energy-Charts, hourly and some hours behind: SE4-DE, SE4-LT, SE4-PL, LT-PL, LT-LV, EE-LV, FI-EE, NO2-DE, NO2-NL.

Readings where either side is under 50 MW are left out. The result per link is in `data/flow-direction-v1.json` (raw readings of the last 24 hours; not published):

- **confirmed**: the newest reading agrees.
- **not confirmed**: the newest reading disagrees. The arrow is taken away at once; `grid.flowsUnconfirmed` in `data/energy.json` has the two areas and the size, without a direction.
- **wrong**: the last three readings all disagree. The arrow stays away and the workflow "Flow direction watch" fails after every fetch until it is solved.
- **not checked**: nothing to compare in the last 24 hours, mostly because almost no power flows. The arrow stays, on the evidence above. A link that disagreed before stays hidden.

The workflow also fails when the last check is more than three hours old.

Replayed on 864 real snapshots from 6 to 23 December (17 links, 14,688 readings), with Energy-Charts taken as 4 hours behind: no link was called wrong, and an arrow was hidden needlessly 6 times. With made-up sign changes at 10 moments per link, Energinet links lost their arrow at the first reading above 50 MW and failed the check about an hour later. Energy-Charts links lost it after about 4 to 7 hours and failed after 6 to 11 hours. With very little flow it took up to 28 hours.

Not watched: links inside Norway and Sweden, NO-SE, NO-FI, SE-FI and NO2-GB.

## When the check fails

Compare the link with a second source. If Statnett changed its sign, add the link to `FLOW_SIGN_TURNED` or remove it. The stored readings are Statnett's own, so the next fetch judges them again and the arrow comes back by itself.

Sources: Statnett driftsdata, Energinet Energi Data Service, Energy-Charts.info (Fraunhofer ISE, CC BY 4.0), ENTSO-E Transparency Platform, eSett Open Data.
