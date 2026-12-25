import { PageShell } from "@/components/PageShell";
import { RaceResults } from "@/components/RaceResults";
import { EmptySeason, PreseasonCalendar } from "@/components/season-widgets";
import { getDriverPhotos, getSiteData } from "@/lib/get-site";
import { seasonMetadata } from "@/lib/page-season";
import { formatDay, seasonFromParam, trackById } from "@/lib/season";

export const generateMetadata = seasonMetadata(
  "Resultados",
  "Calendario y resultados por fecha"
);

interface Props {
  searchParams: Promise<{ temporada?: string }>;
}

export default async function ResultadosPage({ searchParams }: Props) {
  const season = seasonFromParam((await searchParams).temporada);
  const site = await getSiteData(season);
  const withResults = new Set(site.data.results.map((r) => r.raceId));
  const upcoming = site.data.races.filter(
    (r) => r.stage !== "preseason" && !withResults.has(r.id)
  );

  return (
    <PageShell
      tag="Por fecha"
      title={
        <>
          Race <span className="accent">Results</span>
        </>
      }
      subtitle="Resultados por fecha — podio y clasificación completa."
    >
      {(season === "2026" || withResults.size > 0) && (
        <RaceResults
          season={season}
          data={site.data}
          photos={getDriverPhotos(site)}
        />
      )}

      {season === "2027" && (
        <>
          <h2 className="season-subtitle">Calendario de liga</h2>
          {upcoming.length > 0 ? (
            <ul className="league-dates">
              {upcoming.map((r) => (
                <li key={r.id}>
                  <b>{formatDay(r.date)}</b>
                  <span>{trackById(r.track ?? "speedpark").name}</span>
                  {r.stage === "closing" && <em>Cierre · fuera del ranking</em>}
                </li>
              ))}
            </ul>
          ) : (
            <EmptySeason>
              {withResults.size > 0
                ? "No quedan fechas por correr en el calendario."
                : "Las fechas de liga todavía no están definidas. Parten después de la pretemporada."}
            </EmptySeason>
          )}
          <h2 className="season-subtitle">Pretemporada</h2>
          <PreseasonCalendar dates={site.preseason!.dates} />
        </>
      )}
    </PageShell>
  );
}
