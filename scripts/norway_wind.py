"""Which wind farms in Norway are really in operation: NVE decides (the Norwegian Water Resources and Energy Directorate).

Global Energy Monitor called "Hordavind", 682 MW, operating. NVE turned that proposal down and nothing was built. So a
Norwegian wind farm is only taken from Global Energy Monitor as operating when NVE lists it as in operation, and one that
NVE lists is not left out because Global Energy Monitor calls it mothballed or under construction.

checked(rows) is used by every script here that reads Global Energy Monitor's list. It reads the copy of NVE's list in
data/norway-wind-v1.json. This script makes that copy:

    python scripts/norway_wind.py [--saved FOLDER] [--report FILE]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "data/norway-wind-v1.json"
URL = "https://api.nve.no/web/WindPowerplant/GetWindPowerPlantsInOperation"
AGENT = "Mozilla/5.0 (compatible; open-data-reader/1.0)"
MIN_MW = 20
# the same wind farm under another name: Global Energy Monitor's project -> NVE's name
SAME = {
    "Bjerkreim Eikeland-Steinsland wind farm": "Bjerkreim",
    "Bjerkreim Skinansfjellet wind farm": "Skinansfjellet og Gravdal",
    "Bjerkreim Gravdal wind farm": "Skinansfjellet og Gravdal",
}
# looked at one by one, 24 December 2026: why each one is left out
WHY = {
    "Hordavind wind farm": "NVE turned the proposal down. It was never built.",
    "Pohjoinen wind farm": "It is the wind farm Sørfjord, listed a second time. Sørfjord is shown.",
    "Hywind Tampen Floating Offshore wind farm": "It stands at sea, and NVE's list does not have it.",
    "Marine Energy Test Centre wind farm": "It is a test area at sea, and NVE's list does not have it.",
}
NOT_LISTED = "NVE does not list it as in operation."


def key(name: str) -> str:
    """The name without what kind of thing it is, without owners in brackets, and without Norwegian letters."""
    s = unicodedata.normalize("NFKD", name.lower().replace("ø", "o").replace("æ", "ae")).encode("ascii", "ignore").decode()
    return re.sub("[^a-z0-9]", "", re.sub("[(][^)]*[)]|wind farm|vindkraftverk|vindpark", "", s))


def register(path: Path = OUT) -> list[dict]:
    d = json.loads(path.read_text(encoding="utf-8"))
    return [dict(zip(d["fields"], p)) for p in d["plants"]]


def status(r: dict) -> str:
    return (r.get("status") or "").strip().lower()


def mw(units: list[dict]) -> float:
    total = 0.0
    for u in units:
        try:
            total += float(u.get("capacity") or 0)
        except ValueError:
            pass
    return round(total, 1)


def checked(rows, nve: list[dict] | None = None) -> tuple[list[dict], list[list]]:
    """Global Energy Monitor's rows as NVE has it, and what was left out: [name, MW, why], the largest first."""
    names = {key(p["name"]) for p in (register() if nve is None else nve)}
    rows, farms, left, drop = list(rows), defaultdict(list), [], set()
    for r in rows:
        if (r.get("country-area1") or "").strip() == "Norway" and (r.get("asset-type") or "").strip().lower() == "wind":
            farms[(r.get("project-id") or r.get("name") or "").strip()].append(r)
    now = {}
    for units in farms.values():
        name = (units[0].get("name") or "").strip()
        listed, runs = key(SAME.get(name, name)) in names, [u for u in units if status(u) == "operating"]
        if runs and not listed:
            left.append([name, mw(runs), WHY.get(name, NOT_LISTED)])
            drop.update(id(u) for u in runs)
        elif listed and not runs:
            now.update({id(u): {**u, "status": "operating"} for u in units if status(u) in ("mothballed", "construction")})
    return [now.get(id(r), r) for r in rows if id(r) not in drop], sorted(left, key=lambda x: (-x[1], x[0]))


def document(d: list[dict]) -> dict:
    plants = sorted([p["VindkraftAnleggId"], p["Navn"].strip(), round(p["InstallertEffekt_MW"], 2), p["IdriftsettelseForsteByggetrinn"][:4], p["Kommune"]] for p in d)
    return {"schemaVersion": 1, "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "source": f"NVE, wind farms in operation ({datetime.now(timezone.utc):%Y-%m-%d}), NLOD 1.0", "url": URL, "license": "http://data.norge.no/nlod/no/1.0",
            "fields": ["id", "name", "mw", "since", "municipality"], "plants": plants}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--saved", type=Path, help="NVE's answer, already downloaded")
    ap.add_argument("--accept", action="store_true", help="take a list that is much shorter than the last one")
    ap.add_argument("--report", type=Path)
    a = ap.parse_args(argv)
    if a.saved:
        raw = a.saved.read_bytes()
    else:
        with urllib.request.urlopen(urllib.request.Request(URL, headers={"User-Agent": AGENT}), timeout=60) as r:
            raw = r.read()
    new, old = document(json.loads(raw)), json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else None
    if len(new["plants"]) < (.9 * len(old["plants"]) if old else 50) and not a.accept:
        print(f"Only {len(new['plants'])} wind farms. The last good list stays.", file=sys.stderr)
        return 1
    was, now = ({p[1] for p in d["plants"]} if d else set() for d in (old, new))
    line = f"Norway's wind farms in operation (NVE): {len(now)}, {sum(p[2] for p in new['plants']):.0f} MW. New: {', '.join(sorted(now - was)) if old and now - was else 'none'}. Gone: {', '.join(sorted(was - now)) or 'none'}."
    print(line)
    if a.report:
        a.report.write_text(line + "\n", encoding="utf-8")
    if not old or old["plants"] != new["plants"]:
        OUT.write_text(json.dumps(new, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
