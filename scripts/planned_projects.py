"""What is being built or planned in the Norwegian grid and in water power, one row per project, for near.html.

Open sources of NVE, the Norwegian Water Resources and Energy Directorate:
  licence cases   lines and stations that are not built (map service NettanleggKonsesjon). Many pieces share one case, so a case is one row here
  grid plans      what the grid companies have told NVE that they mean to build (map service PlanNettv3, layer "Tiltak")
  water power     stations that are not built, from data/nve-projects-v1.json, which Fetch keeps up to date
  website's list  the numbers of the cases that have a page on nve.no, asked for the way the list there asks when a visitor exports it. The map service
                  has cases without a page, most of them permissions from before 2024: those get no link, and near.html says so

Terms: NVE's page on open data (nve.no/om-nve/apne-data-og-api-fra-nve, read 24 December 2026) puts its data under NLOD, the Norwegian licence for open
public data, "as is": name the source, say what was changed. Norway's catalogue of map data (geonorge.no) gives NLOD for "NVE Atlas", which shows both
layers, and for the register of water power, built and not built. It has no entry of its own for these two layers.

Never read: the names, telephones and email addresses of contact people and the initials of case workers. An owner is only kept when it is a company or a
public body; private people own some small plants, and their names are left out. The free text of the plans is not read either, since it can hold names.
The website's list comes with names; only the type and the number of each case are kept from it.

Left out, and counted: refused, withdrawn, paused, other decisions, pieces without a case, and cases whose plan the grid company has ended.
Usage: python scripts/planned_projects.py [--saved folder] [--out file] [--accept]
  The last good file stays if NVE does not answer whole, or if more than a tenth of the projects would go (--accept takes it anyway).
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/planned-near-v1.json"
BASE = "https://gis3.nve.no/map/rest/services/Mapservices/"
CASE = "saksID,saksTittel,konsesjonsStatus,konsesjonsStatusDato,tiltakshaver,anleggsNavn,alternativ,spenning_Kv,objektType"
LAYERS = {
    "lines": ("NettanleggKonsesjon/MapServer/0", CASE, 1500),
    "stations": ("NettanleggKonsesjon/MapServer/1", CASE, 300),
    "plans": ("PlanNettv3/MapServer/2", "Id,Navn,EierSelskapsnavn,Status,KonsesjonsakId,Spenningsnivaa,ForventetOppstartGjennomforingsfase,ForventetOppstartAvslutningsfaseMin,ForventetOppstartAvslutningsfaseMax,SistOppdatertDato", 250),
}
# the step a project has reached, the nearest to a finished one first
STEPS = ["building", "granted", "decided", "applied", "early"]
GRID = {11: ("granted", "Permission given"), 20: ("granted", "Permission given, then its terms were changed"),
        18: ("decided", "Decision stands after an appeal"), 19: ("decided", "Decision kept by the ministry after an appeal"),
        14: ("applied", "With the ministry for a decision"), 15: ("applied", "Decision appealed"), 16: ("applied", "Appeal is with the ministry"),
        5: ("applied", "Open for comments"), 7: ("applied", "Applied for"), 2: ("early", "Early notice"), 6: ("early", "Being studied before an application")}
PLAN = {"Gjennomføringsfase": ("building", "Being carried out"), "Avslutningsfase": ("building", "Being finished"), "Planleggingsfase": ("early", "Being planned"), "Ikke påbegynt": ("early", "Not started")}
WATER = {5: ("granted", "Permission given"), 4: ("applied", "Waiting for a decision"), 2: ("applied", "Applied for"), 1: ("early", "Early notice")}
COMPANY = re.compile(r"(^|[\s(])(AS|A/S|ASA|SA|SF|KF|HF|IKS|DA|ANS|KS|BA|AB|GMBH|NUF|FKF|LTD|FYLKESKOMMUNE|KOMMUNE)([\s).]|$)|^(STATKRAFT|DIREKTORATET|NORGES VASSDRAGS)", re.I)
OLD = re.compile(r"drift av eksisterende|\b(fornyet|fornyelse|videre drift)\b", re.I)      # a new permission for something that already stands
STAMP = "%Y-%m-%d"


def ask(url: str) -> dict:
    for turn in range(3):
        try:
            d = json.loads(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "NordlEnergy/1"}), timeout=60).read())
            if isinstance(d, dict) and "error" in d:
                raise OSError(str(d["error"])[:200])
            return d
        except (OSError, ValueError):
            if turn == 2:
                raise
            time.sleep(5 * (turn + 1))


def layer(name: str, saved: Path | None = None) -> list[dict]:
    """A whole layer, page by page in a fixed order, and only when it is as many as NVE says."""
    if saved and (saved / f"{name}.json").exists():
        return json.loads((saved / f"{name}.json").read_text(encoding="utf-8"))
    path, fields, least = LAYERS[name]
    order = next(f["name"] for f in ask(f"{BASE}{path}?f=json")["fields"] if f["type"] == "esriFieldTypeOID")
    query = lambda **q: ask(f"{BASE}{path}/query?" + urllib.parse.urlencode({"f": "json", "where": "1=1", **q}))
    want, out = query(returnCountOnly="true")["count"], []
    while len(out) < want:
        page = query(outFields=fields, orderByFields=order, returnGeometry="true", outSR=4326, geometryPrecision=5, resultOffset=len(out), resultRecordCount=500)["features"]
        if not page:
            break
        out += page
    if len(out) != want or want < least:
        raise ValueError(f"{name}: {len(out)} of {want} came, at least {least} were expected")
    if saved:
        saved.mkdir(parents=True, exist_ok=True)
        (saved / f"{name}.json").write_text(json.dumps(out), encoding="utf-8")
    return out


def on_website(saved: Path | None = None) -> dict | None:
    """The numbers of the cases with a page on nve.no, grid (A) and water (V) apart, since the two are numbered on their own. None when it does not answer:
    then no case gets a link of its own, rather than one that may lead nowhere."""
    if saved and (saved / "website.json").exists():
        return {k: set(v) for k, v in json.loads((saved / "website.json").read_text(encoding="utf-8")).items()}
    q = {"filterText": "", "type": "0", "caseType": "00", "pageNumber": 1, "pageSize": 100000, "sortBy": "name", "sortDir": "ASC", "county": "00", "municipality": "00", "stadium": 0, "size": "0", "progress": 0}
    try:
        d = ask("https://www.nve.no/umbraco/api/license/getall?" + urllib.parse.urlencode(q))
        out = {k: {int(x["SoknadId"]) for x in d["Licenses"] if str(x["Type"]).startswith(k)} for k in "AV"}
        if d["TotalCount"] != len(d["Licenses"]) or len(out["A"]) < 1000 or len(out["V"]) < 5000:
            raise ValueError(f"the website's list is not whole: {len(d['Licenses'])} of {d['TotalCount']}")
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"nve.no's own list was not read ({type(e).__name__}: {str(e)[:120]}); no case gets a link", file=sys.stderr)
        return None
    if saved:
        (saved / "website.json").write_text(json.dumps({k: sorted(v) for k, v in out.items()}), encoding="utf-8")
    return out


def links(rows: list, website: dict | None) -> None:
    """Keep the link to a case only when nve.no has a page for it: page is False when it has none, None when we could not ask."""
    for r in rows:
        if r["of"] == "plan":
            continue
        kind, number = ("V", int(re.search(r"id=(\d+)", r["link"])[1])) if r["of"] == "water" else ("A", int(r["id"][1:]))
        r["case"] = number
        r["page"] = None if website is None else number in website[kind]
        if not r["page"]:
            del r["link"]


def owner(name) -> str:
    """The owner when it is a company or a public body, else ''."""
    name = " ".join((name or "").split())
    if not COMPANY.search(name):
        return ""
    return re.sub(r"\w[\w'’]*", lambda m: m[0] if m[0] in ("AS", "ASA", "SA", "SF", "KF", "HF", "IKS", "DA", "ANS", "KS", "BA", "NUF", "FKF", "BKK", "NTE") else m[0].lower() if m[0] == "OG" else m[0].capitalize(), name) if name.isupper() else name


def day(ms) -> str:
    return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime(STAMP) if ms else ""


def far(a, b) -> float:      # km, near enough inside Norway
    return math.hypot((a[0] - b[0]) * 111.32 * math.cos(math.radians((a[1] + b[1]) / 2)), (a[1] - b[1]) * 110.57)


def slim(path: list, km: float) -> list:
    """The path with fewer points, never more than km away from the old one."""
    if len(path) < 3:
        return path
    keep, todo = {0, len(path) - 1}, [(0, len(path) - 1)]
    while todo:
        i, j = todo.pop()
        worst, at = 0, None
        for k in range(i + 1, j):
            d = off(path[k], path[i], path[j])
            if d > worst:
                worst, at = d, k
        if worst > km:
            keep.add(at)
            todo += [(i, at), (at, j)]
    return [path[k] for k in sorted(keep)]


def off(p, a, b) -> float:      # km from p to the piece a-b
    kx = 111.32 * math.cos(math.radians(p[1]))
    ax, ay, bx, by = (a[0] - p[0]) * kx, (a[1] - p[1]) * 110.57, (b[0] - p[0]) * kx, (b[1] - p[1]) * 110.57
    dx, dy = bx - ax, by - ay
    t = max(0, min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) if dx or dy else 0
    return math.hypot(ax + t * dx, ay + t * dy)


def flat(path: list) -> list:
    """[lon, lat, lon, lat...] in thousandths of a degree, about 100 m."""
    out = []
    for p in path:
        q = [round(p[0] * 1000), round(p[1] * 1000)]
        if out[-2:] != q:
            out += q
    return out


class Standing:
    """The lines and substations of 45 kV and more that our map already has."""

    def __init__(self, power: dict):
        self.grid, self.yards = defaultdict(list), defaultdict(list)
        for kv, _, _, x, y, *steps in power["lines"]:
            p = [x / 1e4, y / 1e4]
            for i in range(0, len(steps), 2):
                q = [p[0] + steps[i] / 1e4, p[1] + steps[i + 1] / 1e4]
                n = max(1, math.ceil(far(p, q) / 2))
                for c in {self.cell([p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n]) for k in range(n + 1)}:
                    self.grid[c].append((kv, p, q))
                p = q
        for s in power["stations"]:
            self.yards[self.cell(s)].append(s)

    @staticmethod
    def cell(p):
        return math.floor(p[0] * 20), math.floor(p[1] * 40)

    def around(self, table, p):
        x, y = self.cell(p)
        return (v for i in (-1, 0, 1) for j in (-1, 0, 1) for v in table.get((x + i, y + j), ()))

    def line(self, p, kv) -> bool:
        return any(abs(k - kv) <= .1 * kv and off(p, a, b) < .1 for k, a, b in self.around(self.grid, p))

    def yard(self, p) -> bool:
        return any(far(p, s) < .2 for s in self.around(self.yards, p))

    def share(self, pieces: list) -> int | None:
        """How much of the length runs where a line of the same voltage already stands, in percent; None when nothing can be compared."""
        there = whole = 0
        for kv, path in pieces:
            if not kv or kv < 45:
                continue
            for a, b in zip(path, path[1:]):
                km = far(a, b)
                n = max(1, round(km / .2))
                hit = sum(self.line([a[0] + (b[0] - a[0]) * (k + .5) / n, a[1] + (b[1] - a[1]) * (k + .5) / n], kv) for k in range(n))
                whole, there = whole + km, there + km * hit / n
        return round(100 * there / whole) if whole else None


def grid_cases(lines, stations, plans, standing) -> tuple[list, Counter]:
    left, cases = Counter(), defaultdict(lambda: ([], []))
    for n, rows in enumerate((lines, stations)):
        for r in rows:
            a = r["attributes"]
            if a["saksID"] is None or a["konsesjonsStatus"] is None:
                left["pieces without a case"] += 1
            else:
                cases[a["saksID"]][n].append(r)
    linked = defaultdict(list)
    for p in plans:
        if p["attributes"]["KonsesjonsakId"]:
            linked[p["attributes"]["KonsesjonsakId"]].append(p["attributes"])
    out = []
    for number, (wires, yards) in cases.items():
        rows = wires + yards
        a = max((r["attributes"] for r in rows), key=lambda a: a["konsesjonsStatusDato"] or 0)
        if a["konsesjonsStatus"] not in GRID:
            left["cases refused, withdrawn, paused or with another decision"] += 1
            continue
        mine = linked.get(number, [])
        if mine and all(p["Status"] == "Avsluttet" for p in mine):
            left["cases whose plan the grid company has ended"] += 1
            continue
        step, words = GRID[a["konsesjonsStatus"]]
        doing = [p for p in mine if PLAN.get(p["Status"], ("",))[0] == "building"]
        if doing and step in ("granted", "decided"):
            step, words = "building", "Being carried out, says the grid company"
        paths = [(r["attributes"]["spenning_Kv"], path) for r in wires for path in (r.get("geometry") or {}).get("paths", []) if len(path) > 1]
        spots = [[r["geometry"]["x"], r["geometry"]["y"]] for r in yards if isinstance((r.get("geometry") or {}).get("x"), (int, float))]
        if not paths and not spots:
            left["cases without a place"] += 1
            continue
        title = " ".join((a["saksTittel"] or a["anleggsNavn"] or "").split())
        row = {"id": f"G{number}", "of": "grid", "name": title or f"Case {number}", "step": step, "status": words, "since": day(a["konsesjonsStatusDato"]), "owner": owner(a["tiltakshaver"]),
               "kv": sorted({round(v, 1) for r in rows if (v := r["attributes"]["spenning_Kv"]) and 0 < v < 1500}, reverse=True)[:4],
               "has": [k for k, there in (("line", any(r["attributes"]["objektType"] in ("Luftledning", "Hengekabel", None) for r in wires)), ("cable", any(r["attributes"]["objektType"] == "Jordkabel" for r in wires)),
                                          ("sea cable", any(r["attributes"]["objektType"] == "Sjøkabel" for r in wires)), ("station", bool(yards))) if there],
               "link": f"https://www.nve.no/konsesjon/konsesjonssaker/konsesjonssak?id={number}&type=A-1", "at": [flat(slim(p, .1)) for _, p in paths] + [flat([s]) for s in spots]}
        if len({str(r["attributes"]["alternativ"]).strip() for r in wires if r["attributes"]["alternativ"] not in (None, "", " ")}) > 1:
            row["routes"] = True
        years = [y for p in mine if p["Status"] != "Avsluttet" for y in (p["ForventetOppstartAvslutningsfaseMin"], p["ForventetOppstartAvslutningsfaseMax"]) if y]
        if years:
            row["ready"] = [min(years), max(years)]
        if step in ("building", "granted", "decided"):      # permission can be for something that stands: compare with the map
            row["stands"] = standing.share(paths) if paths else (100 if all(standing.yard(s) for s in spots) else 0) if row["kv"] and row["kv"][0] >= 45 else None
            if OLD.search(title):
                row["old"] = True
        out.append(row)
    return out, left


def plan_rows(plans, cases: set) -> tuple[list, Counter]:
    left, out = Counter(), []
    for p in plans:
        a, rings = p["attributes"], (p.get("geometry") or {}).get("rings", [])
        if a["Status"] not in PLAN:
            left["grid companies' plans that have ended"] += 1
        elif f"G{a['KonsesjonsakId']}" in cases:
            left["plans shown as their licence case"] += 1
        elif not rings:
            left["plans without a place"] += 1
        else:
            step, words = PLAN[a["Status"]]
            years = [y for y in (a["ForventetOppstartAvslutningsfaseMin"], a["ForventetOppstartAvslutningsfaseMax"]) if y]
            out.append({"id": f"P{a['Id']}", "of": "plan", "name": " ".join((a["Navn"] or "").split()), "step": step, "status": words, "since": day(a["SistOppdatertDato"]), "owner": owner(a["EierSelskapsnavn"]),
                        "kv": [a["Spenningsnivaa"]] if a["Spenningsnivaa"] else [], "has": [], "link": "https://plannett.nve.no/nettplaner", "area": [flat(slim(r, .2)) for r in rings],
                        **({"ready": [min(years), max(years)]} if years else {})})
    return out, left


def water_rows(register: dict, running: list) -> tuple[list, Counter]:
    left, out = Counter(), []
    plain = lambda s: re.sub(r"\W|kraftverk|kraftstasjon|minikraftverk|mikro|mini", "", (s or "").lower())
    near = defaultdict(list)
    for p in running:
        near[plain(p[3])].append(p)
    for r in register["rows"]:
        if r["konsesjonStatus"] not in WATER:
            left["water power refused, dropped, not needing a licence, or with an unclear status"] += 1
        elif plain(r["vannkraftStasjonNavn"]) and any(far(r["geometry"], p) < 5 for p in near[plain(r["vannkraftStasjonNavn"])]):
            left["water power that already runs under the same name"] += 1
        else:
            step, words = WATER[r["konsesjonStatus"]]
            out.append({"id": f"W{r['id']}", "of": "water", "name": " ".join((r["vannkraftStasjonNavn"] or "Water power station").split()), "step": step, "status": words, "since": day(r["konsesjonStatusDato"]),
                        "owner": owner(r.get("vannkraftverkEier")), "kv": [], "mw": r.get("maksYtelse_MW") or None, "has": [], "place": r.get("kommuneNavn") or "",
                        "link": f"https://www.nve.no/konsesjon/konsesjonssaker/konsesjonssak?id={r['kdbNr']}&type=V-1", "at": [flat([r["geometry"]])]})
    return out, left


def document(lines, stations, plans, register, power, small, now: datetime, website: dict | None = None) -> dict:
    grid, a = grid_cases(lines, stations, plans, Standing(power))
    plan, b = plan_rows(plans, {r["id"] for r in grid})
    water, c = water_rows(register, small["plants"])
    rows = sorted(grid + plan + water, key=lambda r: r["id"])
    if len({r["id"] for r in rows}) != len(rows):
        raise ValueError("Two projects have the same number")
    links(rows, website)
    return {"schemaVersion": 1, "generated": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "source": f"NVE, licence cases and grid plans ({now:{STAMP}}), and water power not built ({register['generated'][:10]})", "license": "NLOD 1.0", "licenseUrl": "https://data.norge.no/nlod/no/1.0",
            "changed": "Nordl put the pieces of each case together, made the lines simpler (100 m) and left out private people's names.",
            "leftOut": dict(sorted((a + b + c).items())), "form": "at: lines and points, area: outlines; lon, lat, lon, lat... in thousandths of a degree. stands: percent of the route where our map already has a line of that voltage. page: whether nve.no shows the case, null when we could not ask",
            "projects": rows}


def places() -> dict:
    """Norway's municipalities with a point inside each, so that a place can be chosen without sending it anywhere. They change about once a year."""
    rows = [[k["kommunenavnNorsk"], c["fylkesnavn"], *(round(v, 3) for v in k["punktIOmrade"]["coordinates"])] for c in ask("https://ws.geonorge.no/kommuneinfo/v1/fylkerkommuner") for k in c["kommuner"]]
    if not 300 < len(rows) < 450:
        raise ValueError(f"{len(rows)} municipalities")
    return {"schemaVersion": 1, "source": "Kartverket, municipalities", "license": "CC BY 4.0", "placeFields": ["name", "county", "lon", "lat"], "places": sorted(rows)}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--saved")
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--accept", action="store_true")
    ap.add_argument("--places", action="store_true", help="only read the municipalities again")
    a = ap.parse_args(argv)
    if a.places:
        (ROOT / "data/norway-places-v1.json").write_bytes((json.dumps(places(), ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
        return 0
    saved, load = Path(a.saved) if a.saved else None, lambda p: json.loads((ROOT / p).read_text(encoding="utf-8"))
    d = document(*(layer(n, saved) for n in LAYERS), load("data/nve-projects-v1.json"), load("data/world-map/nordic-power-v1.json"), load("data/world-map/norway-small-hydro-v1.json"), datetime.now(timezone.utc), on_website(saved))
    old = json.loads(Path(a.out).read_text(encoding="utf-8")) if Path(a.out).exists() else None
    kinds = lambda d: Counter(r["of"] for r in d["projects"])
    if old and not a.accept:
        less = [f"{k} {n} to {kinds(d)[k]}" for k, n in kinds(old).items() if kinds(d)[k] < .9 * n]
        if less:
            raise SystemExit(f"Too many projects would go ({'; '.join(less)}). The last file is kept.")
    Path(a.out).write_bytes((json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
    print(dict(kinds(d)), dict(Counter(r["step"] for r in d["projects"])), d["leftOut"], "without a page at nve.no:", dict(Counter(r["of"] for r in d["projects"] if r.get("page") is False)), Path(a.out).stat().st_size, "bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
