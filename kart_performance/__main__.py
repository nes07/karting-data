"""CLI:  python -m kart_performance [options]   (run from the repo root)

Refreshes the local cache from karteando.cl (incremental) and prints the kart ranking.
"""

from __future__ import annotations

import argparse
import sys
from datetime import date

from . import client, metrics, report


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="kart_performance", description="Top karts since a start date.")
    ap.add_argument("--since", default="2026-11-01", help="first day, YYYY-MM-DD (default 2026-11-01)")
    ap.add_argument("--until", default=None, help="last day, YYYY-MM-DD (default: today in Chile)")
    ap.add_argument("--top", type=int, default=5, help="size of the top/bottom lists (default 5)")
    ap.add_argument("--all", action="store_true", help="print every ranked kart instead of top/bottom")
    ap.add_argument("--json", action="store_true", help="machine-readable output")
    ap.add_argument("--offline", action="store_true", help="do not call karteando.cl, use cache only")
    ap.add_argument("--force", action="store_true", help="re-download every day in range")
    ap.add_argument("--min-lap", type=float, default=metrics.MIN_VALID_LAP_S, help="laps faster than this are glitches (s)")
    ap.add_argument("--competitive", type=float, default=metrics.COMPETITIVE_CUT_S, help="max best-lap for a driver-session to count (s)")
    ap.add_argument("--reps", type=int, default=metrics.BOOTSTRAP_REPS, help="bootstrap repetitions (0 = skip uncertainty)")
    a = ap.parse_args(argv)

    since = date.fromisoformat(a.since)
    until = date.fromisoformat(a.until) if a.until else client.chile_today()
    log = (lambda m: print(m, file=sys.stderr))

    if a.offline:
        days = client.load_cached(since, until)
    else:
        log(f"Refreshing {since} -> {until} from karteando.cl ...")
        days = client.refresh(since, until, log=log, force=a.force)
    if not days:
        print("No cached data in that range. Run without --offline.", file=sys.stderr)
        return 1

    fr = metrics.build_frames(days, a.min_lap)
    if fr.ds.empty:
        print("No valid laps found.", file=sys.stderr)
        return 1
    t = metrics.kart_table(fr, a.competitive, a.top, max(a.reps, 1) if a.reps else 1, as_of=until)
    if a.reps == 0:
        t["se"], t["p_top"] = float("nan"), float("nan")
    print(report.to_json(t, fr) if a.json else report.render(t, fr, a.top, a.all, a.competitive))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
