"""Keep yesterday's day-ahead prices next to today's in energy.json.

energy.json holds the current delivery day (CET). The overview plays back the last 24 hours, so right after
midnight most of those hours belong to yesterday. Rather than asking the sources again, each run carries the
day that just ended over from the previous run: when the date rolls over, the previous run's "today" becomes
"yesterday". Values are copied unchanged, so they keep their source, licence and retrieval time.
"""
from __future__ import annotations

from datetime import date, timedelta

EUROPE_FIELDS = ("date", "complete", "marketType", "intervalSeconds", "startsUtc", "cents", "points", "min", "max", "mean",
                 "priceSource", "licenseInfo", "rightsBasis", "sourceUrl", "retrievedAt")


def _day_before(today: date | str) -> str:
    d = date.fromisoformat(today) if isinstance(today, str) else today
    return (d - timedelta(days=1)).isoformat()


def nordic_yesterday(previous_row: dict | None, today: date | str) -> dict | None:
    """Yesterday's Nordic zone day from the previous run, or None.

    previous_row is last run's entry for the zone ({"today": {...}, "yesterday": {...}, ...}).
    """
    if not previous_row:
        return None
    want = _day_before(today)
    for key in ("today", "yesterday"):
        day = previous_row.get(key)
        if isinstance(day, dict) and day.get("date") == want and day.get("hourStartsUtc") and day.get("eur"):
            return day
    return None


def nordic_tomorrow_now_today(previous_row: dict | None, today: date | str) -> dict | None:
    """The day the previous run stored as "tomorrow", once that day has begun, or None."""
    day = (previous_row or {}).get("tomorrow")
    want = today if isinstance(today, str) else today.isoformat()
    return day if isinstance(day, dict) and day.get("date") == want and day.get("local") and day.get("eur") else None


def europe_previous_day(previous_row: dict | None, today: date | str) -> dict | None:
    """Yesterday's European zone day from the previous run, or None.

    previous_row is last run's entry for the zone in "europe" (today's series at top level, yesterday's in
    "previousDay").
    """
    if not previous_row:
        return None
    want = _day_before(today)
    if previous_row.get("date") == want and previous_row.get("startsUtc") and previous_row.get("cents"):
        return {k: previous_row[k] for k in EUROPE_FIELDS if k in previous_row}
    prior = previous_row.get("previousDay")
    if isinstance(prior, dict) and prior.get("date") == want and prior.get("startsUtc") and prior.get("cents"):
        return prior
    return None
