import { getAdminUser } from "@/lib/admin";
import { createClient } from "@/lib/supabase/server";
import { isTrackId, PRESEASON_DATES, stageOf, trackIdOf } from "@/lib/season";
import { TimesForm, type SessionDate } from "./TimesForm";

export const dynamic = "force-dynamic";

/** `?date=2027-01-10&track=km42` opens the form on that session. */
export default async function PracticePage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; track?: string }>;
}) {
  if (!(await getAdminUser())) return null;
  const { date, track } = await searchParams;

  const supabase = await createClient();
  const { data } = await supabase.from("races").select("*").order("date");
  const planned: SessionDate[] = (data ?? [])
    .filter((r) => stageOf(r.stage) === "preseason")
    .map((r) => ({ date: r.date, track: trackIdOf(r.track) }));

  return (
    <TimesForm
      dates={planned.length > 0 ? planned : [...PRESEASON_DATES]}
      initialDate={/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") ? date! : ""}
      initialTrack={isTrackId(track) ? track : "speedpark"}
    />
  );
}
