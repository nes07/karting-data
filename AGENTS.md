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

## Tareas de la organización GKD (Excel en Drive)

Follow-up only, usually from Nico's phone: "¿qué tareas tiene Javier?", "¿qué está vencido?", "¿de qué se trata esta?",
"marca como lista la del asado". Two jobs: explain/track tasks, and edit the workbook when asked. Nothing else: no
WhatsApp, no messages to anyone, no reminders (that stays on Nico's Mac). The task list lives only in a `.xlsx` on Google
Drive (never convert it to Google Sheets, and never commit the workbook: this repo is public). Answer in Spanish, short
and phone-friendly.

### Background (what the tasks are for)
- GKD is a rental-karting championship of about 35 drivers organised by 7 friends: Adolfo, Vicente, Javier, Juan,
  Giorgio, Ilyan and Nico. Results and standings are on the site in `web/` (don't touch it for task questions).
- December 2026 closes the season: the final at Speedpark on Sat 12 Dec (time to be confirmed), then an asado with the
  awards, where the 2027 season is presented. A "repechaje" at Sportkart390 on Sat 19 Dec is still to be confirmed
  (their regular event: 28-30 drivers, about 3 hours, 110 mil per person, inverted grid, confirmation and payment up front).
- 2027: a single category of 20 drivers; those who don't qualify can race as reserves; the entry fee goes up. Four tracks:
  Speedpark (Mar/Jun/Sep), Eliseo eKarts (Apr/Jul/Oct), km42 Paine (May/Aug/Nov) and Sportkart390 only for the December
  final, with a mandatory inverted grid. Pre-season: Dec Speedpark, Jan Eliseo, Feb km42.
- The 20 are picked with a 1000-point index: 350 for Speedpark pace (sessions since 10 May 2026), 150 for 2026
  attendance (counted from each driver's debut), 250 for Eliseo pace and 250 for km42 pace (pre-season). Within each pace
  block, the reference time scores full points and each 1% slower loses a fifth, so 5% slower scores zero. Newcomers
  start from 0, are capped at 850 and need times on 2 of the 3 tracks.
- Each track has a single contact person on the GKD side (Vicente Speedpark, Nico Eliseo, Javier km42, Giorgio Sportkart390).
  The value proposition for tracks: a returning group, one contact person, fixed dates, and their name in GKD's on-board
  reels, photos and website. Eliseo opens in December, so the visit of the 7 can't be earlier.
- The 2027 slide deck is `marketing/gkd-2027.html` (plain HTML, one `<section>` per slide); read it for the details.

### Tool
`python organizacion/tareas.py` downloads the file fresh on every call and, for edits, uploads it back in place.
Needs secrets `GKD_GOOGLE_CREDENTIALS` (service account JSON) and `GKD_TAREAS_FILE_ID`; if they are missing, say so.
- `resumen`: per person, open and overdue counts plus the next deadline.
- `ver FILA`: one task with its point's context (qué es, por confirmar, detalles, cómo se reparte) and sibling tasks.
  Use it for "¿de qué se trata?" and explain in your own words why the task exists and what "done" looks like.
- `contexto [--punto N]`: the 7 points from the "Como funciona" sheet plus the rules for how the 7 decide.
- `listar [--persona X] [--abiertas] [--vencidas] [--hasta 2026-12-10] [--punto N] [--json]`: each line starts with `[FILA]`.
- `editar FILA [--done | --no-done] [--estado "Por hacer"|"En curso"|"Listo"] [--fecha "vie 4 dic"|2026-12-04]
  [--responsable X] [--dupla X] [--nota X | --sumar-nota X] [--tarea X] [--ensayo]`
- `agregar --punto N --tarea X --responsable X --fecha F [--dupla X] [--nota X] [--ensayo]` (appends at the end).

### Rules
- Always `listar` first to get the FILA, and confirm which task you mean when the request is ambiguous; never guess a row.
- For edits, run with `--ensayo` first, show the before -> after, and apply it only if the request was explicit.
  After saving, report what changed. Drive keeps previous versions if something has to be undone.
- "Lista / hecha / done" = `--done` (sets Done = Sí and Estado = Listo). People: Adolfo, Vicente, Javier, Juan, Giorgio,
  Ilyan, Nico, or "Los 7" (all of them) and "—" (no dupla).
- Changing a date recomputes "Presentar avance" (last Monday/Thursday check-in before the deadline). The script prints
  an "Ojo" note when the Avances summary sheet would need moving a row by hand; pass it on to the user.
- Never run anything in `organizacion/recordatorios/` (the WhatsApp bot). It lives on Nico's Mac and picks up Done and
  date changes from the same file on its own.
- These are data edits only: don't commit, push or open PRs for task questions.
