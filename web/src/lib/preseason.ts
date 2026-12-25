/**
 * Clasificatoria 2027: ranking de pretemporada, lista de cupos y armado de
 * escuderías. Todo se calcula al leer; no hay tablas que mantener a mano.
 *
 * Reglas:
 *   - Por pista cuenta la mejor vuelta de sus fechas de pretemporada.
 *   - En una pista con N pilotos el primero suma N+9 y el último 1.
 *   - El ranking es la suma de las tres pistas. Desempate: más primeros
 *     lugares, mejor segundo resultado, menor diferencia % con el mejor.
 *   - Para clasificar hay que tener tiempo en las tres pistas.
 */
import { gridPoints } from "@/lib/scoring/engine";
import { RANKED_TRACKS, type TrackId } from "@/lib/season";

export const GRID_SIZE = 16;
export const SQUAD_COUNT = 8;

export interface PreseasonLap {
  driver_id: string;
  session_date: string;
  best_time: number;
  track: TrackId;
}

export interface PreseasonDate {
  date: string;
  track: TrackId;
}

export interface PreseasonCell {
  position: number;
  time: number;
  date: string;
  points: number;
  /** Diferencia con la mejor vuelta de la pista, en %. */
  gapPct: number;
}

export interface PreseasonRow {
  rank: number;
  driverId: string;
  alias: string;
  tracks: Partial<Record<TrackId, PreseasonCell>>;
  total: number;
  /** Tiene tiempo en las tres pistas. */
  complete: boolean;
  /** Pistas que ya se corrieron y en las que no tiene tiempo. */
  missing: TrackId[];
}

export interface PreseasonDateStatus extends PreseasonDate {
  /** Pilotos con tiempo ese día. */
  drivers: number;
}

export interface PreseasonRanking {
  rows: PreseasonRow[];
  dates: PreseasonDateStatus[];
  /** Pistas con al menos un tiempo. */
  tracksWithTimes: TrackId[];
  datesWithTimes: number;
}

export function computePreseason(
  laps: PreseasonLap[],
  dates: PreseasonDate[],
  aliasById: Map<string, string>
): PreseasonRanking {
  const scheduled = new Set(dates.map((d) => `${d.date}|${d.track}`));
  const valid = laps.filter(
    (l) =>
      l.best_time > 0 &&
      l.best_time < 999 &&
      scheduled.has(`${l.session_date}|${l.track}`)
  );

  const driversByDate = new Map<string, Set<string>>();
  for (const l of valid) {
    const key = `${l.session_date}|${l.track}`;
    if (!driversByDate.has(key)) driversByDate.set(key, new Set());
    driversByDate.get(key)!.add(l.driver_id);
  }

  const cells = new Map<string, Partial<Record<TrackId, PreseasonCell>>>();
  const tracksWithTimes: TrackId[] = [];

  for (const { id: track } of RANKED_TRACKS) {
    const best = new Map<string, { time: number; date: string }>();
    for (const l of valid) {
      if (l.track !== track) continue;
      const cur = best.get(l.driver_id);
      if (!cur || l.best_time < cur.time) {
        best.set(l.driver_id, { time: l.best_time, date: l.session_date });
      }
    }
    if (best.size === 0) continue;
    tracksWithTimes.push(track);

    const sorted = [...best.entries()].sort(
      (a, b) => a[1].time - b[1].time || a[1].date.localeCompare(b[1].date)
    );
    const leader = sorted[0][1].time;
    let position = 0;
    sorted.forEach(([driverId, b], i) => {
      // Mismo tiempo, misma posición (y mismos puntos).
      if (i === 0 || b.time !== sorted[i - 1][1].time) position = i + 1;
      const row = cells.get(driverId) ?? {};
      row[track] = {
        position,
        time: b.time,
        date: b.date,
        points: gridPoints(position, sorted.length),
        gapPct: ((b.time - leader) / leader) * 100,
      };
      cells.set(driverId, row);
    });
  }

  const rows: PreseasonRow[] = [...cells.entries()].map(([driverId, tracks]) => {
    const own = Object.values(tracks);
    return {
      rank: 0,
      driverId,
      alias: aliasById.get(driverId) ?? "?",
      tracks,
      total: own.reduce((s, c) => s + c.points, 0),
      complete: RANKED_TRACKS.every((t) => tracks[t.id] != null),
      missing: tracksWithTimes.filter((t) => tracks[t] == null),
    };
  });

  rows.sort(comparePreseason);
  rows.forEach((r, i) => {
    r.rank = i + 1;
  });

  return {
    rows,
    dates: [...dates]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        date: d.date,
        track: d.track,
        drivers: driversByDate.get(`${d.date}|${d.track}`)?.size ?? 0,
      })),
    tracksWithTimes,
    datesWithTimes: driversByDate.size,
  };
}

function comparePreseason(a: PreseasonRow, b: PreseasonRow): number {
  // A quien le falta una pista ya corrida va después, sume lo que sume.
  const missing = Number(a.missing.length > 0) - Number(b.missing.length > 0);
  if (missing !== 0) return missing;
  if (a.total !== b.total) return b.total - a.total;

  const positions = (r: PreseasonRow) =>
    Object.values(r.tracks)
      .map((c) => c.position)
      .sort((x, y) => x - y);
  const pa = positions(a);
  const pb = positions(b);

  const wins = (p: number[]) => p.filter((x) => x === 1).length;
  if (wins(pa) !== wins(pb)) return wins(pb) - wins(pa);

  const second = (p: number[]) => p[1] ?? Number.POSITIVE_INFINITY;
  if (second(pa) !== second(pb)) return second(pa) - second(pb);

  const gap = (r: PreseasonRow) =>
    Object.values(r.tracks).reduce((s, c) => s + c.gapPct, 0);
  return gap(a) - gap(b) || a.alias.localeCompare(b.alias);
}

// ── Cupos ────────────────────────────────────────────────────────────────────

export interface EntrySeat {
  driverId: string;
  alias: string;
  /** Por qué entró: "Campeón F1 2026", "Mejor en Km42", "Ranking #9"... */
  reason: string;
  /** Lugar en el ranking de pretemporada (null si no corrió). */
  rank: number | null;
}

export interface EntryList {
  F1: EntrySeat[];
  F2: EntrySeat[];
}

export interface NamedDriver {
  driverId: string;
  alias: string;
  reason: string;
}

/**
 * F1: cupos con nombre (campeón F1 2026, podio F2 2026, mejor de cada pista)
 * y el resto por ranking hasta 16. F2: los 16 siguientes del ranking. Si
 * alguien tiene dos méritos ocupa un solo cupo y la lista baja uno más.
 * Dentro de cada categoría el orden es el del ranking.
 */
export function selectEntry(
  ranking: PreseasonRanking,
  named: NamedDriver[]
): EntryList {
  const rowById = new Map(ranking.rows.map((r) => [r.driverId, r]));
  const eligible = ranking.rows.filter((r) => r.complete);

  const seats = new Map<string, EntrySeat>();
  const add = (driverId: string, alias: string, reason: string) => {
    const cur = seats.get(driverId);
    if (cur) {
      cur.reason = `${cur.reason} · ${reason}`;
      return;
    }
    seats.set(driverId, {
      driverId,
      alias,
      reason,
      rank: rowById.get(driverId)?.rank ?? null,
    });
  };

  for (const n of named) add(n.driverId, n.alias, n.reason);
  for (const track of RANKED_TRACKS) {
    const winner = eligible
      .filter((r) => r.tracks[track.id])
      .sort((a, b) => a.tracks[track.id]!.time - b.tracks[track.id]!.time)[0];
    if (winner) add(winner.driverId, winner.alias, `Mejor en ${track.short}`);
  }

  const rest = eligible.filter((r) => !seats.has(r.driverId));
  const openF1 = Math.max(0, GRID_SIZE - seats.size);
  for (const r of rest.slice(0, openF1)) {
    add(r.driverId, r.alias, `Ranking #${r.rank}`);
  }

  const byRank = (a: EntrySeat, b: EntrySeat) =>
    (a.rank ?? Number.POSITIVE_INFINITY) - (b.rank ?? Number.POSITIVE_INFINITY);

  return {
    F1: [...seats.values()].sort(byRank),
    F2: rest.slice(openF1, openF1 + GRID_SIZE).map((r) => ({
      driverId: r.driverId,
      alias: r.alias,
      reason: `Ranking #${r.rank}`,
      rank: r.rank,
    })),
  };
}

// ── Equipos y escuderías ─────────────────────────────────────────────────────

/** Lugares (1-16) que forman el equipo k: 1º con 16º, 2º con 15º... */
export function teamSlots(k: number): [number, number] {
  return [k, GRID_SIZE + 1 - k];
}

/** El equipo k de F1 comparte escudería con el equipo 9-k de F2. */
export function pairedF2Team(k: number): number {
  return SQUAD_COUNT + 1 - k;
}

export interface SquadDraft {
  /** Número del equipo de F1 (1-8). */
  f1Team: number;
  f2Team: number;
  f1: [EntrySeat | null, EntrySeat | null];
  f2: [EntrySeat | null, EntrySeat | null];
}

/** Las 8 escuderías de cuatro. Los asientos sin clasificado quedan en null. */
export function buildSquads(entry: EntryList): SquadDraft[] {
  const pick = (
    list: EntrySeat[],
    k: number
  ): [EntrySeat | null, EntrySeat | null] => {
    const [a, b] = teamSlots(k);
    return [list[a - 1] ?? null, list[b - 1] ?? null];
  };
  return Array.from({ length: SQUAD_COUNT }, (_, i) => {
    const f1Team = i + 1;
    const f2Team = pairedF2Team(f1Team);
    return {
      f1Team,
      f2Team,
      f1: pick(entry.F1, f1Team),
      f2: pick(entry.F2, f2Team),
    };
  });
}
