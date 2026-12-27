"""Fibre and mobile coverage in Norway, by county and municipality, from Nkom's two workbooks.

python -I scripts/norway_coverage.py dekning2025.xlsx mobildekning-2025.xlsx --year 2025 --retrieved 2026-12-27

Reads files that a person has already fetched. It fetches nothing, runs no macros and follows no links in the workbooks.
Every column is found by its heading, and the script stops when a heading, a place or a share is not as expected.
"""
import argparse
import hashlib
import json
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "internet" / "norway-coverage-v1.json"
PAGE = "https://nkom.no/statistikk/nedlasting-av-datasett"
FIELDS = {
    "fibre": "Homes that can get fibre",
    "gigabit": "Homes that can get fixed broadband of 1,000 Mbit/s or more",
    "home5g": "Homes with 5G",
    "home5g100": "Homes with 5G of 100 Mbit/s or more",
    "land5g": "Land area with 5G",
    "land": "Land area with 4G or 5G",
}
FIXED = {"fibre": ("Teknologidekning", "Fiber"), "gigabit": ("Hastighet - alle teknologier på fast bredbånd", "≥ 1000")}
HOMES = {"home5g": ("5G", "Basis"), "home5g100": ("5G", "≥ 100")}
LAND = {"land5g": ("5G", "Basis"), "land": ("4G + 5G", "Basis")}
N = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
P = "{http://schemas.openxmlformats.org/package/2006/relationships}"


def sheet(path, name):
    """The rows of a named sheet as {column letters: text}, empty cells left out."""
    with zipfile.ZipFile(path) as z:
        def xml(part):
            if z.getinfo(part).file_size > 20_000_000:
                raise ValueError(f"{part} is too large")
            data = z.read(part)
            if b"<!DOCTYPE" in data[:2000]:
                raise ValueError(f"{part} has a document type")
            return ET.fromstring(data)
        shared = [] if "xl/sharedStrings.xml" not in z.namelist() else ["".join(t.text or "" for t in s.iter(N + "t")) for s in xml("xl/sharedStrings.xml")]
        ids = {s.get("name"): s.get(R + "id") for s in xml("xl/workbook.xml").iter(N + "sheet")}
        if name not in ids:
            raise ValueError(f"no sheet {name}")
        target = {r.get("Id"): r.get("Target") for r in xml("xl/_rels/workbook.xml.rels").iter(P + "Relationship")}[ids[name]]
        rows = []
        for r in xml("xl/" + target.removeprefix("/xl/")).iter(N + "row"):
            row = {}
            for c in r.iter(N + "c"):
                v = c.find(N + "v")
                text = "".join(t.text or "" for t in c.iter(N + "t")) if v is None else shared[int(v.text)] if c.get("t") == "s" else v.text
                if text and text.strip():
                    row["".join(a for a in c.get("r") if a.isalpha())] = text.strip()
            rows.append(row)
        return rows


def order(col):
    return len(col), col


def columns(groups, heads, wanted):
    """The letters of the wanted columns: a heading counts only under its own group heading."""
    at = {}
    for col in sorted(heads, key=order):
        before = [g for g in sorted(groups, key=order) if order(g) <= order(col)]
        at.setdefault((groups[before[-1]] if before else "", heads[col]), col)
    missing = [k for k in wanted.values() if k not in at]
    if missing:
        raise ValueError(f"headings not found: {missing}")
    return {f: at[k] for f, k in wanted.items()}


def percent(text):
    v = float(text)
    if not 0 <= v <= 1:
        raise ValueError(f"{text} is not a share")
    # nearly all is not all, and nearly nothing is not nothing
    return round(v * 100, 2) if v in (0, 1) else min(99.99, max(0.01, round(v * 100, 2)))


def blocks(rows, wanted):
    """County sheets: {'all' | 'rural': {place in lower case: {field: percent}}}. The columns are the same in every block."""
    head = next(i for i, r in enumerate(rows) if r.get("A") == "Fylke")
    cols, out, now = columns({k: v for k, v in rows[head - 1].items() if k != "A"}, rows[head], wanted), {"all": {}, "rural": {}, "built-up": {}}, "all"
    for r in rows[head + 1:]:
        name = r.get("A")
        if name in ("Tettbygde områder", "Spredtbygde områder"):
            now = "rural" if name.startswith("Spredt") else "built-up"
        elif name:
            if name.lower() in out[now]:
                raise ValueError(f"{name} stands twice")
            out[now][name.lower()] = {f: percent(r[c]) if c in r else None for f, c in cols.items()}
    return out


def towns(rows, wanted):
    """Municipality sheets: {(municipality, county) in lower case: {field: percent}}."""
    head = next(i for i, r in enumerate(rows) if r.get("A") == "Kommune")
    cols, out = columns({k: v for k, v in rows[head - 1].items() if k != "A"}, rows[head], wanted), {}
    for r in rows[head + 1:]:
        if "A" in r and "B" in r:
            key = r["A"].lower(), r["B"].lower()
            if key in out:
                raise ValueError(f"{key} stands twice")
            out[key] = {f: percent(r[c]) if c in r else None for f, c in cols.items()}
    return out


def build(fixed, mobile, places, year, retrieved):
    homes = [blocks(sheet(fixed, "Dekning_fbb_fylker_husstander"), FIXED), blocks(sheet(mobile, "Dekning_mob_fylker_husstander"), HOMES)]
    area = blocks(sheet(mobile, "Dekning_mob_fylker_areal"), LAND)
    local = [towns(sheet(fixed, "Dekning_fbb_kommuner_husstander"), FIXED), towns(sheet(mobile, "Dekning_mob_kommuner_husstander"), HOMES), towns(sheet(mobile, "Dekning_mob_kommuner_areal"), LAND)]
    if not all(set(x) == set(local[0]) for x in local) or not all(set(b["all"]) == set(area["all"]) for b in homes) or not all(set(b["rural"]) == set(area["all"]) for b in homes):
        raise ValueError("the sheets do not have the same places")
    if {c for _, c in local[0]} | {"norge"} != set(area["all"]):
        raise ValueError("the counties and the municipalities do not fit together")
    # Nkom writes municipalities in capitals: the spelling comes from Kartverket's list, which this repository already has
    county = {p[1].lower(): p[1] for p in places}
    spelt = {(p[0].lower(), p[1].lower()): (p[0], p[1]) for p in places}
    unknown = [k for k in local[0] if k not in spelt]
    if unknown:
        raise ValueError(f"not in the list of municipalities: {unknown}")
    fields = list(FIELDS)

    def whole(key, name):
        figures = {**homes[0]["all"][key], **homes[1]["all"][key], **area["all"][key]}
        rural = {**homes[0]["rural"][key], **homes[1]["rural"][key]}
        return {"name": name, "all": [figures[f] for f in fields], "rural": [rural.get(f) for f in fields]}
    counties = sorted((whole(k, county[k]) for k in area["all"] if k != "norge"), key=lambda r: r["name"])
    rows = sorted([*spelt[k], *({**local[0][k], **local[1][k], **local[2][k]}[f] for f in fields)] for k in local[0])
    return {
        "schemaVersion": 1, "provider": "Nkom", "dataset": f"Coverage survey {year} (Dekningsundersøkelsen {year})", "source": PAGE,
        "attribution": f"Source: Nkom, coverage survey {year}", "licence": None,
        "licenceNote": "We found no licence or reuse text with the files or on Nkom's pages on 27 December 2026. Shown with credit to Nkom.",
        "year": year, "retrieved": retrieved, "files": [{"name": Path(p).name, "sha256": hashlib.sha256(Path(p).read_bytes()).hexdigest()} for p in (fixed, mobile)],
        "unit": "percent", "fields": FIELDS, "note": "Percent of homes, or of land area where the field says so. Not how many have the service. rural: homes outside built-up areas. null: no figure in the files. The mobile figures are calculated by the operators.",
        "names": "Kartverket (CC BY 4.0)", "norway": whole("norge", "Norway"), "counties": counties, "municipalityFields": ["name", "county", *fields], "municipalities": rows,
    }


def main():
    a = argparse.ArgumentParser()
    a.add_argument("fixed")
    a.add_argument("mobile")
    a.add_argument("--year", type=int, required=True)
    a.add_argument("--retrieved", required=True)
    a.add_argument("--out", default=str(OUT))
    o = a.parse_args()
    places = json.loads((ROOT / "data" / "norway-places-v1.json").read_text(encoding="utf-8"))["places"]
    doc = build(o.fixed, o.mobile, places, o.year, o.retrieved)
    Path(o.out).write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(doc['counties'])} counties, {len(doc['municipalities'])} municipalities")


if __name__ == "__main__":
    main()
