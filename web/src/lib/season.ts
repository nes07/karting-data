/** Temporadas y pistas: todo lo que distingue 2026 de 2027. Sin IO ni JSX. */

export type SeasonView = "2026" | "2027";

export const CURRENT_SEASON: SeasonView = "2027";

/** `?temporada=2026` abre el archivo; cualquier otra cosa es la temporada actual. */
export function seasonFromParam(
  value: string | string[] | null | undefined
): SeasonView {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "2026" ? "2026" : CURRENT_SEASON;
}

/** Mantiene la temporada elegida al navegar. */
export function withSeason(href: string, season: SeasonView): string {
  if (season === CURRENT_SEASON) return href;
  const [path, query = ""] = href.split("?");
  const params = new URLSearchParams(query);
  params.set("temporada", season);
  return `${path}?${params.toString()}`;
}

/** Temporada a la que pertenece una fecha ISO. */
export function seasonOfDate(iso: string): SeasonView {
  return iso.slice(0, 4) >= "2027" ? "2027" : "2026";
}

export type TrackId = "speedpark" | "km42" | "pirque" | "sportkart390";
export type RaceStage = "preseason" | "league" | "closing";

export interface Track {
  id: TrackId;
  name: string;
  short: string;
  role: string;
  photo: string | null;
  /** Cuenta para Vuelta Rápida y clasificatoria. */
  ranked: boolean;
  /** Sus sesiones se pueden importar desde Karteando. */
  karteando: boolean;
}

export const TRACKS: readonly Track[] = [
  {
    id: "speedpark",
    name: "Speedpark",
    short: "Speedpark",
    role: "Liga y clasificatoria",
    photo: "/tracks/speedpark.jpg",
    ranked: true,
    karteando: true,
  },
  {
    id: "km42",
    name: "Km42 Paine",
    short: "Km42",
    role: "Liga y clasificatoria",
    photo: "/tracks/km42.jpg",
    ranked: true,
    karteando: false,
  },
  {
    id: "pirque",
    name: "Pirque",
    short: "Pirque",
    role: "Liga y clasificatoria",
    photo: null,
    ranked: true,
    karteando: false,
  },
  {
    id: "sportkart390",
    name: "Sportkart390",
    short: "Sportkart",
    role: "Cierre · fuera del ranking",
    photo: "/tracks/sportkart390.jpg",
    ranked: false,
    karteando: false,
  },
];

export const RANKED_TRACKS: readonly Track[] = TRACKS.filter((t) => t.ranked);

export function isTrackId(value: unknown): value is TrackId {
  return TRACKS.some((t) => t.id === value);
}

/** Los registros anteriores a la migración no traen pista: son de Speedpark. */
export function trackIdOf(value: unknown): TrackId {
  return isTrackId(value) ? value : "speedpark";
}

export function trackById(id: TrackId): Track {
  return TRACKS.find((t) => t.id === id)!;
}

export function stageOf(value: unknown): RaceStage {
  return value === "preseason" || value === "closing" ? value : "league";
}

export const STAGE_LABELS: Record<RaceStage, string> = {
  preseason: "Pretemporada",
  league: "Liga",
  closing: "Cierre",
};

/**
 * Las 12 fechas acordadas. La base es la fuente (el admin las puede mover);
 * esto solo cubre el calendario mientras no se haya corrido la migración 0011.
 */
export const PRESEASON_DATES: ReadonlyArray<{ date: string; track: TrackId }> = [
  { date: "2027-01-03", track: "speedpark" },
  { date: "2027-01-10", track: "km42" },
  { date: "2027-01-17", track: "pirque" },
  { date: "2027-01-24", track: "speedpark" },
  { date: "2027-01-31", track: "km42" },
  { date: "2027-02-07", track: "pirque" },
  { date: "2027-02-14", track: "speedpark" },
  { date: "2027-02-21", track: "km42" },
  { date: "2027-02-28", track: "pirque" },
  { date: "2027-03-07", track: "speedpark" },
  { date: "2027-03-14", track: "km42" },
  { date: "2027-03-21", track: "pirque" },
];

/** Fechas de liga que suman al campeonato 2027. */
export const LEAGUE_ROUNDS_2027 = 10;

const MONTHS_SHORT = [
  "ene", "feb", "mar", "abr", "may", "jun",
  "jul", "ago", "sep", "oct", "nov", "dic",
];

/** "2027-01-03" -> "3 ene" */
export function formatDay(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${Number(d)} ${MONTHS_SHORT[Number(m) - 1]}`;
}

/** Mensaje cuando una escritura necesita columnas que aún no existen. */
export const SEASON_MIGRATION_HINT =
  "Falta correr la migración 0011_seasons_tracks.sql en Supabase → SQL Editor.";

/** Error de PostgREST/Postgres por columnas o restricciones de la 0011. */
export function isSeasonSchemaError(message: string): boolean {
  return (
    /'(track|stage|season)' column/i.test(message) ||
    /column .*(track|stage|season).* does not exist/i.test(message) ||
    /no unique or exclusion constraint/i.test(message) ||
    /relation .*seasons.* does not exist|table .*seasons.* schema cache/i.test(message)
  );
}

/** Título de categoría en el admin: en 2027 son simplemente F1 y F2. */
export function categoryTitle(cat: "F1" | "F2", season: SeasonView): string {
  if (season === "2027") return cat;
  return cat === "F1" ? "New Era — F1" : "Era Antigua — F2";
}
