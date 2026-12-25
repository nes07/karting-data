import Link from "next/link";
import { PageShell } from "@/components/PageShell";
import { EmptySeason } from "@/components/season-widgets";
import { ShareButton } from "@/components/ShareButton";
import { PodiumTeam, SquadsTable, TeamsTable } from "@/components/standings-widgets";
import { getRoundColumns, getSiteData, getTeamPhotos } from "@/lib/get-site";
import { seasonMetadata } from "@/lib/page-season";
import { seasonFromParam } from "@/lib/season";

export const generateMetadata = seasonMetadata(
  "Standings Equipos",
  "Campeonato de equipos y escuderías"
);

interface Props {
  searchParams: Promise<{ cat?: string; temporada?: string }>;
}

export default async function EquiposStandingsPage({ searchParams }: Props) {
  const { cat, temporada } = await searchParams;
  const season = seasonFromParam(temporada);
  const site = await getSiteData(season);
  const isSquads = season === "2027" && cat === "esc";
  const catLabel = cat === "f2" ? "F2" : "F1";
  const rows = cat === "f2" ? site.teamsF2 : site.teamsF1;
  const rounds = getRoundColumns(site);
  const type = isSquads ? "squads" : "teams";
  const shareEndpoint = `/api/share/standings?temporada=${season}&type=${type}&cat=${catLabel}`;
  const started = isSquads
    ? site.leagueStarted
    : rows.some((r) => r.races.length > 0);
  const podium = isSquads
    ? site.squads.map((s) => ({ ...s, teamId: s.escuderia }))
    : rows;

  return (
    <PageShell
      withToolbar
      tag="En vivo"
      title={
        <>
          Championship <span className="accent">Standings</span> —{" "}
          {isSquads ? "Escuderías" : "Equipos"}
        </>
      }
      subtitle={
        season === "2026"
          ? "Campeonato de constructores — puntos por fecha."
          : isSquads
            ? "Suman los cuatro pilotos: la dupla de F1 y la de F2."
            : `Duplas de ${catLabel}. Suman los dos pilotos en cada fecha.`
      }
    >
      {podium.length === 0 && season === "2027" ? (
        <EmptySeason>
          Los equipos se arman solos con el ranking al cerrar la pretemporada.{" "}
          <Link href="/equipos">Ver cómo se cruzan</Link>.
        </EmptySeason>
      ) : (
        <>
          {started && (
            <>
              <div className="share-bar">
                <ShareButton
                  endpoint={shareEndpoint}
                  filename={`gkd-standings-${isSquads ? "escuderias" : `equipos-${catLabel.toLowerCase()}`}`}
                  title={`Standings ${isSquads ? "Escuderías" : `Equipos ${catLabel}`} — GKD Championship`}
                />
              </div>
              <PodiumTeam rows={podium} teamPhotos={getTeamPhotos(site)} />
            </>
          )}
          {isSquads ? (
            <SquadsTable
              rows={site.squads}
              rounds={rounds}
              shareEndpoint={started ? shareEndpoint : undefined}
            />
          ) : (
            <TeamsTable
              rows={rows}
              rounds={rounds}
              hasDrop={season === "2026"}
              shareEndpoint={started ? shareEndpoint : undefined}
            />
          )}
        </>
      )}
    </PageShell>
  );
}
