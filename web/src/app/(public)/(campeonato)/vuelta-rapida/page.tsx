import { buildVrInfo } from "@/components/home-widgets";
import { LiveRefresh } from "@/components/LiveRefresh";
import { PageShell } from "@/components/PageShell";
import { TrackTabs } from "@/components/season-widgets";
import { ShareButton } from "@/components/ShareButton";
import {
  PodiumVueltaRapida,
  VueltaRapidaTable,
} from "@/components/standings-widgets";
import { formatShortDate } from "@/components/format";
import { TRACK_RESET_DATE } from "@/lib/data";
import { getDriverPhotos, getSiteData } from "@/lib/get-site";
import { seasonMetadata } from "@/lib/page-season";
import { RANKED_TRACKS, seasonFromParam } from "@/lib/season";

export const generateMetadata = seasonMetadata(
  "Vuelta Rápida",
  "Ranking de vuelta rápida por pista"
);

interface Props {
  searchParams: Promise<{ temporada?: string; pista?: string }>;
}

export default async function VueltaRapidaPage({ searchParams }: Props) {
  const { temporada, pista } = await searchParams;
  const season = seasonFromParam(temporada);
  const byTrack = season === "2027";
  const site = await getSiteData(season);
  const track =
    (byTrack && RANKED_TRACKS.find((t) => t.id === pista)) || RANKED_TRACKS[0];
  const rows = site.vrByTrack[track.id] ?? [];
  const categories = Object.fromEntries(
    Object.entries(buildVrInfo(site)).map(([alias, i]) => [alias, i.category])
  );
  const showCat = !byTrack || site.qualifying != null;
  const shareEndpoint = `/api/share/standings?temporada=${season}&type=vr&pista=${track.id}`;

  return (
    <PageShell
      withToolbar
      tag="Tiempos"
      title={
        <>
          Vuelta <span className="accent">Rápida</span>
          {byTrack && ` — ${track.name}`}
        </>
      }
      subtitle={
        byTrack
          ? "Un ranking por pista, con todas las vueltas de 2027: pretemporada y liga."
          : `Solo tiempos desde ${formatShortDate(TRACK_RESET_DATE)} (trazado #02).`
      }
    >
      {byTrack && (
        <>
          <LiveRefresh />
          <TrackTabs current={track.id} basePath="/vuelta-rapida" />
        </>
      )}
      {rows.length > 0 && (
        <div className="share-bar">
          <ShareButton
            endpoint={shareEndpoint}
            filename={`gkd-vuelta-rapida${byTrack ? `-${track.id}` : ""}`}
            title={`Vuelta Rápida${byTrack ? ` ${track.name}` : ""} — GKD Championship`}
          />
        </div>
      )}
      <PodiumVueltaRapida rows={rows} photos={getDriverPhotos(site)} />
      <VueltaRapidaTable
        rows={rows}
        shareEndpoint={shareEndpoint}
        categories={showCat ? categories : undefined}
        empty={
          byTrack
            ? `Todavía no hay vueltas de 2027 en ${track.name}.`
            : undefined
        }
      />
    </PageShell>
  );
}
