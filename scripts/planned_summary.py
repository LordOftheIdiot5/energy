"""The figures of the Planned projects page, counted from the two registers at each site build. Nothing here is typed in.

Norway: NVE's register of water power cases. A station can stand in it more than once, so it counts once per case, name and status.
Pumps have a minus size; they are counted, and their size is in no sum. Britain: the Renewable Energy Planning Database (REPD).
Its storage (batteries, pumped water) and what makes power are never added together, and neither are the two countries.
"Old" is measured from the date of the register, not from today: a Norwegian decision or application of more than five years, a
British entry nobody updated for two years. Old says nothing about whether the project goes on; the page says so."""
import json, math
from datetime import datetime, timezone
from pathlib import Path

YEARS_NO, YEARS_GB = 5, 2
# NVE's own list (domain dKonsesjonStatus_NVE of the source layer), read 25 December 2026: code -> (NVE's word, ours)
CODES = {0: ("Trukket/henlagt sak", "Withdrawn or dropped"), 1: ("Melding", "Notice of a plan"), 2: ("Konsesjon søkt", "Licence applied for"),
         3: ("Søknad på høring", "Application out for comments"), 4: ("Innstilling", "Recommendation made"), 5: ("Gitt konsesjon", "Permission given"),
         6: ("Konsesjon avslått", "Refused"), 7: ("Rest", "Other, status unclear"), 8: ("Vernet", "Protected river"), 9: ("Under bygging", "Being built"),
         10: ("Utbygd", "Built"), 11: ("Utkast søknad", "Draft application"), 12: ("Konsesjonspliktvurdering", "NVE looks at whether a licence is needed"),
         13: ("Vedtatt konsesjonsfritt", "No licence needed"), 14: ("Vedtatt konsesjonspliktig", "A licence is needed"), 15: ("Revidert konsesjon", "Licence revised"),
         21: ("Mottatt klage på gitt konsesjon", "Permission, with a complaint"), 22: ("Mottatt klage på avslått konsesjon", "Refusal, with a complaint"),
         23: ("Klage på gitt konsesjon sendt ED", "Permission, complaint at the ministry"), 24: ("Klage på avslått konsesjon sendt ED", "Refusal, complaint at the ministry"),
         25: ("Endelig konsesjon gitt etter behandling i ED", "Permission given by the ministry"), 26: ("Endelig avslag etter behandling i ED", "Refused by the ministry"),
         27: ("Saker etter havenergiloven", "Offshore energy case"), 30: ("Nedlagt", "Closed down"), 31: ("Stilt i bero av eier", "Paused by the owner"), 32: ("Stilt i bero av NVE", "Paused by NVE")}
NOTICE, DRAFT, WAITING, GIVEN, REFUSED, BUILDING = (1,), (11,), (2, 3, 4), (5, 15, 25), (6, 26), (9,)
STORAGE = {"Battery", "Pumped Storage Hydroelectricity", "Compressed Air Energy Storage", "Liquid Air Energy Storage", "Flywheels"}
HYDROGEN = {"Hydrogen"}       # makes a fuel, not power
GB = {"building": ("Under Construction",), "permission": ("Awaiting Construction",), "waiting": ("Application Submitted", "Appeal Lodged")}


def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def day(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc).date().isoformat() if num(ms) else ""


def years_before(iso, n):
    return f"{int(iso[:4]) - n}{iso[4:]}"


def stations(rows):
    """One row per station, case and status; the newest date stays."""
    out = {}
    for r in sorted(rows, key=lambda r: r.get("konsesjonStatusDato") or 0):
        out[r.get("kdbNr") or r["id"], str(r.get("vannkraftStasjonNavn") or r["id"]).lower().strip(), r.get("konsesjonStatus")] = r
    return list(out.values())


def group(rows, top=3):
    all_ = stations(rows)
    size = lambda r: r.get("maksYtelse_MW") if num(r.get("maksYtelse_MW")) else 0
    big = sorted((r for r in all_ if size(r) > 0), key=lambda r: (-size(r), r["id"]))
    return {"stations": len(all_), "withSize": len(big), "mw": round(sum(size(r) for r in big), 1), "pumps": sum(size(r) < 0 for r in all_),
            "largest": [{"name": r.get("vannkraftStasjonNavn"), "mw": size(r), "place": r.get("kommuneNavn"), "date": day(r.get("konsesjonStatusDato"))} for r in big[:top]]}


def norway(doc):
    rows, as_of = doc["rows"], doc["generated"][:10]
    cut, year = years_before(as_of, YEARS_NO), as_of[:4]
    pick = lambda codes, test=lambda d: True: group([r for r in rows if r.get("konsesjonStatus") in codes and test(day(r.get("konsesjonStatusDato")))])
    codes = sorted({r.get("konsesjonStatus") for r in rows if type(r.get("konsesjonStatus")) is int})
    return {"asOf": as_of, "cut": cut, "year": year, "years": YEARS_NO,
            "waiting": pick(WAITING, lambda d: d >= cut), "waitingOld": pick(WAITING, lambda d: d < cut),
            "given": pick(GIVEN, lambda d: d >= cut), "givenOld": pick(GIVEN, lambda d: d < cut),
            "givenYear": pick(GIVEN, lambda d: d[:4] == year), "refusedYear": pick(REFUSED, lambda d: d[:4] == year),
            "notice": pick(NOTICE), "draft": pick(DRAFT), "building": pick(BUILDING),
            "codes": [{"code": c, "nve": CODES.get(c, ("Code %d" % c,) * 2)[0], "name": CODES.get(c, ("Code %d" % c,) * 2)[1], **pick((c,))} for c in codes],
            "source": doc["source"], "license": doc["license"], "attribution": "NVE"}


def projects(rows):
    """One row per name, kind and place."""
    out = {}
    for r in sorted(rows, key=lambda r: r.get("updated") or ""):
        out[r["name"].lower().strip(), r["technology"], tuple(round(g, 3) for g in r["geometry"])] = r
    return list(out.values())


def count(rows, top=3):
    mw = lambda r: r["reported_mw"] if num(r.get("reported_mw")) and r["reported_mw"] > 0 else 0
    kind = lambda r: "storage" if r["technology"] in STORAGE else "hydrogen" if r["technology"] in HYDROGEN else "power"
    out = {"projects": len(rows), "noSize": sum(not mw(r) for r in rows)}
    for k in ("power", "storage", "hydrogen"):
        q = [r for r in rows if kind(r) == k]
        out[k] = {"projects": len(q), "mw": round(sum(mw(r) for r in q), 1)}
    big = sorted((r for r in rows if mw(r)), key=lambda r: (-mw(r), r["id"]))[:top]
    return {**out, "largest": [{"name": r["name"], "kind": r["technology"], "mw": mw(r), "updated": r.get("updated")} for r in big]}


def britain(doc):
    rows = doc["rows"]
    cut = years_before(doc["release"] + "-01", YEARS_GB)
    out = {"release": doc["release"], "published": doc["published"], "cut": cut, "years": YEARS_GB, "outside": doc["counts"].get("outside_great_britain")}
    kinds = {}
    for name, status in GB.items():
        q = projects([r for r in rows if r["status_short"] in status])
        new, old = [r for r in q if (r.get("updated") or "") >= cut], [r for r in q if (r.get("updated") or "") < cut]
        out[name], out[name + "Old"] = count(new), count(old, 5)
        for r in new:
            kinds.setdefault(r["technology"], {}).setdefault(name, []).append(r)
    if not all(out[n]["projects"] for n in GB):
        raise ValueError("REPD stage missing: the status names may have changed")
    out["kinds"] = sorted(({"kind": k, **{n: {"projects": len(v.get(n, [])), "mw": round(sum(r["reported_mw"] for r in v.get(n, []) if num(r.get("reported_mw"))), 1)} for n in GB}}
                           for k, v in kinds.items()), key=lambda r: -sum(r[n]["mw"] for n in GB))
    status = {}
    for r in rows:
        status.setdefault(r["status_short"], []).append(r)
    out["stages"] = sorted(({"name": s, **count(projects(v), 0)} for s, v in status.items()), key=lambda r: -r["projects"])
    return {**out, "source": doc["source"], "license": doc["license"], "attribution": doc["attribution"]}


def factories(doc):
    """Factories for grid equipment, and how many give an amount of investment. No sum: other currencies, other kinds of amounts."""
    rows = [{"company": r["company"], "place": r["location"], "status": r["status"], "target": r.get("target"),
             "amount": next(([m[1], m[2]] for m in r.get("metrics") or [] if "investment" in m[0].lower()), None)} for r in doc["rows"]]
    return {"reviewed": doc["reviewed"], "rows": rows}


def build(data):
    read = lambda f: json.loads((Path(data) / f).read_text(encoding="utf-8"))
    return {"schema_version": 1, "norway": norway(read("nve-projects-v1.json")), "britain": britain(read("uk-repd-projects-v1.json")),
            "factories": factories(read("grid-manufacturing-projects-v1.json"))}


def stage(data, target):
    Path(target).write_text(json.dumps(build(data), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    import sys
    stage(Path(__file__).resolve().parents[1] / "data", sys.argv[1])
