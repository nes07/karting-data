import type { SiteData } from "@/lib/data";
import { selectEntry, type EntryList, type NamedDriver } from "@/lib/preseason";

/** F1 seats earned in 2026: the F1 champion and the F2 podium. */
export function namedFrom2026(site2026: SiteData): NamedDriver[] {
  const champion = site2026.driversF1[0];
  return [
    ...(champion
      ? [{ driverId: champion.driverId, alias: champion.alias, reason: "Campeón F1 2026" }]
      : []),
    ...site2026.driversF2.slice(0, 3).map((d) => ({
      driverId: d.driverId,
      alias: d.alias,
      reason: `${d.rank}º F2 2026`,
    })),
  ];
}

/** The list as it would be if the qualifying were closed right now. */
export function currentEntry(site2026: SiteData, site2027: SiteData): EntryList {
  return selectEntry(site2027.preseason!, namedFrom2026(site2026));
}

/** Default escudería names: the eight F1 teams of 2026, in final order. */
export function defaultSquadNames(site2026: SiteData): string[] {
  return site2026.teamsF1.map((t) => t.escuderia).slice(0, 8);
}
