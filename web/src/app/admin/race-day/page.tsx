"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { dedupeLapTimes } from "@/lib/lap-times";
import { monthLabelOf, monthsForSeason } from "@/lib/championship-months";
import { matchDriver, parseTimes } from "@/lib/parse-times";
import { invalidF1Reserves } from "@/lib/reserves";
import {
  categoryTitle,
  seasonOfDate,
  trackById,
  trackIdOf,
  TRACKS,
  type TrackId,
} from "@/lib/season";
import {
  applyQualiToImported,
  guessQualiSessionId,
  type QualiResult,
} from "@/lib/karteando-quali";
import {
  formatPositionsGained,
  positionsGained,
} from "@/lib/positions-gained";

interface DriverOpt {
  id: string;
  alias: string;
}
interface TeamOpt {
  id: string;
  name: string;
  escuderia: string;
  category: "F1" | "F2";
  driver1_id: string | null;
  driver2_id: string | null;
  season?: number;
}
interface KSession {
  sessionId: string;
  sessionName: string;
  sessionType: string;
  displayTime: string;
  totalDrivers: number;
}
interface ImportedTime {
  webName: string;
  bestTime: number | null;
  position: number | null;
  driverId: string | null;
  category: "F1" | "F2";
  /** Starting grid position from the qualifying session (editable later). */
  gridPosition: number | null;
  /** Typed or pasted by the admin: not a Karteando name to remember. */
  manual?: boolean;
}
interface ResultDraft {
  driverId: string;
  category: "F1" | "F2";
  position: number;
  bestTime: number | null;
  isReserve: boolean;
  replacedTeamId: string | null;
  /** Started but didn't finish: participation point only, no position points. */
  isDnf: boolean;
  /** Team whose seat the driver holds (snapshot saved with the result). */
  teamId: string | null;
  /** Starting grid position from quali — drives Positions Gained. */
  gridPosition: number | null;
}


export default function RaceDayPage() {
  const supabase = useMemo(() => createClient(), []);

  const [drivers, setDrivers] = useState<DriverOpt[]>([]);
  const [allTeams, setAllTeams] = useState<TeamOpt[]>([]);

  const [step, setStep] = useState(0);
  const [publishedRaceId, setPublishedRaceId] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [monthLabel, setMonthLabel] = useState("");
  const [isOfficial, setIsOfficial] = useState(true);
  const [track, setTrack] = useState<TrackId>("speedpark");
  const [pasted, setPasted] = useState("");

  const [sessions, setSessions] = useState<KSession[]>([]);
  const [imported, setImported] = useState<ImportedTime[]>([]);
  const [importCat, setImportCat] = useState<"F1" | "F2">("F1");
  /** Qualifying session used as the starting grid, per category. */
  const [qualiSession, setQualiSession] = useState<Record<"F1" | "F2", string>>({
    F1: "",
    F2: "",
  });
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [results, setResults] = useState<ResultDraft[]>([]);
  const [dotdF1, setDotdF1] = useState({ driverId: "", reason: "" });
  const [dotdF2, setDotdF2] = useState({ driverId: "", reason: "" });

  useEffect(() => {
    (async () => {
      const [d, t] = await Promise.all([
        supabase.from("drivers").select("id, alias").eq("active", true).order("alias"),
        supabase.from("teams").select("*").eq("active", true),
      ]);
      setDrivers((d.data as DriverOpt[]) ?? []);
      setAllTeams((t.data as TeamOpt[]) ?? []);
    })();
  }, [supabase]);

  const season = date ? seasonOfDate(date) : "2027";
  const venue = trackById(track);
  const closing = !venue.ranked;
  const teams = useMemo(
    () => allTeams.filter((t) => String(t.season ?? 2026) === season),
    [allTeams, season]
  );

  const officialIds = useMemo(() => {
    const m: Record<"F1" | "F2", Set<string>> = { F1: new Set(), F2: new Set() };
    for (const t of teams) {
      for (const id of [t.driver1_id, t.driver2_id]) {
        if (id) m[t.category].add(id);
      }
    }
    return m;
  }, [teams]);

  /** Team currently holding the driver's seat in the category (null if none). */
  function seatTeamId(driverId: string, cat: "F1" | "F2"): string | null {
    return (
      teams.find(
        (t) =>
          t.category === cat &&
          (t.driver1_id === driverId || t.driver2_id === driverId)
      )?.id ?? null
    );
  }

  async function loadSessions() {
    setLoading(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/karteando?date=${date}`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      setSessions(data.races ?? []);
      if ((data.races ?? []).length === 0) {
        setMsg({ kind: "err", text: "No hay sesiones en Karteando para esa fecha." });
      }
    } catch (e) {
      setMsg({ kind: "err", text: String(e instanceof Error ? e.message : e) });
    } finally {
      setLoading(false);
    }
  }

  async function fetchSessionResults(sessionId: string) {
    const r = await fetch(`/api/karteando?sessionId=${sessionId}`);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    return data.results as Array<{
      webName: string;
      bestTime: number | null;
      position: number | null;
      driverId: string | null;
    }>;
  }

  function mergeRaceResults(
    prev: ImportedTime[],
    results: Array<{
      webName: string;
      bestTime: number | null;
      position: number | null;
      driverId: string | null;
    }>,
    cat: "F1" | "F2"
  ): ImportedTime[] {
    const merged = new Map(prev.map((x) => [x.webName, x]));
    for (const raw of results) {
      const row: ImportedTime = {
        ...raw,
        category: cat,
        gridPosition: merged.get(raw.webName)?.gridPosition ?? null,
      };
      const cur = merged.get(row.webName);
      if (!cur || (row.bestTime != null && (cur.bestTime == null || row.bestTime < cur.bestTime))) {
        merged.set(row.webName, {
          ...row,
          driverId: cur?.driverId ?? row.driverId,
          gridPosition: cur?.gridPosition ?? row.gridPosition,
        });
      }
    }
    return [...merged.values()];
  }

  async function applyQuali(sessionId: string, cat: "F1" | "F2") {
    const results = await fetchSessionResults(sessionId);
    const quali: QualiResult[] = results.map((r) => ({
      webName: r.webName,
      position: r.position,
      driverId: r.driverId,
    }));
    setImported((prev) => applyQualiToImported(prev, quali, cat));
  }

  async function importSession(sessionId: string) {
    setLoading(true);
    setMsg(null);
    try {
      const raceResults = await fetchSessionResults(sessionId);
      const guessed = guessQualiSessionId(sessions, sessionId);
      const qualiId = qualiSession[importCat] || guessed || "";
      let qualiResults: QualiResult[] | null = null;
      if (qualiId) {
        if (!qualiSession[importCat]) {
          setQualiSession((prev) => ({ ...prev, [importCat]: qualiId }));
        }
        const q = await fetchSessionResults(qualiId);
        qualiResults = q.map((r) => ({
          webName: r.webName,
          position: r.position,
          driverId: r.driverId,
        }));
      }
      setImported((prev) => {
        const merged = mergeRaceResults(prev, raceResults, importCat);
        return qualiResults
          ? applyQualiToImported(merged, qualiResults, importCat)
          : merged;
      });
      const qualiNote = qualiId
        ? ` Quali: sesión ${qualiId} (grilla editable en el siguiente paso).`
        : "";
      setMsg({
        kind: "ok",
        text: `Sesión importada como ${importCat}.${qualiNote} Puedes importar más o continuar.`,
      });
    } catch (e) {
      setMsg({ kind: "err", text: String(e instanceof Error ? e.message : e) });
    } finally {
      setLoading(false);
    }
  }

  async function onQualiSessionChange(cat: "F1" | "F2", sessionId: string) {
    setQualiSession((prev) => ({ ...prev, [cat]: sessionId }));
    if (!sessionId) {
      setImported((prev) =>
        prev.map((r) => (r.category === cat ? { ...r, gridPosition: null } : r))
      );
      return;
    }
    setLoading(true);
    setMsg(null);
    try {
      await applyQuali(sessionId, cat);
      setMsg({ kind: "ok", text: `Grilla ${cat} actualizada desde la sesión ${sessionId}.` });
    } catch (e) {
      setMsg({ kind: "err", text: String(e instanceof Error ? e.message : e) });
    } finally {
      setLoading(false);
    }
  }

  /**
   * Rebuild the positions draft from the imported times. Every resolved driver
   * is placed in the category of the heat they were imported from (row.category),
   * ordered by their imported position and renumbered 1..n per category. A driver
   * without an official seat in that category is auto-flagged as a reserve (RD)
   * so the admin only needs to pick which team they replaced. Unresolved rows
   * (no driverId) are skipped until they're mapped in the times step.
   */
  function buildDraftsFromImported(): ResultDraft[] {
    const drafts: ResultDraft[] = [];
    for (const cat of ["F1", "F2"] as const) {
      const rows = imported
        .filter((t) => t.driverId && t.category === cat)
        .sort(
          (a, b) =>
            (a.position ?? 999) - (b.position ?? 999) ||
            (a.bestTime ?? 9999) - (b.bestTime ?? 9999)
        );
      rows.forEach((t, i) => {
        drafts.push({
          driverId: t.driverId!,
          category: cat,
          position: i + 1,
          bestTime: t.bestTime,
          isReserve: !officialIds[cat].has(t.driverId!),
          replacedTeamId: null,
          isDnf: false,
          teamId: seatTeamId(t.driverId!, cat),
          gridPosition: t.gridPosition,
        });
      });
    }
    return drafts;
  }

  function gotoPositions() {
    // Always rebuild from imported times when we have resolved drivers, so suplentes
    // added or mapped in step 2 are not skipped (stale results from a prior attempt
    // used to leave reserves out entirely).
    if (imported.some((t) => t.driverId)) {
      setResults(buildDraftsFromImported());
    } else if (results.length === 0) {
      setResults([]);
    }
    setStep(2);
  }

  function regenerateResults() {
    setResults(buildDraftsFromImported());
  }

  function addResultRow(category: "F1" | "F2") {
    setResults((r) => [
      ...r,
      {
        driverId: "",
        category,
        position: r.filter((x) => x.category === category).length + 1,
        bestTime: null,
        isReserve: false,
        replacedTeamId: null,
        isDnf: false,
        teamId: null,
        gridPosition: null,
      },
    ]);
  }

  /** Fills the table with every seat of the category, in team order. */
  function addSeats(category: "F1" | "F2") {
    setResults((rs) => {
      const present = new Set(
        rs.filter((r) => r.category === category).map((r) => r.driverId)
      );
      let position = rs.filter((r) => r.category === category).length;
      const seats = teams
        .filter((t) => t.category === category)
        .sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }))
        .flatMap((t) =>
          [t.driver1_id, t.driver2_id]
            .filter((id): id is string => id != null && !present.has(id))
            .map((id) => ({ driverId: id, teamId: t.id }))
        );
      return [
        ...rs,
        ...seats.map((seat) => ({
          driverId: seat.driverId,
          category,
          position: ++position,
          bestTime: null,
          isReserve: false,
          replacedTeamId: null,
          isDnf: false,
          teamId: seat.teamId,
          gridPosition: null,
        })),
      ];
    });
  }

  /** Pasted list in finishing order, for venues that are not on Karteando. */
  function addPasted() {
    const parsed = parseTimes(pasted);
    if (parsed.length === 0) return;
    setImported((prev) => {
      const others = prev.filter((t) => t.category !== importCat);
      return [
        ...others,
        ...parsed.map((p, i) => ({
          webName: p.name,
          bestTime: p.time,
          position: i + 1,
          driverId: matchDriver(p.name, drivers)?.id ?? null,
          category: importCat,
          gridPosition: null,
          manual: true,
        })),
      ];
    });
    setPasted("");
    const unknown = parsed.filter((p) => !matchDriver(p.name, drivers)).length;
    setMsg({
      kind: "ok",
      text: `${parsed.length} pilotos agregados a ${importCat}.${
        unknown > 0 ? ` ${unknown} sin asignar: elígelos en la tabla.` : ""
      }`,
    });
  }

  /** Teams a reserve may cover. In 2027 an F1 seat only goes to its F2 pair. */
  function coverableTeams(r: ResultDraft): TeamOpt[] {
    return teams.filter(
      (t) =>
        t.category === r.category &&
        (!r.driverId ||
          invalidF1Reserves(date, [{ ...r, isReserve: true, replacedTeamId: t.id }], teams)
            .length === 0)
    );
  }

  function patchResult(idx: number, patch: Partial<ResultDraft>) {
    setResults((rs) => rs.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  async function publish() {
    setLoading(true);
    setMsg(null);
    try {
      const newMappings = imported
        .filter((t) => t.driverId && !t.manual)
        .map((t) => ({ webName: t.webName, driverId: t.driverId! }));
      const dotd = [
        dotdF1.driverId
          ? { driverId: dotdF1.driverId, category: "F1" as const, reason: dotdF1.reason || null }
          : null,
        dotdF2.driverId
          ? { driverId: dotdF2.driverId, category: "F2" as const, reason: dotdF2.reason || null }
          : null,
      ].filter((x): x is NonNullable<typeof x> => x !== null);

      const bad = results.filter(
        (r) => !r.driverId || (r.isReserve && !r.replacedTeamId)
      );
      if (bad.length > 0) {
        throw new Error(
          "Hay filas sin piloto o suplentes sin equipo reemplazado."
        );
      }

      const timeByDriver = new Map(
        imported.filter((t) => t.driverId).map((t) => [t.driverId!, t.bestTime])
      );

      const finalResults = results.map((x) => ({
        ...x,
        bestTime: x.bestTime ?? timeByDriver.get(x.driverId) ?? null,
      }));

      // Vuelta Rápida reads lap_times — derive from every published result that
      // has a time, not from imported alone (suplentes added in step 3 were missed).
      const lapTimes = dedupeLapTimes(
        finalResults
          .filter((r) => r.driverId && r.bestTime != null)
          .map((r) => ({ driverId: r.driverId, bestTime: r.bestTime! }))
      );

      const r = await fetch("/api/admin/publish-race", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          track,
          monthLabel,
          isOfficial: isOfficial && !closing,
          results: finalResults,
          dotd,
          lapTimes,
          newMappings,
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      setPublishedRaceId(data.raceId ?? null);
      setMsg({ kind: "ok", text: "✅ Fecha publicada. Los standings ya están actualizados." });
      setStep(4);
    } catch (e) {
      setMsg({ kind: "err", text: String(e instanceof Error ? e.message : e) });
    } finally {
      setLoading(false);
    }
  }

  const STEPS = ["Fecha", "Tiempos", "Posiciones", "DOTD", "Publicar"];

  return (
    <div>
      <div className="admin-steps">
        {STEPS.map((s, i) => (
          <span
            key={s}
            className={`admin-step${i === step ? " active" : i < step ? " done" : ""}`}
          >
            {i + 1}. {s}
          </span>
        ))}
      </div>

      {msg && <div className={`admin-msg ${msg.kind}`}>{msg.text}</div>}

      {step === 0 && (
        <div className="admin-card">
          <h2>1 · Fecha de la sesión</h2>
          <div className="admin-field">
            <label>Fecha (día de la carrera)</label>
            <input
              type="date"
              className="admin-input"
              value={date}
              onChange={(e) => {
                const next = e.target.value;
                setDate(next);
                if (!next) return;
                setMonthLabel(monthLabelOf(next));
                if (seasonOfDate(next) === "2026") setTrack("speedpark");
              }}
            />
          </div>
          {season === "2027" && (
            <div className="admin-field">
              <label>Pista</label>
              <select
                className="admin-select"
                value={track}
                onChange={(e) => {
                  setTrack(trackIdOf(e.target.value));
                  setSessions([]);
                }}
              >
                {TRACKS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="admin-field">
            <label>Mes del campeonato</label>
            <select
              className="admin-select"
              value={monthLabel}
              onChange={(e) => setMonthLabel(e.target.value)}
            >
              <option value="">— Selecciona —</option>
              {monthsForSeason(season).map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
          {closing ? (
            <p className="admin-hint">
              {venue.name} cierra el año: se guardan los resultados, pero no suma puntos.
            </p>
          ) : (
            <div className="admin-field">
              <label>
                <input
                  type="checkbox"
                  checked={isOfficial}
                  onChange={(e) => setIsOfficial(e.target.checked)}
                />{" "}
                Fecha oficial del campeonato (cuenta para standings)
              </label>
            </div>
          )}
          {season === "2027" && (
            <p className="admin-hint">
              ¿Es una fecha de pretemporada? Carga los tiempos en{" "}
              <Link href="/admin/practice">Tiempos por Pista</Link>.
            </p>
          )}
          <button
            className="admin-btn"
            disabled={!date || !monthLabel}
            onClick={() => setStep(1)}
          >
            Continuar →
          </button>
        </div>
      )}

      {step === 1 && (
        <div className="admin-card">
          <h2>2 · Tiempos de {venue.name}</h2>
          {venue.karteando && (
            <button className="admin-btn secondary" disabled={loading || !date} onClick={loadSessions}>
              {loading ? "Cargando…" : `Buscar sesiones del ${date}`}
            </button>
          )}
          {(sessions.length > 0 || !venue.karteando) && (
            <div className="admin-field" style={{ marginTop: 16 }}>
              <label>Categoría que vas a cargar</label>
              <div style={{ display: "flex", gap: 8 }}>
                {(["F1", "F2"] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`admin-btn ${importCat === c ? "" : "secondary"}`}
                    onClick={() => setImportCat(c)}
                  >
                    {categoryTitle(c, season)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!venue.karteando && (
            <>
              <div className="admin-field">
                <label htmlFor="paste-race">
                  Resultado de {importCat} en orden de llegada, un piloto por línea
                </label>
                <textarea
                  id="paste-race"
                  className="admin-input"
                  rows={6}
                  placeholder={"JAVIER 38.512\nJUAN CAMPOS 38.740"}
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                />
              </div>
              <button
                className="admin-btn secondary"
                disabled={!pasted.trim()}
                onClick={addPasted}
              >
                Pasar a la tabla de {importCat}
              </button>
              <p className="admin-hint">
                También puedes seguir sin tiempos y ordenar a los pilotos en el próximo paso.
              </p>
            </>
          )}
          {sessions.length > 0 && (
            <div className="admin-field" style={{ marginTop: 16 }}>
              <label>
                Qualifying (orden de grilla) — por defecto la sesión anterior a la de carrera
              </label>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                {(["F1", "F2"] as const).map((cat) => (
                  <div key={cat} style={{ flex: "1 1 240px" }}>
                    <label style={{ fontSize: 12, color: "var(--gray)" }}>{cat}</label>
                    <select
                      className="admin-select"
                      value={qualiSession[cat]}
                      disabled={loading}
                      onChange={(e) => onQualiSessionChange(cat, e.target.value)}
                    >
                      <option value="">— Sin quali —</option>
                      {sessions.map((s) => (
                        <option key={s.sessionId} value={s.sessionId}>
                          {s.sessionName} · {s.sessionType} · #{s.sessionId}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}
          {sessions.length > 0 && (
            <table className="admin-table" style={{ marginTop: 16 }}>
              <thead>
                <tr><th>Sesión</th><th>Tipo</th><th>Hora</th><th>Pilotos</th><th></th></tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.sessionId}>
                    <td>{s.sessionName}</td>
                    <td>{s.sessionType}</td>
                    <td>{s.displayTime}</td>
                    <td>{s.totalDrivers}</td>
                    <td>
                      <button
                        className="admin-btn secondary"
                        disabled={loading}
                        onClick={() => importSession(s.sessionId)}
                      >
                        Importar como {importCat}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {imported.length > 0 && (
            <>
              <h2 style={{ marginTop: 24 }}>Confirma nombres y categoría</h2>
              <table className="admin-table">
                <thead>
                  <tr><th>Nombre</th><th>Mejor vuelta</th><th>Grilla</th><th>Piloto GKD</th><th>Categoría</th></tr>
                </thead>
                <tbody>
                  {imported.map((t, i) => (
                    <tr key={`${t.category}-${t.webName}`}>
                      <td>{t.webName}</td>
                      <td>{t.bestTime?.toFixed(3) ?? "—"}</td>
                      <td>{t.gridPosition ?? "—"}</td>
                      <td>
                        <select
                          className="admin-select"
                          value={t.driverId ?? ""}
                          onChange={(e) =>
                            setImported((arr) =>
                              arr.map((x, j) =>
                                j === i ? { ...x, driverId: e.target.value || null } : x
                              )
                            )
                          }
                        >
                          <option value="">(ignorar)</option>
                          {drivers.map((d) => (
                            <option key={d.id} value={d.id}>{d.alias}</option>
                          ))}
                        </select>
                      </td>
                      <td style={{ width: 90 }}>
                        <select
                          className="admin-select"
                          value={t.category}
                          onChange={(e) =>
                            setImported((arr) =>
                              arr.map((x, j) =>
                                j === i
                                  ? { ...x, category: e.target.value as "F1" | "F2" }
                                  : x
                              )
                            )
                          }
                        >
                          <option value="F1">F1</option>
                          <option value="F2">F2</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          <div style={{ marginTop: 16, display: "flex", gap: 8 }}>
            <button className="admin-btn secondary" onClick={() => setStep(0)}>← Volver</button>
            <button className="admin-btn" onClick={gotoPositions}>
              Continuar → {imported.length === 0 ? "(sin tiempos)" : ""}
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="admin-card">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <h2>3 · Posiciones finales {isOfficial ? "" : "(fecha no oficial — opcional)"}</h2>
            {imported.some((t) => t.driverId) && (
              <button
                className="admin-btn secondary"
                type="button"
                onClick={regenerateResults}
                title="Reconstruye las filas desde los tiempos importados (sobrescribe cambios manuales)"
              >
                ↻ Regenerar desde tiempos importados
              </button>
            )}
          </div>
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
                    <th title="Positions gained: grilla menos llegada">Pos. ganadas</th>
                    <th>Piloto</th>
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
                        <td style={{ width: 64, fontWeight: 700 }}>
                          {formatPositionsGained(positionsGained(r.gridPosition, r.position))}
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
                        <td style={{ textAlign: "center", width: 50 }}>
                          <input
                            type="checkbox"
                            checked={r.isDnf}
                            title="No terminó la carrera (suma participación, no posición)"
                            onChange={(e) => patchResult(i, { isDnf: e.target.checked })}
                          />
                        </td>
                        <td style={{ textAlign: "center" }}>
                          {r.isReserve ? "Sí (RD)" : "—"}
                        </td>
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
                              {coverableTeams(r).map((t) => (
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
                onClick={() => addResultRow(cat)}
              >
                + Agregar piloto {cat}
              </button>{" "}
              <button
                className="admin-btn secondary"
                style={{ marginTop: 8 }}
                onClick={() => addSeats(cat)}
              >
                Agregar titulares {cat}
              </button>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8 }}>
            <button className="admin-btn secondary" onClick={() => setStep(1)}>← Volver</button>
            <button className="admin-btn" onClick={() => setStep(3)}>Continuar →</button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="admin-card">
          <h2>4 · Driver of the Day</h2>
          {([
            [categoryTitle("F1", season), dotdF1, setDotdF1],
            [categoryTitle("F2", season), dotdF2, setDotdF2],
          ] as const).map(([label, value, setter]) => (
            <div key={label} style={{ marginBottom: 16 }}>
              <div className="admin-field">
                <label>DOTD — {label}</label>
                <select
                  className="admin-select"
                  value={value.driverId}
                  onChange={(e) => setter({ ...value, driverId: e.target.value })}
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
                  value={value.reason}
                  placeholder="Por qué ganó el DOTD…"
                  onChange={(e) => setter({ ...value, reason: e.target.value })}
                />
              </div>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8 }}>
            <button className="admin-btn secondary" onClick={() => setStep(2)}>← Volver</button>
            <button className="admin-btn" disabled={loading} onClick={publish}>
              {loading ? "Publicando…" : "🏁 Publicar fecha"}
            </button>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="admin-card" style={{ textAlign: "center" }}>
          <h2>🏆 Fecha publicada</h2>
          <p style={{ color: "var(--gray)" }}>
            Standings, Vuelta Rápida y DOTD ya están actualizados en la página
            pública. No hay que correr ningún script.
          </p>
          {publishedRaceId && (
            <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 20, flexWrap: "wrap" }}>
              <a className="admin-btn" href={`/admin/debrief?race=${publishedRaceId}`}>
                Generar Debrief
              </a>
              <a className="admin-btn secondary" href={`/admin/resumen?race=${publishedRaceId}`}>
                Video resumen
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
