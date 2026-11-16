"""Run:  python -m unittest discover -s kart_performance/tests -t .   (from the repo root)"""

import unittest
from datetime import date
from unittest import mock

import numpy as np

from kart_performance import client, metrics


def _day(d, sessions):
    return {"date": d, "sessions": sessions}


def _session(sid, drivers, stype="carrera"):
    return {"id": sid, "name": sid, "type": stype, "start_utc": None, "n_drivers": len(drivers), "n_laps": 0, "drivers": drivers}


def _drv(name, kart, laps_s, best_s=None):
    return {"name": name, "kart": kart, "pos": 1, "best": int(round((best_s if best_s is not None else min(laps_s)) * 1000)),
            "laps": [int(round(t * 1000)) for t in laps_s]}


class NormName(unittest.TestCase):
    def test_strips_club_prefix_and_case(self):
        self.assertEqual(metrics.norm_name("GKD Nico E "), "nico e")
        self.assertEqual(metrics.norm_name("gkd_Adolfo"), "adolfo")
        self.assertEqual(metrics.norm_name("Gkdrive"), "gkdrive")  # not a prefix
        self.assertEqual(metrics.norm_name(None), "")


class Frames(unittest.TestCase):
    def test_glitch_lap_dropped_and_lap_list_beats_besttime_field(self):
        day = _day("2026-11-10", [_session("s1", [
            _drv("A", 5, [21.1, 38.5, 39.0]),                       # glitch lap inside the list
            _drv("B", 6, [38.9, 39.2], best_s=33.48),               # phantom bestTime
        ])])
        fr = metrics.build_frames([day])
        best = fr.ds.set_index("driver").best
        self.assertAlmostEqual(best["a"], 38.5)
        self.assertAlmostEqual(best["b"], 38.9)                     # NOT 33.48
        self.assertEqual(len(fr.rejected), 1)
        self.assertEqual(fr.n_besttime_mismatch, 1)

    def test_laps_before_mid_race_stop_not_credited_to_listed_kart(self):
        # led on the old kart (37.8 best), 130s stop = kart swap, finished on the listed kart (kart 2)
        day = _day("2026-11-15", [_session("s1", [_drv("Nico", 2, [39.8, 37.8, 38.1, 130.2, 41.0, 40.5, 40.9])])])
        fr = metrics.build_frames([day])
        self.assertAlmostEqual(fr.ds.best.iloc[0], 40.5)          # NOT 37.8
        self.assertEqual(fr.n_swap_suspect, 1)

    def test_missing_kart_or_name_skipped(self):
        day = _day("2026-11-10", [_session("s1", [_drv("A", None, [38.0]), {"name": None, "kart": 3, "pos": 1, "best": 38000, "laps": [38000]}])])
        self.assertTrue(metrics.build_frames([day]).ds.empty)


class DriverNeutral(unittest.TestCase):
    def _confounded_days(self):
        """Kart 3 is truly SLOWEST (+0.3) but gets the fastest drivers; kart 1 is truly fastest (-0.3)."""
        rng = np.random.default_rng(0)
        true = {1: -0.3, 2: 0.0, 3: 0.3}
        skill = {"fast1": 37.9, "fast2": 38.0, "fast3": 38.1, "mid1": 39.3, "mid2": 39.4, "mid3": 39.5, "mid4": 39.6, "mid5": 39.7}
        days = []
        for di in range(12):
            sessions = []
            for si in range(6):
                drivers = []
                for name, base in skill.items():
                    # fast drivers mostly on kart 3, slow drivers mostly on kart 1
                    p = [0.1, 0.2, 0.7] if name.startswith("fast") else [0.6, 0.3, 0.1]
                    kart = int(rng.choice([1, 2, 3], p=p))
                    t = base + true[kart] + rng.normal(0, 0.12)
                    drivers.append(_drv(name, kart, [t + 0.4, t, t + 0.6]))
                sessions.append(_session(f"d{di}s{si}", drivers))
            days.append(_day(f"2026-11-{di + 1:02d}", sessions))
        return days

    def test_neutral_effect_is_not_fooled_by_driver_mix(self):
        fr = metrics.build_frames(self._confounded_days())
        t = metrics.kart_table(fr, top_n=1, reps=30)
        # naive view: kart 3 looks fastest because fast drivers use it ...
        self.assertEqual(t.raw_median.idxmin(), 3)
        # ... the driver-neutral ranking recovers the truth: 1 fastest, 3 slowest
        self.assertEqual(int(t.loc[1, "rank"]), 1)
        self.assertEqual(int(t.loc[3, "rank"]), 3)
        self.assertGreater(t.loc[1, "p_top"], 0.8)

    def test_back_after_gap_is_flagged(self):
        sessions = lambda ds: [_day(d, [_session(f"s{d}", [_drv(f"d{i}", 7, [38.5 + i * 0.05]) for i in range(10)])]) for d in ds]
        days = sessions([f"2026-11-0{i}" for i in range(1, 4)] + ["2026-11-13"])
        fr = metrics.build_frames(days)
        t = metrics.kart_table(fr, reps=5, as_of=date(2026, 11, 13))
        self.assertTrue(any("back after" in n for n in t.loc[7, "notes"]))


class Cache(unittest.TestCase):
    def test_unchanged_sessions_are_not_refetched(self):
        listing = {"races": [{"sessionId": "x", "sessionName": "x", "sessionType": "carrera", "sessionDate": "2026-11-10T20:00:00Z",
                              "totalDrivers": 1, "totalLaps": 3}]}
        results = {"race": {"drivers": [{"driverName": "A", "kartNumber": 4, "finalPosition": 1, "bestTime": 38000,
                                         "laps": [{"time": 38000}, {"time": 39000}, {"time": 40000}]}]}}
        calls = []

        def fake_get(http, path, params):
            calls.append(path)
            return listing if path == "races-v0" else results

        with mock.patch.object(client, "_get", fake_get):
            first = client.fetch_day(date(2026, 11, 10), None)
            n_first = calls.count("race-results-v0")
            second = client.fetch_day(date(2026, 11, 10), None, previous=first)
        self.assertEqual(n_first, 1)
        self.assertEqual(calls.count("race-results-v0"), 1)          # reused on refresh
        self.assertEqual(second["sessions"][0]["drivers"][0]["laps"], [38000, 39000, 40000])


if __name__ == "__main__":
    unittest.main()
