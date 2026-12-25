import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAdminUser } from "@/lib/admin";
import { dedupeLapTimes } from "@/lib/lap-times";
import { deleteLapTimes, saveLapTimes } from "@/lib/lap-times-db";
import { revalidatePublicSite } from "@/lib/revalidate-public";
import { isTrackId, trackIdOf } from "@/lib/season";

interface Body {
  sessionDate: string;
  /** Venue; defaults to Speedpark. */
  track?: string;
  lapTimes: Array<{ driverId: string; bestTime: number }>;
  /** Drivers whose saved lap for this date and venue must be deleted. */
  removed?: string[];
  mappings?: Array<{ webName: string; driverId: string }>;
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const body: Body = await request.json();
  const laps = body.lapTimes ?? [];
  const removed = body.removed ?? [];
  if (!body.sessionDate || (laps.length === 0 && removed.length === 0)) {
    return NextResponse.json({ error: "Datos incompletos" }, { status: 400 });
  }
  if (body.track && !isTrackId(body.track)) {
    return NextResponse.json({ error: "Pista desconocida" }, { status: 400 });
  }
  if (laps.some((l) => !(l.bestTime > 0 && l.bestTime < 999))) {
    return NextResponse.json({ error: "Hay tiempos inválidos" }, { status: 400 });
  }

  const supabase = await createClient();
  const track = trackIdOf(body.track);

  const saveErr = await saveLapTimes(supabase, body.sessionDate, track, laps);
  if (saveErr) {
    return NextResponse.json({ error: saveErr }, { status: 500 });
  }
  const kept = new Set(laps.map((l) => l.driverId));
  const delErr = await deleteLapTimes(
    supabase,
    body.sessionDate,
    track,
    removed.filter((id) => !kept.has(id))
  );
  if (delErr) {
    return NextResponse.json({ error: delErr }, { status: 500 });
  }

  if (body.mappings?.length) {
    const { error: mapErr } = await supabase.from("name_mappings").upsert(
      body.mappings.map((m) => ({ web_name: m.webName, driver_id: m.driverId })),
      { onConflict: "web_name" }
    );
    if (mapErr) {
      return NextResponse.json({ error: mapErr.message }, { status: 500 });
    }
  }

  revalidatePublicSite();
  return NextResponse.json({ ok: true, count: dedupeLapTimes(laps).length });
}
