"""Oil refineries worldwide from Climate TRACE (CC BY 4.0) -> data/world-map/refineries-v1.json for map.html.

What is kept: position, name, refinery type, owners and crude capacity. A missing capacity stays missing (never zero).
What is left out: Climate TRACE's emissions and output, which are model estimates. The source gives no open or closed
status, so the file says so instead of guessing.

  python scripts/world_refineries.py --out data/world-map/refineries-v1.json
"""
from __future__ import annotations

import argparse
import json
import re
from datetime import datetime, timezone
from pathlib import Path

from world_data_centres import COUNTRIES, fetch

SOURCE = "https://api.climatetrace.org/v6/assets?subsectors=oil-and-gas-refining"
LICENSE = "https://creativecommons.org/licenses/by/4.0/"
PAGE = 500
MIN_ROWS = 600           # a smaller answer means the source is broken: keep the published file
UNIT = "BBL per day"
# French overseas departments are part of France in the country file, but have their own code in the source
OVERSEAS = {"MTQ": "Martinique", "GLP": "Guadeloupe", "GUF": "French Guiana", "REU": "R\u00e9union"}


def kind_of(raw: str | None) -> str | None:
    """'Deep conversion Coking-FCC-4' -> 'Deep conversion'. The rest is the source's own model class."""
    m = re.match(r"(deep conversion|medium conversion|hydroskimming|topping)", (raw or "").strip(), re.I)
    return m.group(1).capitalize() if m else None


def capacity_of(asset: dict) -> int | None:
    for e in asset.get("EmissionsSummary") or []:
        c = e.get("Capacity")
        if e.get("CapacityUnits") == UNIT and isinstance(c, (int, float)) and c > 0:
            return round(c)
    return None


def country_names(doc: dict) -> dict[str, str]:
    out = dict(OVERSEAS)
    for f in doc["features"]:
        p = f["properties"]
        name = (p.get("ADMIN") or p.get("NAME") or "").replace("United States of America", "United States")
        for k in ("ADM0_A3", "ISO_A3", "ISO_A3_EH"):
            if p.get(k) and p[k] != "-99":
                out.setdefault(p[k], name)
    return out


def build(assets: list[dict], countries: dict, now: str) -> dict:
    names, rows, skipped, seen = country_names(countries), [], 0, set()
    for a in assets:
        g = ((a.get("Centroid") or {}).get("Geometry")) or []
        if a.get("Sector") != "oil-and-gas-refining":
            raise ValueError("The source filter was ignored: " + str(a.get("Sector")))
        if a["Id"] in seen:
            continue
        seen.add(a["Id"])
        if len(g) != 2 or not (-180 <= g[0] <= 180 and -90 <= g[1] <= 90) or g == [0, 0]:
            skipped += 1
            continue
        owners = "; ".join(dict.fromkeys(o["CompanyName"].strip() for o in a.get("Owners") or [] if o.get("CompanyName")))
        rows.append([round(g[0], 5), round(g[1], 5), a["Name"].strip(), kind_of(a.get("AssetType")), owners or None,
                     names.get(a["Country"], a["Country"]), capacity_of(a), a["Id"]])
    rows.sort(key=lambda r: r[7])
    known = [r[6] for r in rows if r[6]]
    return {"schemaVersion": 1, "provider": "Climate TRACE", "attribution": "Climate TRACE (CC BY 4.0)", "license": LICENSE,
            "source": SOURCE, "retrieved": now, "refineries": len(rows), "skipped": skipped, "countries": len({r[5] for r in rows}),
            "withCapacity": len(known), "capacityBarrelsPerDay": sum(known),
            "note": "The source does not say whether a refinery is open or closed. Capacity is crude capacity in barrels a day; blank = not reported.",
            "changes": "Selected fields; type names shortened; emissions and output estimates left out.",
            "rowFields": ["lon", "lat", "name", "type", "owners", "country", "capacityBarrelsPerDay", "climateTraceId"], "rows": rows}


def collect() -> list[dict]:
    out: list[dict] = []
    for page in range(20):
        got = fetch(f"{SOURCE}&limit={PAGE}&offset={page * PAGE}").get("assets") or []
        out += got
        if len(got) < PAGE:
            return out
    raise RuntimeError("The source never ended")


def write(path: Path, doc: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    head = json.dumps({k: v for k, v in doc.items() if k != "rows"}, ensure_ascii=False, separators=(",", ":"))
    body = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in doc["rows"])
    path.write_text(head[:-1] + ',"rows":[\n' + body + "\n]}\n", encoding="utf-8", newline="\n")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args(argv)
    doc = build(collect(), fetch(COUNTRIES), datetime.now(timezone.utc).isoformat(timespec="seconds"))
    before = json.loads(a.out.read_text(encoding="utf-8"))["refineries"] if a.out.exists() else 0
    if doc["refineries"] < max(MIN_ROWS, before * .8):
        raise SystemExit(f"Only {doc['refineries']} refineries (published: {before}); keeping the published file")
    write(a.out, doc)
    print(f"{doc['refineries']} refineries in {doc['countries']} countries, {doc['withCapacity']} with capacity, "
          f"{doc['capacityBarrelsPerDay'] / 1e6:.1f} million barrels a day, skipped {doc['skipped']}, {a.out.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
