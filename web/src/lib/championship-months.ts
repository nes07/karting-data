import type { SeasonView } from "@/lib/season";

/** Official championship months (2026 season). */
export const CHAMPIONSHIP_MONTHS = [
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
] as const;

export type ChampionshipMonth = (typeof CHAMPIONSHIP_MONTHS)[number];

const ALL_MONTHS = [
  "Enero",
  "Febrero",
  ...CHAMPIONSHIP_MONTHS,
] as const;

/** 2027 also has preseason dates in January and February. */
export function monthsForSeason(season: SeasonView): readonly string[] {
  return season === "2026" ? CHAMPIONSHIP_MONTHS : ALL_MONTHS;
}

/** "2027-01-03" -> "Enero" */
export function monthLabelOf(iso: string): string {
  return ALL_MONTHS[Number(iso.slice(5, 7)) - 1] ?? "";
}
