"use client";

/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CONSTRUCTOR_COLORS, teamLogoUrl } from "@/lib/constants";
import {
  categoryTitle,
  CURRENT_SEASON,
  isSeasonSchemaError,
  SEASON_MIGRATION_HINT,
  type SeasonView,
} from "@/lib/season";

interface DriverOpt {
  id: string;
  alias: string;
}
interface TeamRow {
  id: string;
  name: string;
  escuderia: string;
  category: "F1" | "F2";
  driver1_id: string | null;
  driver2_id: string | null;
  photo_url: string | null;
  active: boolean;
  /** Missing until migration 0011 runs: every team is from 2026. */
  season?: number;
}

const ESCUDERIAS = Object.keys(CONSTRUCTOR_COLORS).filter((e) => e !== "RD");

export default function TeamsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [drivers, setDrivers] = useState<DriverOpt[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [season, setSeason] = useState<SeasonView>(CURRENT_SEASON);
  const [draft, setDraft] = useState({
    name: "",
    escuderia: "",
    category: "F1" as "F1" | "F2",
  });

  async function load() {
    const [t, d] = await Promise.all([
      supabase.from("teams").select("*").order("category").order("name"),
      supabase.from("drivers").select("id, alias").eq("active", true).order("alias"),
    ]);
    setTeams((t.data as TeamRow[]) ?? []);
    setDrivers((d.data as DriverOpt[]) ?? []);
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function add() {
    setMsg(null);
    const { error } = await supabase.from("teams").insert({
      name: draft.name.trim(),
      escuderia: draft.escuderia,
      category: draft.category,
      // 2026 is the column default, so this also works before migration 0011.
      ...(season === "2026" ? {} : { season: Number(season) }),
    });
    if (error) {
      setMsg(isSeasonSchemaError(error.message) ? SEASON_MIGRATION_HINT : error.message);
      return;
    }
    setDraft({ name: "", escuderia: "", category: "F1" });
    await refresh();
  }

  /** Reloads the list and refreshes the public pages. */
  async function refresh() {
    await Promise.all([load(), fetch("/api/admin/revalidate", { method: "POST" })]);
  }

  async function patch(id: string, p: Partial<TeamRow>) {
    setMsg(null);
    const { error } = await supabase.from("teams").update(p).eq("id", id);
    if (error) setMsg(error.message);
    await refresh();
  }

  function setSeat(t: TeamRow, seat: "driver1_id" | "driver2_id", driverId: string) {
    const taken = teams.find(
      (x) =>
        driverId &&
        String(x.season ?? 2026) === season &&
        x.active &&
        !(x.id === t.id && t[seat] === driverId) &&
        (x.driver1_id === driverId || x.driver2_id === driverId)
    );
    if (taken) {
      const alias = drivers.find((d) => d.id === driverId)?.alias;
      if (season === "2027") {
        setMsg(`${alias} ya tiene asiento en ${taken.name} de ${taken.category}. Libéralo primero.`);
        return;
      }
    }
    void patch(t.id, { [seat]: driverId || null });
  }

  async function uploadPhoto(t: TeamRow, file: File) {
    setMsg(null);
    const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
    const path = `teams/${t.id}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from("fotos")
      .upload(path, file, { upsert: true, contentType: file.type });
    if (upErr) {
      setMsg(
        `${upErr.message} — ¿corriste la migración 0002_photos.sql en Supabase?`
      );
      return;
    }
    const { data } = supabase.storage.from("fotos").getPublicUrl(path);
    const url = `${data.publicUrl}?v=${file.lastModified}`;
    // Same escudería may appear in F1 and F2 — one photo applies to both, but
    // only within the season, so 2026 keeps its own.
    const update = supabase
      .from("teams")
      .update({ photo_url: url })
      .eq("escuderia", t.escuderia);
    const { error } = await (t.season == null ? update : update.eq("season", t.season));
    if (error) setMsg(error.message);
    await refresh();
  }

  function seatSelect(t: TeamRow, seat: "driver1_id" | "driver2_id") {
    return (
      <select
        className="admin-select"
        value={t[seat] ?? ""}
        aria-label={seat === "driver1_id" ? "Piloto 1" : "Piloto 2"}
        onChange={(e) => setSeat(t, seat, e.target.value)}
      >
        <option value="">— TBD —</option>
        {drivers.map((d) => (
          <option key={d.id} value={d.id}>{d.alias}</option>
        ))}
      </select>
    );
  }

  const seasonTeams = teams.filter((t) => String(t.season ?? 2026) === season);

  return (
    <div>
      <div className="admin-seg" role="group" aria-label="Temporada">
        {(["2026", "2027"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === season}
            onClick={() => {
              setSeason(s);
              setMsg(null);
            }}
          >
            {s}
          </button>
        ))}
      </div>
      {msg && (
        <div className="admin-msg err" role="status">
          {msg}
        </div>
      )}
      {season === "2027" && (
        <p className="admin-hint" style={{ marginTop: 0 }}>
          {seasonTeams.length === 0 ? (
            <>
              Los 16 equipos se crean solos al cerrar la{" "}
              <Link href="/admin/clasificatoria">clasificatoria</Link>.
            </>
          ) : (
            "Las duplas de F1 y F2 con el mismo nombre forman una escudería de cuatro."
          )}
        </p>
      )}
      <div className="admin-card">
        <h2>Crear equipo {season}</h2>
        <div className="admin-grid">
          <div className="admin-field">
            <label>Nombre (ej. Equipo 10)</label>
            <input
              className="admin-input"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </div>
          <div className="admin-field">
            <label>Escudería</label>
            <select
              className="admin-select"
              value={draft.escuderia}
              onChange={(e) => setDraft({ ...draft, escuderia: e.target.value })}
            >
              <option value="">— Selecciona —</option>
              {ESCUDERIAS.map((e) => (
                <option key={e} value={e}>{e}</option>
              ))}
            </select>
          </div>
          <div className="admin-field">
            <label>Categoría</label>
            <select
              className="admin-select"
              value={draft.category}
              onChange={(e) =>
                setDraft({ ...draft, category: e.target.value as "F1" | "F2" })
              }
            >
              <option value="F1">{categoryTitle("F1", season)}</option>
              <option value="F2">{categoryTitle("F2", season)}</option>
            </select>
          </div>
        </div>
        <button
          className="admin-btn"
          disabled={!draft.name.trim() || !draft.escuderia}
          onClick={add}
        >
          + Crear equipo
        </button>
      </div>

      {seasonTeams.length > 0 && (["F1", "F2"] as const).map((cat) => (
        <div className="admin-card" key={cat}>
          <h2>{categoryTitle(cat, season)}</h2>
          <div className="admin-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Foto</th>
                <th>Equipo</th>
                <th>Escudería</th>
                <th>Piloto 1</th>
                <th>Piloto 2</th>
                <th>Estado</th>
                <th></th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {seasonTeams
                .filter((t) => t.category === cat)
                .sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }))
                .map((t) => {
                  const logo = t.photo_url ?? teamLogoUrl(t.escuderia);
                  return (
                    <tr key={t.id} style={{ opacity: t.active ? 1 : 0.45 }}>
                      <td>
                        {logo ? (
                          <img
                            src={logo}
                            alt={t.escuderia}
                            style={{
                              width: 40,
                              height: 40,
                              borderRadius: 8,
                              objectFit: "contain",
                              background: t.photo_url ? "#111" : "#f4f4f5",
                            }}
                          />
                        ) : (
                          <span style={{ color: "var(--gray)" }}>—</span>
                        )}
                      </td>
                      <td><strong>{t.name}</strong></td>
                      <td>
                        <select
                          className="admin-select"
                          value={t.escuderia}
                          onChange={(e) => patch(t.id, { escuderia: e.target.value })}
                        >
                          {ESCUDERIAS.map((e) => (
                            <option key={e} value={e}>{e}</option>
                          ))}
                        </select>
                      </td>
                      <td>{seatSelect(t, "driver1_id")}</td>
                      <td>{seatSelect(t, "driver2_id")}</td>
                      <td>{t.active ? "Activo" : "Retirado"}</td>
                      <td>
                        <label className="admin-btn secondary" style={{ cursor: "pointer" }}>
                          {t.photo_url ? "Cambiar foto" : "Subir foto"}
                          <input
                            type="file"
                            accept="image/*"
                            style={{ display: "none" }}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) uploadPhoto(t, f);
                              e.target.value = "";
                            }}
                          />
                        </label>
                      </td>
                      <td>
                        <button
                          className="admin-btn secondary"
                          onClick={() => patch(t.id, { active: !t.active })}
                        >
                          {t.active ? "Retirar" : "Reactivar"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          </div>
        </div>
      ))}
    </div>
  );
}
