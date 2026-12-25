"use client";

import { useMemo, useState } from "react";
import { CONSTRUCTOR_COLORS } from "@/lib/constants";
import { ChampionshipData, Category } from "@/lib/scoring/types";
import { positionPoints } from "@/lib/scoring/engine";
import { trackById, type SeasonView } from "@/lib/season";
import { ShareButton } from "./ShareButton";
import { formatShortDate, rankBadgeClass, rowClass } from "./format";
import { PodiumResults } from "./standings-widgets";
import {
  formatPositionsGained,
  positionsGained,
  positionsGainedClass,
} from "@/lib/positions-gained";

interface ResultRow {
  pos: number;
  alias: string;
  escuderia: string;
  isReserve: boolean;
  isDnf: boolean;
  pts: number;
  gained: number | null;
}

interface DateBlock {
  raceId: string;
  monthLabel: string;
  date: string;
  /** Venue, shown when the season has more than one. */
  track: string | null;
  f1: ResultRow[];
  f2: ResultRow[];
}

function buildBlocks(data: ChampionshipData, season: SeasonView): DateBlock[] {
  const aliasById = new Map(data.drivers.map((d) => [d.id, d.alias]));
  const escByTeam = new Map(data.teams.map((t) => [t.id, t.escuderia]));
  const escByDriver: Record<Category, Map<string, string>> = {
    F1: new Map(),
    F2: new Map(),
  };
  for (const t of data.teams) {
    for (const id of [t.driver1Id, t.driver2Id]) {
      if (id) escByDriver[t.category].set(id, t.escuderia);
    }
  }

  const blocks: DateBlock[] = [];
  const sorted = [...data.races].sort((a, b) => a.date.localeCompare(b.date));
  for (const race of sorted) {
    const rows = data.results.filter((r) => r.raceId === race.id);
    if (rows.length === 0) continue;
    const mk = (cat: Category): ResultRow[] =>
      rows
        .filter((r) => r.category === cat)
        .sort((a, b) => a.position - b.position)
        .map((r) => ({
          pos: r.position,
          alias: aliasById.get(r.driverId) ?? "?",
          escuderia: r.isReserve
            ? "RD"
            : // Snapshot team first (survives seat changes), then current seats.
              (r.teamId ? escByTeam.get(r.teamId) : undefined) ??
              escByDriver[cat].get(r.driverId) ??
              "—",
          isReserve: r.isReserve,
          isDnf: r.isDnf ?? false,
          // DNF: started but didn't finish, no position points.
          pts: r.isDnf ? 0 : positionPoints(r.position, cat, data.config),
          gained: positionsGained(r.gridPosition, r.position),
        }));
    blocks.push({
      raceId: race.id,
      monthLabel: race.monthLabel,
      date: race.date,
      track: season === "2026" ? null : trackById(race.track ?? "speedpark").short,
      f1: mk("F1"),
      f2: mk("F2"),
    });
  }
  return blocks.reverse();
}

function ResultsTable({
  rows,
  shareEndpoint,
}: {
  rows: ResultRow[];
  shareEndpoint?: string;
}) {
  if (rows.length === 0) {
    return <div className="table-empty">Sin resultados.</div>;
  }
  return (
    <div className="standings-table-wrap">
      <table className="standings-table">
        <thead>
          <tr>
            <th>Pos</th>
            <th>Piloto</th>
            <th>Escudería</th>
            <th title="Positions gained: posición de qualifying menos la posición de llegada">
              Pos. ganadas
            </th>
            <th>Pts</th>
            {shareEndpoint ? <th></th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const c = CONSTRUCTOR_COLORS[r.escuderia] ?? { bg: "#333", fg: "#fff" };
            return (
              <tr key={`${r.alias}-${r.pos}`} className={r.isDnf ? "" : rowClass(r.pos)}>
                <td>
                  {r.isDnf ? (
                    <span
                      className="rank-badge dnf"
                      title="No terminó la carrera — sin puntos por posición"
                    >
                      DNF
                    </span>
                  ) : (
                    <span className={rankBadgeClass(r.pos)}>{r.pos}</span>
                  )}
                </td>
                <td className="pilot-cell">
                  {r.alias}
                  {r.isReserve ? " (RD)" : ""}
                </td>
                <td>
                  <span
                    className="constructor-badge"
                    style={{ background: c.bg, color: c.fg }}
                  >
                    {r.escuderia}
                  </span>
                </td>
                <td>
                  <span className={`pos-delta ${positionsGainedClass(r.gained)}`}>
                    {formatPositionsGained(r.gained)}
                  </span>
                </td>
                <td className="pts-total">{r.pts}</td>
                {shareEndpoint ? (
                  <td className="share-cell">
                    <ShareButton
                      compact
                      endpoint={`${shareEndpoint}&highlight=${encodeURIComponent(r.alias)}`}
                      filename={`gkd-round-${r.alias.toLowerCase().replace(/\s+/g, "-")}`}
                      title={`${r.alias} — GKD Championship`}
                    />
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function RaceResults({
  season,
  data,
  photos,
}: {
  season: SeasonView;
  data: ChampionshipData;
  photos: Record<string, string>;
}) {
  const blocks = useMemo(() => buildBlocks(data, season), [data, season]);
  const [active, setActive] = useState(0);
  const [cat, setCat] = useState<Category>("F1");

  if (blocks.length === 0) {
    return <div className="table-empty">Aún no hay resultados de carreras.</div>;
  }

  const block = blocks[active];
  const rows = cat === "F1" ? block.f1 : block.f2;
  const shareEndpoint = `/api/share/round?temporada=${season}&date=${block.date}&cat=${cat}`;

  return (
    <>
      <div className="results-toolbar">
        <div className="results-toolbar-inner">
          <div
            className="results-toolbar-dates"
            role="tablist"
            aria-label="Fecha de carrera"
          >
            {blocks.map((b, i) => (
              <button
                key={b.raceId}
                type="button"
                className={`results-date-btn${i === active ? " active" : ""}`}
                role="tab"
                aria-selected={i === active}
                onClick={() => setActive(i)}
              >
                {b.monthLabel}
                {b.track ? ` · ${b.track}` : ""} — {formatShortDate(b.date)}
              </button>
            ))}
          </div>
          <div className="champ-cat" role="tablist" aria-label="Categoría">
            <button
              type="button"
              className={`champ-cat-btn${cat === "F1" ? " active" : ""}`}
              role="tab"
              aria-selected={cat === "F1"}
              onClick={() => setCat("F1")}
            >
              F1
            </button>
            <button
              type="button"
              className={`champ-cat-btn${cat === "F2" ? " active" : ""}`}
              role="tab"
              aria-selected={cat === "F2"}
              onClick={() => setCat("F2")}
            >
              F2
            </button>
          </div>
          <ShareButton
            endpoint={shareEndpoint}
            filename={`gkd-round-${block.date}-${cat.toLowerCase()}`}
            title={`Resultados ${block.monthLabel} ${cat} — GKD Championship`}
          />
        </div>
      </div>

      <PodiumResults rows={rows} photos={photos} />
      <ResultsTable rows={rows} shareEndpoint={shareEndpoint} />
    </>
  );
}
