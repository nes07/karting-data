import { SetupNotice } from "@/components/SetupNotice";
import { PreseasonCalendar } from "@/components/season-widgets";
import { getAdminUser } from "@/lib/admin";
import { loadSiteData } from "@/lib/data";
import { buildSquads } from "@/lib/preseason";
import { currentEntry, defaultSquadNames } from "@/lib/qualifying";
import { QualifyingPanel } from "./QualifyingPanel";

export const dynamic = "force-dynamic";

export default async function ClasificatoriaPage() {
  if (!(await getAdminUser())) return null;

  let sites;
  try {
    sites = await Promise.all([loadSiteData("2026"), loadSiteData("2027")]);
  } catch (e) {
    return <SetupNotice message={e instanceof Error ? e.message : String(e)} />;
  }
  const [site2026, site2027] = sites;
  const ranking = site2027.preseason!;
  const entry = site2027.qualifying?.entry ?? currentEntry(site2026, site2027);

  return (
    <div>
      <div className="admin-card">
        <h2>Fechas de pretemporada</h2>
        <PreseasonCalendar dates={ranking.dates} />
        <p className="admin-hint">
          El ranking se recalcula solo cada vez que guardas tiempos. Aquí solo se
          cierra la lista.
        </p>
      </div>
      <QualifyingPanel
        closedAt={site2027.qualifying?.closedAt ?? null}
        canReopen={site2027.data.results.length === 0}
        entry={entry}
        squads={buildSquads(entry)}
        defaultNames={defaultSquadNames(site2026)}
        pendingDates={ranking.dates.filter((d) => d.drivers === 0).length}
        incomplete={ranking.rows.filter((r) => !r.complete).map((r) => r.alias)}
      />
    </div>
  );
}
