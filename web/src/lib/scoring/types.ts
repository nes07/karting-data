import type { RaceStage, TrackId } from "@/lib/season";

export type Category = "F1" | "F2";

export interface Driver {
  id: string;
  alias: string;
  fullName?: string | null;
  email?: string | null;
  photoUrl?: string | null;
  active: boolean;
}

export interface Team {
  id: string;
  name: string;
  escuderia: string;
  category: Category;
  photoUrl?: string | null;
  /** Official seats: driver ids (1 or 2 filled). */
  driver1Id?: string | null;
  driver2Id?: string | null;
}

export interface Race {
  id: string;
  /** ISO date, e.g. "2026-03-22" */
  date: string;
  /** Display label, e.g. "Marzo" */
  monthLabel: string;
  isOfficial: boolean;
  /** Local start time HH:MM:SS (America/Santiago). */
  startTime: string;
  /** Venue. Rows without one predate 2027 and ran at Speedpark. */
  track?: TrackId;
  stage?: RaceStage;
}

export interface RaceResult {
  raceId: string;
  driverId: string;
  category: Category;
  /** 1-based finishing position (for DNF: the classified back-of-field slot). */
  position: number;
  /** Best lap in seconds (nullable). */
  bestTime?: number | null;
  /** True when the driver raced as a reserve (suplente) in this category. */
  isReserve: boolean;
  /** Team whose seat the reserve covered (required when isReserve). */
  replacedTeamId?: string | null;
  /**
   * Did Not Finish: started the race but didn't complete it. Earns the
   * participation point (and team attendance) but no position points; the
   * position doesn't count toward posProm. Best lap still counts.
   */
  isDnf?: boolean;
  /**
   * Team whose seat the driver held AT THE TIME of this race (snapshot).
   * Keeps team points intact when seats change mid-season. Null/undefined
   * rows fall back to the current seat holders; always null for reserves.
   */
  teamId?: string | null;
  /**
   * Starting-grid position from the qualifying session. Null when the race
   * has no quali data (legacy dates). Positions Gained = grid − finish.
   */
  gridPosition?: number | null;
}

export interface DotdAward {
  raceId: string;
  driverId: string;
  category: Category;
}

/** Penalty levels as stored in the DB enum. */
export type PenaltyLevel = "leve" | "media" | "grave" | "gravisima";

/** Points deducted per level (always negative). */
export const PENALTY_POINTS: Record<PenaltyLevel, number> = {
  leve:      -1,
  media:     -2,
  grave:     -3,
  gravisima: -4,
};

export interface Penalty {
  raceId: string;
  driverId: string;
  category: Category;
  /** Deduction in points (negative number, e.g. −1 for leve). */
  points: number;
  level: PenaltyLevel;
  reason?: string | null;
}

export interface ScoringConfig {
  /** Points for P1 per category. F1: 16, F2: 16. */
  maxPoints: Record<Category, number>;
  /** Bonus per race attended, official (non-reserve) pilots only (Art. 18). */
  participationPoint: number;
  /** Bonus per DOTD award; adds to the driver and to their team (Art. 19). */
  dotdPoint: number;
  /** Fraction of a reserve's position points credited to the replaced team. */
  reserveTeamFactor: number;
  /** Bonus per official pilot present in a race, credited to the team (Art. 20). */
  teamParticipationPoint: number;
  /**
   * 2027 scale for a grid of N: the winner earns N+9 and the last one 1.
   * Unset keeps the linear 2026 scale (maxPoints).
   */
  gridSize?: number;
  /** Automatic worst-result drop. Defaults to true (2026); 2027 has none. */
  dropWorst?: boolean;
}

// Note: F2 originally awarded max 15 (standings.py), but the live sheet now
// uses 16 for both categories (verified against real data during migration).
export const DEFAULT_SCORING_CONFIG: ScoringConfig = {
  maxPoints: { F1: 16, F2: 16 },
  participationPoint: 1,
  dotdPoint: 1,
  reserveTeamFactor: 0.5,
  teamParticipationPoint: 1,
};

/** 2027: 16-driver grids, every round counts, attendance is not a bonus. */
export const SCORING_CONFIG_2027: ScoringConfig = {
  maxPoints: { F1: 16, F2: 16 },
  participationPoint: 0,
  dotdPoint: 1,
  reserveTeamFactor: 0.5,
  teamParticipationPoint: 0,
  gridSize: 16,
  dropWorst: false,
};

export interface ChampionshipData {
  drivers: Driver[];
  teams: Team[];
  /** Official races only, any order (engine sorts by date). */
  races: Race[];
  results: RaceResult[];
  dotd: DotdAward[];
  penalties: Penalty[];
  config: ScoringConfig;
}

export interface DriverRaceCell {
  raceId: string;
  monthLabel: string;
  position: number;
  /** Points earned that race: position pts + participation + DOTD − penalty (folded in). */
  points: number;
  isReserve: boolean;
  /** Total penalty deducted this race (0 if none, negative if penalized). */
  penaltyPoints: number;
  /** True when this race is the driver's automatically dropped worst result. */
  dropped?: boolean;
  /** True when the driver started but did not finish this race. */
  dnf?: boolean;
}

export interface DriverStandingRow {
  rank: number;
  driverId: string;
  alias: string;
  /** Escudería of the official team, or "RD" if only reserve in this category. */
  escuderia: string;
  isReserve: boolean;
  totalPoints: number;
  positionPoints: number;
  participationPoints: number;
  dotdPoints: number;
  /** Total penalty deductions this season (negative or 0). */
  penaltyPoints: number;
  races: DriverRaceCell[];
  /** Points removed by the automatic worst-result drop (0 if none). */
  droppedPoints: number;
  /** Average finishing position across attended races (tiebreaker 1). */
  posProm: number | null;
  /** Best lap across official races (tiebreaker 2). */
  bestTime: number | null;
  /** Rank change vs standings before the latest race. Null on debut. */
  variation: number | null;
}

export interface TeamRaceCell {
  raceId: string;
  monthLabel: string;
  /** Full team points for the race: position pts + reserve halves + attendance + DOTD − penalty. */
  points: number;
  officialParticipated: boolean;
  /** Total penalty deducted this race (0 if none, negative if penalized). */
  penaltyPoints: number;
  /** Points removed this race because a member's worst result was dropped (0 if none). */
  droppedPoints: number;
}

export interface TeamStandingRow {
  rank: number;
  teamId: string;
  name: string;
  escuderia: string;
  driver1Alias: string | null;
  driver2Alias: string | null;
  totalPoints: number;
  participationPoints: number;
  /** Total penalty deductions this season (negative or 0). */
  penaltyPoints: number;
  races: TeamRaceCell[];
  /** Points removed by the drivers' automatic worst-result drops (0 if none). */
  droppedPoints: number;
  posProm: number | null;
  bestTime: number | null;
  variation: number | null;
}

/** A 2027 escudería: the F1 pair plus the F2 pair that share its name. */
export interface SquadStandingRow {
  rank: number;
  escuderia: string;
  f1: TeamStandingRow | null;
  f2: TeamStandingRow | null;
  pointsF1: number;
  pointsF2: number;
  totalPoints: number;
  races: Array<{ raceId: string; monthLabel: string; points: number }>;
  posProm: number | null;
  bestTime: number | null;
}
