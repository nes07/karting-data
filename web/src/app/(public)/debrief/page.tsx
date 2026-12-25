import { DebriefCard } from "@/components/DebriefView";
import { PageShell } from "@/components/PageShell";
import { loadPublishedDebriefs } from "@/lib/debrief/load";
import { seasonMetadata } from "@/lib/page-season";
import { seasonFromParam, seasonOfDate } from "@/lib/season";

export const generateMetadata = seasonMetadata(
  "Debrief",
  "Crónica de cada fecha oficial — quali, carrera, campeonato y VR"
);

export const dynamic = "force-dynamic";

interface Props {
  searchParams: Promise<{ temporada?: string }>;
}

export default async function DebriefIndexPage({ searchParams }: Props) {
  const season = seasonFromParam((await searchParams).temporada);
  const items = (await loadPublishedDebriefs()).filter(
    (item) => seasonOfDate(item.date) === season
  );
  return (
    <PageShell
      tag="Post-carrera"
      title={
        <>
          Race <span className="accent">Debrief</span>
        </>
      }
      subtitle="La crónica de cada fecha oficial: grilla vs bandera, batallas de campeonato y Vuelta Rápida."
    >
      {items.length === 0 ? (
        <p className="debrief-empty">
          {season === "2027"
            ? "El primer debrief de 2027 llega con la primera fecha de liga."
            : "Todavía no hay debriefs publicados."}
        </p>
      ) : (
        <div className="debrief-list">
          {items.map((item) => (
            <DebriefCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </PageShell>
  );
}
