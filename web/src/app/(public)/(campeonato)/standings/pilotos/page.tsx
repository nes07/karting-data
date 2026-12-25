import Link from "next/link";
import { PageShell } from "@/components/PageShell";
import { EmptySeason } from "@/components/season-widgets";
import { ShareButton } from "@/components/ShareButton";
import { DriversTable, PodiumDriver } from "@/components/standings-widgets";
import { getDriverPhotos, getRoundColumns, getSiteData } from "@/lib/get-site";
import { seasonMetadata } from "@/lib/page-season";
import { LEAGUE_ROUNDS_2027, seasonFromParam } from "@/lib/season";

export const generateMetadata = seasonMetadata(
  "Standings Pilotos",
  "Campeonato de pilotos F1 y F2"
);

interface Props {
  searchParams: Promise<{ cat?: string; temporada?: string }>;
}

export default async function PilotosStandingsPage({ searchParams }: Props) {
  const { cat, temporada } = await searchParams;
  const season = seasonFromParam(temporada);
  const isF2 = cat === "f2";
  const catLabel = isF2 ? "F2" : "F1";
  const site = await getSiteData(season);
  const rows = isF2 ? site.driversF2 : site.driversF1;
  const shareEndpoint = `/api/share/standings?temporada=${season}&type=drivers&cat=${catLabel}`;
  const started = rows.some((r) => r.races.length > 0);

  return (
    <PageShell
      withToolbar
      tag="En vivo"
      title={
        <>
          Championship <span className="accent">Standings</span> — Pilotos
        </>
      }
      subtitle={
        season === "2026"
          ? "Posiciones calculadas en tiempo real desde la base de datos oficial."
          : `${catLabel} 2027. Cuentan las ${LEAGUE_ROUNDS_2027} fechas de liga, sin descarte.`
      }
    >
      {rows.length === 0 && season === "2027" ? (
        <EmptySeason>
          Los 16 pilotos de {catLabel} salen de la pretemporada.{" "}
          <Link href="/pretemporada">Ver cómo va el ranking</Link>.
        </EmptySeason>
      ) : (
        <>
          {started && (
            <>
              <div className="share-bar">
                <ShareButton
                  endpoint={shareEndpoint}
                  filename={`gkd-standings-pilotos-${catLabel.toLowerCase()}`}
                  title={`Standings Pilotos ${catLabel} — GKD Championship`}
                />
              </div>
              <PodiumDriver rows={rows} photos={getDriverPhotos(site)} />
            </>
          )}
          <DriversTable
            rows={rows}
            rounds={getRoundColumns(site)}
            hasDrop={season === "2026"}
            shareEndpoint={started ? shareEndpoint : undefined}
          />
        </>
      )}
    </PageShell>
  );
}
