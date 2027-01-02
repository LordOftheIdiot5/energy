"""US plants of the 2021 WRI archive that EIA-860M lists as closed: every unit with a status today is retired, none operates.

Matched on EIA's own plant number, which WRI's US records carry (USA0006019 is plant 6019), never on a name. Run again when
either file changes: python scripts/closed_us_plants.py (a test fails when the list is older than the files)."""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1] / "data"
WRI, EIA, NAME = "global-plants-wri-v130.json", "eia860m-generators-v1.json", "closed-us-plants-v1.json"


def number(ident):
    return ident[3:].lstrip("0") if ident.startswith("USA") and ident[3:].isdigit() else None


def closed(wri, eia):
    units = {}
    for u in eia["rows"]:
        units.setdefault(u["plant_id"], []).append(u)
    plants = [(r, units[number(r["id"])]) for r in wri["rows"] if r["country"] == "USA" and number(r["id"]) in units]
    rows = []
    for r, all_units in plants:
        kinds = {u["inventory"] for u in all_units}
        if "retired" in kinds and "operating" not in kinds:
            rows.append([r["id"], max((u["date"] or "" for u in all_units if u["inventory"] == "retired"), default="")])
    ids = {i for i, _ in rows}
    return {"schema_version": 1, "note": "US plants of the WRI archive (2021) whose units EIA lists as retired, with none operating. Left off the maps. Fields: WRI id, month of the last closure.",
            "source": eia["source"], "attribution": eia["attribution"], "release": eia["release"], "wri_source_sha256": wri["source_sha256"], "eia_source_sha256": eia["source_sha256"],
            "matched": len(plants), "us_records": sum(r["country"] == "USA" for r in wri["rows"]), "capacity_mw": round(sum(r["capacity_mw"] or 0 for r in wri["rows"] if r["id"] in ids), 1), "rows": sorted(rows)}


def without(wri, listed):
    """The archive as the maps draw it."""
    if listed["wri_source_sha256"] != wri["source_sha256"]:
        raise ValueError("The list of closed plants belongs to another archive")
    ids = {i for i, _ in listed["rows"]}
    rows = [r for r in wri["rows"] if r["id"] not in ids]
    if len(rows) != len(wri["rows"]) - len(ids):
        raise ValueError("A closed plant is not in the archive")
    return {**wri, "rows": rows, "source_rows": wri["source_rows"] - len(ids)}


if __name__ == "__main__":
    read = lambda n: json.loads((ROOT / n).read_text(encoding="utf-8"))
    doc = closed(read(WRI), read(EIA))
    (ROOT / NAME).write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(len(doc["rows"]), "closed US plants,", doc["capacity_mw"], "MW; matched", doc["matched"], "of", doc["us_records"])
