import { PageShell } from "@/components/PageShell";
import { PreseasonCalendar, TracksGrid } from "@/components/season-widgets";
import { TrazadoSection } from "@/components/Sections";
import { getSiteData } from "@/lib/get-site";
import { seasonMetadata } from "@/lib/page-season";
import { seasonFromParam } from "@/lib/season";

export const generateMetadata = seasonMetadata(
  "Pistas",
  "Las pistas del Campeonato GKD"
);

interface Props {
  searchParams: Promise<{ temporada?: string }>;
}

export default async function TrazadoPage({ searchParams }: Props) {
  const season = seasonFromParam((await searchParams).temporada);
  if (season === "2026") return <TrazadoSection />;

  const site = await getSiteData(season);
  return (
    <PageShell
      tag="Temporada 2027"
      title={
        <>
          Las <span className="accent">Pistas</span>
        </>
      }
      subtitle="Liga y clasificatoria en Speedpark, Km42 y Pirque. Sportkart390 cierra el año, fuera del ranking."
    >
      <TracksGrid records={site.vrByTrack} />
      <h2 className="season-subtitle">Pretemporada: cuatro fechas por pista</h2>
      <PreseasonCalendar dates={site.preseason!.dates} />
    </PageShell>
  );
}
