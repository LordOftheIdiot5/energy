"""F05: export international fuel prices from the Market Data Worker into data/intl-fuel-v1.json.

Reads /api/v1/fuel/international/* with ENERGY_READ_TOKEN (server-side only), plus Norway's SSB monthly
pump averages and EUR/NOK from the existing catalogue, so Norway can sit beside the EU bulletin as a clearly
labelled reference row. Refreshes at most every REFRESH_HOURS; on any failure the last-good file is kept.
"""
import json
import math
import os
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE = "https://market-api.nordl.dev"
NAME = "intl-fuel-v1.json"
REFRESH_HOURS = 6
HISTORY_YEARS = 3
HISTORY_FUELS = ("euro95", "diesel")
LIMIT = 2 * 1024 * 1024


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
        with opener.open(req, timeout=30) as r:
            raw = r.read(LIMIT + 1)
        if len(raw) > LIMIT:
            raise ValueError("Response too large")
        return json.loads(raw)
    return read


def _price(v):
    if type(v) not in (int, float) or not math.isfinite(v) or not 0 < v < 10000:
        raise ValueError("Invalid price")
    return round(v, 6)


def norway_reference(read):
    """Latest SSB monthly national pump averages (NOK/l) converted with the latest EUR/NOK."""
    ids = ["SSB-FUEL-PETROL95", "SSB-FUEL-DIESEL", "FX-EUR-NOK"]
    rows = {r["series_id"]: r for r in read("/api/v1/batch/latest", [("series", i) for i in ids])["items"]}
    fx = rows.get("FX-EUR-NOK")
    if not fx or not 5 < fx["value"] < 30:
        return None
    out = {"source": "Statistics Norway (SSB) monthly national averages, converted at EUR/NOK",
           "fx_eur_nok": fx["value"], "fx_date": fx["observation_date"], "items": []}
    for sid, fuel in (("SSB-FUEL-PETROL95", "euro95"), ("SSB-FUEL-DIESEL", "diesel")):
        r = rows.get(sid)
        if r and type(r["value"]) in (int, float) and r["value"] > 0:
            out["items"].append({"fuel": fuel, "month": r["observation_date"][:7], "price_nok": round(r["value"], 3),
                                 "price": round(r["value"] / fx["value"], 4)})
    return out if out["items"] else None


def whole_week(europe, old=None):
    """A week counts when prices with and without tax are both there, and it is not much shorter than the last one.

    The week arrives in batches. When one is refused, only a part is stored, and the page would lose the tax."""
    items = (europe or {}).get("items") or []
    taxed = sum(r.get("tax_basis") == "inclusive" for r in items)
    bare = sum(r.get("tax_basis") == "exclusive" for r in items)
    return bool(items) and min(taxed, bare) >= 0.8 * max(taxed, bare) and len(items) >= 0.8 * len((old or {}).get("items") or [])


def build(read, today=None, old=None):
    today = today or datetime.now(timezone.utc).date()
    latest = read("/api/v1/fuel/international/latest")
    europe, france = latest.get("europe"), latest.get("france")
    if not europe or not europe.get("items"):
        raise ValueError("No published EU bulletin rows")
    kept = (old or {}).get("europe")
    if not whole_week(europe, kept if whole_week(kept) else None):
        if not whole_week(kept):
            raise ValueError("The EU week is only partly stored")
        print("  ! EU week %s is only partly stored; %s stands" % (europe.get("observed_date"), kept["observed_date"]))
        europe = kept
    items = [{**r, "price": _price(r["price"])} for r in europe["items"]]
    regions = sorted({r["region"] for r in items})
    since = (today - timedelta(days=365 * HISTORY_YEARS)).isoformat()
    history = {}
    for region in regions:
        for fuel in HISTORY_FUELS:
            rows = read("/api/v1/fuel/international/europe",
                        [("region", region), ("fuel", fuel), ("tax_basis", "inclusive"), ("since", since)])["items"]
            pts = sorted((r["date"], _price(r["price"])) for r in rows if r.get("unit") == "litre" and r["date"] <= europe["observed_date"])
            if pts:
                history.setdefault(region, {})[fuel] = [list(p) for p in pts]
    try:
        norway = norway_reference(read)
    except Exception as exc:  # optional row; the EU and France panels stand on their own
        print("  ! Norway reference unavailable:", type(exc).__name__)
        norway = None
    if france:
        france = {**france, "items": [{**r, **{k: _price(r[k]) for k in ("median", "p10", "p90", "min", "max")}}
                                      for r in france.get("items", [])]}
    return {"schema": "nordl.intl-fuel.v1", "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
            "europe": {**europe, "items": items}, "europe_history": {"tax_basis": "inclusive", "since": since, "series": history},
            "france": france, "norway": norway}


def refresh(directory, now=None):
    path = Path(directory) / NAME
    now = now or datetime.now(timezone.utc)
    old = None
    if path.exists():
        try:
            old = json.loads(path.read_text(encoding="utf-8"))
            if now - datetime.fromisoformat(old["generated_at"]) < timedelta(hours=REFRESH_HOURS):
                return old
        except Exception:
            pass
    data = build(reader(os.environ.get("ENERGY_READ_TOKEN")), now.date(), old)
    tmp = path.with_suffix(".tmp")  # compact: the page downloads this file
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8")
    tmp.replace(path)
    print("  intl fuel: EU week %s, %d regions, France %s" % (data["europe"]["observed_date"], len(data["europe_history"]["series"]),
                                                          (data["france"] or {}).get("latest_reported_at")))
    return data


if __name__ == "__main__":
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    refresh(Path(__file__).resolve().parent.parent / "data")
