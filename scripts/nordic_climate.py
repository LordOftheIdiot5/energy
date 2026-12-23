"""Yearly power facts per Nordic country for the Simulated map: demand, emissions per kWh, how much wind, sun and water plants really made.

Source: Ember, Yearly Electricity Data (CC BY 4.0), release_generation_yearly_global.csv. Emissions are Ember's own per-kWh figures over the
whole life of a plant. They describe what a country makes, not what it imports.

  python scripts/nordic_climate.py --csv release_generation_yearly_global.csv --out data/world-map/nordic-climate-v1.json
"""
import argparse
import csv
import json

COUNTRIES = ("Norway", "Sweden", "Finland", "Denmark")
SOURCES = ("Solar", "Wind", "Hydro", "Bioenergy", "Nuclear", "Coal", "Gas")
URL = "https://ember-energy.org/data/yearly-electricity-data/"


def number(row, name):
    text = (row.get(name) or "").strip()
    return float(text) if text else None


def build(rows):
    rows = [r for r in rows if r["Area"] in COUNTRIES or r["Area"] == "World"]
    at = {(r["Area"], int(r["Year"]), r["Electricity source"]): r for r in rows}
    out = {}
    for country in COUNTRIES:
        # the latest year with both demand and total generation
        year = max(y for a, y, s in at if a == country and s == "Demand" and number(at[a, y, s], "Generation (TWh)") and (a, y, "Total generation") in at)
        total = at[country, year, "Total generation"]
        made = {}
        for source in ("Solar", "Wind", "Hydro"):
            r = at.get((country, year, source))
            twh, gw = (number(r, "Generation (TWh)"), number(r, "Capacity (GW)")) if r else (None, None)
            # a share of the year at full power; tiny fleets say nothing about a new plant
            if twh and gw and gw >= 0.2:
                made[source.lower()] = round(twh / (gw * 8.76) * 100, 1)
        out[country] = {"year": year, "demandTwh": round(number(at[country, year, "Demand"], "Generation (TWh)"), 1),
                        "madeTwh": round(number(total, "Generation (TWh)"), 1), "gramsPerKwh": round(number(total, "Emissions intensity (gCO2e/kWh)"), 1), "fullPowerShare": made}
    world = max(y for a, y, s in at if a == "World" and s == "Wind" and number(at[a, y, s], "Emissions intensity (gCO2e/kWh)"))
    plants = {s.lower(): round(number(at["World", world, s], "Emissions intensity (gCO2e/kWh)"), 1) for s in SOURCES if ("World", world, s) in at and number(at["World", world, s], "Emissions intensity (gCO2e/kWh)")}
    return {"schemaVersion": 1, "source": "Ember, Yearly Electricity Data, CC BY 4.0", "sourceUrl": URL, "countries": out, "plants": {"year": world, "gramsPerKwh": plants}}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--csv", required=True)
    p.add_argument("--out", required=True)
    a = p.parse_args()
    with open(a.csv, encoding="utf-8-sig", newline="") as f:
        doc = build(list(csv.DictReader(f)))
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(json.dumps(doc, indent=1))


if __name__ == "__main__":
    main()
