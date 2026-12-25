import Link from "next/link";
import { Hero } from "@/components/Hero";
import {
  buildLastRace,
  buildVrInfo,
  driversToRankingRows,
  lapsToRankingRows,
  PilotsPromo,
  preseasonToRankingRows,
  RankingCard,
  teamsToRankingRows,
  VrHomeTable,
  type VrHomeInfo,
} from "@/components/home-widgets";
import {
  PreseasonTable,
  SquadsGrid,
  squadsFromTeams,
  todayInChile,
} from "@/components/season-widgets";
import { SiteData } from "@/lib/data";
import { getDriverPhotos, getTeamPhotos } from "@/lib/get-site";
import { formatDay, RANKED_TRACKS, withSeason } from "@/lib/season";

const CARDS = [
  {
    href: "/resultados",
    icon: "📋",
    title: "Resultados",
    subtitle: "Clasificaciones por fecha",
  },
  {
    href: "/debrief",
    icon: "✍",
    title: "Debrief",
    subtitle: "Crónica de cada fecha",
  },
  {
    href: "/pilotos",
    icon: "👤",
    title: "Pilotos",
    subtitle: "Galería de confirmados",
  },
  {
    href: "/equipos",
    icon: "🔧",
    title: "Equipos",
    subtitle: "Escuderías y alineaciones",
  },
  {
    href: "/dotd",
    icon: "⭐",
    title: "DOTD",
    subtitle: "Driver of the Day",
  },
  {
    href: "/penalizaciones",
    icon: "⚠",
    title: "Penalizaciones",
    subtitle: "Sanciones oficiales",
  },
  {
    href: "/trazado",
    icon: "🗺",
    title: "Trazado",
    subtitle: "Layout #02-2026",
  },
  {
    href: "/media",
    icon: "📸",
    title: "Media",
    subtitle: "Fotos y videos",
  },
] as const;

interface Props {
  site: SiteData;
}

function SectionHead({
  title,
  accent,
  note,
  href,
  cta,
}: {
  title: string;
  accent: string;
  note?: string;
  href: string;
  cta: string;
}) {
  return (
    <div className="home-vr-head">
      <div>
        <h2 className="home-vr-title">
          {title} <span className="accent">{accent}</span>
        </h2>
        {note && <p className="home-section-note">{note}</p>}
      </div>
      <Link href={href} className="ranking-card-cta home-vr-cta">
        {cta} <span aria-hidden>→</span>
      </Link>
    </div>
  );
}

/** One card per track with its three best laps. Tracks never mix. */
function TrackCards({
  site,
  photos,
  info,
}: {
  site: SiteData;
  photos: Record<string, string>;
  info: Record<string, VrHomeInfo>;
}) {
  const today = todayInChile();
  return RANKED_TRACKS.map((t) => {
    const next = site.raceDates.find((d) => d.track === t.id && d.date >= today);
    return (
      <RankingCard
        key={t.id}
        tag="Vuelta Rápida"
        label={t.name}
        href={`/vuelta-rapida?pista=${t.id}`}
        ctaLabel="Ver tiempos"
        rows={lapsToRankingRows(site.vrByTrack[t.id] ?? [], photos, info)}
        unit=""
        empty={
          next
            ? `Primeros tiempos el ${formatDay(next.date)}.`
            : "Todavía sin tiempos."
        }
      />
    );
  });
}

/** Driver and team podiums of both categories. */
function Podiums({
  site,
  photos,
  teamPhotos,
}: {
  site: SiteData;
  photos: Record<string, string>;
  teamPhotos: Record<string, string>;
}) {
  const to = (href: string) => withSeason(href, site.season);
  // In 2027 "escudería" is the group of four, so each pair is a team.
  const teams = site.season === "2026" ? "Escuderías" : "Equipos";
  return (
    <div id="rankings" className="ranking-grid">
      <RankingCard
        label="Pilotos F1"
        href={to("/standings/pilotos")}
        rows={driversToRankingRows(site.driversF1, photos)}
      />
      <RankingCard
        label={`${teams} F1`}
        href={to("/standings/equipos")}
        rows={teamsToRankingRows(site.teamsF1, teamPhotos)}
      />
      <RankingCard
        label="Pilotos F2"
        href={to("/standings/pilotos?cat=f2")}
        rows={driversToRankingRows(site.driversF2, photos)}
      />
      <RankingCard
        label={`${teams} F2`}
        href={to("/standings/equipos?cat=f2")}
        rows={teamsToRankingRows(site.teamsF2, teamPhotos)}
      />
      {site.squads.length > 0 && (
        <RankingCard
          wide
          label="Escuderías"
          meta="Suman los cuatro: dupla F1 + dupla F2"
          href={to("/standings/equipos?cat=esc")}
          rows={teamsToRankingRows(site.squads, teamPhotos)}
        />
      )}
    </div>
  );
}

/** 2027 before the first league round: the preseason is the championship. */
function PreseasonHome({
  site,
  photos,
  info,
}: {
  site: SiteData;
  photos: Record<string, string>;
  info: Record<string, VrHomeInfo>;
}) {
  const ranking = site.preseason!;
  const squads = site.qualifying ? squadsFromTeams(site.data) : [];
  const progress = `${ranking.datesWithTimes} de ${ranking.dates.length} fechas con tiempos`;
  return (
    <>
      {squads.length > 0 && (
        <div className="home-vr-section">
          <SectionHead
            title="Escuderías"
            accent="2027"
            note="Clasificatoria cerrada: 16 pilotos en F1 y 16 en F2."
            href="/equipos"
            cta="Ver equipos"
          />
          <SquadsGrid squads={squads} />
        </div>
      )}
      <div id="rankings" className="ranking-grid">
        <RankingCard
          tag="Pretemporada"
          label="Ranking general"
          meta={progress}
          href="/pretemporada"
          ctaLabel="Ver ranking"
          rows={preseasonToRankingRows(ranking.rows, photos)}
          empty="Suma las tres pistas. Parte con los primeros tiempos."
        />
        <TrackCards site={site} photos={photos} info={info} />
      </div>
      {ranking.rows.length > 0 && squads.length === 0 && (
        <div className="home-vr-section">
          <SectionHead
            title="Camino a"
            accent="F1 y F2"
            note="32 cupos: 16 en F1 y 16 en F2. Hay que tener tiempo en las tres pistas."
            href="/pretemporada"
            cta="Ver ranking completo"
          />
          <PreseasonTable ranking={ranking} photos={photos} limit={8} />
        </div>
      )}
    </>
  );
}

export function HomeDashboard({ site }: Props) {
  const { season } = site;
  const to = (href: string) => withSeason(href, season);
  const photos = getDriverPhotos(site);
  const teamPhotos = getTeamPhotos(site);
  const vrInfo = buildVrInfo(site);
  const lastRaces = [buildLastRace(site, "F1", photos), buildLastRace(site, "F2", photos)]
    .filter((r) => r != null)
    .slice(0, 2);
  const cards =
    season === "2026"
      ? CARDS
      : CARDS.map((c) =>
          c.href === "/trazado"
            ? { ...c, title: "Pistas", subtitle: "Speedpark, Km42 y Pirque" }
            : c
        );
  const inPreseason = season === "2027" && !site.leagueStarted;

  return (
    <>
      <Hero season={season} raceDates={site.raceDates} compact />
      <section className="section page-shell home-sections">
        <div className="container">
          <div
            className={`dashboard-grid dashboard-grid-top${season === "2027" ? " dashboard-grid-4" : ""}`}
          >
            {cards.map((c) => (
              <Link key={c.href} href={to(c.href)} className="dashboard-card">
                <span className="dashboard-card-icon">{c.icon}</span>
                <span className="dashboard-card-title">{c.title}</span>
                <span className="dashboard-card-sub">{c.subtitle}</span>
              </Link>
            ))}
          </div>

          {inPreseason ? (
            <PreseasonHome site={site} photos={photos} info={vrInfo} />
          ) : (
            <Podiums site={site} photos={photos} teamPhotos={teamPhotos} />
          )}

          {lastRaces.length > 0 && (
            <div className="ranking-grid results-grid">
              {lastRaces.map((r) => (
                <RankingCard
                  key={r.label}
                  tag="Resultados"
                  big={r.big}
                  label={r.label}
                  meta={r.meta}
                  href={to("/resultados")}
                  ctaLabel="Ver resultados"
                  rows={r.rows}
                />
              ))}
            </div>
          )}

          <PilotsPromo
            drivers={inPreseason ? site.preseason!.rows : site.driversF1}
            photos={photos}
            season={season}
          />

          {season === "2026" ? (
            <div className="home-vr-section">
              <SectionHead
                title="Ranking de"
                accent="Vuelta Rápida"
                href={to("/vuelta-rapida")}
                cta="Ver todas las vueltas"
              />
              <VrHomeTable rows={site.vueltaRapida} photos={photos} info={vrInfo} />
            </div>
          ) : (
            !inPreseason && (
              <div className="home-vr-section">
                <SectionHead
                  title="Vuelta Rápida"
                  accent="por pista"
                  href="/vuelta-rapida"
                  cta="Ver todas las vueltas"
                />
                <div className="ranking-grid ranking-grid-3">
                  <TrackCards site={site} photos={photos} info={vrInfo} />
                </div>
              </div>
            )
          )}
        </div>
      </section>
    </>
  );
}
