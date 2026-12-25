import { HomeDashboard } from "@/components/HomeDashboard";
import { getSiteData } from "@/lib/get-site";
import { seasonMetadata } from "@/lib/page-season";
import { seasonFromParam } from "@/lib/season";

export const generateMetadata = seasonMetadata(
  null,
  "Campeonato GKD — standings, tiempos por pista, escuderías y resultados"
);

interface Props {
  searchParams: Promise<{ temporada?: string }>;
}

export default async function HomePage({ searchParams }: Props) {
  const season = seasonFromParam((await searchParams).temporada);
  return <HomeDashboard site={await getSiteData(season)} />;
}
