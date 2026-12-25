/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { Fragment } from "react";
import { CONSTRUCTOR_COLORS, teamLogoUrl } from "@/lib/constants";
import type { VueltaRapidaRow } from "@/lib/data";
import {
  GRID_SIZE,
  pairedF2Team,
  SQUAD_COUNT,
  teamSlots,
  type PreseasonDateStatus,
  type PreseasonRanking,
  type PreseasonRow,
} from "@/lib/preseason";
import { formatDay, RANKED_TRACKS, trackById, TRACKS, type TrackId } from "@/lib/season";
import type { ChampionshipData } from "@/lib/scoring/types";
import { RankBadge } from "./Badges";
import { fmtTime, initials, rowClass, stringToColor } from "./format";

export function Avatar({
  alias,
  photo,
  size = 32,
}: {
  alias: string;
  photo?: string | null;
  size?: number;
}) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.34) };
  return photo ? (
    <img className="avatar" src={photo} alt="" style={style} />
  ) : (
    <span
      className="avatar avatar-ph"
      style={{ ...style, background: stringToColor(alias) }}
      aria-hidden
    >
      {initials(alias)}
    </span>
  );
}

export function EmptySeason({ children }: { children: React.ReactNode }) {
  return <div className="season-empty">{children}</div>;
}

/** Tabs that switch venue through the URL, so every ranking can be linked. */
export function TrackTabs({
  current,
  basePath,
}: {
  current: TrackId;
  basePath: string;
}) {
  return (
    <nav className="track-tabs" aria-label="Pista">
      {RANKED_TRACKS.map((t) => (
        <Link
          key={t.id}
          href={`${basePath}?pista=${t.id}`}
          className={t.id === current ? "on" : undefined}
          aria-current={t.id === current ? "page" : undefined}
          scroll={false}
        >
          {t.short}
        </Link>
      ))}
    </nav>
  );
}

// ── Pretemporada ─────────────────────────────────────────────────────────────

/** Today in Chile as YYYY-MM-DD. */
export function todayInChile(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(
    new Date()
  );
}

function dateStatus(
  d: PreseasonDateStatus,
  today: string,
  next: string | null
): { label: string; kind: "done" | "next" | "missing" | "pending" } {
  if (d.drivers > 0) {
    return { label: `${d.drivers} ${d.drivers === 1 ? "piloto" : "pilotos"}`, kind: "done" };
  }
  if (d.date < today) return { label: "Sin tiempos", kind: "missing" };
  if (d.date === next) {
    return { label: d.date === today ? "Hoy" : "Próxima", kind: "next" };
  }
  return { label: "Pendiente", kind: "pending" };
}

/** The 12 dates, one column per track, with the ones already loaded. */
export function PreseasonCalendar({ dates }: { dates: PreseasonDateStatus[] }) {
  const today = todayInChile();
  const next = dates.find((d) => d.drivers === 0 && d.date >= today)?.date ?? null;
  return (
    <div className="preseason-calendar">
      {RANKED_TRACKS.map((t) => {
        const own = dates.filter((d) => d.track === t.id);
        const done = own.filter((d) => d.drivers > 0).length;
        return (
          <section key={t.id} className="preseason-track">
            <header>
              <h3>{t.name}</h3>
              <span>
                {done} de {own.length}
              </span>
            </header>
            <ol>
              {own.map((d) => {
                const s = dateStatus(d, today, next);
                return (
                  <li key={d.date} data-kind={s.kind}>
                    <b>{formatDay(d.date)}</b>
                    <span>{s.label}</span>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

function RowStatus({ row }: { row: PreseasonRow }) {
  if (row.complete) return <span className="pre-status ok">Completo</span>;
  if (row.missing.length > 0) {
    return (
      <span className="pre-status warn">
        Falta {row.missing.map((t) => trackById(t).short).join(" y ")}
      </span>
    );
  }
  const n = Object.keys(row.tracks).length;
  return <span className="pre-status">{n} de 3 pistas</span>;
}

export function PreseasonTable({
  ranking,
  photos,
  limit,
}: {
  ranking: PreseasonRanking;
  photos: Record<string, string>;
  limit?: number;
}) {
  const rows = limit ? ranking.rows.slice(0, limit) : ranking.rows;
  if (rows.length === 0) {
    return (
      <div className="table-empty">
        El ranking parte con los primeros tiempos de pretemporada.
      </div>
    );
  }
  const columns = 4 + RANKED_TRACKS.length;
  const seats = GRID_SIZE * 2;
  return (
    <div className="standings-table-wrap">
      <table className="standings-table preseason-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Piloto</th>
            <th>Total</th>
            {RANKED_TRACKS.map((t) => (
              <th key={t.id}>{t.short}</th>
            ))}
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const prev = rows[i - 1];
            const firstMissing = r.missing.length > 0 && prev?.missing.length === 0;
            const cut = !firstMissing && i === seats && r.missing.length === 0;
            return (
              <Fragment key={r.driverId}>
                {(firstMissing || cut) && (
                  <tr className="pre-divider">
                    <td colSpan={columns}>
                      {cut
                        ? `Hasta aquí alcanzan los ${seats} cupos`
                        : "Les falta una pista: fuera de la zona de clasificación"}
                    </td>
                  </tr>
                )}
                <tr
                  className={`${r.missing.length === 0 ? rowClass(r.rank) : "pre-out"}`}
                >
                  <td>
                    <RankBadge rank={r.rank} />
                  </td>
                  <td className="pilot-cell">
                    <span className="pre-pilot">
                      <Avatar alias={r.alias} photo={photos[r.alias]} />
                      {r.alias}
                    </span>
                  </td>
                  <td className="pts-total">{r.total}</td>
                  {RANKED_TRACKS.map((t) => {
                    const c = r.tracks[t.id];
                    return (
                      <td key={t.id} className="pre-track" data-track={t.short}>
                        {c ? (
                          <span className="pre-cell" title={`${c.position}º en ${t.name} · ${formatDay(c.date)}`}>
                            <b className={c.position === 1 ? "best" : undefined}>
                              {fmtTime(c.time)}
                            </b>
                            <span>
                              {c.position}º · {c.points} pts
                            </span>
                          </span>
                        ) : (
                          <span className="pre-none">—</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="pre-state" data-complete={r.complete}>
                    <RowStatus row={r} />
                  </td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Escuderías ───────────────────────────────────────────────────────────────

export interface SquadSeat {
  alias: string | null;
  photo: string | null;
}

export interface SquadView {
  escuderia: string;
  f1Team: string;
  f2Team: string;
  f1: SquadSeat[];
  f2: SquadSeat[];
}

/** Escuderías from the team rows: an F1 pair and an F2 pair with one name. */
export function squadsFromTeams(data: ChampionshipData): SquadView[] {
  const byId = new Map(data.drivers.map((d) => [d.id, d]));
  const seat = (id?: string | null): SquadSeat => {
    const d = id ? byId.get(id) : undefined;
    return { alias: d?.alias ?? null, photo: d?.photoUrl ?? null };
  };
  const num = (name: string) => Number(name.match(/\d+/)?.[0] ?? 99);
  const names = [...new Set(data.teams.map((t) => t.escuderia))];
  return names
    .map((escuderia) => {
      const f1 = data.teams.find((t) => t.escuderia === escuderia && t.category === "F1");
      const f2 = data.teams.find((t) => t.escuderia === escuderia && t.category === "F2");
      return {
        escuderia,
        f1Team: f1?.name ?? "—",
        f2Team: f2?.name ?? "—",
        f1: [seat(f1?.driver1Id), seat(f1?.driver2Id)],
        f2: [seat(f2?.driver1Id), seat(f2?.driver2Id)],
      };
    })
    .sort((a, b) => num(a.f1Team) - num(b.f1Team));
}

function Pair({
  category,
  team,
  seats,
}: {
  category: "F1" | "F2";
  team: string;
  seats: SquadSeat[];
}) {
  return (
    <div className="squad-pair">
      <div className="squad-pair-head">
        <span className={`home-vr-cat cat-${category.toLowerCase()}`}>{category}</span>
        <span>{team}</span>
      </div>
      {seats.map((s, i) => (
        <div key={s.alias ?? i} className={`squad-seat${s.alias ? "" : " open"}`}>
          {s.alias ? (
            <>
              <Avatar alias={s.alias} photo={s.photo} size={30} />
              <span>{s.alias}</span>
            </>
          ) : (
            <>
              <span className="avatar avatar-open" aria-hidden />
              <span>Asiento libre</span>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

export function SquadsGrid({ squads }: { squads: SquadView[] }) {
  return (
    <div className="squads-grid">
      {squads.map((s) => {
        const c = CONSTRUCTOR_COLORS[s.escuderia] ?? { bg: "#666", fg: "#fff" };
        const logo = teamLogoUrl(s.escuderia);
        return (
          <article
            key={s.escuderia}
            className="squad-card"
            style={{ ["--squad"]: c.bg } as React.CSSProperties}
          >
            <header>
              {logo && <img src={logo} alt="" />}
              <h3>{s.escuderia}</h3>
            </header>
            <div className="squad-pairs">
              <Pair category="F1" team={s.f1Team} seats={s.f1} />
              <Pair category="F2" team={s.f2Team} seats={s.f2} />
            </div>
          </article>
        );
      })}
    </div>
  );
}

/** How the eight escuderías will be built, before the list is closed. */
export function SquadsRule() {
  return (
    <div className="squads-grid">
      {Array.from({ length: SQUAD_COUNT }, (_, i) => {
        const f1 = i + 1;
        const f2 = pairedF2Team(f1);
        const places = (k: number) => teamSlots(k).map((p) => `${p}º`).join(" y ");
        return (
          <article key={f1} className="squad-card squad-rule">
            <header>
              <h3>Escudería {f1}</h3>
            </header>
            <div className="squad-pairs">
              {(
                [
                  ["F1", f1],
                  ["F2", f2],
                ] as const
              ).map(([cat, k]) => (
                <div className="squad-pair" key={cat}>
                  <div className="squad-pair-head">
                    <span className={`home-vr-cat cat-${cat.toLowerCase()}`}>{cat}</span>
                    <span>Equipo {k}</span>
                  </div>
                  <b>{places(k)}</b>
                </div>
              ))}
            </div>
          </article>
        );
      })}
    </div>
  );
}

// ── Pistas ───────────────────────────────────────────────────────────────────

export function TracksGrid({
  records,
}: {
  records: Partial<Record<TrackId, VueltaRapidaRow[]>>;
}) {
  return (
    <div className="tracks-grid">
      {TRACKS.map((t) => {
        const best = records[t.id]?.[0];
        return (
          <article key={t.id} className="track-card">
            {t.photo ? (
              <img src={t.photo} alt={t.name} />
            ) : (
              <div className="track-card-fallback">{t.name}</div>
            )}
            <div className="track-card-body">
              <span className="track-card-role">{t.role}</span>
              <h3>{t.name}</h3>
              {t.ranked && (
                <p>
                  {best ? (
                    <>
                      Récord 2027 <b>{fmtTime(best.time)}</b> · {best.alias}
                    </>
                  ) : (
                    "Todavía sin vueltas en 2027"
                  )}
                </p>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
