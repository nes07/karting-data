"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CONSTRUCTOR_COLORS } from "@/lib/constants";
import {
  GRID_SIZE,
  SQUAD_COUNT,
  type EntryList,
  type EntrySeat,
  type SquadDraft,
} from "@/lib/preseason";

const ESCUDERIAS = Object.keys(CONSTRUCTOR_COLORS).filter((e) => e !== "RD");

interface Props {
  closedAt: string | null;
  canReopen: boolean;
  entry: EntryList;
  squads: SquadDraft[];
  defaultNames: string[];
  pendingDates: number;
  incomplete: string[];
}

function pairText(seats: [EntrySeat | null, EntrySeat | null]): string {
  return seats.map((s) => s?.alias ?? "Asiento libre").join(" · ");
}

export function QualifyingPanel({
  closedAt,
  canReopen,
  entry,
  squads,
  defaultNames,
  pendingDates,
  incomplete,
}: Props) {
  const router = useRouter();
  const [names, setNames] = useState<string[]>(() =>
    Array.from({ length: SQUAD_COUNT }, (_, i) => defaultNames[i] ?? ESCUDERIAS[i])
  );
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const openSeats = GRID_SIZE * 2 - entry.F1.length - entry.F2.length;
  const repeated = new Set(names).size !== names.length;

  async function send(method: "POST" | "DELETE") {
    const text =
      method === "POST"
        ? "¿Cerrar la clasificatoria? Se publican F1, F2 y las escuderías 2027."
        : "¿Reabrir la clasificatoria? Se borran los equipos 2027 y cualquier cambio hecho a mano.";
    if (!window.confirm(text)) return;
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/qualifying", {
        method,
        ...(method === "POST"
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ names }),
            }
          : {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setMsg({
        kind: "ok",
        text:
          method === "POST"
            ? "Clasificatoria cerrada. F1, F2 y escuderías ya están publicadas."
            : "Clasificatoria reabierta.",
      });
      router.refresh();
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {msg && (
        <div className={`admin-msg ${msg.kind}`} role="status">
          {msg.text}
        </div>
      )}

      <div className="admin-card">
        <h2>{closedAt ? "Lista final" : "Lista provisoria"}</h2>
        {!closedAt && (pendingDates > 0 || openSeats > 0 || incomplete.length > 0) && (
          <ul className="admin-warnings">
            {pendingDates > 0 && (
              <li>
                {pendingDates === 1
                  ? "Queda 1 fecha sin tiempos."
                  : `Quedan ${pendingDates} fechas sin tiempos.`}
              </li>
            )}
            {openSeats > 0 && (
              <li>
                {openSeats === 1
                  ? "1 cupo quedaría libre."
                  : `${openSeats} cupos quedarían libres.`}{" "}
                Se pueden llenar a mano en Equipos.
              </li>
            )}
            {incomplete.length > 0 && (
              <li>Les falta al menos una pista: {incomplete.join(", ")}.</li>
            )}
          </ul>
        )}
        <div className="admin-two">
          {(["F1", "F2"] as const).map((cat) => (
            <div key={cat}>
              <h3 className="admin-sub">
                {cat} · {entry[cat].length} de {GRID_SIZE}
              </h3>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Piloto</th>
                    <th>Entra por</th>
                  </tr>
                </thead>
                <tbody>
                  {entry[cat].map((s, i) => (
                    <tr key={s.driverId}>
                      <td>{i + 1}</td>
                      <td>
                        <strong>{s.alias}</strong>
                      </td>
                      <td style={{ color: "var(--gray)" }}>{s.reason}</td>
                    </tr>
                  ))}
                  {entry[cat].length === 0 && (
                    <tr>
                      <td colSpan={3} style={{ color: "var(--gray)" }}>
                        Nadie todavía.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>

      {closedAt ? (
        <div className="admin-card">
          <h2>
            Cerrada el{" "}
            {new Date(closedAt).toLocaleDateString("es-CL", {
              timeZone: "America/Santiago",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </h2>
          <p className="admin-hint">
            Si alguien se baja, cambia el asiento en{" "}
            <Link href="/admin/teams">Equipos</Link>. La lista de arriba queda como
            registro del cierre.
          </p>
          <button
            className="admin-btn danger"
            disabled={loading || !canReopen}
            onClick={() => send("DELETE")}
          >
            Reabrir clasificatoria
          </button>
          {!canReopen && (
            <p className="admin-hint">Ya hay resultados de liga, no se puede reabrir.</p>
          )}
        </div>
      ) : (
        <div className="admin-card">
          <h2>Escuderías</h2>
          <p className="admin-hint">
            Cada fila junta el equipo de F1 con el de F2 que le toca. Elige el nombre
            de las ocho.
          </p>
          <div className="admin-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Escudería</th>
                  <th>Dupla F1</th>
                  <th>Dupla F2</th>
                </tr>
              </thead>
              <tbody>
                {squads.map((s, i) => (
                  <tr key={s.f1Team}>
                    <td>
                      <select
                        className="admin-select"
                        aria-label={`Nombre de la escudería ${i + 1}`}
                        value={names[i]}
                        onChange={(e) =>
                          setNames((ns) =>
                            ns.map((n, j) => (j === i ? e.target.value : n))
                          )
                        }
                      >
                        {ESCUDERIAS.map((e) => (
                          <option key={e} value={e}>
                            {e}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <span className="admin-tag">Equipo {s.f1Team}</span> {pairText(s.f1)}
                    </td>
                    <td>
                      <span className="admin-tag">Equipo {s.f2Team}</span> {pairText(s.f2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {repeated && (
            <div className="admin-msg err">Hay una escudería repetida.</div>
          )}
          <div className="admin-actions">
          <button
            className="admin-btn"
            disabled={loading || repeated || entry.F1.length === 0}
            onClick={() => send("POST")}
          >
            {loading ? "Cerrando…" : "Cerrar clasificatoria"}
          </button>
          </div>
        </div>
      )}
    </>
  );
}
