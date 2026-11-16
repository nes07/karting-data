"""Per-kart performance metrics.

Unit of observation = one *driver-session*: the best valid lap a driver set in one
session, on one kart. Everything below is derived from that.

Why not just "best time"?  A single lap says more about the driver and the moment
than about the kart (and the API contains glitches such as 21.128s / 33.480s). The
primary ranking therefore uses a *driver-neutral* kart effect:

    best_lap = driver_level + day_conditions + kart_effect + noise

fitted by ridge regression (shrinks karts with little data toward "average"), with a
bootstrap to give an uncertainty and the probability of being in the top N.
Validated by backtesting on Nov 1-15 2026 (see AGENTS.md).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, timedelta

import numpy as np
import pandas as pd

# ---- tunables (documented defaults; overridable from the CLI) -----------------
MIN_VALID_LAP_S = 36.5      # observed track floor is ~37.15s; glitches were 21.1s / 33.5s
COMPETITIVE_CUT_S = 41.0    # a driver-session counts if its best lap is < this (~8% off floor)
STOPPAGE_LAP_S = 75.0       # a lap (not lap 1) slower than this = kart stopped / spun / pit
RIDGE_KART = 10.0           # shrinkage on kart effects
RIDGE_DRIVER = 1.0          # light shrinkage on driver levels
MIN_DRIVER_SESSIONS = 3     # drivers with fewer competitive sessions are not used to fit
MIN_KART_SESSIONS = 8       # karts below this are listed but not ranked
BOOTSTRAP_REPS = 150
TREND_DAYS = 7


def norm_name(name: str | None) -> str:
    """'GKD Nico E ' -> 'nico e' (club prefix and case don't make a different person)."""
    s = re.sub(r"\s+", " ", (name or "").strip().lower())
    return re.sub(r"^gkd[\s_-]+", "", s)


# ---------------------------------------------------------------------------
# Frames
# ---------------------------------------------------------------------------
@dataclass
class Frames:
    laps: pd.DataFrame          # one row per lap (all laps, valid or not)
    ds: pd.DataFrame            # one row per driver-session (valid best lap), all
    rejected: pd.DataFrame      # laps below MIN_VALID_LAP_S (glitches)
    n_sessions: int
    since: date
    until: date
    n_besttime_mismatch: int = 0   # API bestTime != min(lap list): the lap list wins
    n_swap_suspect: int = 0        # driver-sessions with a mid-session stop (possible kart swap)


def build_frames(days: list[dict], min_lap: float = MIN_VALID_LAP_S) -> Frames:
    lap_rows, ds_rows = [], []
    n_sessions = 0
    mismatch = 0
    swaps = 0
    for day in days:
        for s in day["sessions"]:
            n_sessions += 1
            for d in s["drivers"]:
                kart = d.get("kart")
                if kart is None or not d.get("name"):
                    continue
                times = [t / 1000 for t in d["laps"]] or ([d["best"] / 1000] if d.get("best") else [])
                if d["laps"] and d.get("best") and abs(min(d["laps"]) - d["best"]) > 1000:
                    mismatch += 1
                # The API lists the kart the driver FINISHED on. After a mid-session stop (> STOPPAGE_LAP_S,
                # not first/last lap) the driver may have been given another kart, so laps up to and
                # including the stop are not attributed to the listed kart.
                stop = next((i for i, t in enumerate(times) if 1 <= i < len(times) - 1 and t > STOPPAGE_LAP_S), None)
                if stop is not None:
                    swaps += 1
                for i, t in enumerate(times, 1):
                    lap_rows.append((day["date"], s["id"], s["name"], s["type"], d["name"], norm_name(d["name"]), int(kart), i, t,
                                     stop is not None and i - 1 <= stop))
    laps = pd.DataFrame(lap_rows, columns=["date", "sid", "session", "type", "driver_raw", "driver", "kart", "lap", "t", "pre_swap"])
    if laps.empty:
        empty = pd.DataFrame()
        return Frames(laps, empty, empty, n_sessions, date.today(), date.today(), mismatch, swaps)
    rejected = laps[laps.t < min_lap].copy()
    valid = laps[(laps.t >= min_lap) & ~laps.pre_swap]
    g = valid.groupby(["date", "sid", "session", "type", "driver", "kart"], as_index=False)
    ds = g.agg(best=("t", "min"), n_laps=("t", "size"), driver_raw=("driver_raw", "last"))
    first, last = days[0]["date"], days[-1]["date"]
    return Frames(laps, ds, rejected, n_sessions, date.fromisoformat(first), date.fromisoformat(last), mismatch, swaps)


# ---------------------------------------------------------------------------
# Driver-neutral kart effect (ridge) + bootstrap
# ---------------------------------------------------------------------------
def _design(d: pd.DataFrame):
    drivers = sorted(d.driver.unique())
    dates = sorted(d.date.unique())
    karts = sorted(d.kart.unique())
    di = {x: i for i, x in enumerate(drivers)}
    yi = {x: i for i, x in enumerate(dates)}
    ki = {x: i for i, x in enumerate(karts)}
    nD, nY, nK = len(drivers), len(dates), len(karts)
    X = np.zeros((len(d), nD + nY + nK))
    r = np.arange(len(d))
    X[r, d.driver.map(di).values] = 1
    X[r, nD + d.date.map(yi).values] = 1
    X[r, nD + nY + d.kart.map(ki).values] = 1
    pen = np.concatenate([np.full(nD, RIDGE_DRIVER), np.full(nY, 0.01), np.full(nK, RIDGE_KART)])
    return X, pen, karts, nD + nY


def _ridge(X, y, pen, w=None):
    mu = np.average(y, weights=w)
    Xw = X if w is None else X * w[:, None]
    beta = np.linalg.solve(Xw.T @ X + np.diag(pen), Xw.T @ (y - mu))
    return beta


def kart_effects(ds: pd.DataFrame, competitive_cut: float, top_n: int, reps: int, seed: int = 7) -> pd.DataFrame:
    """Driver-neutral kart effect in seconds (negative = faster than the average kart).

    Returns columns: effect, se, p_top (probability of being in the top ``top_n``).
    """
    d = ds[ds.best < competitive_cut]
    cnt = d.driver.value_counts()
    d = d[d.driver.isin(cnt[cnt >= MIN_DRIVER_SESSIONS].index)]
    if d.empty:
        return pd.DataFrame(columns=["effect", "se", "p_top"])
    X, pen, karts, koff = _design(d)
    y = d.best.values
    effect = pd.Series(_ridge(X, y, pen)[koff:], index=karts)
    eligible = d.kart.value_counts()
    eligible = eligible[eligible >= MIN_KART_SESSIONS].index
    boot = np.zeros((reps, len(karts)))
    rng = np.random.default_rng(seed)
    for b in range(reps):
        w = np.bincount(rng.integers(0, len(d), len(d)), minlength=len(d)).astype(float)
        boot[b] = _ridge(X, y, pen, w)[koff:]
    bdf = pd.DataFrame(boot, columns=karts)[list(eligible)]
    ranks = bdf.rank(axis=1, method="min")
    p_top = (ranks <= top_n).mean()
    return pd.DataFrame({"effect": effect, "se": pd.Series(boot.std(axis=0), index=karts), "p_top": p_top})


# ---------------------------------------------------------------------------
# Report table
# ---------------------------------------------------------------------------
def kart_table(
    fr: Frames,
    competitive_cut: float = COMPETITIVE_CUT_S,
    top_n: int = 5,
    reps: int = BOOTSTRAP_REPS,
    as_of: date | None = None,
) -> pd.DataFrame:
    """One row per kart, ranked by the driver-neutral effect."""
    as_of = as_of or fr.until
    ds = fr.ds
    comp = ds[ds.best < competitive_cut]

    g = comp.groupby("kart")
    t = pd.DataFrame({"n_sessions": g.size(), "n_drivers": g.driver.nunique(), "raw_median": g.best.median()})

    ef = kart_effects(ds, competitive_cut, top_n, reps)
    t = t.join(ef)

    # peak pace (outlier-filtered): best valid lap, who/when, and mean of 3 best driver-sessions
    best_idx = ds.groupby("kart").best.idxmin()
    peak = ds.loc[best_idx].set_index("kart")
    t["peak_lap"] = peak.best
    t["peak_driver"] = peak.driver_raw
    t["peak_date"] = peak.date
    t["top3_mean"] = ds.sort_values("best").groupby("kart").best.apply(lambda s: s.head(3).mean() if len(s) >= 3 else np.nan)
    # how many of the 30 fastest driver-sessions of the whole window happened on this kart
    elite = ds.nsmallest(30, "best")
    t["elite30"] = elite.groupby("kart").size()
    t["elite30"] = t.elite30.fillna(0).astype(int)

    # trend: last N days
    lo = (as_of - timedelta(days=TREND_DAYS - 1)).isoformat()
    recent = comp[comp.date >= lo]
    t["recent_median"] = recent.groupby("kart").best.median()
    t["recent_n"] = recent.groupby("kart").size()
    t["recent_n"] = t.recent_n.fillna(0).astype(int)

    # reliability: stoppage-type laps per 1000 laps (only competitive drivers' sessions)
    comp_keys = comp[["sid", "driver", "kart"]]
    L = fr.laps.merge(comp_keys, on=["sid", "driver", "kart"])
    L = L[L.lap >= 2]
    t["laps"] = L.groupby("kart").size()
    t["stoppages_per_1000"] = (L.assign(s=L.t > STOPPAGE_LAP_S).groupby("kart").s.sum() / t.laps * 1000)

    # sighting / gap flags
    seen = comp.groupby("kart").date.agg(["min", "max"])
    t["last_seen"] = seen["max"]
    t["notes"] = [_notes(k, row, comp[comp.kart == k], as_of) for k, row in t.iterrows()]

    # ranks
    ranked = t[t.n_sessions >= MIN_KART_SESSIONS].copy()
    ranked["rank"] = ranked.effect.rank(method="min").astype("Int64")
    ranked["raw_rank"] = ranked.raw_median.rank(method="min").astype("Int64")
    ranked["peak_rank"] = ranked.peak_lap.rank(method="min").astype("Int64")
    t = t.join(ranked[["rank", "raw_rank", "peak_rank"]])
    return t.sort_values(["rank", "raw_median"], na_position="last")


def _notes(kart: int, row: pd.Series, comp_k: pd.DataFrame, as_of: date) -> list[str]:
    flags = []
    if row.n_sessions < MIN_KART_SESSIONS:
        flags.append(f"too few sessions ({int(row.n_sessions)}) - not ranked")
    elif row.n_sessions < 30:
        flags.append(f"few sessions ({int(row.n_sessions)})")
    last = date.fromisoformat(row.last_seen)
    if (as_of - last).days >= 3:
        flags.append(f"not seen for {(as_of - last).days}d")
    dates = sorted(date.fromisoformat(x) for x in comp_k.date.unique())
    # longest recent gap in usage: kart pulled for repair and came back?
    for a, b in zip(dates, dates[1:]):
        gap = (b - a).days - 1
        if gap >= 4:
            since_back = int((comp_k.date >= b.isoformat()).sum())
            if since_back < 15:
                flags.append(f"back after {gap}d gap on {b} ({since_back} sessions since - older data may not apply)")
    return flags
