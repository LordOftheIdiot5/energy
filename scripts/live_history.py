"""Keeps what the live files overwrite, in monthly files under data/history/. Rights, sizes and how to read the files: docs/LIVE-HISTORY.md.

  python scripts/live_history.py europe outages [--root data] [--every 6]

  europe    generation, demand and flows per country and hour, from every version of data/europe-grid-v1.json on main since the last run
  outages   power cuts in Great Britain, from every version of the branch live-outages since the last run

GitHub has the earlier versions of both, so a few runs a day are enough and a failed run is made up for by the next one.
Rows are only ever added. A corrected hour gets a new row with a higher revision; the old row stays. Nothing is filled in.
Runs after the live data has been pushed, so a fault here cannot hold it back. Python's standard library only.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import time as clock
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

REPO = "LordOftheIdiot5/energy"
API, RAW = f"https://api.github.com/repos/{REPO}", f"https://raw.githubusercontent.com/{REPO}"
GRID = "data/europe-grid-v1.json"
BRANCH, CUTS = "live-outages", "outages-live-v1.json"
ENERGY_CHARTS = {"source": "https://api.energy-charts.info/v2/", "license": "https://creativecommons.org/licenses/by/4.0/",
                 "attribution": "Energy-Charts.info (Fraunhofer ISE), CC BY 4.0; hourly averages by Nordl"}
FIELDS = ["loadMw", "netImportMw", "renewableShareOfLoadPct", "nuclearMw", "hydroMw", "windOnshoreMw", "windOffshoreMw", "solarMw", "gasMw", "coalMw", "oilMw", "biomassMw", "otherMw"]
OUTAGE_FIELDS = ("kind", "place", "lon", "lat", "precision", "customers", "start", "expectedEnd")
GAP = timedelta(minutes=40)      # the outage file is made every 15 minutes; two missed readings in a row is a gap
SECONDS = 100                    # per kind and run; what is left waits for the next run


def time(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


# ------------------------------------------------------------------------------------------------ the monthly files

class Months:
    """The files of one kind. One row per line, so that git stores only the added lines. The newest file says how far we have read ('upTo')."""

    def __init__(self, root: Path, kind: str, header: dict):
        self.dir, self.kind, self.header, self.open, self.changed = Path(root) / "history" / kind, kind, header, {}, set()
        newest = max((p.stem for p in self.dir.glob("????-??.json")), default=None)
        self.state = {k: self.get(newest)[k] for k in ("savedAt", "upTo")} if newest else {"savedAt": "", "upTo": ""}

    def get(self, month: str) -> dict:
        if month not in self.open:
            path = self.dir / f"{month}.json"
            doc = {"schemaVersion": 1, "kind": self.kind, "month": month, "rows": []}
            if path.exists():
                doc = json.loads(path.read_text(encoding="utf-8"))
                if (doc.get("schemaVersion"), doc.get("kind"), doc.get("month")) != (1, self.kind, month) or not isinstance(doc.get("rows"), list):
                    raise ValueError(f"{path} is not a history file; left as it is")
            self.open[month] = {**doc, **self.header}
        return self.open[month]

    def add(self, month: str, row) -> None:
        self.get(month)["rows"].append(row)
        self.changed.add(month)

    def save(self, up_to: str, now: datetime) -> None:
        def text(v):
            return json.dumps(v, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        if not self.open:
            return
        self.state = {"savedAt": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "upTo": up_to}
        newest = max(self.open)
        self.open[newest].update(self.state)
        self.dir.mkdir(parents=True, exist_ok=True)
        for month in sorted(self.changed | {newest}):
            doc = self.open[month]
            head = ",\n".join(f"{text(k)}:{text(v)}" for k, v in doc.items() if k != "rows")
            tmp = self.dir / f"{month}.json.tmp"
            tmp.write_text("{" + head + ',\n"rows":[\n' + ",\n".join(map(text, doc["rows"])) + "\n]}\n", encoding="utf-8", newline="\n")
            os.replace(tmp, self.dir / f"{month}.json")
        self.changed.clear()


# ------------------------------------------------------------------------------------------------ Europe, hour by hour

ROW = "country, hour (its start, UTC), read at, revision, values"
NOTE = ("The highest revision is the newest. Read a few times a day: a correction made and corrected again between two runs shows only as its last value. "
        "values null = the source withdrew the hour. An hour without a row was not reported.")


class Hours:
    """One section of the Europe file. 'stored' is what the files say, 'now' what the newest version we have read says."""

    def __init__(self, root: Path, kind: str, header: dict):
        self.months, self.stored, self.now, self.loaded = Months(root, kind, {**ENERGY_CHARTS, **header}), {}, {}, set()

    def load(self, month: str) -> None:
        if month not in self.loaded:
            self.loaded.add(month)
            for country, hour, read, revision, values in self.months.get(month)["rows"]:
                self.stored[country, hour] = (read, revision, values)
                self.now[country, hour] = (read, values)

    def put(self, country: str, read: str, hours: dict) -> None:
        """hours: {hour: values} as one version of the file has them. An hour we had that is missing inside that stretch was withdrawn."""
        if not hours:
            return
        for month in sorted({h[:7] for h in hours}):
            self.load(month)
        gone = {h: None for c, h in self.now if c == country and h >= min(hours) and h not in hours}
        for hour, values in {**hours, **gone}.items():
            before = self.now.get((country, hour))
            if before is None or (read >= before[0] and values != before[1]):
                self.now[country, hour] = (read, values)

    def save(self, up_to: str, now: datetime) -> int:
        added = 0
        for (country, hour), (read, values) in sorted(self.now.items(), key=lambda x: x[0]):
            old = self.stored.get((country, hour), (None, 0, None))
            if values != old[2]:
                self.stored[country, hour] = (read, old[1] + 1, values)
                self.months.add(hour[:7], [country, hour, read, old[1] + 1, values])
                added += 1
        self.months.save(up_to, now)
        return added


class Europe:
    """Only the Energy-Charts part. The ENTSO-E part of the file ('backup') may not be passed on freely, see docs/LIVE-HISTORY.md."""

    def __init__(self, root: Path):
        self.sections = {
            "countries": Hours(root, "europe-generation", {"unit": "MW; renewableShareOfLoadPct is a percentage", "fields": FIELDS, "row": ROW,
                               "note": "values: one number per name in 'fields', in that order, null = not reported; a list after them = groups known to be incomplete that hour. " + NOTE}),
            "flows": Hours(root, "europe-flows", {"unit": "MW, plus = into the country", "row": ROW, "note": "values: one number per neighbour. " + NOTE})}
        states = [s.months.state for s in self.sections.values() if s.months.state["upTo"]]     # one may have no file yet
        self.saved, self.up_to = (min((s[k] for s in states), default="") for k in ("savedAt", "upTo"))

    def add(self, doc: dict) -> None:
        if doc["hourlyFields"] != FIELDS:
            raise ValueError("the Europe file has other fields than the history; add the new ones at the end of FIELDS and handle the old rows")
        ready = []
        for name, section in self.sections.items():
            for country, row in (doc.get(name) or {}).items():
                missing = row.get("hourlyMissing") or {}
                names = FIELDS if name == "countries" else [n["code"] or n["id"] for n in row["neighbours"]]
                hours = {}
                for hour, *values in row["hourly"]:
                    if len(names) != len(values):
                        raise ValueError(f"{name} {country} {hour}: {len(values)} values for {len(names)} names")
                    hours[hour] = dict(zip(names, values)) if name == "flows" else values + ([missing[hour]] if missing.get(hour) else [])
                ready.append((section, country, row["fetchedAt"], hours))
        for section, *rest in ready:
            section.put(*rest)

    def save(self, now: datetime) -> int:
        return sum(s.save(self.up_to, now) for s in self.sections.values())

    def versions(self, get) -> list:
        """[(address in git, time of the commit)] on main after the last one we read, oldest first."""
        since = f"&since={self.up_to}" if self.up_to else ""
        rows = pages(f"{API}/commits?sha=main&path={GRID}&per_page=100{since}", get)
        return [(r["sha"], r["commit"]["committer"]["date"]) for r in rows if r["commit"]["committer"]["date"] > self.up_to][::-1]

    path = GRID


# ------------------------------------------------------------------------------------------------ power cuts

class Outages:
    """Rows: an outage when it appears, then only the fields that change, {"id", "gone"} when it is no longer listed, {"gap"} when a company could
    not be read. Each file starts with every outage that is still open, so one file can be read by itself."""

    path = CUTS

    def __init__(self, root: Path):
        self.months = Months(root, "outages-gb", {
            "source": f"{RAW}/{BRANCH}/{CUTS}", "license": "Per company, see companies", "unit": "customers without power",
            "note": "read = when we read it. The first row of an outage is complete, later ones hold only what changed. An outage counts from its own start until the first reading "
                    "without it (gone); it ended between lastSeen and gone. During a gap nothing is known. lastRead = the newest reading per company."})
        self.active, self.last, self.added = {}, {}, 0
        self.saved, self.up_to = self.months.state["savedAt"], self.months.state["upTo"]
        self.month = max(self.months.open, default=None)
        if self.month:
            doc = self.months.get(self.month)
            self.last = dict(doc["lastRead"])
            for row in doc["rows"]:
                if "gone" in row:
                    self.active.pop(row["id"], None)
                elif "id" in row:
                    self.active[row["id"]] = {**self.active.get(row["id"], {}), **{k: row[k] for k in OUTAGE_FIELDS if k in row}}

    def row(self, row: dict) -> None:
        self.months.add(self.month, row)
        self.added += 1

    def add(self, doc: dict) -> None:
        now, before = doc["generatedAt"], max(self.last.values(), default="")
        if now <= before:
            return
        if now[:7] != self.month:
            self.month = now[:7]
            for ident, o in sorted(self.active.items()):
                self.row({"id": ident, "read": before, "carried": True, **o})
        file = self.months.get(self.month)
        companies = file.setdefault("companies", {})
        for s in doc["sources"]:
            companies[s["id"]] = {k: s[k] for k in ("name", "area", "url", "licence", "credit")}
            if s["status"] != "ok":
                continue
            ident, seen = s["id"], self.last.get(s["id"])
            if seen and time(now) - time(seen) > GAP:
                self.row({"gap": ident, "from": seen, "to": now})
            here = {o["id"]: {k: o[k] for k in OUTAGE_FIELDS} for o in doc["outages"] if o["source"] == ident}
            for key, o in sorted(here.items()):
                was = self.active.get(key, {})
                if was != o:
                    self.row({"id": key, "read": now, **{k: v for k, v in o.items() if k not in was or was[k] != v}})
                    self.active[key] = o
            for key in sorted(k for k in self.active if k.split(":")[0] == ident and k not in here):
                self.row({"id": key, "gone": now, "lastSeen": seen})
                del self.active[key]
            self.last[ident] = now
        file["lastRead"] = dict(self.last)

    def save(self, now: datetime) -> int:
        self.months.save(self.up_to, now)
        return self.added

    def versions(self, get) -> list:
        """The commits the branch has pointed at. The branch itself keeps one, but GitHub keeps the list."""
        rows = pages(f"{API}/activity?ref=refs/heads/{BRANCH}&per_page=100", get, lambda r: r["timestamp"] > self.up_to)
        return [(r["after"], r["timestamp"]) for r in rows if r["timestamp"] > self.up_to and set(r["after"]) != {"0"}][::-1]


# ------------------------------------------------------------------------------------------------ GitHub

def ask(url: str):
    """(the answer, its Link header)"""
    headers = {"User-Agent": "nordl-energy-history", "Accept": "application/json"}
    if os.environ.get("GITHUB_TOKEN") and url.startswith("https://api.github.com/"):
        headers["Authorization"] = "Bearer " + os.environ["GITHUB_TOKEN"]
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=20) as r:
        return json.loads(r.read()), r.headers.get("Link") or ""


def pages(url: str, get, more=lambda row: True) -> list:
    found = []
    while url:
        rows, link = get(url)
        found += rows
        after = [part.split(";")[0].strip(" <>") for part in link.split(",") if 'rel="next"' in part]
        url = after[0] if after and rows and more(rows[-1]) else None
    return found


def version(sha: str, path: str, get=ask):
    """The file in that commit, or None when GitHub no longer has it. Both addresses must say so: the first sometimes says 404 for a file that is there."""
    for url in (f"{RAW}/{sha}/{path}", f"{API}/git/trees/{sha}?recursive=1"):
        try:
            doc, _ = get(url)
        except OSError as e:
            if getattr(e, "code", None) != 404:
                raise
            continue
        if "tree" not in doc:
            return doc
        blob = next((f["url"] for f in doc["tree"] if f["path"] == path), None)      # the contents address gives nothing above 1 MB; a blob does
        return json.loads(base64.b64decode(get(blob)[0]["content"])) if blob else None
    return None


KINDS = {"europe": Europe, "outages": Outages}


def run(what: str, root: Path, every: float = 0, get=ask, now: datetime | None = None, seconds: float = SECONDS) -> int:
    now = now or datetime.now(timezone.utc)
    history = KINDS[what](root)
    if history.saved and now - time(history.saved) < timedelta(hours=every) - timedelta(minutes=20):
        print(f"{what}: saved {history.saved}, not due yet")
        return 0
    todo, read, lost, fault, stop = history.versions(get), 0, 0, None, clock.monotonic() + seconds
    for sha, at in todo:
        if clock.monotonic() > stop:
            break
        try:
            doc = version(sha, history.path, get)
            if doc is not None:
                history.add(doc)
        except Exception as e:       # stop here, so that the next run goes on in the right order
            fault = e
            break
        read, lost, history.up_to = read + 1, lost + (doc is None), at
    added = history.save(now) if read else 0
    print(f"{what}: {read} of {len(todo)} new versions read, {added} rows added" + (f", {lost} versions no longer available" if lost else ""))
    if fault:
        raise fault
    return added


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("what", nargs="+", choices=tuple(KINDS))
    p.add_argument("--root", default="data", type=Path)
    p.add_argument("--every", type=float, default=0, help="hours between two runs; sooner than that nothing is done")
    a = p.parse_args()
    failed = 0
    for what in a.what:              # one that fails must not cost the other
        try:
            run(what, a.root, a.every)
        except Exception as e:
            failed = 1
            print(f"::error title=History not saved::{what}: {type(e).__name__}: {e}"[:400])
    return failed


if __name__ == "__main__":
    sys.exit(main())
