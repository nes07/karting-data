"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { dedupeLapTimes } from "@/lib/lap-times";
import { matchDriver, parseTimes } from "@/lib/parse-times";
import {
  formatDay,
  RANKED_TRACKS,
  seasonOfDate,
  trackById,
  trackIdOf,
  type TrackId,
} from "@/lib/season";
import { createClient } from "@/lib/supabase/client";

export interface SessionDate {
  date: string;
  track: TrackId;
}
interface DriverOpt {
  id: string;
  alias: string;
  active: boolean;
}
interface KSession {
  sessionId: string;
  sessionName: string;
  displayTime: string;
  totalDrivers: number;
}
interface TimeRow {
  key: string;
  /** Name as it came from Karteando or the pasted list; null if added by hand. */
  sourceName: string | null;
  source: "Guardado" | "Karteando" | "Lista" | "Manual";
  bestTime: number | null;
  driverId: string | null;
}
interface IncomingTime {
  name: string;
  bestTime: number | null;
  driverId: string | null;
}

/** Adds imported times to the table, keeping each driver's fastest lap. */
function mergeTimes(
  rows: TimeRow[],
  incoming: IncomingTime[],
  source: "Karteando" | "Lista"
): TimeRow[] {
  const out = [...rows];
  for (const t of incoming) {
    const i = out.findIndex(
      (r) =>
        (t.driverId != null && r.driverId === t.driverId) ||
        (r.sourceName != null && r.sourceName === t.name)
    );
    if (i === -1) {
      out.push({
        key: crypto.randomUUID(),
        sourceName: t.name,
        source,
        bestTime: t.bestTime,
        driverId: t.driverId,
      });
      continue;
    }
    const cur = out[i];
    const faster =
      t.bestTime != null && (cur.bestTime == null || t.bestTime < cur.bestTime);
    out[i] = {
      ...cur,
      sourceName: cur.sourceName ?? t.name,
      ...(faster ? { bestTime: t.bestTime, source } : {}),
    };
  }
  return out;
}

export function TimesForm({
  dates,
  initialDate,
  initialTrack,
}: {
  dates: SessionDate[];
  initialDate: string;
  initialTrack: TrackId;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [drivers, setDrivers] = useState<DriverOpt[]>([]);
  const [track, setTrack] = useState<TrackId>(initialTrack);
  const [date, setDate] = useState(initialDate);
  const [withTimes, setWithTimes] = useState<Set<string>>(new Set());
  const [sessions, setSessions] = useState<KSession[]>([]);
  const [rows, setRows] = useState<TimeRow[]>([]);
  /** Drivers with a lap already saved for this date and venue. */
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [pasted, setPasted] = useState("");
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const venue = trackById(track);
  const isPreseason = dates.some((d) => d.date === date && d.track === track);
  const wrongSeason = date !== "" && seasonOfDate(date) === "2026" && track !== "speedpark";

  const loadDrivers = useCallback(async () => {
    const { data } = await supabase
      .from("drivers")
      .select("id, alias, active")
      .order("alias");
    setDrivers((data as DriverOpt[]) ?? []);
  }, [supabase]);

  const loadSessionDates = useCallback(async () => {
    const { data } = await supabase
      .from("lap_times")
      .select("*")
      .gte("session_date", "2027-01-01");
    setWithTimes(
      new Set((data ?? []).map((l) => `${l.session_date}|${trackIdOf(l.track)}`))
    );
  }, [supabase]);

  const loadSaved = useCallback(async () => {
    const { data, error } = await supabase
      .from("lap_times")
      .select("*")
      .eq("session_date", date)
      .order("best_time");
    if (error) {
      setMsg({ kind: "err", text: error.message });
      return;
    }
    const own = (data ?? []).filter((l) => trackIdOf(l.track) === track);
    setSavedIds(own.map((l) => l.driver_id));
    setRows(
      own.map((l) => ({
        key: l.id,
        sourceName: null,
        source: "Guardado" as const,
        bestTime: Number(l.best_time),
        driverId: l.driver_id,
      }))
    );
  }, [supabase, date, track]);

  useEffect(() => {
    void loadDrivers();
    void loadSessionDates();
  }, [loadDrivers, loadSessionDates]);

  useEffect(() => {
    if (date) void loadSaved();
  }, [date, loadSaved]);

  /** Changing session starts over with what is saved there. */
  function openSession(nextTrack: TrackId, nextDate: string) {
    if (nextTrack === track && nextDate === date) return;
    setTrack(nextTrack);
    setDate(nextDate);
    setSessions([]);
    setRows([]);
    setSavedIds([]);
    setPasted("");
    setMsg(null);
    setSaved(false);
  }

  function patchRow(key: string, patch: Partial<TimeRow>) {
    setSaved(false);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  async function run(action: () => Promise<void>) {
    setLoading(true);
    setMsg(null);
    try {
      await action();
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setLoading(false);
    }
  }

  const findSessions = () =>
    run(async () => {
      const r = await fetch(`/api/karteando?date=${date}`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error ?? `Karteando ${r.status}`);
      setSessions(data.races ?? []);
      if ((data.races ?? []).length === 0) {
        throw new Error("Karteando no tiene sesiones ese día. Pega la lista o agrega a mano.");
      }
    });

  const importSession = (sessionId: string) =>
    run(async () => {
      const r = await fetch(`/api/karteando?sessionId=${sessionId}`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error ?? `Karteando ${r.status}`);
      const incoming = (
        data.results as Array<{
          webName: string | null;
          bestTime: number | null;
          driverId: string | null;
        }>
      )
        .filter((t) => t.webName)
        .map((t) => ({ name: t.webName!, bestTime: t.bestTime, driverId: t.driverId }));
      setSaved(false);
      setRows((rs) => mergeTimes(rs, incoming, "Karteando"));
      setMsg({ kind: "ok", text: "Sesión importada. Revisa los pilotos y guarda." });
    });

  function addPasted() {
    const parsed = parseTimes(pasted);
    const unreadable = parsed.filter((p) => p.time == null).map((p) => p.name);
    const incoming = parsed
      .filter((p) => p.time != null)
      .map((p) => ({
        name: p.name,
        bestTime: p.time,
        driverId: matchDriver(p.name, drivers)?.id ?? null,
      }));
    if (incoming.length === 0) {
      setMsg({
        kind: "err",
        text: "No encontré tiempos. Escribe un piloto por línea, por ejemplo: JAVIER 38.512",
      });
      return;
    }
    setSaved(false);
    setRows((rs) => mergeTimes(rs, incoming, "Lista"));
    setPasted("");
    const unknown = incoming.filter((p) => !p.driverId).length;
    setMsg({
      kind: unreadable.length > 0 ? "err" : "ok",
      text: [
        `${incoming.length} tiempos agregados a la tabla.`,
        unknown > 0 ? `${unknown} sin piloto asignado: elígelo o créalo.` : "",
        unreadable.length > 0 ? `Sin tiempo legible: ${unreadable.join(", ")}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    });
  }

  const createDriver = (row: TimeRow) =>
    run(async () => {
      const alias = row.sourceName!.trim().toUpperCase();
      if (!window.confirm(`¿Crear el piloto ${alias}?`)) return;
      const { data, error } = await supabase
        .from("drivers")
        .insert({ alias })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      await loadDrivers();
      patchRow(row.key, { driverId: data.id });
    });

  const valid = rows.filter((r) => r.driverId && r.bestTime != null && r.bestTime > 0);
  const incompleteRows = rows.length - valid.length;
  const keptIds = new Set(valid.map((r) => r.driverId));
  const removed = savedIds.filter((id) => !keptIds.has(id));

  const save = () =>
    run(async () => {
      if (
        removed.length > 0 &&
        !window.confirm(
          `Se ${removed.length === 1 ? "borra 1 tiempo guardado" : `borran ${removed.length} tiempos guardados`} de esta fecha. ¿Seguir?`
        )
      ) {
        return;
      }
      const res = await fetch("/api/admin/lap-times", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionDate: date,
          track,
          removed,
          lapTimes: dedupeLapTimes(
            valid.map((r) => ({ driverId: r.driverId!, bestTime: r.bestTime! }))
          ),
          mappings: valid
            .filter((r) => r.source === "Karteando" && r.sourceName)
            .map((r) => ({ webName: r.sourceName!, driverId: r.driverId! })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      await Promise.all([loadSaved(), loadSessionDates()]);
      setSaved(true);
      setMsg({
        kind: "ok",
        text: `${venue.short}, ${formatDay(date)}: ${data.count} ${
          data.count === 1 ? "tiempo guardado" : "tiempos guardados"
        }.${
          incompleteRows > 0
            ? ` ${incompleteRows} ${incompleteRows === 1 ? "fila quedó fuera" : "filas quedaron fuera"} por no tener piloto o tiempo.`
            : ""
        }`,
      });
    });

  return (
    <div>
      <div className="admin-card">
        <h2>Pista y fecha</h2>
        <div className="admin-seg" role="group" aria-label="Pista">
          {RANKED_TRACKS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={t.id === track}
              onClick={() => openSession(t.id, "")}
            >
              {t.short}
            </button>
          ))}
        </div>

        <p className="admin-label">Pretemporada 2027</p>
        <div className="admin-chips">
          {dates
            .filter((d) => d.track === track)
            .map((d) => {
              const done = withTimes.has(`${d.date}|${d.track}`);
              return (
                <button
                  key={d.date}
                  type="button"
                  aria-pressed={d.date === date}
                  onClick={() => openSession(track, d.date)}
                >
                  {formatDay(d.date)}
                  <small>{done ? "Con tiempos" : "Sin tiempos"}</small>
                </button>
              );
            })}
        </div>

        <div className="admin-field" style={{ maxWidth: 220, marginBottom: 0 }}>
          <label htmlFor="session-date">Otra fecha</label>
          <input
            id="session-date"
            type="date"
            className="admin-input"
            value={date}
            onChange={(e) => openSession(track, e.target.value)}
          />
        </div>
        {date && !wrongSeason && (
          <p className="admin-hint">
            {isPreseason
              ? `Suma para el ranking de pretemporada y para la vuelta rápida de ${venue.short}.`
              : `Fuera del calendario de pretemporada: solo cuenta para la vuelta rápida ${seasonOfDate(date)} de ${venue.short}.`}
          </p>
        )}
      </div>

      {msg && (
        <div className={`admin-msg ${msg.kind}`} role="status">
          {msg.text}
          {saved && msg.kind === "ok" && (
            <span className="admin-msg-links">
              {isPreseason && <Link href="/pretemporada">Ver pretemporada</Link>}
              <Link
                href={
                  seasonOfDate(date) === "2026"
                    ? "/vuelta-rapida?temporada=2026"
                    : `/vuelta-rapida?pista=${track}`
                }
              >
                Ver vuelta rápida
              </Link>
            </span>
          )}
        </div>
      )}

      {wrongSeason && (
        <div className="admin-msg err">En 2026 solo se corrió en Speedpark.</div>
      )}

      {date && !wrongSeason && (
        <>
          <div className="admin-card">
            <h2>Agregar tiempos</h2>
            {venue.karteando && (
              <div className="admin-block">
                <button className="admin-btn secondary" disabled={loading} onClick={findSessions}>
                  Buscar sesiones en Karteando
                </button>
                {sessions.length > 0 && (
                  <div className="admin-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Sesión</th>
                          <th>Hora</th>
                          <th>Pilotos</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {sessions.map((s) => (
                          <tr key={s.sessionId}>
                            <td>{s.sessionName}</td>
                            <td>{s.displayTime}</td>
                            <td>{s.totalDrivers}</td>
                            <td>
                              <button
                                className="admin-btn secondary"
                                disabled={loading}
                                onClick={() => importSession(s.sessionId)}
                              >
                                Importar
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
            <div className="admin-field">
              <label htmlFor="paste-times">Pegar lista, un piloto por línea</label>
              <textarea
                id="paste-times"
                className="admin-input"
                rows={5}
                placeholder={"JAVIER 38.512\nJUAN CAMPOS 38.740\nGIORGIO 1:02.330"}
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
              />
            </div>
            <button
              className="admin-btn secondary"
              disabled={loading || !pasted.trim()}
              onClick={addPasted}
            >
              Pasar a la tabla
            </button>
          </div>

          <div className="admin-card">
            <h2>
              {venue.name} · {formatDay(date)}
            </h2>
            <div className="admin-scroll">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Piloto</th>
                    <th>Mejor vuelta (s)</th>
                    <th>Origen</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={4} style={{ color: "var(--gray)" }}>
                        Todavía no hay tiempos en esta fecha.
                      </td>
                    </tr>
                  )}
                  {rows.map((r) => (
                    <tr key={r.key}>
                      <td>
                        <div className="admin-inline">
                          <select
                            className="admin-select"
                            aria-label="Piloto"
                            value={r.driverId ?? ""}
                            onChange={(e) =>
                              patchRow(r.key, { driverId: e.target.value || null })
                            }
                          >
                            <option value="">Elegir piloto</option>
                            {drivers.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.alias}
                                {d.active ? "" : " (retirado)"}
                              </option>
                            ))}
                          </select>
                          {!r.driverId && r.sourceName && (
                            <button
                              type="button"
                              className="admin-btn secondary small"
                              disabled={loading}
                              onClick={() => createDriver(r)}
                            >
                              Crear {r.sourceName.toUpperCase()}
                            </button>
                          )}
                        </div>
                      </td>
                      <td>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.001"
                          min={0}
                          className="admin-input"
                          style={{ width: 110 }}
                          aria-label="Mejor vuelta en segundos"
                          value={r.bestTime ?? ""}
                          onChange={(e) =>
                            patchRow(r.key, {
                              bestTime: e.target.value ? Number(e.target.value) : null,
                            })
                          }
                        />
                      </td>
                      <td style={{ color: "var(--gray)" }}>
                        {r.source}
                        {r.sourceName ? `: ${r.sourceName}` : ""}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-btn danger small"
                          aria-label="Quitar fila"
                          onClick={() => {
                            setSaved(false);
                            setRows((rs) => rs.filter((x) => x.key !== r.key));
                          }}
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="admin-actions">
              <button
                className="admin-btn secondary"
                type="button"
                onClick={() =>
                  setRows((rs) => [
                    ...rs,
                    {
                      key: crypto.randomUUID(),
                      sourceName: null,
                      source: "Manual",
                      bestTime: null,
                      driverId: null,
                    },
                  ])
                }
              >
                Agregar piloto
              </button>
              <button
                className="admin-btn"
                disabled={loading || (valid.length === 0 && removed.length === 0)}
                onClick={save}
              >
                {loading ? "Guardando…" : `Guardar ${valid.length} tiempos`}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
