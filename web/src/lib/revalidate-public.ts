import { revalidatePath } from "next/cache";

/** Public routes that depend on loadSiteData(). */
export const PUBLIC_CACHE_PATHS = [
  "/",
  "/vuelta-rapida",
  "/pretemporada",
  "/standings/pilotos",
  "/standings/equipos",
  "/resultados",
  "/debrief",
  "/pilotos",
  "/equipos",
  "/trazado",
] as const;

export function revalidatePublicSite() {
  for (const path of PUBLIC_CACHE_PATHS) {
    revalidatePath(path);
  }
}
