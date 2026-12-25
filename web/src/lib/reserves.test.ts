import { describe, expect, it } from "vitest";
import { invalidF1Reserves } from "./reserves";

const teams = [
  { id: "a1", escuderia: "Ferrari", category: "F1" as const, driver1_id: "d1", driver2_id: "d2" },
  { id: "a2", escuderia: "Ferrari", category: "F2" as const, driver1_id: "d3", driver2_id: "d4" },
  { id: "b2", escuderia: "Lotus", category: "F2" as const, driver1_id: "d5", driver2_id: "d6" },
];
const reserve = (driverId: string, category: "F1" | "F2", team: string) => ({
  driverId,
  category,
  isReserve: true,
  replacedTeamId: team,
});

describe("invalidF1Reserves", () => {
  it("only lets the F2 pair of the escudería cover an F1 seat in 2027", () => {
    const results = [reserve("d3", "F1", "a1"), reserve("d5", "F1", "a1")];
    expect(invalidF1Reserves("2027-04-04", results, teams)).toEqual(["d5"]);
  });

  it("does not touch F2 seats or 2026", () => {
    expect(invalidF1Reserves("2027-04-04", [reserve("d9", "F2", "a2")], teams)).toEqual([]);
    expect(invalidF1Reserves("2026-04-04", [reserve("d5", "F1", "a1")], teams)).toEqual([]);
  });
});
