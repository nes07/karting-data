import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LiveRefresh } from "@/components/LiveRefresh";
import { PageShell } from "@/components/PageShell";
import {
  PodiumDriver,
} from "@/components/standings-widgets";
import { PreseasonCalendar, PreseasonTable } from "@/components/season-widgets";
import { getDriverPhotos, getSiteData } from "@/lib/get-site";
import { seasonFromParam } from "@/lib/season";

export const metadata: Metadata = {
  title: "Ranking Pretemporada | GKD Championship 2027",
  description:
    "Clasificatoria a F1 y F2 2027: Speedpark, Km42 y Pirque, actualizada con cada fecha",
};

interface Props {
  searchParams: Promise<{ temporada?: string }>;
}

export default async function PretemporadaPage({ searchParams }: Props) {
  if (seasonFromParam((await searchParams).temporada) === "2026") {
    redirect("/?temporada=2026");
  }
  const site = await getSiteData("2027");
  const ranking = site.preseason!;
  const photos = getDriverPhotos(site);
  const closed = site.qualifying != null;

  return (
    <PageShell
      withToolbar
      tag={closed ? "Cerrada" : "En vivo"}
      title={
        <>
          Ranking <span className="accent">Pretemporada</span>
        </>
      }
      subtitle="Mejor vuelta en cada pista, sumadas las tres. Define los 16 cupos de F1 y los 16 de F2."
    >
      {!closed && <LiveRefresh />}
      {closed && (
        <p className="season-notice">
          La clasificatoria está cerrada.{" "}
          <Link href="/equipos">Mira cómo quedaron las escuderías</Link>.
        </p>
      )}

      <PreseasonCalendar dates={ranking.dates} />

      {ranking.rows.length >= 3 && (
        <PodiumDriver
          rows={ranking.rows.slice(0, 3).map((r) => ({
            driverId: r.driverId,
            rank: r.rank,
            alias: r.alias,
            escuderia: "",
            totalPoints: r.total,
          }))}
          photos={photos}
        />
      )}
      <PreseasonTable ranking={ranking} photos={photos} />

      <div className="rules-box">
        <h2>Cómo se calcula</h2>
        <ul>
          <li>
            En cada pista cuenta tu mejor vuelta entre sus cuatro fechas. No hace
            falta ir a todas.
          </li>
          <li>
            El primero de la pista suma 9 más la cantidad de pilotos con tiempo y el
            último suma 1.
          </li>
          <li>
            Para clasificar necesitas tiempo en Speedpark, Km42 y Pirque.
          </li>
          <li>
            A igual puntaje gana quien tenga más primeros lugares, después el mejor
            segundo resultado y después la menor diferencia con el mejor tiempo.
          </li>
          <li>
            Entran directo a F1 el campeón de F1 2026, el podio de F2 2026 y el mejor
            de cada pista. El resto se completa por ranking.
          </li>
        </ul>
      </div>
    </PageShell>
  );
}
