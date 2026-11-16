"""Karteando API client with an incremental on-disk cache.

Source of truth is the per-session API (the same one ``extractor.py`` uses):

* ``GET /api/races-v0?date=YYYY-MM-DD``          -> sessions of a *Chile local* day
* ``GET /api/race-results-v0?sessionId=<id>``    -> every driver, kart number, every lap

The ranking page's ``kart-records-v0`` endpoint is NOT used: it only returns the
top 10 drivers per kart over rolling windows, which cannot answer "since Nov 1".

Cache layout (committed to the repo so a fresh cloud VM does not re-download):

    kart_performance/data/days/YYYY-MM-DD.json

Days strictly older than ``REFETCH_DAYS`` are treated as immutable once cached.
Recent days are re-fetched, but individual sessions whose (laps, drivers) counts did
not change are reused, so a refresh is a handful of requests.
"""

from __future__ import annotations

import json
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Callable

import requests

BASE_API = "https://www.karteando.cl/api"
DATA_DIR = Path(__file__).resolve().parent / "data" / "days"
HEADERS = {"User-Agent": "Mozilla/5.0"}

# Days within this many days of "today" are always refreshed (sessions finish late
# in the evening and Chile's local date differs from UTC's).
REFETCH_DAYS = 2
MAX_WORKERS = 6
TIMEOUT_S = 60
RETRIES = 4


def chile_today() -> date:
    """Today's date in Chile (the API's ``date`` parameter is local time)."""
    try:
        from zoneinfo import ZoneInfo

        return datetime.now(ZoneInfo("America/Santiago")).date()
    except Exception:  # tzdata missing: Chile is UTC-3 in Oct-Mar (championship season)
        return (datetime.now(timezone.utc) - timedelta(hours=3)).date()


def _get(session: requests.Session, path: str, params: dict) -> dict:
    last: Exception | None = None
    for attempt in range(RETRIES):
        try:
            r = session.get(f"{BASE_API}/{path}", params=params, headers=HEADERS, timeout=TIMEOUT_S)
            r.raise_for_status()
            return r.json()
        except Exception as e:  # network / 5xx / bad json: back off and retry
            last = e
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"{path} {params} failed after {RETRIES} tries: {last}")


def _compact_session(listing: dict, results: dict) -> dict:
    """Keep only what the analysis needs (lap times in ms, kart, position)."""
    drivers = []
    for d in results.get("race", {}).get("drivers", []):
        laps = [lap.get("time") for lap in d.get("laps", []) if lap.get("time")]
        drivers.append(
            {
                "name": d.get("driverName"),
                "kart": d.get("kartNumber"),
                "pos": d.get("finalPosition"),
                "best": d.get("bestTime"),
                "laps": laps,
            }
        )
    return {
        "id": listing["sessionId"],
        "name": listing.get("sessionName"),
        "type": listing.get("sessionType"),
        "start_utc": listing.get("sessionDate"),
        "n_drivers": listing.get("totalDrivers"),
        "n_laps": listing.get("totalLaps"),
        "drivers": drivers,
    }


def _day_path(d: date) -> Path:
    return DATA_DIR / f"{d.isoformat()}.json"


def load_day(d: date) -> dict | None:
    p = _day_path(d)
    if not p.exists():
        return None
    with p.open(encoding="utf-8") as f:
        return json.load(f)


def _save_day(d: date, payload: dict) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = _day_path(d).with_suffix(".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    tmp.replace(_day_path(d))


def fetch_day(d: date, http: requests.Session, previous: dict | None = None) -> dict:
    """Download one local day. Reuses unchanged sessions from ``previous``."""
    listing = _get(http, "races-v0", {"date": d.isoformat()})
    sessions = listing.get("races", listing) or []
    prev_by_id = {s["id"]: s for s in (previous or {}).get("sessions", [])}

    def one(s: dict) -> dict:
        old = prev_by_id.get(s["sessionId"])
        if old and old.get("n_laps") == s.get("totalLaps") and old.get("n_drivers") == s.get("totalDrivers") and old["drivers"]:
            return old
        return _compact_session(s, _get(http, "race-results-v0", {"sessionId": s["sessionId"]}))

    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        out = list(pool.map(one, sessions))
    out.sort(key=lambda s: s.get("start_utc") or "")
    return {"date": d.isoformat(), "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "sessions": out}


def refresh(
    since: date,
    until: date | None = None,
    log: Callable[[str], None] = print,
    force: bool = False,
) -> list[dict]:
    """Make sure every day in ``[since, until]`` is cached and return them in order."""
    today = chile_today()
    until = min(until or today, today)
    http = requests.Session()
    days: list[dict] = []
    d = since
    fetched = 0
    while d <= until:
        cached = load_day(d)
        stale = force or cached is None or (today - d).days < REFETCH_DAYS
        if stale:
            cached = fetch_day(d, http, cached)
            _save_day(d, cached)
            fetched += 1
            log(f"  fetched {d} -> {len(cached['sessions'])} sessions")
        days.append(cached)
        d += timedelta(days=1)
    log(f"cache ready: {len(days)} days ({fetched} fetched, {len(days) - fetched} from cache)")
    return days


def load_cached(since: date, until: date) -> list[dict]:
    """Offline read of whatever is cached in ``[since, until]``."""
    out, d = [], since
    while d <= until:
        day = load_day(d)
        if day:
            out.append(day)
        d += timedelta(days=1)
    return out
