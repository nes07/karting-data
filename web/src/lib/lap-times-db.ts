import type { SupabaseClient } from "@supabase/supabase-js";
import { dedupeLapTimes } from "@/lib/lap-times";
import {
  isSeasonSchemaError,
  SEASON_MIGRATION_HINT,
  type TrackId,
} from "@/lib/season";

/**
 * Saves the best lap per driver for one date at one venue. Returns an error
 * message, or null when everything was written. Until migration 0011 runs only
 * Speedpark can be saved, which is what every existing row means.
 */
export async function saveLapTimes(
  supabase: SupabaseClient,
  date: string,
  track: TrackId,
  times: Array<{ driverId: string; bestTime: number }>
): Promise<string | null> {
  if (times.length === 0) return null;
  const rows = dedupeLapTimes(times).map((t) => ({
    driver_id: t.driverId,
    session_date: date,
    best_time: t.bestTime,
  }));
  const { error } = await supabase
    .from("lap_times")
    .upsert(rows.map((r) => ({ ...r, track })), {
      onConflict: "driver_id,session_date,track",
    });
  if (!error) return null;
  if (!isSeasonSchemaError(error.message)) return error.message;
  if (track !== "speedpark") return SEASON_MIGRATION_HINT;

  const legacy = await supabase
    .from("lap_times")
    .upsert(rows, { onConflict: "driver_id,session_date" });
  return legacy.error?.message ?? null;
}

/** Deletes laps of one date at one venue (all of them, or some drivers). */
export async function deleteLapTimes(
  supabase: SupabaseClient,
  date: string,
  track: TrackId,
  driverIds?: string[]
): Promise<string | null> {
  if (driverIds && driverIds.length === 0) return null;
  const base = () => {
    const q = supabase.from("lap_times").delete().eq("session_date", date);
    return driverIds ? q.in("driver_id", driverIds) : q;
  };
  const { error } = await base().eq("track", track);
  if (!error) return null;
  if (!isSeasonSchemaError(error.message)) return error.message;
  if (track !== "speedpark") return SEASON_MIGRATION_HINT;
  const legacy = await base();
  return legacy.error?.message ?? null;
}
