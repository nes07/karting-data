import { describe, expect, it } from "vitest";
import { matchDriver, parseLap, parseTimes } from "./parse-times";
import { invalidF1Reserves } from "./reserves";
import { gridPoints, computeSquadStandings, computeDriverStandings } from "./scoring/engine";
import { SCORING_CONFIG_2027, type ChampionshipData } from "./scoring/types";
import {
  PRESEASON_DATES,
  isSeasonSchemaError,
  seasonFromParam,
  seasonOfDate,
  trackIdOf,
  withSeason,
} from "./season";
import { lapsFor } from "./vuelta-rapida";

describe("season", () => {
  it("keeps 2026 in the links and leaves 2027 clean", () => {
    expect(withSeason("/standings/pilotos?cat=f2", "2026")).toBe(
      "/standings/pilotos?cat=f2&temporada=2026"
    );
    expect(withSeason("/equipos", "2027")).toBe("/equipos");
    expect(seasonFromParam("2026")).toBe("2026");
    expect(seasonFromParam(undefined)).toBe("2027");
  });

  it("splits by date and treats old rows as Speedpark", () => {
    expect(seasonOfDate("2026-12-31")).toBe("2026");
    expect(seasonOfDate("2027-01-01")).toBe("2027");
    expect(trackIdOf(undefined)).toBe("speedpark");
  });

  it("has four preseason dates per track, all on Sunday", () => {
    for (const t of ["speedpark", "km42", "pirque"]) {
      expect(PRESEASON_DATES.filter((d) => d.track === t)).toHaveLength(4);
    }
    for (const d of PRESEASON_DATES) {
      expect(new Date(`${d.date}T12:00:00Z`).getUTCDay()).toBe(0);
    }
  });

  it("recognises errors caused by the missing migration", () => {
    expect(
      isSeasonSchemaError("Could not find the 'track' column of 'lap_times' in the schema cache")
    ).toBe(true);
    expect(isSeasonSchemaError("column lap_times.track does not exist")).toBe(true);
    expect(isSeasonSchemaError("permission denied")).toBe(false);
  });
});

describe("Vuelta Rápida per track", () => {
  it("never mixes tracks or seasons", () => {
    const laps = [
      { driver_id: "a", session_date: "2026-12-23", best_time: 37 },
      { driver_id: "a", session_date: "2027-01-03", best_time: 38, track: "speedpark" as const },
      { driver_id: "a", session_date: "2027-01-10", best_time: 60, track: "km42" as const },
    ];
    expect(lapsFor(laps, "2026", "speedpark").map((l) => l.best_time)).toEqual([37]);
    expect(lapsFor(laps, "2027", "speedpark").map((l) => l.best_time)).toEqual([38]);
    expect(lapsFor(laps, "2027", "km42").map((l) => l.best_time)).toEqual([60]);
  });
});

describe("scoring 2027", () => {
  it("matches the published table for 16 drivers", () => {
    expect(Array.from({ length: 16 }, (_, i) => gridPoints(i + 1, 16))).toEqual([
      25, 21, 18, 15, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1,
    ]);
    expect(gridPoints(17, 16)).toBe(0);
  });

  it("does not drop the worst result nor add a participation point", () => {
    const data: ChampionshipData = {
      drivers: [{ id: "a", alias: "A", active: true }],
      teams: [
        { id: "t1", name: "Equipo 1", escuderia: "Ferrari", category: "F1", driver1Id: "a" },
      ],
      races: ["r1", "r2", "r3"].map((id, i) => ({
        id, date: `2027-0${i + 4}-04`, monthLabel: id, isOfficial: true, startTime: "12:00:00",
      })),
      results: [1, 16, 2].map((position, i) => ({
        raceId: `r${i + 1}`, driverId: "a", category: "F1" as const, position, isReserve: false,
      })),
      dotd: [],
      penalties: [],
      config: SCORING_CONFIG_2027,
    };
    const [row] = computeDriverStandings(data, "F1");
    expect(row.totalPoints).toBe(25 + 1 + 21);
    expect(row.droppedPoints).toBe(0);
  });

  it("adds the F1 and F2 pairs into one escudería", () => {
    const team = (escuderia: string, totalPoints: number) => ({
      rank: 1, teamId: `${escuderia}${totalPoints}`, name: "", escuderia,
      driver1Alias: null, driver2Alias: null, totalPoints, participationPoints: 0,
      penaltyPoints: 0, droppedPoints: 0, posProm: null, bestTime: null, variation: null,
      races: [{
        raceId: "r1", monthLabel: "Abril", points: totalPoints,
        officialParticipated: true, penaltyPoints: 0, droppedPoints: 0,
      }],
    });
    const rows = computeSquadStandings(
      [team("Ferrari", 40), team("Audi", 30)],
      [team("Audi", 25), team("Ferrari", 10)]
    );
    expect(rows.map((r) => [r.rank, r.escuderia, r.totalPoints])).toEqual([
      [1, "Audi", 55],
      [2, "Ferrari", 50],
    ]);
    expect(rows[0].races[0].points).toBe(55);
  });
});

describe("invalidF1Reserves", () => {
  const teams = [
    { id: "f1", escuderia: "Ferrari", category: "F1" as const, driver1_id: "a", driver2_id: "b" },
    { id: "f2", escuderia: "Ferrari", category: "F2" as const, driver1_id: "c", driver2_id: "d" },
    { id: "g2", escuderia: "Audi", category: "F2" as const, driver1_id: "e", driver2_id: "f" },
  ];
  const reserve = (driverId: string) => [
    { driverId, category: "F1" as const, isReserve: true, replacedTeamId: "f1" },
  ];
  it("only accepts the F2 pair of the same escudería in 2027", () => {
    expect(invalidF1Reserves("2027-05-02", reserve("c"), teams)).toEqual([]);
    expect(invalidF1Reserves("2027-05-02", reserve("e"), teams)).toEqual(["e"]);
    expect(invalidF1Reserves("2026-05-02", reserve("e"), teams)).toEqual([]);
  });
});

describe("pasted times", () => {
  it("reads the usual formats", () => {
    expect(parseLap("38.512")).toBe(38.512);
    expect(parseLap("1:02,33")).toBe(62.33);
    expect(parseLap("abc")).toBeNull();
    expect(
      parseTimes("1. Javier  38.512\n2) Juan Campos; 0:38,900\n\nGIORGIO\t1:02.330\nSin tiempo")
    ).toEqual([
      { name: "Javier", time: 38.512 },
      { name: "Juan Campos", time: 38.9 },
      { name: "GIORGIO", time: 62.33 },
      { name: "Sin tiempo", time: null },
    ]);
  });
  it("matches ignoring accents and case", () => {
    const drivers = [{ alias: "TOMÁS V" }, { alias: "JAVIER" }];
    expect(matchDriver("tomas v", drivers)?.alias).toBe("TOMÁS V");
    expect(matchDriver("nadie", drivers)).toBeNull();
  });
});
