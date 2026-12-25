import { PilotsSection } from "@/components/Sections";
import { getSiteData } from "@/lib/get-site";
import { seasonMetadata } from "@/lib/page-season";
import { seasonFromParam } from "@/lib/season";

export const generateMetadata = seasonMetadata(
  "Pilotos",
  "Pilotos del Campeonato GKD"
);

interface Props {
  searchParams: Promise<{ temporada?: string }>;
}

export default async function PilotosPage({ searchParams }: Props) {
  const season = seasonFromParam((await searchParams).temporada);
  const site = await getSiteData(season);
  return (
    <PilotsSection
      season={season}
      closed={season === "2026" || site.data.teams.length > 0}
      data={site.data}
      driversF1={site.driversF1}
      driversF2={site.driversF2}
    />
  );
}
