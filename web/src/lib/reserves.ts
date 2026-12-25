import { seasonOfDate } from "@/lib/season";

interface SeatTeam {
  id: string;
  escuderia: string;
  category: "F1" | "F2";
  driver1_id: string | null;
  driver2_id: string | null;
}

/**
 * 2027: a missing F1 driver can only be replaced by someone from the same
 * escudería (its F2 pair). F2 seats can be covered by anyone. Returns the
 * drivers that break the rule.
 */
export function invalidF1Reserves(
  date: string,
  results: Array<{
    driverId: string;
    category: "F1" | "F2";
    isReserve: boolean;
    replacedTeamId: string | null;
  }>,
  teams: SeatTeam[]
): string[] {
  if (seasonOfDate(date) !== "2027") return [];
  return results
    .filter((r) => r.category === "F1" && r.isReserve && r.replacedTeamId)
    .filter((r) => {
      const team = teams.find((t) => t.id === r.replacedTeamId);
      return !teams.some(
        (t) =>
          t.category === "F2" &&
          t.escuderia === team?.escuderia &&
          (t.driver1_id === r.driverId || t.driver2_id === r.driverId)
      );
    })
    .map((r) => r.driverId);
}
