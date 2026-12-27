"""Who sells grid equipment to the US and the EU, with places for a map -> data/grid-equipment-trade-v1.json

  python scripts/grid_equipment_trade.py

United States: Census port file (country of origin -> customs port), the same month as data/equipment-port-imports-v1.json,
and the sums must agree with that file. EU: Eurostat Comext, imports per EU country and partner, for the newest month that
every EU country has reported, and for the last full year.

Places: a country is marked at Natural Earth's label point. A port is marked at its town in the US Census list of places,
only when name and state match exactly; otherwise it has no point and is counted. A line joins two places. It is not the
route the goods took. Values are money, not numbers of transformers.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import time
import urllib.request
import zipfile
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

from equipment_port_imports_n53 import CODES
from world_data_centres import COUNTRIES, fetch

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/grid-equipment-trade-v1.json"
AGENT = "energy-map-build/1.0"
TOWNS = "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_place_national.zip"
CENSUS_COUNTRIES = "https://www.census.gov/foreign-trade/schedules/c/countrycodes.html"
COMEXT = "https://ec.europa.eu/eurostat/api/comext/dissemination/statistics/1.0/data/DS-045409"
EU = "AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK".split()
SAME = {"XS": "RS", "XI": "GB"}     # Eurostat's own codes for Serbia and Northern Ireland
NAMES = {"XC": "Ceuta", "XL": "Melilla", "BQ": "Bonaire, Sint Eustatius and Saba"}
LABELS = {"850421": "Liquid-filled transformers, up to 0.65 MVA", "850422": "Liquid-filled transformers, 0.65 to 10 MVA",
          "850423": "Large liquid-filled transformers, over 10 MVA", "850431": "Other transformers, up to 1 kVA",
          "850432": "Other transformers, 1 to 16 kVA", "850433": "Other transformers, 16 to 500 kVA",
          "850434": "Other transformers, over 500 kVA", "850440": "Converters of all kinds, also small chargers"}
# Census-designated places and incorporated places end with one of these words; the port list does not have them
SUFFIX = re.compile(r" (city and borough|consolidated government \(balance\)|metropolitan government \(balance\)|unified government \(balance\)|"
                    r"metro government \(balance\)|city \(balance\)|zona urbana|comunidad|municipality|borough|village|town|city|CDP)$")


def get(url: str, limit: int) -> bytes:
    for n in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=90) as r:
                b = r.read(limit + 1)
            if len(b) > limit:
                raise ValueError("The file is larger than expected: " + url)
            return b
        except OSError:
            if n == 2:
                raise
            time.sleep(10 * 2 ** n)
    raise RuntimeError("unreachable")


def us_pairs(lines, month: str) -> dict:
    """{hs6: {(country, port): USD}} from the fixed-width Census port file."""
    out = {c: defaultdict(int) for c in CODES}
    for raw in lines:
        code = raw[:6].decode("ascii")
        if code in out:
            country, port = raw[6:10].decode("ascii"), raw[10:14].decode("ascii")
            if raw[14:20].decode("ascii") != month:
                raise ValueError("A row is from another month")
            if country != "0000" and port != "0000":
                out[code][country, port] += int(raw[20:35])
    return out


def agree(pairs: dict, published: dict) -> None:
    """The pairs must add up to the totals we already publish, per country and per port."""
    for c in published["categories"]:
        for key, name, i in (("origins", "countryCode", 0), ("ports", "portCode", 1)):
            mine = defaultdict(int)
            for k, v in pairs[c["hs6"]].items():
                mine[k[i]] += v
            if dict(mine) != {g[name]: g["valueUSD"] for g in c[key]}:
                raise ValueError(f"{c['hs6']}: the {key} do not agree with the published file")


def iso_of(html: str) -> dict[str, str]:
    """Census country number -> two-letter code, from the Census page."""
    return dict(re.findall(r"<td[^>]*col2[^>]*>\s*(\d{4})\s*(?:</td>)?\s*<td[^>]*col3[^>]*>\s*([A-Z]{2})\b", html))


def town_points(text: str) -> dict[tuple[str, str], list[float] | None]:
    """(town, state) -> [lon, lat]. Two places with one name in one state give None: we do not guess which."""
    first = text.split("\n", 1)[0]
    rows = csv.DictReader(io.StringIO(text), delimiter="|" if "|" in first else "\t")
    out: dict = {}
    for r in rows:
        r = {k.strip(): (v or "").strip() for k, v in r.items() if k}
        key = (plain(SUFFIX.sub("", r["NAME"])), r["USPS"])
        out[key] = None if key in out else [round(float(r["INTPTLONG"]), 3), round(float(r["INTPTLAT"]), 3)]
    return out


def plain(s: str) -> str:
    s = re.sub(r"\bST\b\.?", "SAINT", re.sub(r"\bFT\b\.?", "FORT", s.upper().replace("\u00f1", "N").replace("\u00d1", "N")))
    return re.sub(r"[^A-Z0-9]+", " ", s).strip()


def port_point(label: str, towns: dict) -> list[float] | None:
    m = re.fullmatch(r"(.+), ([A-Z]{2})", label.strip())
    return towns.get((plain(m[1]), m[2])) if m else None


def country_points(doc: dict) -> dict[str, dict]:
    out = {}
    for f in doc["features"]:
        p = f["properties"]
        code = next((p[k] for k in ("ISO_A2", "ISO_A2_EH", "WB_A2") if re.fullmatch("[A-Z]{2}", p.get(k) or "")), None)
        if code and code not in out:
            out[code] = {"name": p["NAME_LONG"], "at": [round(p["LABEL_X"], 2), round(p["LABEL_Y"], 2)]}
    return out


def cube(d: dict):
    names = [sorted(ix, key=ix.get) for ix in (d["dimension"][i]["category"]["index"] for i in d["id"])]
    for k, v in d["value"].items():
        k, spot = int(k), {}
        for i, size, cats in reversed(list(zip(d["id"], d["size"], names))):
            spot[i] = cats[k % size]
            k //= size
        yield spot, v


def eu_rows(d: dict) -> tuple[dict[tuple[str, str], int], int]:
    """{(partner, EU country): EUR}, and the value whose country Eurostat does not give (codes QP to QZ: secret or not specified).
    The countries and that rest must add up to Eurostat's own sums for trade inside and outside the EU."""
    if d["dimension"]["flow"]["category"]["index"].keys() != {"1"}:
        raise ValueError("Not imports only")
    pairs, rest, total = defaultdict(int), 0, 0
    for s, v in cube(d):
        a, b = SAME.get(s["partner"], s["partner"]), s["reporter"]
        if b not in EU or v <= 0:
            continue
        if a in ("INT_EU27_2020", "EXT_EU27_2020"):
            total += v
        elif re.fullmatch("Q[P-Z]", a):
            rest += v
        elif re.fullmatch("[A-Z]{2}", a):
            pairs[a, b] += v
    if abs(sum(pairs.values()) + rest - total) > 100:
        raise ValueError(f"The countries do not add up to Eurostat's sum: {sum(pairs.values())} + {rest}, {total}")
    return dict(pairs), rest


def complete(d: dict) -> bool:
    """Trade with countries outside the EU is published first. A month counts only when all 27 have trade inside the EU too."""
    return bool(d.get("value")) and {s["reporter"] for s, v in cube(d) if s["partner"] == "INT_EU27_2020" and v > 0} >= set(EU)


def eu_ask(code: str, freq: str, period: str) -> dict:
    time.sleep(1)
    return fetch(f"{COMEXT}?format=JSON&product={code}&flow=1&indicators=VALUE_IN_EUROS&freq={freq}&time={period}")


def back(month: str, n: int) -> str:
    i = int(month[:4]) * 12 + int(month[5:7]) - 1 - n
    return f"{i // 12}-{i % 12 + 1:02d}"


def compact(pairs: dict) -> list[list]:
    return [[a, b, round(v)] for (a, b), v in sorted(pairs.items(), key=lambda x: (-x[1], x[0])) if v > 0]


def main() -> None:
    published = json.loads((ROOT / "data/equipment-port-imports-v1.json").read_text(encoding="utf-8"))
    labels = json.loads((ROOT / "data/census-trade-labels-v1.json").read_text(encoding="utf-8"))
    month = published["period"][:7]
    blob = get(published["source"], 60_000_000)
    if hashlib.sha256(blob).hexdigest() != published["sourceSha256"]:
        print("Note: the Census file has changed since our own file was made; the sums are checked below")
    with zipfile.ZipFile(io.BytesIO(blob)) as z, z.open(z.namelist()[0]) as f:
        us = us_pairs(f, month.replace("-", ""))
    agree(us, published)
    iso = iso_of(get(CENSUS_COUNTRIES, 2_000_000).decode("utf-8", "replace"))
    with zipfile.ZipFile(io.BytesIO(get(TOWNS, 9_000_000))) as z:
        towns = town_points(z.read(z.namelist()[0]).decode("utf-8-sig"))
    points = country_points(fetch(COUNTRIES))

    this = datetime.now(timezone.utc).strftime("%Y-%m")
    for n in range(1, 8):       # the newest complete month, seen on the broad converter group
        eu_month = back(this, n)
        d = eu_ask("850440", "M", eu_month)
        if complete(d):
            break
    else:
        raise SystemExit("No complete EU month found. The published file is kept.")
    year = str(int(eu_month[:4]) - 1)
    updated, groups = d["updated"], []
    for code in CODES:
        (m, m_rest), (y, y_rest) = eu_rows(eu_ask(code, "M", eu_month)), eu_rows(eu_ask(code, "A", year))
        groups.append({"hs6": code, "label": LABELS[code],
                       "us": compact({(iso.get(a, a), p): v for (a, p), v in us[code].items()}),
                       "euMonth": compact(m), "euYear": compact(y), "euMonthNoCountry": round(m_rest), "euYearNoCountry": round(y_rest)})
    used_ports = sorted({r[1] for g in groups for r in g["us"]})
    used = sorted({r[0] for g in groups for k in ("us", "euMonth", "euYear") for r in g[k]} | set(EU) | {"US"})
    ports = {p: {"name": labels["ports"].get(p), "at": port_point(labels["ports"].get(p) or "", towns)} for p in used_ports}
    names = {v: labels["countries"].get(k) for k, v in iso.items()}
    countries = {c: points.get(c) or {"name": NAMES.get(c) or names.get(c), "at": None} for c in used}
    total = sum(r[2] for g in groups for r in g["us"])
    placed = sum(r[2] for g in groups for r in g["us"] if ports[r[1]]["at"])
    doc = {"schemaVersion": 1, "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "note": "Reported import values, not numbers of transformers and not orders. A line joins two places; it is not the route. "
                   "Goods with no value in a period are left out, which is not proof that nothing was sold.",
           "us": {"period": month, "currency": "USD", "source": published["source"], "sourceName": "U.S. Census Bureau, port imports",
                  "license": "Public domain (work of the US government)", "from": "country of origin", "to": "customs port, also airports and land borders",
                  "valueAtPortsWithPointPct": round(100 * placed / total, 1)},
           "eu": {"month": eu_month, "year": year, "currency": "EUR", "source": COMEXT, "sourceName": "Eurostat, Comext (DS-045409)", "updated": updated,
                  "license": "Reuse allowed with credit to Eurostat (Commission Decision 2011/833/EU)",
                  "from": "country of origin for goods from outside the EU; for trade inside the EU, the EU country it was sent from",
                  "to": "EU country that reported the import"},
           "places": {"countries": "Natural Earth 5.1.2, label points (public domain)", "ports": "U.S. Census Bureau, 2025 Gazetteer: the town, not the quay",
                      "portsWithoutPoint": sum(not p["at"] for p in ports.values())},
           "rowFields": ["from", "to", "value"], "countries": countries, "ports": ports, "groups": groups}
    check(doc)
    OUT.write_text(text_of(doc), encoding="utf-8", newline="\n")
    print(month, eu_month, year, len(countries), "countries,", len(ports), "ports,", doc["places"]["portsWithoutPoint"], "without point,",
          doc["us"]["valueAtPortsWithPointPct"], "% of value placed;", OUT.stat().st_size, "bytes")


def check(d: dict) -> None:
    if len(d["groups"]) != len(CODES):
        raise ValueError("A group is missing")
    for g in d["groups"]:
        for key, least in (("us", 40), ("euMonth", 40), ("euYear", 100)):
            rows = g[key]
            if len(rows) < least or len({(a, b) for a, b, _ in rows}) != len(rows):
                raise ValueError(f"{g['hs6']} {key}: too few rows ({len(rows)}), or one twice")
            for a, b, v in rows:
                if a not in d["countries"] or b not in (d["ports"] if key == "us" else EU) or not isinstance(v, int) or v <= 0:
                    raise ValueError(f"{g['hs6']} {key}: bad row {a} {b} {v}")
    for p in [*d["countries"].values(), *d["ports"].values()]:
        if p["at"] and not (-180 <= p["at"][0] <= 180 and -90 <= p["at"][1] <= 90):
            raise ValueError("A place is outside the world")


def text_of(d: dict) -> str:
    """Readable JSON with one group per line."""
    short = {k: v for k, v in d.items() if k != "groups"}
    groups = ",\n".join(json.dumps(g, ensure_ascii=False, separators=(",", ":")) for g in d["groups"])
    return json.dumps(short, ensure_ascii=False, separators=(",", ":"))[:-1] + ',\n"groups":[\n' + groups + "\n]}\n"


if __name__ == "__main__":
    main()
