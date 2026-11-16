"""Text/JSON report for the kart ranking."""

from __future__ import annotations

import json

import pandas as pd

from .metrics import (
    COMPETITIVE_CUT_S,
    MIN_VALID_LAP_S,
    Frames,
)


def _s(x, nd=3, signed=False) -> str:
    if x is None or pd.isna(x):
        return "-"
    return f"{x:+.{nd}f}" if signed else f"{x:.{nd}f}"


def _mmss(t) -> str:
    return "-" if t is None or pd.isna(t) else f"{t:.3f}"


def _table(headers: list[str], rows: list[list[str]], align_left: set[int] = frozenset()) -> str:
    widths = [max(len(h), *(len(r[i]) for r in rows)) if rows else len(h) for i, h in enumerate(headers)]
    def fmt(cells):
        return "  ".join(c.ljust(widths[i]) if i in align_left else c.rjust(widths[i]) for i, c in enumerate(cells))
    out = [fmt(headers), "  ".join("-" * w for w in widths)]
    out += [fmt(r) for r in rows]
    return "\n".join(out)


def render(t: pd.DataFrame, fr: Frames, top_n: int, show_all: bool, competitive_cut: float = COMPETITIVE_CUT_S) -> str:
    ranked = t[t["rank"].notna()].sort_values("rank")
    L: list[str] = []
    n_ds = int((fr.ds.best < competitive_cut).sum())
    L.append(f"KART PERFORMANCE  {fr.since} -> {fr.until}   ({fr.n_sessions} sessions, {n_ds} competitive driver-sessions)")
    L.append("Main ranking = driver-neutral kart effect: seconds per lap vs the average kart, after removing")
    L.append("each driver's own level and each day's track conditions. Negative = faster kart.")
    L.append("p(top%d) = probability (bootstrap) the kart truly belongs in the top %d. ±se = uncertainty." % (top_n, top_n))
    L.append("")

    def rank_rows(df):
        rows = []
        for k, r in df.iterrows():
            rows.append([
                str(int(r["rank"])), f"#{k}", f"{_s(r.effect, 3, True)} ±{_s(r.se, 3)}", f"{r.p_top * 100:.0f}%",
                f"{_mmss(r.raw_median)} (#{int(r.raw_rank)})", f"{_mmss(r.recent_median)} ({int(r.recent_n)})",
                f"{_s(r.stoppages_per_1000, 1)}", str(int(r.n_sessions)),
            ])
        return rows
    H = ["Rank", "Kart", "Effect ±se (s)", f"p(top{top_n})", "Raw median (rank)", "Last 7d median (n)", "Stops/1000 laps*", "Sessions"]

    top = ranked.head(len(ranked) if show_all else top_n)
    L.append(f"TOP {top_n} KARTS" if not show_all else "ALL RANKED KARTS")
    L.append(_table(H, rank_rows(top)))
    if not show_all:
        L.append("")
        L.append(f"BOTTOM {top_n} KARTS (avoid)")
        L.append(_table(H, rank_rows(ranked.tail(top_n).sort_values("rank", ascending=False))))

    both = [f"#{k}" for k, r in ranked.head(top_n).iterrows() if r.raw_rank <= top_n]
    L.append("")
    L.append("Top %d on BOTH driver-neutral and raw-median rankings: %s" % (top_n, ", ".join(both) or "none"))

    # peak pace, outlier-filtered
    L.append("")
    L.append(f"PEAK PACE - best valid lap per kart (laps < {MIN_VALID_LAP_S:.1f}s dropped as timing glitches)")
    peak = t[t.peak_lap.notna()].sort_values("peak_lap")
    peak = peak.head(len(peak) if show_all else max(top_n, 8))
    rows = [[f"#{k}", _mmss(r.peak_lap), str(r.peak_driver), str(r.peak_date), _mmss(r.top3_mean), str(int(r.elite30))]
            for k, r in peak.iterrows()]
    L.append(_table(["Kart", "Best lap", "Set by", "Date", "Mean of 3 best", "In fastest-30"], rows, align_left={2, 3}))
    L.append("('In fastest-30' = how many of the window's 30 fastest driver-session laps came from this kart.)")

    flagged = [(k, r.notes) for k, r in t.iterrows() if r.notes and (show_all or k in set(top.index) | set(ranked.tail(top_n).index))]
    if flagged:
        L.append("")
        L.append("CAVEATS")
        for k, fl in flagged:
            L.append(f"  kart #{k}: " + "; ".join(fl))

    rej = fr.rejected
    L.append("")
    if rej is not None and len(rej):
        L.append(f"Dropped {len(rej)} glitch lap(s) < {MIN_VALID_LAP_S:.1f}s: " + ", ".join(
            f"{r.t:.3f}s ({r.driver_raw}, kart {r.kart}, {r.date})" for r in rej.sort_values("t").head(8).itertuples()))
    if fr.n_besttime_mismatch:
        L.append(f"Note: the API's bestTime field disagreed with the lap list in {fr.n_besttime_mismatch} driver-sessions (e.g. phantom 33.5s / 21.1s 'records'); lap data is used instead.")
    L.append(f"*Stops = laps over 75s. The API lists the kart a driver FINISHED on, so after a mid-race swap the stop may belong to the kart that was replaced. "
             f"{fr.n_swap_suspect} driver-sessions had such a stop; laps before the stop are not credited to the listed kart.")
    L.append("Differences between neighbouring karts are often within the ± uncertainty - trust p(top) and the caveats, not exact ranks.")
    return "\n".join(L)


def to_json(t: pd.DataFrame, fr: Frames) -> str:
    df = t.reset_index().rename(columns={"index": "kart"})
    df["notes"] = df["notes"].apply(list)
    return json.dumps(
        {"since": str(fr.since), "until": str(fr.until), "sessions": fr.n_sessions, "karts": json.loads(df.to_json(orient="records"))},
        ensure_ascii=False, indent=2,
    )
