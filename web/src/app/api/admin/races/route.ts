import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAdminUser } from "@/lib/admin";
import { normalizeStartTime } from "@/lib/race-datetime";
import { revalidatePublicSite } from "@/lib/revalidate-public";
import { saveRace } from "@/lib/races-db";
import { isStartTimeSchemaError } from "@/lib/races-schema";
import { stageOf, trackIdOf } from "@/lib/season";

interface RaceBody {
  id?: string;
  date: string;
  monthLabel: string;
  startTime?: string;
  isOfficial?: boolean;
  track?: string;
  stage?: string;
}

async function hasStartTimeColumn(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { error } = await supabase.from("races").select("start_time").limit(1);
  return !error || !isStartTimeSchemaError(error.message);
}

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const supabase = await createClient();
  const hasStartTime = await hasStartTimeColumn(supabase);
  return NextResponse.json({ hasStartTime });
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const body: RaceBody = await request.json();
  if (!body.date || !body.monthLabel?.trim()) {
    return NextResponse.json({ error: "Faltan date o monthLabel" }, { status: 400 });
  }

  const supabase = await createClient();
  const includeStartTime = await hasStartTimeColumn(supabase);
  const track = trackIdOf(body.track);
  const stage = stageOf(body.stage);

  const { data: existing, error: fetchErr } = body.id
    ? await supabase.from("races").select("*").eq("id", body.id).single()
    : { data: null, error: null };
  if (fetchErr) {
    return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  }

  const result = await saveRace(
    supabase,
    {
      date: body.date,
      month_label: body.monthLabel.trim(),
      // Only league rounds score.
      is_official: stage === "league" && (body.isOfficial ?? true),
      track,
      stage,
      ...(includeStartTime
        ? { start_time: normalizeStartTime(body.startTime ?? "12:00:00") }
        : {}),
    },
    body.id
  );
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }

  // Laps belong to a date and a venue: they follow the race when it moves.
  const from = trackIdOf(existing?.track);
  if (existing && (existing.date !== body.date || from !== track)) {
    const base = supabase
      .from("lap_times")
      .update({
        session_date: body.date,
        ...(existing.track != null ? { track } : {}),
      })
      .eq("session_date", existing.date);
    const { error: lapErr } = await (existing.track != null
      ? base.eq("track", from)
      : base);
    if (lapErr) {
      return NextResponse.json({ error: lapErr.message }, { status: 500 });
    }
  }

  revalidatePublicSite();
  return NextResponse.json({
    ok: true,
    id: result.id,
    needsMigration: !includeStartTime,
  });
}

export async function PATCH(request: Request) {
  return POST(request);
}
