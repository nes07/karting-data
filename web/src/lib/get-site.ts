import { cache } from "react";
import { loadSiteData, SiteData } from "@/lib/data";
import { trackById, type SeasonView } from "@/lib/season";

/** Deduped site fetch per request and season (layout + pages). */
export const getSiteData = cache(
  async (season: SeasonView): Promise<SiteData> => loadSiteData(season)
);

/** One column per championship round in the standings tables. */
export interface RoundColumn {
  raceId: string;
  label: string;
  /** Second line: the venue, when the season has more than one. */
  track: string | null;
}

export function getRoundColumns(site: SiteData): RoundColumn[] {
  const withResults = new Set(site.data.results.map((r) => r.raceId));
  const official = site.data.races
    .filter((r) => r.isOfficial)
    .sort((a, b) => a.date.localeCompare(b.date));
  return official
    .filter(
      // A date left empty next to the one that was actually raced that month
      // (rescheduled rounds) would only repeat the column.
      (r) =>
        withResults.has(r.id) ||
        !official.some(
          (o) =>
            o.id !== r.id && o.monthLabel === r.monthLabel && withResults.has(o.id)
        )
    )
    .map((r) => ({
      raceId: r.id,
      label: r.monthLabel.slice(0, 3),
      track: site.season === "2026" ? null : trackById(r.track ?? "speedpark").short,
    }));
}

export function getDriverPhotos(site: SiteData): Record<string, string> {
  return Object.fromEntries(
    site.data.drivers.filter((d) => d.photoUrl).map((d) => [d.alias, d.photoUrl!])
  );
}

export function getTeamPhotos(site: SiteData): Record<string, string> {
  return Object.fromEntries(
    site.data.teams.filter((t) => t.photoUrl).map((t) => [t.escuderia, t.photoUrl!])
  );
}
