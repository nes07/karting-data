"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { compactGridPositions } from "@/lib/karteando-quali";
import { CHAMPIONSHIP_MONTHS, monthLabelOf, monthsForSeason } from "@/lib/championship-months";
import { deleteLapTimes, saveLapTimes } from "@/lib/lap-times-db";
import { parseRaceStart } from "@/lib/race-datetime";
import { START_TIME_MIGRATION_SQL } from "@/lib/races-schema";
import { invalidF1Reserves } from "@/lib/reserves";
import {
  categoryTitle,
  CURRENT_SEASON,
  seasonOfDate,
  STAGE_LABELS,
  stageOf,
  trackById,
  trackIdOf,
  TRACKS,
  type RaceStage,
  type SeasonView,
  type TrackId,
} from "@/lib/season";

type Category = "F1" | "F2";

interface DriverOpt {
  id: string;
  alias: string;
}
interface TeamOpt {
  id: string;
  name: string;
  escuderia: string;
  category: Category;
  driver1_id: string | null;
  driver2_id: string | null;
  season?: number;
}
interface RaceRow {
  id: string;
  date: string;
  month_label: string;
  is_official: boolean;
  start_time: string;
  /** Missing until migration 0011 runs. */
  track?: string;
  stage?: string;
}
interface ResultDraft {
  driverId: string;
  category: Category;
  position: number;
  bestTime: number | null;
  isReserve: boolean;
  replacedTeamId: string | null;
  /** Started but didn't finish: participation point only, no position points. */
  isDnf: boolean;
  /** Team whose seat the driver held at this race (snapshot, null for RD). */
  teamId: string | null;
  /** Starting-grid position from qualifying. */
  gridPosition: number | null;
}
interface DotdDraft {
  driverId: string;
  reason: string;
}

export default function RacesAdminPage() {
  const supabase = useMemo(() => createClient(), []);
  const calendarFormRef = useRef<HTMLDivElement>(null);

  const [drivers, setDrivers] = useState<DriverOpt[]>([]);
  const [allTeams, setAllTeams] = useState<TeamOpt[]>([]);
  const [races, setRaces] = useState<RaceRow[]>([]);
  /** When the list was read, to tell which race is next. */
  const [loadedAt, setLoadedAt] = useState(0);
  const [counts, setCounts] = useState<Map<string, number>>(new Map());

  const [editing, setEditing] = useState<RaceRow | null>(null);
  const [results, setResults] = useState<ResultDraft[]>([]);
  const [dotd, setDotd] = useState<Record<Category, DotdDraft>>({
    F1: { driverId: "", reason: "" },
    F2: { driverId: "", reason: "" },
  });

  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [season, setSeason] = useState<SeasonView>(CURRENT_SEASON);
  const [calTrack, setCalTrack] = useState<TrackId>("speedpark");
  const [calStage, setCalStage] = useState<RaceStage>("league");
  const [calId, setCalId] = useState<string | null>(null);
  const [calDate, setCalDate] = useState("");
  const [calMonth, setCalMonth] = useState("");
  const [calTime, setCalTime] = useState("12:00");
  const [calOfficial, setCalOfficial] = useState(true);
  const [needsMigration, setNeedsMigration] = useState(false);

  const aliasById = useMemo(
    () => new Map(drivers.map((d) => [d.id, d.alias])),
    [drivers]
  );
  /** Teams of the season being shown: a 2026 race keeps its 2026 seats. */
  const teams = useMemo(
    () => allTeams.filter((t) => String(t.season ?? 2026) === season),
    [allTeams, season]
  );
  const officialIds = useMemo(() => {
    const m: Record<Category, Set<string>> = { F1: new Set(), F2: new Set() };
    for (const t of teams) {
      for (const id of [t.driver1_id, t.driver2_id]) {
        if (id) m[t.category].add(id);
      }
    }
    return m;
  }, [teams]);

  /** Team currently holding the driver's seat in the category (null if none). */
  const seatTeamId = useCallback(
    (driverId: string, cat: Category): string | null =>
      teams.find(
        (t) =>
          t.category === cat &&
          (t.driver1_id === driverId || t.driver2_id === driverId)
      )?.id ?? null,
    [teams]
  );

  const calendarRaces = useMemo(
    () =>
      races
        .filter((r) => seasonOfDate(r.date) === season)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [races, season]
  );

  const nextCountdownId = useMemo(() => {
    const upcoming = calendarRaces
      .filter((r) => r.is_official || stageOf(r.stage) === "preseason")
      .map((r) => ({
        id: r.id,
        at: parseRaceStart(r.date, r.start_time ?? "12:00:00").getTime(),
      }))
      .filter((r) => r.at > loadedAt)
      .sort((a, b) => a.at - b.at);
    return upcoming[0]?.id ?? null;
  }, [calendarRaces, loadedAt]);

  const missingMonths = useMemo(
    () =>
      // 2027 months can have several dates or none, so nothing is "missing".
      season === "2027"
        ? []
        : CHAMPIONSHIP_MONTHS.filter(
            (m) =>
              !calendarRaces.some((r) => r.month_label.toLowerCase() === m.toLowerCase())
          ),
    [calendarRaces, season]
  );

  const loadAll = useCallback(async () => {
    const [d, t, r, res] = await Promise.all([
      supabase.from("drivers").select("id, alias").order("alias"),
      supabase.from("teams").select("*").eq("active", true),
      supabase.from("races").select("*").order("date", { ascending: false }),
      supabase.from("race_results").select("race_id"),
    ]);
    setDrivers(d.data ?? []);
    setAllTeams(t.data ?? []);
    setRaces(r.data ?? []);
    setLoadedAt(Date.now());
    const c = new Map<string, number>();
    for (const row of res.data ?? []) {
      c.set(row.race_id, (c.get(row.race_id) ?? 0) + 1);
    }
    setCounts(c);
  }, [supabase]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    fetch("/api/admin/races")
      .then((r) => r.json())
      .then((d) => {
        if (d.hasStartTime === false) setNeedsMigration(true);
      })
      .catch(() => {});
  }, []);

  async function revalidatePublic() {
    await fetch("/api/admin/revalidate", { method: "POST" });
  }

  function openCalendarEdit(race: RaceRow) {
    setCalId(race.id);
    setCalDate(race.date);
    setCalMonth(race.month_label);
    setCalTime((race.start_time ?? "12:00:00").slice(0, 5));
    setCalOfficial(race.is_official);
    setCalTrack(trackIdOf(race.track));
    setCalStage(stageOf(race.stage));
    setMsg(null);
    setEditing(null);
    requestAnimationFrame(() => {
      calendarFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function startNewMonth(month: string) {
    resetCalendarForm();
    setCalMonth(month);
    setMsg(null);
    setEditing(null);
    requestAnimationFrame(() => {
      calendarFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function resetCalendarForm() {
    setCalId(null);
    setCalDate("");
    setCalMonth("");
    setCalTime("12:00");
    setCalOfficial(true);
    setCalTrack("speedpark");
    setCalStage("league");
  }

  async function saveCalendar() {
    if (!calDate || !calMonth.trim()) {
      setMsg({ kind: "err", text: "Indica fecha y mes (ej. Diciembre)." });
      return;
    }
    if (seasonOfDate(calDate) !== season) {
      setMsg({ kind: "err", text: `Esa fecha no es de la temporada ${season}.` });
      return;
    }
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/races", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: calId ?? undefined,
          date: calDate,
          monthLabel: calMonth.trim(),
          startTime: calTime,
          isOfficial: calOfficial,
          track: calTrack,
          stage: calStage,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      if (data.needsMigration) setNeedsMigration(true);
      setMsg({
        kind: "ok",
        text: data.needsMigration
          ? "Fecha guardada (día y mes). La hora queda en 12:00 hasta aplicar la migración SQL en Supabase (aviso arriba)."
          : calId
            ? "Fecha actualizada en el calendario."
            : "Fecha añadida al calendario.",
      });
      resetCalendarForm();
      await loadAll();
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setLoading(false);
    }
  }

  async function openEditor(race: RaceRow) {
    setMsg(null);
    setLoading(true);
    try {
      const [res, dt] = await Promise.all([
        supabase.from("race_results").select("*").eq("race_id", race.id),
        supabase.from("dotd").select("*").eq("race_id", race.id),
      ]);
      setResults(
        (res.data ?? [])
          .map((r) => ({
            driverId: r.driver_id,
            category: r.category as Category,
            position: r.position,
            bestTime: r.best_time,
            isReserve: r.is_reserve,
            replacedTeamId: r.replaced_team_id,
            isDnf: r.is_dnf ?? false,
            teamId: r.team_id ?? null,
            gridPosition: r.grid_position ?? null,
          }))
          .sort((a, b) => a.position - b.position)
      );
      const next: Record<Category, DotdDraft> = {
        F1: { driverId: "", reason: "" },
        F2: { driverId: "", reason: "" },
      };
      for (const d of dt.data ?? []) {
        next[d.category as Category] = {
          driverId: d.driver_id,
          reason: d.reason ?? "",
        };
      }
      setDotd(next);
      setEditing(race);
    } finally {
      setLoading(false);
    }
  }

  function patchResult(i: number, patch: Partial<ResultDraft>) {
    setResults((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  function addRow(cat: Category) {
    setResults((rs) => {
      const maxPos = Math.max(0, ...rs.filter((r) => r.category === cat).map((r) => r.position));
      return [
        ...rs,
        {
          driverId: "",
          category: cat,
          position: maxPos + 1,
          bestTime: null,
          isReserve: false,
          replacedTeamId: null,
          isDnf: false,
          teamId: null,
          gridPosition: null,
        },
      ];
    });
  }

  async function save() {
    if (!editing) return;
    const clean = results.filter((r) => r.driverId && r.position > 0);
    const missingTeam = clean.find((r) => r.isReserve && !r.replacedTeamId);
    if (missingTeam) {
      setMsg({
        kind: "err",
        text: `${aliasById.get(missingTeam.driverId)} es suplente: indica a qué equipo reemplaza.`,
      });
      return;
    }
    const broken = invalidF1Reserves(editing.date, clean, teams);
    if (broken.length > 0) {
      setMsg({
        kind: "err",
        text: `En F1 solo reemplaza alguien de la misma escudería: ${broken
          .map((id) => aliasById.get(id))
          .join(", ")}.`,
      });
      return;
    }
    setLoading(true);
    setMsg(null);
    try {
      // Replace the full result set so removed rows actually disappear.
      const del = await supabase.from("race_results").delete().eq("race_id", editing.id);
      if (del.error) throw new Error(del.error.message);
      if (clean.length > 0) {
        const ranked = compactGridPositions(
          clean.map((r) => ({ ...r, gridPosition: r.gridPosition ?? null }))
        );
        const ins = await supabase.from("race_results").insert(
          ranked.map((r) => ({
            race_id: editing.id,
            driver_id: r.driverId,
            category: r.category,
            position: r.position,
            best_time: r.bestTime,
            is_reserve: r.isReserve,
            replaced_team_id: r.isReserve ? r.replacedTeamId : null,
            is_dnf: r.isDnf,
            // Snapshot of the seat at this race; kept as loaded for untouched
            // rows so editing an old race never re-attributes retired pilots.
            team_id: r.isReserve
              ? null
              : r.teamId ?? seatTeamId(r.driverId, r.category),
            grid_position: r.gridPosition ?? null,
          }))
        );
        if (ins.error) throw new Error(ins.error.message);

        // Keep Vuelta Rápida in sync — it reads lap_times, not race_results.
        const lapErr = await saveLapTimes(
          supabase,
          editing.date,
          trackIdOf(editing.track),
          clean
            .filter((r) => r.bestTime != null)
            .map((r) => ({ driverId: r.driverId, bestTime: r.bestTime! }))
        );
        if (lapErr) throw new Error(lapErr);
      }

      const delDotd = await supabase.from("dotd").delete().eq("race_id", editing.id);
      if (delDotd.error) throw new Error(delDotd.error.message);
      const dotdRows = (["F1", "F2"] as const)
        .filter((cat) => dotd[cat].driverId)
        .map((cat) => ({
          race_id: editing.id,
          driver_id: dotd[cat].driverId,
          category: cat,
          reason: dotd[cat].reason || null,
        }));
      if (dotdRows.length > 0) {
        const insDotd = await supabase.from("dotd").insert(dotdRows);
        if (insDotd.error) throw new Error(insDotd.error.message);
      }

      setMsg({ kind: "ok", text: "Cambios guardados. Sitio público actualizado." });
      await revalidatePublic();
      await loadAll();
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setLoading(false);
    }
  }

  async function removeRace(race: RaceRow) {
    const ok = window.confirm(
      `¿Eliminar la fecha ${race.month_label} (${race.date}, ${trackById(trackIdOf(race.track)).name}) con TODOS sus resultados, DOTD y tiempos? Esta acción no se puede deshacer.`
    );
    if (!ok) return;
    setLoading(true);
    setMsg(null);
    try {
      // lap_times are keyed by date and venue (no FK cascade from races).
      const lapErr = await deleteLapTimes(supabase, race.date, trackIdOf(race.track));
      if (lapErr) throw new Error(lapErr);
      const del = await supabase.from("races").delete().eq("id", race.id);
      if (del.error) throw new Error(del.error.message);
      if (editing?.id === race.id) setEditing(null);
      setMsg({ kind: "ok", text: `Fecha ${race.month_label} eliminada.` });
      await revalidatePublic();
      await loadAll();
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      {needsMigration && (
        <div className="admin-msg err" style={{ marginBottom: 12 }}>
          <strong>Falta columna start_time en Supabase.</strong> Puedes editar fechas (día/mes),
          pero la hora de largada no se guardará hasta ejecutar esto en{" "}
          <strong>Supabase → SQL Editor</strong>:
          <pre
            style={{
              marginTop: 8,
              padding: 12,
              background: "rgba(0,0,0,0.35)",
              borderRadius: 8,
              overflow: "auto",
              fontSize: "0.8rem",
            }}
          >
            {START_TIME_MIGRATION_SQL}
          </pre>
        </div>
      )}
      {msg && <div className={`admin-msg ${msg.kind}`}>{msg.text}</div>}

      <div className="admin-seg" role="group" aria-label="Temporada">
        {(["2026", "2027"] as const).map((y) => (
          <button
            key={y}
            type="button"
            aria-pressed={y === season}
            onClick={() => {
              setSeason(y);
              setEditing(null);
              setMsg(null);
              resetCalendarForm();
            }}
          >
            {y}
          </button>
        ))}
      </div>

      <div className="admin-card">
        <h2>Calendario {season}</h2>
        <p className="admin-hint" style={{ marginTop: 0 }}>
          Haz clic en una fila para cambiar día, hora o pista. La cuenta
          regresiva del inicio apunta a la que dice «Próxima».
        </p>

        <div className="admin-scroll" style={{ marginBottom: 16 }}>
        <table className="admin-table">
          <thead>
            <tr>
              <th>Mes</th>
              <th>Fecha</th>
              <th>Hora</th>
              <th>Pista</th>
              <th>Tipo</th>
              <th>Resultados</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {calendarRaces.map((r) => (
              <tr
                key={r.id}
                onClick={() => openCalendarEdit(r)}
                style={{
                  cursor: "pointer",
                  background: calId === r.id ? "rgba(212, 175, 55, 0.08)" : undefined,
                  opacity: counts.get(r.id) ? 1 : 0.85,
                }}
              >
                <td>{r.month_label}</td>
                <td>{r.date}</td>
                <td>{(r.start_time ?? "12:00:00").slice(0, 5)}</td>
                <td>{trackById(trackIdOf(r.track)).short}</td>
                <td>
                  {STAGE_LABELS[stageOf(r.stage)]}
                  {stageOf(r.stage) === "league" && !r.is_official ? " (no oficial)" : ""}
                  {r.id === nextCountdownId && (
                    <span style={{ color: "var(--gold)", fontWeight: 600 }}> · Próxima</span>
                  )}
                </td>
                <td>{stageOf(r.stage) === "preseason" ? "—" : counts.get(r.id) ?? 0}</td>
                <td onClick={(e) => e.stopPropagation()}>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      className="admin-btn secondary"
                      disabled={loading}
                      onClick={() => openCalendarEdit(r)}
                    >
                      Editar fecha
                    </button>
                    {stageOf(r.stage) === "preseason" && (
                      <Link
                        className="admin-btn secondary"
                        href={`/admin/practice?date=${r.date}&track=${trackIdOf(r.track)}`}
                      >
                        Tiempos
                      </Link>
                    )}
                    {(counts.get(r.id) ?? 0) > 0 && (
                      <button
                        className="admin-btn secondary"
                        disabled={loading}
                        onClick={() => openEditor(r)}
                      >
                        Resultados
                      </button>
                    )}
                    <button
                      className="admin-btn danger"
                      disabled={loading}
                      onClick={() => removeRace(r)}
                    >
                      Eliminar
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {calendarRaces.length === 0 && (
              <tr>
                <td colSpan={7} style={{ color: "var(--gray)" }}>
                  No hay fechas configuradas. Añade la primera abajo.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>

        {missingMonths.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <p style={{ color: "var(--gray)", fontSize: "0.85rem", marginBottom: 8 }}>
              Meses sin configurar:
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {missingMonths.map((month) => (
                <button
                  key={month}
                  className="admin-btn secondary"
                  disabled={loading}
                  onClick={() => startNewMonth(month)}
                >
                  + {month}
                </button>
              ))}
            </div>
          </div>
        )}

        <div
          ref={calendarFormRef}
          style={{
            marginTop: 8,
            paddingTop: 16,
            borderTop: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <h3 style={{ fontSize: "1rem", marginBottom: 12 }}>
            {calId ? `Editando: ${calMonth}` : "Añadir fecha"}
          </h3>
          <div style={{ display: "grid", gap: 12, maxWidth: 480 }}>
            <div className="admin-field">
              <label>Fecha</label>
              <input
                type="date"
                className="admin-input"
                value={calDate}
                min={`${season}-01-01`}
                max={`${season}-12-31`}
                onChange={(e) => {
                  setCalDate(e.target.value);
                  // The label follows the date unless it is an existing race.
                  if (!calId && e.target.value) setCalMonth(monthLabelOf(e.target.value));
                }}
              />
            </div>
            <div className="admin-field">
              <label>Mes (etiqueta)</label>
              <select
                className="admin-select"
                value={calMonth}
                onChange={(e) => setCalMonth(e.target.value)}
              >
                <option value="">— Mes —</option>
                {monthsForSeason(season).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            {season === "2027" && (
              <>
                <div className="admin-field">
                  <label>Pista</label>
                  <select
                    className="admin-select"
                    value={calTrack}
                    onChange={(e) => {
                      const next = trackIdOf(e.target.value);
                      setCalTrack(next);
                      if (next === "sportkart390") setCalStage("closing");
                      else if (calStage === "closing") setCalStage("league");
                    }}
                  >
                    {TRACKS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="admin-field">
                  <label>Tipo</label>
                  <select
                    className="admin-select"
                    value={calStage}
                    disabled={calTrack === "sportkart390"}
                    onChange={(e) => setCalStage(stageOf(e.target.value))}
                  >
                    <option value="league">Liga (suma puntos)</option>
                    <option value="preseason">Pretemporada (clasificatoria)</option>
                    {calTrack === "sportkart390" && (
                      <option value="closing">Cierre (no suma)</option>
                    )}
                  </select>
                </div>
              </>
            )}
            <div className="admin-field">
              <label>Hora de largada</label>
              <input
                type="time"
                className="admin-input"
                value={calTime}
                onChange={(e) => setCalTime(e.target.value)}
              />
            </div>
            {calStage === "league" && (
            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={calOfficial}
                onChange={(e) => setCalOfficial(e.target.checked)}
              />
              Carrera oficial (suma puntos y aparece en la cuenta regresiva)
            </label>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
            <button className="admin-btn" disabled={loading} onClick={saveCalendar}>
              {loading ? "Guardando…" : calId ? "Guardar cambios" : "Añadir fecha"}
            </button>
            {calId && (
              <button className="admin-btn secondary" disabled={loading} onClick={resetCalendarForm}>
                Cancelar
              </button>
            )}
          </div>
        </div>
      </div>

      {editing && (
        <div className="admin-card" style={{ marginTop: 16 }}>
          <h2>
            ✏️ Resultados — {editing.month_label} ({editing.date})
          </h2>

          {(["F1", "F2"] as const).map((cat) => (
            <div key={cat} style={{ marginBottom: 24 }}>
              <h2 style={{ color: "var(--gold)" }}>
                {categoryTitle(cat, season)}
              </h2>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Pos</th>
                    <th title="Posición de largada (qualifying). Editable si el encargado se equivocó.">
                      Grilla
                    </th>
                    <th>Piloto</th>
                    <th>Mejor vuelta</th>
                    <th title="No terminó la carrera: suma participación pero no puntos por posición">
                      DNF
                    </th>
                    <th>Suplente</th>
                    <th>Reemplaza a</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r, i) =>
                    r.category !== cat ? null : (
                      <tr key={i}>
                        <td style={{ width: 70 }}>
                          <input
                            type="number"
                            min={1}
                            className="admin-input"
                            style={{ width: 64 }}
                            value={r.position}
                            onChange={(e) => patchResult(i, { position: Number(e.target.value) })}
                          />
                        </td>
                        <td style={{ width: 70 }}>
                          <input
                            type="number"
                            min={1}
                            className="admin-input"
                            style={{ width: 64 }}
                            placeholder="—"
                            value={r.gridPosition ?? ""}
                            onChange={(e) =>
                              patchResult(i, {
                                gridPosition: e.target.value ? Number(e.target.value) : null,
                              })
                            }
                          />
                        </td>
                        <td>
                          <select
                            className="admin-select"
                            value={r.driverId}
                            onChange={(e) => {
                              const driverId = e.target.value;
                              patchResult(i, {
                                driverId,
                                isReserve: driverId ? !officialIds[cat].has(driverId) : false,
                                teamId: driverId ? seatTeamId(driverId, cat) : null,
                              });
                            }}
                          >
                            <option value="">— Piloto —</option>
                            {drivers.map((d) => (
                              <option key={d.id} value={d.id}>{d.alias}</option>
                            ))}
                          </select>
                        </td>
                        <td style={{ width: 100 }}>
                          <input
                            type="number"
                            step="0.001"
                            min={0}
                            className="admin-input"
                            style={{ width: 90 }}
                            placeholder="seg"
                            value={r.bestTime ?? ""}
                            onChange={(e) =>
                              patchResult(i, {
                                bestTime: e.target.value ? Number(e.target.value) : null,
                              })
                            }
                          />
                        </td>
                        <td style={{ textAlign: "center", width: 50 }}>
                          <input
                            type="checkbox"
                            checked={r.isDnf}
                            title="No terminó la carrera (suma participación, no posición)"
                            onChange={(e) => patchResult(i, { isDnf: e.target.checked })}
                          />
                        </td>
                        <td style={{ textAlign: "center" }}>{r.isReserve ? "Sí (RD)" : "—"}</td>
                        <td>
                          {r.isReserve && (
                            <select
                              className="admin-select"
                              value={r.replacedTeamId ?? ""}
                              onChange={(e) =>
                                patchResult(i, { replacedTeamId: e.target.value || null })
                              }
                            >
                              <option value="">— Equipo —</option>
                              {teams
                                .filter((t) => t.category === cat)
                                .map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name} ({t.escuderia})
                                  </option>
                                ))}
                            </select>
                          )}
                        </td>
                        <td>
                          <button
                            className="admin-btn danger"
                            onClick={() => setResults((rs) => rs.filter((_, j) => j !== i))}
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
              <button
                className="admin-btn secondary"
                style={{ marginTop: 8 }}
                onClick={() => addRow(cat)}
              >
                + Agregar piloto {cat}
              </button>
            </div>
          ))}

          <h2>Driver of the Day</h2>
          {(["F1", "F2"] as const).map((cat) => (
            <div key={cat} style={{ marginBottom: 16 }}>
              <div className="admin-field">
                <label>DOTD — {categoryTitle(cat, season)}</label>
                <select
                  className="admin-select"
                  value={dotd[cat].driverId}
                  onChange={(e) =>
                    setDotd((d) => ({ ...d, [cat]: { ...d[cat], driverId: e.target.value } }))
                  }
                >
                  <option value="">— Sin DOTD —</option>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>{d.alias}</option>
                  ))}
                </select>
              </div>
              <div className="admin-field">
                <label>Razón</label>
                <input
                  className="admin-input"
                  value={dotd[cat].reason}
                  placeholder="Por qué ganó el DOTD…"
                  onChange={(e) =>
                    setDotd((d) => ({ ...d, [cat]: { ...d[cat], reason: e.target.value } }))
                  }
                />
              </div>
            </div>
          ))}

          <div style={{ display: "flex", gap: 8 }}>
            <button className="admin-btn secondary" onClick={() => setEditing(null)}>
              Cancelar
            </button>
            <button className="admin-btn" disabled={loading} onClick={save}>
              {loading ? "Guardando…" : "💾 Guardar cambios"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
