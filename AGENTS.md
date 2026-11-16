# Agent instructions

## Kart analyst (karteando.cl) - read-only

Used to answer questions like "top 5 karts right now" before the GKD championship final (Dec 12, 2026).
Answer only; do **not** modify files, commit, push or open PRs for these questions, and do not touch `web/`.

### How to answer
1. From the repo root run: `python -m kart_performance` (refreshes the cache from karteando.cl, ~5 s, then prints the report).
   - `--top N` list size, `--all` every kart, `--json` machine-readable, `--since YYYY-MM-DD` (default 2026-11-01),
     `--offline` skip the download. If the network call fails, say so and offer `--offline` (stale cache).
2. Reply with: the top 5 and bottom 5, `p(top5)`, the CAVEATS section, and the peak-pace table when asked about
   fastest laps / who set them. Quote the "as of" window (`since -> until`) from the first line of the output.

### How to read it
- **Main ranking = driver-neutral kart effect** (seconds per lap vs the average kart, negative = faster) after removing
  each driver's own level and each day's conditions. It is NOT raw lap time: good drivers cluster on some karts.
- `p(top5)` is the probability the kart truly belongs in the top 5; neighbours within the +/- are statistically tied.
  Prefer karts that are top 5 on **both** the driver-neutral and the raw-median ranking.
- **Peak pace** = best valid lap per kart (laps under 36.5 s are timing glitches and are dropped). Use it for "which kart
  lets a top driver extract the most", together with `In fastest-30` and who set the lap.
- Never rank by a single best lap alone. Backtests (Nov 1-15) showed the median/driver-neutral measures predict later days
  better than best-single-lap, and all of them beat random; picking the predicted top 5 was worth roughly 0.2-0.3 s/lap.
- A kart that was out of service and returned (CAVEATS: "back after Nd gap") has older data that may not apply.

### Data facts (do not re-derive)
- Source: `https://www.karteando.cl/api/races-v0?date=` and `race-results-v0?sessionId=` (public, no auth). The ranking page's
  `kart-records-v0` is top-10-only over rolling windows and its `bestTime` field has phantom values (33.480 s, 21.128 s); don't use it.
- Dates are Chile local time (UTC-3 in season); API `sessionDate` is UTC.
- Karts run 1-24 (the website dropdown only shows 1-22). Real track floor is ~37.15 s.
- Cache: `kart_performance/data/days/*.json` (committed). Tests: `python -m unittest discover -s kart_performance/tests -t .`
