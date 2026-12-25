import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAdminUser } from "@/lib/admin";
import { compactGridPositions } from "@/lib/karteando-quali";
import { saveLapTimes } from "@/lib/lap-times-db";
import { saveRace } from "@/lib/races-db";
import { invalidF1Reserves } from "@/lib/reserves";
import { stageOf, trackIdOf } from "@/lib/season";
import { revalidatePublicSite } from "@/lib/revalidate-public";

interface PublishBody {
  date: string; // ISO
  /** Venue; defaults to Speedpark. */
  track?: string;
  monthLabel: string;
  isOfficial: boolean;
  results: Array<{
    driverId: string;
    category: "F1" | "F2";
    position: number;
    bestTime: number | null;
    isReserve: boolean;
    replacedTeamId: string | null;
    /** Started but didn't finish: participation point only, no position points. */
    isDnf?: boolean;
    /** Team whose seat the driver held at this race (snapshot, null for RD). */
    teamId?: string | null;
    /** Starting-grid position from qualifying (null if no quali). */
    gridPosition?: number | null;
  }>;
  dotd: Array<{
    driverId: string;
    category: "F1" | "F2";
    reason: string | null;
  }>;
  lapTimes: Array<{ driverId: string; bestTime: number }>;
  newMappings: Array<{ webName: string; driverId: string }>;
}

/**
 * Publishes a race day in one call: race row, results, DOTD, lap times and
 * any newly confirmed Karteando name mappings. Writes run with the admin's
 * own session, so RLS (admin allowlist) is enforced by the database.
 */
export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const body: PublishBody = await request.json();
  if (!body.date || !body.monthLabel) {
    return NextResponse.json({ error: "Faltan date/monthLabel" }, { status: 400 });
  }

  const supabase = await createClient();

  const track = trackIdOf(body.track);
  const closing = track === "sportkart390";

  const { data: sameDay } = await supabase
    .from("races")
    .select("*")
    .eq("date", body.date);
  if (
    (sameDay ?? []).some(
      (r) => trackIdOf(r.track) === track && stageOf(r.stage) === "preseason"
    )
  ) {
    return NextResponse.json(
      { error: "Esa fecha es de pretemporada: carga los tiempos en Tiempos por pista." },
      { status: 400 }
    );
  }

  // 2027: an F1 seat is only covered by the F2 pair of the same escudería.
  const { data: teams } = await supabase.from("teams").select("*");
  const invalid = invalidF1Reserves(body.date, body.results, teams ?? []);
  if (invalid.length > 0) {
    const { data: names } = await supabase
      .from("drivers")
      .select("alias")
      .in("id", invalid);
    return NextResponse.json(
      {
        error: `En F1 solo reemplaza alguien de la misma escudería: ${(names ?? [])
          .map((n) => n.alias)
          .join(", ")}.`,
      },
      { status: 400 }
    );
  }

  // 1. Race row (idempotent on date + venue)
  const race = await saveRace(supabase, {
    date: body.date,
    month_label: body.monthLabel,
    // Sportkart390 closes the year outside the championship.
    is_official: body.isOfficial && !closing,
    track,
    stage: closing ? "closing" : "league",
  });
  if ("error" in race) {
    return NextResponse.json({ error: race.error }, { status: 500 });
  }

  // 2. Results
  if (body.results.length > 0) {
    const ranked = compactGridPositions(
      body.results.map((r) => ({ ...r, gridPosition: r.gridPosition ?? null }))
    );
    const { error } = await supabase.from("race_results").upsert(
      ranked.map((r) => ({
        race_id: race.id,
        driver_id: r.driverId,
        category: r.category,
        position: r.position,
        best_time: r.bestTime,
        is_reserve: r.isReserve,
        replaced_team_id: r.replacedTeamId,
        is_dnf: r.isDnf ?? false,
        team_id: r.isReserve ? null : r.teamId ?? null,
        grid_position: r.gridPosition ?? null,
      })),
      { onConflict: "race_id,driver_id,category" }
    );
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  // 3. DOTD (one per category)
  if (body.dotd.length > 0) {
    const { error } = await supabase.from("dotd").upsert(
      body.dotd.map((d) => ({
        race_id: race.id,
        driver_id: d.driverId,
        category: d.category,
        reason: d.reason,
      })),
      { onConflict: "race_id,category" }
    );
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  // 4. Lap times (best per driver for the session date)
  if (body.lapTimes.length > 0) {
    const lapErr = await saveLapTimes(supabase, body.date, track, body.lapTimes);
    if (lapErr) {
      return NextResponse.json({ error: lapErr }, { status: 500 });
    }
  }

  // 5. Confirmed name mappings for future imports
  if (body.newMappings.length > 0) {
    const { error } = await supabase.from("name_mappings").upsert(
      body.newMappings.map((m) => ({
        web_name: m.webName,
        driver_id: m.driverId,
      })),
      { onConflict: "web_name" }
    );
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  revalidatePublicSite();
  return NextResponse.json({ ok: true, raceId: race.id });
}
