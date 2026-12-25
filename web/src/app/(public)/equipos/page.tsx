import Link from "next/link";
import { PageShell } from "@/components/PageShell";
import {
  SquadsGrid,
  SquadsRule,
  squadsFromTeams,
} from "@/components/season-widgets";
import { TeamsSection } from "@/components/Sections";
import { getSiteData } from "@/lib/get-site";
import { seasonMetadata } from "@/lib/page-season";
import { seasonFromParam } from "@/lib/season";

export const generateMetadata = seasonMetadata(
  "Equipos",
  "Escuderías y alineaciones del Campeonato GKD"
);

interface Props {
  searchParams: Promise<{ temporada?: string }>;
}

export default async function EquiposPage({ searchParams }: Props) {
  const season = seasonFromParam((await searchParams).temporada);
  const site = await getSiteData(season);
  if (season === "2026") return <TeamsSection data={site.data} />;

  const squads = squadsFromTeams(site.data);
  return (
    <PageShell
      tag="Escuderías de cuatro"
      title={
        <>
          Las <span className="accent">Escuderías</span>
        </>
      }
      subtitle={
        squads.length > 0
          ? "Cada escudería junta una dupla de F1 con una de F2. Los cuatro suman para el campeonato de escuderías."
          : "Se arman solas con el ranking al cerrar la pretemporada: el equipo 1 de F1 va con el equipo 8 de F2, el 2 con el 7, y así."
      }
    >
      {squads.length > 0 ? (
        <SquadsGrid squads={squads} />
      ) : (
        <>
          <SquadsRule />
          <p className="season-foot">
            Los números son los lugares de cada categoría.{" "}
            <Link href="/pretemporada">Ver el ranking de pretemporada</Link>.
          </p>
        </>
      )}
    </PageShell>
  );
}
