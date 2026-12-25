import Link from "next/link";

const CARDS = [
  {
    href: "/admin/race-day",
    title: "🏁 Fecha de Carrera",
    desc: "Flujo completo del día de carrera: pista, tiempos, posiciones, suplentes y DOTD.",
  },
  {
    href: "/admin/practice",
    title: "⏱ Tiempos por Pista",
    desc: "Carga los tiempos de Speedpark, Km42 o Pirque. Actualiza al instante la pretemporada y la vuelta rápida.",
  },
  {
    href: "/admin/clasificatoria",
    title: "🎟 Clasificatoria 2027",
    desc: "Revisa quién entra a F1 y F2, arma las ocho escuderías y cierra la pretemporada.",
  },
  {
    href: "/admin/races",
    title: "📋 Carreras",
    desc: "Calendario por temporada y pista. Edita o elimina fechas ya publicadas.",
  },
  {
    href: "/admin/debrief",
    title: "✍ Debrief",
    desc: "Genera la crónica de la fecha (quali vs carrera, campeonato, VR), revisala y publicala en /debrief.",
  },
  {
    href: "/admin/resumen",
    title: "🎬 Resumen video",
    desc: "Video 1080×1350: ganador, podio, resultados, standings de pilotos y constructores. Grabalo en el browser.",
  },
  {
    href: "/admin/dotd",
    title: "🗳 Votación DOTD",
    desc: "Crea la votación con nominados y razones; la gente vota en /votar y aplicas el ganador.",
  },
  {
    href: "/admin/penalties",
    title: "⚑ Penalizaciones",
    desc: "Aplica o elimina penalizaciones post-carrera (Art. 23–24). Se descuentan al piloto y a su equipo.",
  },
  {
    href: "/admin/drivers",
    title: "👤 Pilotos",
    desc: "Inscribir pilotos nuevos en cualquier momento de la temporada, editar o retirar.",
  },
  {
    href: "/admin/teams",
    title: "🏎 Equipos",
    desc: "Crear equipos nuevos, cambiar escuderías y asignar asientos.",
  },
  {
    href: "/admin/media",
    title: "📸 Media",
    desc: "Fotos y videos que se muestran en la página pública.",
  },
  {
    href: "/admin/admins",
    title: "🔐 Administradores",
    desc: "Da o quita acceso al panel agregando correos de Google.",
  },
];

export default function AdminHome() {
  return (
    <div className="admin-grid">
      {CARDS.map((c) => (
        <Link key={c.href} href={c.href} className="admin-card" style={{ display: "block" }}>
          <h2>{c.title}</h2>
          <p style={{ color: "var(--gray)", fontSize: "0.85rem" }}>{c.desc}</p>
        </Link>
      ))}
    </div>
  );
}
