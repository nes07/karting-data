import { PenaltiesSection } from "@/components/Sections";
import { getSiteData } from "@/lib/get-site";
import { seasonMetadata } from "@/lib/page-season";
import { seasonFromParam } from "@/lib/season";

export const generateMetadata = seasonMetadata(
  "Penalizaciones",
  "Sanciones oficiales del Campeonato GKD"
);

interface Props {
  searchParams: Promise<{ temporada?: string }>;
}

export default async function PenalizacionesPage({ searchParams }: Props) {
  const season = seasonFromParam((await searchParams).temporada);
  const site = await getSiteData(season);
  return <PenaltiesSection entries={site.penalties} />;
}
