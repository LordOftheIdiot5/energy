# Which way the power flows: check of Statnett's live feed

Checked 23 December 2026. Statnett's live flow feed signs four of its links the opposite way to all the others, so the site drew them backwards. `flow_links` in `scripts/fetch.py` now turns them.

The check used what the site published from 6 to 23 December 2026 (864 snapshots, averaged per hour).

## The four links that were backwards

| Border | Compared with | Hours | Match | Same direction before |
|---|---|---|---|---|
| SE4-DK2 | Energinet | 340 | -0.999 | 0% |
| SE3-DK1 | Energinet | 336 | -1.000 | 0% |
| SE4-DE | Energy-Charts | 268 | -0.989 | 0% |
| SE4-LT | Energy-Charts | 386 | -0.999 | 0% |

Match is the correlation: 1 is the same, -1 is exactly the opposite. Direction is counted only in hours above 50 MW. On the German and Lithuanian links the average miss falls from 385 to 16 MW and from 900 to 10 MW when the sign is turned.

After the fix, on 23 December at about 04:41 UTC: SE4 to DK2 1,092 MW here, 1,095 MW at Energinet (with Bornholm).

## Links that were right and are not changed

- Against Energinet: NO2-DK1, DK1-DE, DK2-DE, DK1-NL, DK1-GB, DK1-DK2 (match 0.998 or better).
- Against ENTSO-E: NO1-SE3, NO4-SE1, NO2-DK1 (0.998 or better).
- Against Energy-Charts: SE4-PL (0.999).
- The other Nordic links fit the settled production minus use (eSett) of the areas they join. Turning any of them makes the fit worse.
- Not checked: EE-LV, LT-LV and LT-PL. They touch no area we have settled numbers for.

## If it happens again

The correction follows Statnett's own name order. If Statnett corrects its signs, these four links would be backwards again: repeat the comparison, then empty `FLOW_SIGN_TURNED`. Nothing watches for this automatically.

Sources: Statnett driftsdata, Energinet Energi Data Service, Energy-Charts.info (Fraunhofer ISE, CC BY 4.0), ENTSO-E Transparency Platform, eSett Open Data.
