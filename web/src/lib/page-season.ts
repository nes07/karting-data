import type { Metadata } from "next";
import { seasonFromParam } from "@/lib/season";

type SearchParams = Promise<{ temporada?: string }>;

/** generateMetadata for pages whose title follows the selected season. */
export function seasonMetadata(title: string | null, description: string) {
  return async ({
    searchParams,
  }: {
    searchParams: SearchParams;
  }): Promise<Metadata> => {
    const season = seasonFromParam((await searchParams).temporada);
    const site = `GKD Championship ${season}`;
    return { title: title ? `${title} | ${site}` : site, description };
  };
}
