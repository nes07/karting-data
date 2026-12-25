import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/admin";
import { CONSTRUCTOR_COLORS } from "@/lib/constants";
import { loadSiteData } from "@/lib/data";
import { buildSquads, SQUAD_COUNT, type EntrySeat } from "@/lib/preseason";
import { currentEntry } from "@/lib/qualifying";
import { revalidatePublicSite } from "@/lib/revalidate-public";
import { isSeasonSchemaError, SEASON_MIGRATION_HINT } from "@/lib/season";
import { createClient } from "@/lib/supabase/server";

const YEAR = 2027;

function fail(error: string, status = 500) {
  return NextResponse.json(
    { error: isSeasonSchemaError(error) ? SEASON_MIGRATION_HINT : error },
    { status }
  );
}

/**
 * Closes the preseason: freezes the F1/F2 list and creates the 16 pairs. The
 * list is computed here from the saved times, never taken from the browser.
 */
export async function POST(request: Request) {
  if (!(await getAdminUser())) return fail("No autorizado", 401);

  const { names } = (await request.json()) as { names?: string[] };
  if (
    names?.length !== SQUAD_COUNT ||
    new Set(names).size !== SQUAD_COUNT ||
    names.some((n) => n === "RD" || !CONSTRUCTOR_COLORS[n])
  ) {
    return fail("Elige ocho escuderías distintas.", 400);
  }

  const [site2026, site2027] = await Promise.all([
    loadSiteData("2026"),
    loadSiteData("2027"),
  ]);
  if (site2027.qualifying) return fail("La clasificatoria ya está cerrada.", 409);

  const entry = currentEntry(site2026, site2027);
  if (entry.F1.length === 0) return fail("Todavía no hay clasificados.", 400);

  const supabase = await createClient();
  const { data: old, error: oldErr } = await supabase
    .from("teams")
    .select("id")
    .eq("season", YEAR);
  if (oldErr) return fail(oldErr.message);
  if ((old ?? []).length > 0) {
    return fail("Ya hay equipos 2027 creados. Bórralos o reabre la clasificatoria.", 409);
  }

  const pair = (
    category: "F1" | "F2",
    team: number,
    escuderia: string,
    seats: [EntrySeat | null, EntrySeat | null]
  ) => ({
    season: YEAR,
    category,
    name: `Equipo ${team}`,
    escuderia,
    driver1_id: seats[0]?.driverId ?? null,
    driver2_id: seats[1]?.driverId ?? null,
  });
  const { error: teamErr } = await supabase.from("teams").insert(
    buildSquads(entry).flatMap((s, i) => [
      pair("F1", s.f1Team, names[i], s.f1),
      pair("F2", s.f2Team, names[i], s.f2),
    ])
  );
  if (teamErr) return fail(teamErr.message);

  const { error: seasonErr } = await supabase.from("seasons").upsert({
    year: YEAR,
    qualifying_closed_at: new Date().toISOString(),
    entry,
    updated_at: new Date().toISOString(),
  });
  if (seasonErr) {
    // Without the season row the teams would be published half-closed.
    await supabase.from("teams").delete().eq("season", YEAR);
    return fail(seasonErr.message);
  }

  revalidatePublicSite();
  return NextResponse.json({ ok: true });
}

/** Reopens it: deletes the 2027 teams. Not allowed once the league started. */
export async function DELETE() {
  if (!(await getAdminUser())) return fail("No autorizado", 401);
  const site = await loadSiteData("2027");
  if (site.data.results.length > 0) {
    return fail("Ya hay resultados de liga 2027: no se puede reabrir.", 409);
  }
  const supabase = await createClient();
  const { error: teamErr } = await supabase.from("teams").delete().eq("season", YEAR);
  if (teamErr) return fail(teamErr.message);
  const { error } = await supabase.from("seasons").upsert({
    year: YEAR,
    qualifying_closed_at: null,
    entry: null,
    updated_at: new Date().toISOString(),
  });
  if (error) return fail(error.message);
  revalidatePublicSite();
  return NextResponse.json({ ok: true });
}
