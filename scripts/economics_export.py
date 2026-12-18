"""CE12: export industrial economics from the Market Data Worker into data/economics-v1.json.

Reads /api/v1/economics/overview and one /company panel per mapped company with ENERGY_READ_TOKEN
(server-side only). The Worker computes everything with the shared engine; this script only validates and
stores. Refreshes at most every REFRESH_HOURS; on any failure the last-good file is kept.
"""
import json
import math
import os
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE = "https://market-api.nordl.dev"
NAME = "economics-v1.json"
REFRESH_HOURS = 6
LIMIT = 2 * 1024 * 1024
BANNED = ("profit", "ebitda", "forecast")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def reader(token):
    if not token:
        raise ValueError("Missing Energy read credential")
    opener = urllib.request.build_opener(_NoRedirect())

    def read(path, params=()):
        url = BASE + path + ("?" + urllib.parse.urlencode(list(params)) if params else "")
        req = urllib.request.Request(url, headers={"Authorization": "Bearer " + token, "Accept": "application/json",
                                                   "User-Agent": "Nordl-Energy-API/1.0"})
        with opener.open(req, timeout=60) as r:
            raw = r.read(LIMIT + 1)
        if len(raw) > LIMIT:
            raise ValueError("Response too large")
        return json.loads(raw)
    return read


def _check_model(m):
    for key in ("model_id", "label", "unit", "kind", "coverage", "status"):
        if not isinstance(m.get(key), str):
            raise ValueError("Model field " + key)
    if any(w in m["label"].lower() for w in BANNED):
        raise ValueError("Model label wording")
    if m["kind"] not in ("observed", "estimated", "scenario"):
        raise ValueError("Model kind")
    latest = m.get("latest")
    if latest is not None:
        v = latest.get("value")
        if type(v) not in (int, float) or not math.isfinite(v):
            raise ValueError("Model value")
        if not latest.get("inputs") or any(not i.get("source") or not i.get("series_id") for i in latest["inputs"]):
            raise ValueError("Model provenance")


def validate(data):
    if data.get("schema") != "nordl.economics.export.v1" or "not profit" not in data.get("notice", ""):
        raise ValueError("Economics export shape")
    ov = data["overview"]
    if ov.get("schema") != "nordl.economics.overview.v1" or not ov.get("models"):
        raise ValueError("Overview shape")
    for m in ov["models"]:
        _check_model(m)
    if not any(m.get("latest") for m in ov["models"]):
        raise ValueError("No computed model")
    for b in ov.get("benchmarks", []):
        if not b.get("source") or not b.get("licence"):
            raise ValueError("Benchmark attribution")
    for c in data.get("companies", {}).values():
        for p in c.get("panels", []):
            _check_model(p)
    return data


def build(read):
    overview = read("/api/v1/economics/overview")
    companies = {}
    for c in overview.get("companies", []):
        if not any(x.get("status") in ("ready", "partial") for x in c.get("exposures", [])):
            continue
        try:
            r = read("/api/v1/economics/company", [("id", c["id"])])
            companies[c["id"]] = {"company": r["company"], "panels": r["panels"]}
        except Exception as exc:  # one company panel must not block the overview
            print("  ! economics company", c.get("name"), type(exc).__name__)
    return validate({"schema": "nordl.economics.export.v1",
                     "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
                     "notice": overview.get("notice", ""), "overview": overview, "companies": companies})


def refresh(directory, now=None):
    path = Path(directory) / NAME
    now = now or datetime.now(timezone.utc)
    if path.exists():
        try:
            old = json.loads(path.read_text(encoding="utf-8"))
            if now - datetime.fromisoformat(old["generated_at"]) < timedelta(hours=REFRESH_HOURS):
                return old
        except Exception:
            pass
    data = build(reader(os.environ.get("ENERGY_READ_TOKEN")))
    tmp = path.with_suffix(".tmp")  # compact: the page downloads this file
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8")
    tmp.replace(path)
    done = sum(1 for m in data["overview"]["models"] if m.get("latest"))
    print("  economics: %d of %d models computed, %d company panels" % (done, len(data["overview"]["models"]), len(data["companies"])))
    return data


if __name__ == "__main__":
    refresh(Path(__file__).resolve().parent.parent / "data")
