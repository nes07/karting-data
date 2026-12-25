/**
 * Data layer: loads championship data from Supabase and computes standings
 * with the points engine. Used by public pages (anon key, RLS public read).
 */
import { createClient as createSupabase } from "@supabase/supabase-js";
import {
  computeDriverStandings,
  computeSquadStandings,
  computeTeamStandings,
} from "@/lib/scoring/engine";
import {
  Category,
  ChampionshipData,
  DEFAULT_SCORING_CONFIG,
  DotdAward,
  Driver,
  DriverStandingRow,
  Penalty,
  PENALTY_POINTS,
  PenaltyLevel,
  Race,
  RaceResult,
  SCORING_CONFIG_2027,
  ScoringConfig,
  SquadStandingRow,
  Team,
  TeamStandingRow,
} from "@/lib/scoring/types";

import {
  computeVueltaRapida,
  lapsFor,
  type LapTimeInput,
  type VueltaRapidaRow,
} from "@/lib/vuelta-rapida";
import {
  computePreseason,
  type EntryList,
  type PreseasonLap,
  type PreseasonRanking,
} from "@/lib/preseason";
import {
  isSeasonSchemaError,
  PRESEASON_DATES,
  RANKED_TRACKS,
  seasonOfDate,
  stageOf,
  trackIdOf,
  type RaceStage,
  type SeasonView,
  type TrackId,
} from "@/lib/season";
import { compactGridPositions } from "@/lib/karteando-quali";
import { normalizeStartTime } from "@/lib/race-datetime";
export { TRACK_RESET_DATE, type VueltaRapidaRow } from "@/lib/vuelta-rapida";

function db() {
  return createSupabase(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

export interface DotdEntry {
  date: string;
  monthLabel: string;
  alias: string;
  photoUrl: string | null;
  category: Category;
  reason: string | null;
}

export interface MediaEntry {
  tipo: string;
  titulo: string;
  url: string;
  fecha: string | null;
}

export interface PenaltyEntry {
  date: string;
  monthLabel: string;
  alias: string;
  category: Category;
  level: PenaltyLevel;
  /** Deduction (negative, e.g. −1). */
  points: number;
  reason: string | null;
}

export interface CalendarDate {
  monthLabel: string;
  date: string;
  startTime: string;
  track: TrackId;
  stage: RaceStage;
}

export interface SiteData {
  season: SeasonView;
  data: ChampionshipData;
  driversF1: DriverStandingRow[];
  driversF2: DriverStandingRow[];
  teamsF1: TeamStandingRow[];
  teamsF2: TeamStandingRow[];
  /** Escuderías of four. Empty in 2026. */
  squads: SquadStandingRow[];
  /** Speedpark ranking of the season (the only one in 2026). */
  vueltaRapida: VueltaRapidaRow[];
  /** One ranking per venue; laps from different tracks never mix. */
  vrByTrack: Partial<Record<TrackId, VueltaRapidaRow[]>>;
  /** Live qualifying ranking. Null in 2026. */
  preseason: PreseasonRanking | null;
  /** Qualifying result once the admin closes it (null before that). */
  qualifying: { closedAt: string; entry: EntryList } | null;
  /** At least one league round has published results. */
  leagueStarted: boolean;
  dotd: DotdEntry[];
  penalties: PenaltyEntry[];
  media: MediaEntry[];
  /** Dates that drive the calendar and the countdown. */
  raceDates: CalendarDate[];
  updatedAt: string;
}

/** PostgREST returns at most 1000 rows per request. */
const PAGE = 1000;

export async function loadLapTimes(): Promise<PreseasonLap[]> {
  const client = db();
  const laps: PreseasonLap[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from("lap_times")
      .select("*")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Supabase: ${error.message}`);
    for (const l of data ?? []) {
      laps.push({
        driver_id: l.driver_id,
        session_date: l.session_date,
        best_time: Number(l.best_time),
        track: trackIdOf(l.track),
      });
    }
    if ((data ?? []).length < PAGE) return laps;
  }
}

async function loadRaceResults(client: ReturnType<typeof db>) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from("race_results")
      .select("*")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Supabase: ${error.message}`);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

/** Season row; null while migration 0011 has not been applied. */
async function loadSeasonRow(client: ReturnType<typeof db>, season: SeasonView) {
  const { data, error } = await client
    .from("seasons")
    .select("qualifying_closed_at, entry")
    .eq("year", Number(season))
    .maybeSingle();
  if (error) {
    if (isSeasonSchemaError(error.message)) return null;
    throw new Error(`Supabase: ${error.message}`);
  }
  return data;
}

export async function loadSiteData(season: SeasonView): Promise<SiteData> {
  const client = db();
  const inSeason = (iso: string) => seasonOfDate(iso) === season;

  const [drv, tms, rcs, allResults, dt, pen, allLaps, med, cfg, seasonRow] =
    await Promise.all([
      client.from("drivers").select("*"),
      client.from("teams").select("*").eq("active", true),
      client.from("races").select("*").order("date"),
      loadRaceResults(client),
      client.from("dotd").select("*"),
      client.from("penalties").select("*").order("created_at"),
      loadLapTimes(),
      client.from("media").select("*").order("fecha", { ascending: false }),
      client.from("scoring_config").select("*").single(),
      loadSeasonRow(client, season),
    ]);

  for (const r of [drv, tms, rcs, dt, pen, med]) {
    if (r.error) throw new Error(`Supabase: ${r.error.message}`);
  }

  const raceRows = (rcs.data ?? []).filter((r) => inSeason(r.date));
  const raceIds = new Set(raceRows.map((r) => r.id));
  const teamRows = (tms.data ?? []).filter(
    (t) => String(t.season ?? 2026) === season
  );
  const resultRows = allResults.filter((r) => raceIds.has(r.race_id));
  const dotdRows = (dt.data ?? []).filter((d) => raceIds.has(d.race_id));
  const penaltyRows = (pen.data ?? []).filter((p) => raceIds.has(p.race_id));
  const mediaRows = (med.data ?? []).filter((m) =>
    m.fecha ? inSeason(m.fecha) : season === "2026"
  );

  const drivers: Driver[] = (drv.data ?? []).map((d) => ({
    id: d.id,
    alias: d.alias,
    fullName: d.full_name,
    email: d.email,
    photoUrl: d.photo_url ?? null,
    active: d.active,
  }));
  const teams: Team[] = teamRows.map((t) => ({
    id: t.id,
    name: t.name,
    escuderia: t.escuderia,
    category: t.category,
    photoUrl: t.photo_url ?? null,
    driver1Id: t.driver1_id,
    driver2Id: t.driver2_id,
  }));
  const races: Race[] = raceRows.map((r) => ({
    id: r.id,
    date: r.date,
    monthLabel: r.month_label,
    isOfficial: r.is_official,
    startTime: normalizeStartTime(r.start_time ?? "12:00:00"),
    track: trackIdOf(r.track),
    stage: stageOf(r.stage),
  }));
  const results: RaceResult[] = compactGridPositions(
    resultRows.map((r) => ({
      raceId: r.race_id,
      driverId: r.driver_id,
      category: r.category,
      position: r.position,
      bestTime: r.best_time,
      isReserve: r.is_reserve,
      replacedTeamId: r.replaced_team_id,
      isDnf: r.is_dnf ?? false,
      teamId: r.team_id ?? null,
      gridPosition: r.grid_position ?? null,
    }))
  );
  const dotdAwards: DotdAward[] = dotdRows.map((d) => ({
    raceId: d.race_id,
    driverId: d.driver_id,
    category: d.category,
  }));

  const penaltyItems: Penalty[] = penaltyRows.map((p) => ({
    raceId: p.race_id,
    driverId: p.driver_id,
    category: p.category as Category,
    level: p.level as PenaltyLevel,
    points: PENALTY_POINTS[p.level as PenaltyLevel],
    reason: p.reason ?? null,
  }));

  const config: ScoringConfig =
    season === "2027"
      ? SCORING_CONFIG_2027
      : cfg.data
    ? {
        maxPoints: { F1: cfg.data.f1_max_points, F2: cfg.data.f2_max_points },
        participationPoint: Number(cfg.data.participation_point),
        dotdPoint: Number(cfg.data.dotd_point),
        reserveTeamFactor: Number(cfg.data.reserve_team_factor),
        teamParticipationPoint: Number(cfg.data.team_participation_point),
      }
    : DEFAULT_SCORING_CONFIG;

  const data: ChampionshipData = {
    drivers,
    teams,
    races,
    results,
    dotd: dotdAwards,
    penalties: penaltyItems,
    config,
  };

  const aliasById = new Map(drivers.map((d) => [d.id, d.alias]));
  const driverById = new Map(drivers.map((d) => [d.id, d]));
  const raceById = new Map(races.map((r) => [r.id, r]));

  const penaltyEntries: PenaltyEntry[] = penaltyRows
    .map((p) => {
      const race = raceById.get(p.race_id);
      return {
        date: race?.date ?? "",
        monthLabel: race?.monthLabel ?? "",
        alias: aliasById.get(p.driver_id) ?? "?",
        category: p.category as Category,
        level: p.level as PenaltyLevel,
        points: PENALTY_POINTS[p.level as PenaltyLevel],
        reason: p.reason ?? null,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const dotdEntries: DotdEntry[] = dotdRows
    .map((d) => {
      const race = raceById.get(d.race_id);
      return {
        date: race?.date ?? "",
        monthLabel: race?.monthLabel ?? "",
        alias: aliasById.get(d.driver_id) ?? "?",
        photoUrl: driverById.get(d.driver_id)?.photoUrl ?? null,
        category: d.category as Category,
        reason: d.reason,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const calendar: CalendarDate[] = races
    .filter((r) => r.isOfficial || r.stage !== "league")
    .map((r) => ({
      monthLabel: r.monthLabel,
      date: r.date,
      startTime: r.startTime,
      track: r.track ?? "speedpark",
      stage: r.stage ?? "league",
    }));
  if (season === "2027" && !calendar.some((r) => r.stage === "preseason")) {
    calendar.push(
      ...PRESEASON_DATES.map((d) => ({
        monthLabel: "",
        date: d.date,
        startTime: "12:00:00",
        track: d.track,
        stage: "preseason" as const,
      }))
    );
    calendar.sort((a, b) => a.date.localeCompare(b.date));
  }

  const vrTracks = season === "2026" ? RANKED_TRACKS.slice(0, 1) : RANKED_TRACKS;
  const vrByTrack: SiteData["vrByTrack"] = {};
  for (const t of vrTracks) {
    vrByTrack[t.id] = computeVueltaRapida(
      lapsFor(allLaps, season, t.id) as LapTimeInput[],
      aliasById
    );
  }

  const teamsF1 = computeTeamStandings(data, "F1");
  const teamsF2 = computeTeamStandings(data, "F2");
  const official = new Set(races.filter((r) => r.isOfficial).map((r) => r.id));
  const closedAt = seasonRow?.qualifying_closed_at ?? null;

  return {
    season,
    data,
    driversF1: computeDriverStandings(data, "F1"),
    driversF2: computeDriverStandings(data, "F2"),
    teamsF1,
    teamsF2,
    squads: season === "2027" ? computeSquadStandings(teamsF1, teamsF2) : [],
    vueltaRapida: vrByTrack.speedpark ?? [],
    vrByTrack,
    preseason:
      season === "2027"
        ? computePreseason(
            allLaps,
            calendar.filter((d) => d.stage === "preseason"),
            aliasById
          )
        : null,
    qualifying:
      closedAt && seasonRow?.entry
        ? { closedAt, entry: seasonRow.entry as EntryList }
        : null,
    leagueStarted: results.some((r) => official.has(r.raceId)),
    dotd: dotdEntries,
    penalties: penaltyEntries,
    media: mediaRows.map((m) => ({
      tipo: m.tipo,
      titulo: m.titulo,
      url: m.url,
      fecha: m.fecha,
    })),
    raceDates: calendar,
    updatedAt: new Date().toISOString(),
  };
}
