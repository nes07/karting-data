import { describe, expect, it } from "vitest";
import {
  buildSquads,
  computePreseason,
  pairedF2Team,
  selectEntry,
  teamSlots,
  type PreseasonLap,
} from "./preseason";
import { PRESEASON_DATES, type TrackId } from "./season";

const aliases = (n: number) =>
  new Map(Array.from({ length: n }, (_, i) => [`d${i + 1}`, `D${i + 1}`]));

const lap = (
  n: number,
  track: TrackId,
  best_time: number,
  session_date = PRESEASON_DATES.find((d) => d.track === track)!.date
): PreseasonLap => ({ driver_id: `d${n}`, session_date, best_time, track });

/** d1 is the fastest everywhere, d2 the second... */
function field(n: number): PreseasonLap[] {
  return (["speedpark", "km42", "pirque"] as const).flatMap((t) =>
    Array.from({ length: n }, (_, i) => lap(i + 1, t, 40 + i * 0.1))
  );
}

describe("computePreseason", () => {
  it("gives N+9 to the best of each track and 1 to the last", () => {
    const { rows } = computePreseason(field(16), [...PRESEASON_DATES], aliases(16));
    expect(rows[0].total).toBe(75);
    expect(rows[15].total).toBe(3);
    const five = computePreseason(
      field(5).filter((l) => l.track === "km42"),
      [...PRESEASON_DATES],
      aliases(5)
    );
    expect(five.rows.map((r) => r.total)).toEqual([14, 10, 7, 4, 2]);
  });

  it("keeps the best lap across the dates of a track", () => {
    const { rows, datesWithTimes } = computePreseason(
      [
        lap(1, "speedpark", 39, "2027-01-03"),
        lap(1, "speedpark", 38.2, "2027-02-14"),
        lap(2, "speedpark", 38.5, "2027-01-24"),
      ],
      [...PRESEASON_DATES],
      aliases(2)
    );
    expect(rows[0].alias).toBe("D1");
    expect(rows[0].tracks.speedpark).toMatchObject({ time: 38.2, date: "2027-02-14" });
    expect(datesWithTimes).toBe(3);
  });

  it("ignores laps outside the preseason dates or from another track", () => {
    const { rows } = computePreseason(
      [
        lap(1, "speedpark", 37, "2027-01-05"),
        lap(1, "km42", 37, "2027-01-03"),
        lap(2, "speedpark", 40, "2027-01-03"),
      ],
      [...PRESEASON_DATES],
      aliases(2)
    );
    expect(rows.map((r) => r.alias)).toEqual(["D2"]);
  });

  it("puts drivers who missed a track after those who ran them all", () => {
    const laps = field(4).filter((l) => !(l.driver_id === "d1" && l.track === "pirque"));
    const { rows } = computePreseason(laps, [...PRESEASON_DATES], aliases(4));
    expect(rows[3]).toMatchObject({ alias: "D1", complete: false, missing: ["pirque"] });
    expect(rows[0].complete).toBe(true);
  });

  it("does not mark a track as missing before anyone runs it", () => {
    const { rows } = computePreseason(
      [lap(1, "speedpark", 38), lap(2, "speedpark", 39)],
      [...PRESEASON_DATES],
      aliases(2)
    );
    expect(rows.every((r) => !r.complete && r.missing.length === 0)).toBe(true);
  });

  it("gives the same position and points to identical laps", () => {
    const { rows } = computePreseason(
      [lap(1, "pirque", 38), lap(2, "pirque", 38), lap(3, "pirque", 39)],
      [...PRESEASON_DATES],
      aliases(3)
    );
    const pos = rows.map((r) => r.tracks.pirque!.position).sort();
    expect(pos).toEqual([1, 1, 3]);
  });

  it("breaks a full tie by the smaller accumulated gap", () => {
    // D1 and D2: one win and two second places each (12 + 8 + 8).
    const laps = [
      lap(1, "speedpark", 40), lap(2, "speedpark", 40.1), lap(3, "speedpark", 42),
      lap(2, "km42", 40), lap(1, "km42", 41), lap(3, "km42", 42),
      lap(3, "pirque", 40), lap(1, "pirque", 40.5), lap(2, "pirque", 40.5),
    ];
    const { rows } = computePreseason(laps, [...PRESEASON_DATES], aliases(3));
    expect(rows.map((r) => r.total)).toEqual([28, 28, 22]);
    expect(rows[0].alias).toBe("D2");
  });

  it("ranks by the sum of the tracks, not by regularity", () => {
    const { rows } = computePreseason(
      [
        lap(1, "speedpark", 40), lap(2, "speedpark", 41), lap(3, "speedpark", 42),
        lap(2, "km42", 41), lap(3, "km42", 40), lap(1, "km42", 42),
      ],
      [...PRESEASON_DATES],
      aliases(3)
    );
    // D1: 12+5 = 17 (one win), D3: 5+12 = 17 (one win), D2: 8+8 = 16.
    expect(rows.map((r) => r.total)).toEqual([17, 17, 16]);
    expect(rows[2].alias).toBe("D2");
  });
});

describe("selectEntry", () => {
  const ranking = computePreseason(field(36), [...PRESEASON_DATES], aliases(36));

  it("fills 16 and 16 and goes one further down when a merit repeats", () => {
    const entry = selectEntry(ranking, [
      { driverId: "d1", alias: "D1", reason: "Campeón F1 2026" },
      { driverId: "d30", alias: "D30", reason: "Podio F2 2026" },
      { driverId: "d31", alias: "D31", reason: "Podio F2 2026" },
      { driverId: "d5", alias: "D5", reason: "Podio F2 2026" },
    ]);
    expect(entry.F1).toHaveLength(16);
    expect(entry.F2).toHaveLength(16);
    // d1 is champion and best at the three tracks: one seat, not four.
    expect(entry.F1[0].reason).toContain("Campeón F1 2026 · Mejor en Speedpark");
    // Named: d1, d30, d31, d5. The other 12 are d2-d14 without d5.
    expect(entry.F1.map((s) => s.alias)).toContain("D14");
    expect(entry.F1.map((s) => s.alias)).not.toContain("D15");
    expect(entry.F2[0].alias).toBe("D15");
    const all = [...entry.F1, ...entry.F2].map((s) => s.driverId);
    expect(new Set(all).size).toBe(32);
  });

  it("lets a named driver in without the three tracks, but nobody else", () => {
    const partial = computePreseason(
      field(20).filter((l) => !(l.track === "km42" && ["d2", "d3"].includes(l.driver_id))),
      [...PRESEASON_DATES],
      aliases(20)
    );
    const entry = selectEntry(partial, [
      { driverId: "d2", alias: "D2", reason: "Campeón F1 2026" },
    ]);
    expect(entry.F1.map((s) => s.alias)).toContain("D2");
    expect([...entry.F1, ...entry.F2].map((s) => s.alias)).not.toContain("D3");
  });
});

describe("escuderías", () => {
  it("pairs 1st with 16th and F1 team 1 with F2 team 8", () => {
    expect(teamSlots(1)).toEqual([1, 16]);
    expect(teamSlots(8)).toEqual([8, 9]);
    expect(pairedF2Team(1)).toBe(8);
    expect(pairedF2Team(8)).toBe(1);

    const squads = buildSquads(
      selectEntry(computePreseason(field(32), [...PRESEASON_DATES], aliases(32)), [])
    );
    expect(squads).toHaveLength(8);
    expect(squads[0].f1.map((s) => s?.alias)).toEqual(["D1", "D16"]);
    // F2 is D17-D32, so its team 8 is 8th and 9th: D24 and D25.
    expect(squads[0].f2.map((s) => s?.alias)).toEqual(["D24", "D25"]);
    const ids = squads.flatMap((s) => [...s.f1, ...s.f2]).map((s) => s?.driverId);
    expect(new Set(ids).size).toBe(32);
  });

  it("leaves seats open when there are not enough qualified drivers", () => {
    const squads = buildSquads(
      selectEntry(computePreseason(field(20), [...PRESEASON_DATES], aliases(20)), [])
    );
    const seats = squads.flatMap((s) => [...s.f1, ...s.f2]);
    expect(seats.filter(Boolean)).toHaveLength(20);
  });
});
