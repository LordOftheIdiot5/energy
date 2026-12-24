"""Which country mixes in the Statnett overview are really live.

Statnett's time stamp is fresh even when a country's figures stand still: Denmark's production was the same four
numbers from 6 to 24 December 2026. So Denmark comes from Energinet, and for every other country we keep the time its
production last changed. That time is what the pages show as the age, and a mix that has not moved for a day is taken
out of the figures and the Nordic totals until it moves again.
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone

DENMARK = {"source": "Energinet, Energi Data Service (PowerSystemRightNow)",
           "sourceUrl": "https://www.energidataservice.dk/tso-electricity/PowerSystemRightNow"}
WIND = ("OffshoreWindPower", "OnshoreWindPower")
THERMAL = ("ProductionGe100MW", "ProductionLt100MW")   # power stations; Energinet gives no fuel here
FROZEN_HOURS = 24
KEEP_HOURS = 72    # an older Danish reading is dropped, as the page does with every source
RENEWABLE = ("hydro", "wind", "solar")


def _time(text) -> datetime:
    t = datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def _iso(t: datetime) -> str:
    return t.astimezone(timezone.utc).replace(microsecond=0).isoformat()


def denmark(record: dict, now: datetime) -> tuple[dict, str]:
    """(mix, measured at) from Energinet's newest minute. Demand = production + net import in that same minute."""
    at = _time(record["Minutes1UTC"])
    if not timedelta(minutes=-5) <= now - at <= timedelta(hours=2):
        raise ValueError("old reading")
    v = {k: record.get(k) for k in (*WIND, *THERMAL, "SolarPower", "Exchange_Sum")}
    if any(type(x) not in (int, float) or not math.isfinite(x) or abs(x) > 20000 for x in v.values()):
        raise ValueError("gap in the reading")
    mix = {"wind": sum(v[k] for k in WIND), "solar": v["SolarPower"], "thermal": sum(v[k] for k in THERMAL)}
    if min(v[k] for k in (*WIND, *THERMAL, "SolarPower")) < -50 or sum(mix.values()) <= 0:
        raise ValueError("production")
    mix = {k: max(0, round(x)) for k, x in mix.items()}
    return {**mix, "consumption": max(0, round(sum(mix.values()) + v["Exchange_Sum"]))}, _iso(at)


def _production(row) -> dict:
    return {k: v for k, v in (row or {}).items() if k not in ("consumption", "since")}


def settle(by_country: dict, record: dict | None, previous: dict | None, now: datetime) -> dict:
    """The parts of the grid snapshot that depend on what is live: byCountry, since, withheld, denmark, mix, totals."""
    previous = previous or {}
    before = {**(previous.get("byCountry") or {}), **(previous.get("withheld") or {})}
    rows, since, withheld, dk = {}, {}, {}, None
    for cc, row in by_country.items():
        if cc == "DK":
            continue
        start = now
        if before.get(cc) and _production(before[cc]) == _production(row):
            start = _time(before[cc].get("since") or (previous.get("since") or {}).get(cc) or previous["checkedAt"])
        if now - start >= timedelta(hours=FROZEN_HOURS):
            withheld[cc] = {**row, "since": _iso(start)}
            print(f"  ! Statnett: {cc} production has not changed since {_iso(start)}; left out")
        else:
            rows[cc], since[cc] = row, _iso(start)
    try:
        rows["DK"], since["DK"] = denmark(record or {}, now)
        dk = {**DENMARK, "measuredAt": since["DK"]}
    except (KeyError, TypeError, ValueError) as e:
        old = previous.get("denmark") or {}
        if old.get("measuredAt") and (previous.get("byCountry") or {}).get("DK") \
                and now - _time(old["measuredAt"]) <= timedelta(hours=KEEP_HOURS):
            rows["DK"], since["DK"], dk = previous["byCountry"]["DK"], old["measuredAt"], old
        print(f"  ! Energinet Denmark: {type(e).__name__}; " + ("last reading kept with its time" if dk else "no Danish figures"))
    mix = {k: sum(r.get(k) or 0 for r in rows.values()) for k in ("hydro", "wind", "solar", "thermal", "nuclear", "other", "consumption")}
    generation = sum(v for k, v in mix.items() if k != "consumption")
    out = {"mix": mix, "byCountry": rows, "since": since, "generation": generation,
           "renewableShare": round(sum(mix[k] for k in RENEWABLE) / generation * 100, 1) if generation else None}
    if withheld:
        out["withheld"] = withheld
    if dk:
        out["denmark"] = dk
    return out
