import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isSeasonSchemaError,
  SEASON_MIGRATION_HINT,
  type RaceStage,
  type TrackId,
} from "@/lib/season";

export interface RaceInput {
  date: string;
  month_label: string;
  is_official: boolean;
  track: TrackId;
  stage: RaceStage;
  start_time?: string;
}

/**
 * Creates or updates the race of a date at one venue. Looks it up first
 * instead of upserting, so it does not depend on which unique constraint the
 * database has. Before migration 0011 only Speedpark league dates fit.
 */
export async function saveRace(
  supabase: SupabaseClient,
  input: RaceInput,
  id?: string
): Promise<{ id: string } | { error: string }> {
  let raceId = id;
  if (!raceId) {
    const { data, error } = await supabase
      .from("races")
      .select("*")
      .eq("date", input.date);
    if (error) return { error: error.message };
    raceId = (data ?? []).find((r) => (r.track ?? "speedpark") === input.track)?.id;
  }

  const write = (row: Partial<RaceInput>) =>
    raceId
      ? supabase.from("races").update(row).eq("id", raceId).select("id").single()
      : supabase.from("races").insert(row).select("id").single();

  let result = await write(input);
  if (result.error && isSeasonSchemaError(result.error.message)) {
    if (input.track !== "speedpark" || input.stage !== "league") {
      return { error: SEASON_MIGRATION_HINT };
    }
    const legacy: Partial<RaceInput> = { ...input };
    delete legacy.track;
    delete legacy.stage;
    result = await write(legacy);
  }
  if (result.error) {
    return {
      error: /duplicate key|races_date/.test(result.error.message)
        ? "Ya hay una fecha ese día en esa pista."
        : result.error.message,
    };
  }
  return { id: result.data!.id };
}
