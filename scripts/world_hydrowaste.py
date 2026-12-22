"""HydroWASTE v1.0 -> data/world-map/hydrowaste-v1.json: people served, water treated and treatment level for map.html.

HydroWASTE (Ehalt Macedo et al. 2022) is one fixed research release of December 2021, so this script reads a copy of its
zip and is run by hand, not on a schedule:

  https://doi.org/10.6084/m9.figshare.14847786   HydroWASTE_v10.zip, md5 90cfce4e9ccb83775235374aa2df42a3
  python -I scripts/world_hydrowaste.py --zip HydroWASTE_v10.zip --out data/world-map/hydrowaste-v1.json

The study marks each figure as reported or estimated; those marks are kept. It is not joined to the OpenStreetMap plants:
only about half of its positions lie within 1 km of one, so a join would give plants the wrong figures.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import zipfile
from pathlib import Path

MD5 = "90cfce4e9ccb83775235374aa2df42a3"
MEMBER = "HydroWASTE_v10.csv"
LEVELS = ["Primary", "Secondary", "Advanced"]
FIELDS = ["lon", "lat", "name", "country (index)", "peopleServed", "peopleQuality", "treatedM3PerDay", "treatedQuality",
          "level (index)", "levelQuality", "status (index)", "positionQuality"]


def number(text: str) -> float | int | None:
    if not text.strip():
        return None
    v = float(text)
    if v < 0 or v != v or v == float("inf"):
        raise ValueError("Impossible value: " + text)
    return round(v) if v >= 10 or v == int(v) else round(v, 1)


def build(records: list[dict]) -> dict:
    countries = sorted({r["COUNTRY"] for r in records})
    statuses = sorted({r["STATUS"] for r in records})
    ci, si = {c: i for i, c in enumerate(countries)}, {s: i for i, s in enumerate(statuses)}
    rows = []
    for r in records:
        lon, lat = float(r["LON_WWTP"]), float(r["LAT_WWTP"])
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            raise ValueError("Impossible position: " + r["WASTE_ID"])
        rows.append([lon, lat, r["WWTP_NAME"].strip()[:80] or None, ci[r["COUNTRY"]], number(r["POP_SERVED"]), int(r["QUAL_POP"]),
                     number(r["WASTE_DIS"]), int(r["QUAL_WASTE"]), LEVELS.index(r["LEVEL"]), int(r["QUAL_LEVEL"]), si[r["STATUS"]], int(r["QUAL_LOC"])])
    return {"schemaVersion": 1, "provider": "HydroWASTE v1.0", "release": "2021-12",
            "attribution": "HydroWASTE v1.0, Ehalt Macedo et al. 2022 (doi 10.5194/essd-14-559-2022)",
            "source": "https://doi.org/10.6084/m9.figshare.14847786", "license": None,
            "licenseNote": "The Figshare record and the README state no licence. The paper that describes the data is CC BY 4.0.",
            "changes": "Selected columns; numbers rounded.", "plants": len(rows),
            "quality": {"people": {"1": "reported", "2": "reported as population equivalent", "3": "estimated from the water treated", "4": "estimated"},
                        "treated": {"1": "reported", "2": "reported design capacity", "3": "reported, kind not identified", "4": "estimated"},
                        "level": {"1": "reported", "2": "estimated"},
                        "position": {"1": "over 80% of tested positions in the country were right", "2": "50 to 80%", "3": "under 50%", "4": "not tested"}},
            "countries": countries, "levels": LEVELS, "statuses": statuses, "rowFields": FIELDS, "rows": rows}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args(argv)
    blob = a.zip.read_bytes()
    if hashlib.md5(blob).hexdigest() != MD5:
        raise SystemExit("This is not the HydroWASTE v1.0 file: the checksum differs")
    text = zipfile.ZipFile(io.BytesIO(blob)).read(MEMBER).decode("cp1252")
    doc = build(list(csv.DictReader(io.StringIO(text))))
    head = json.dumps({k: v for k, v in doc.items() if k != "rows"}, ensure_ascii=False, separators=(",", ":"))
    body = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in doc["rows"])
    a.out.write_text(head[:-1] + ',"rows":[\n' + body + "\n]}\n", encoding="utf-8", newline="\n")
    print(f"{doc['plants']} plants in {len(doc['countries'])} countries, {a.out.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
