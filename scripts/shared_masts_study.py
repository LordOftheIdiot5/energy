"""Study only: Nordic lines that carry several voltages on the same masts, today's rule against the new one, and against ENTSO-E's figures.
Usage: python shared_masts_study.py --repo checkout-with-the-repair --work folder --out folder"""
import argparse
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

ap = argparse.ArgumentParser()
for x in ("repo", "work", "out"):
    ap.add_argument("--" + x, required=True)
a = ap.parse_args()
sys.path.insert(0, a.repo + "/scripts")
import nordic_power as n  # noqa: E402
from europe_real_study import INVENTORY, km  # noqa: E402
from shapely import STRtree  # noqa: E402
from shapely.geometry import Point, shape  # noqa: E402

work, out = Path(a.work), Path(a.out)
out.mkdir(parents=True, exist_ok=True)
got = n.latest(work)
raw = Path(got["raw"])
if not raw.exists():
    n.pull(got["release"], raw)
borders = json.loads(n.save("https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson", work / "b.geojson").read_text(encoding="utf-8"))["features"]
names, parts = [], []
for f in borders:
    g = shape(f["geometry"]).buffer(0)
    for p in getattr(g, "geoms", [g]):
        names.append(f["properties"]["ADM0_A3"])
        parts.append(p)
tree = STRtree(parts)
TWO = {"NOR": "NO", "SWE": "SE", "FIN": "FI", "DNK": "DK", "ALD": "FI"}


def land(x, y):
    i = tree.query_nearest(Point(x, y), max_distance=0.5, all_matches=False)
    return TWO.get(names[i[0]]) if len(i) else None


def step(k):
    return 380 if k >= 380 else 220 if k < 275 and k >= 200 else 300 if k >= 275 else 110 if k >= 100 else 45


tab, ways = defaultdict(Counter), []
for r in n.rows(raw):
    kv = n.voltages(r["voltage"])
    if r["class"] == "substation" or not kv or kv[0] < n.MIN_KV or not n.alternating(r["frequency"]) or kv[0] > 430 or kv[0] in n.DIRECT:
        continue
    g = shape(json.loads(r["g"]))
    old = n.circuits(r["circuits"], r["cables"])
    new, others, known = n.at_the_top(r["voltage"], r["circuits"], r["cables"])
    for p in getattr(g, "geoms", [g]):
        if p.geom_type != "LineString":
            continue
        c = list(p.coords)
        m = c[len(c) // 2]
        t = tab[(land(*m[:2]), step(kv[0]))]
        d = km([q[:2] for q in c])
        t["ways"] += 1
        t["route"] += d
        t["old"] += d * old
        t["new"] += d * new
        # the most there can be at the top: every other voltage has one circuit at least
        t["most"] += d * (new if known else max(1, old - len(kv) + 1))
        if others:
            t["shared ways"] += 1
            t["shared km"] += d
            t["not told ways"] += not known
            t["not told km"] += d * (not known)
            if old > new:
                t["too many ways"] += 1
                t["too many km"] += d
                ways.append({"id": r["id"], "name": r["name"], "operator": r["operator"], "voltage": r["voltage"], "circuits": r["circuits"], "cables": r["cables"], "class": r["class"], "old": old, "new": new, "known": known, "km": round(d, 2), "land": land(*m[:2]), "at": [round(m[0], 4), round(m[1], 4)]})
known = {}
with open(n.save(INVENTORY, work / "inventory.csv"), encoding="utf-8-sig", newline="") as f:
    for r in csv.DictReader(f):
        s = {"ACL_110kV_220kV": 110, "ACL_220kV": 220, "ACL_275kV": 300, "ACL_380_400kV": 380, "ACC_220kV_380kV": 0, "ACC_Over_380kV": 0}.get(r["Category"])
        if s and r["LengthOfCircuits"]:
            known[(r["Country"], s)] = float(r["LengthOfCircuits"])
lines = ["| Land | kV | Pieces | On shared masts | km shared | of these not told | Too many circuits: pieces | km | Circuit km old | new | at most | Official |", "|" + "---|" * 12]
for (c, s), t in sorted(tab.items(), key=lambda x: (str(x[0][0]), -x[0][1])):
    if c:
        lines.append(f"| {c} | {s} | {t['ways']} | {t['shared ways']} | {t['shared km']:.0f} | {t['not told ways']} | {t['too many ways']} | {t['too many km']:.0f} | {t['old']:.0f} | {t['new']:.0f} | {t['most']:.0f} | {known.get((c, s), '')} |")
(out / "shared.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
(out / "ways.json").write_text(json.dumps(sorted(ways, key=lambda w: -w["km"]), ensure_ascii=False, indent=0), encoding="utf-8")
print("\n".join(lines))
sys.argv = ["x"]
raise SystemExit(n.main(["--latest", str(work), "--out", a.repo + "/data/world-map/nordic-power-v1.json", "--report", str(out / "report.md")]) or __import__("shutil").copy(a.repo + "/data/world-map/nordic-power-v1.json", out) and 0)
