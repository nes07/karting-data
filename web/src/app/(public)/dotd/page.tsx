import { DotdSection } from "@/components/Sections";
import { getSiteData } from "@/lib/get-site";
import { seasonMetadata } from "@/lib/page-season";
import { seasonFromParam } from "@/lib/season";

export const generateMetadata = seasonMetadata(
  "Driver of the Day",
  "Driver of the Day por fecha del Campeonato GKD"
);

interface Props {
  searchParams: Promise<{ temporada?: string }>;
}

export default async function DotdPage({ searchParams }: Props) {
  const season = seasonFromParam((await searchParams).temporada);
  const site = await getSiteData(season);
  return <DotdSection entries={site.dotd} />;
}
