"""Fibre, 5G and other broadband coverage by country, from Eurostat (isoc_cbt): share of households, whole country and rural areas.

  python scripts/broadband_coverage.py --out data/internet/broadband-coverage-v1.json

A figure that Eurostat does not give is null and is shown grey. Nothing is filled in from other years or countries.
"""
from __future__ import annotations

import argparse
import json
import math
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen

URL = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/isoc_cbt?format=JSON&lang=EN&lastTimePeriod=8"
PAGE = "https://ec.europa.eu/eurostat/databrowser/view/isoc_cbt/default/table"
TECH = (("fibre", "FTTP", "Fibre to the home"), ("5g", "5G", "5G"), ("5gMidBand", "5G_GHZ3P4-3P8", "5G in the 3.4-3.8 GHz band"),
        ("fixed", "BB_FX", "Any fixed broadband"), ("veryHighCapacity", "VHCN_FX", "Fixed very high capacity network"))
AREAS = (("total", "TOTAL"), ("rural", "DEG3"))
CODES = {"EL": "GR", "UK": "GB", "EU27_2020": "EU"}      # Eurostat's code -> the one used on our maps
MIN_COUNTRIES = 25


def fetch(url: str, tries: int = 3) -> dict:
    for n in range(tries):
        try:
            with urlopen(Request(url, headers={"User-Agent": "energy-map-build/1.0"}), timeout=60) as r:
                return json.load(r)
        except Exception:
            if n == tries - 1:
                raise
            time.sleep(5 * 2 ** n)
    raise RuntimeError("unreachable")


def reader(doc: dict):
    """A function (dimension values) -> figure or None, for Eurostat's one long list of cells."""
    ids, sizes, dims = doc["id"], doc["size"], doc["dimension"]

    def get(**want):
        n = 0
        for name, size in zip(ids, sizes):
            index = dims[name]["category"]["index"]
            code = want.get(name, next(iter(index)) if size == 1 else None)
            if code not in index:
                return None
            n = n * size + index[code]
        v = doc["value"].get(str(n))
        ok = isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
        if ok and not 0 <= v <= 100:
            raise ValueError(f"Share outside 0-100: {want} {v}")
        return round(float(v), 1) if ok else None
    return get


def build(doc: dict, now: str) -> dict:
    if doc["dimension"]["unit"]["category"]["index"].keys() != {"PC_HH"}:
        raise ValueError("The unit is no longer the share of households")
    get = reader(doc)
    years = sorted(doc["dimension"]["time"]["category"]["index"])
    names = doc["dimension"]["geo"]["category"]["label"]
    rows = []
    for geo in doc["dimension"]["geo"]["category"]["index"]:
        figures = {key: {area: [get(inet_tec=code, terrtypo=a, geo=geo, time=y) for y in years] for area, a in AREAS}
                   for key, code, _ in TECH}
        if any(v is not None for t in figures.values() for a in t.values() for v in a):
            rows.append({"code": CODES.get(geo, geo), "name": "European Union" if geo == "EU27_2020" else names[geo], "figures": figures})
    countries = sum(r["code"] != "EU" for r in rows)
    if countries < MIN_COUNTRIES:
        raise SystemExit(f"Only {countries} countries; keeping the published file")
    return {"schemaVersion": 1, "provider": "Eurostat", "dataset": "isoc_cbt", "source": PAGE, "attribution": "Source: Eurostat (isoc_cbt)",
            "updatedBySource": doc["updated"], "retrieved": now, "unit": "percent of households", "years": [int(y) for y in years],
            "technologies": {key: label for key, _, label in TECH},
            "note": "Share of households that can get the service, not how many have it or how fast it is. null: Eurostat gives no figure. "
                    "Whole countries and their rural areas only, not municipalities.",
            "rows": sorted(rows, key=lambda r: r["code"])}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True)
    out = ap.parse_args(argv).out
    doc = build(fetch(URL), datetime.now(timezone.utc).isoformat(timespec="seconds"))
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(len(doc["rows"]), "areas", doc["years"], out.stat().st_size, "bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
