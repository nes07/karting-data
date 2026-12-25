"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { seasonFromParam, withSeason, type SeasonView } from "@/lib/season";

const SEASONS: SeasonView[] = ["2026", "2027"];

export function SeasonSwitch() {
  const pathname = usePathname();
  const params = useSearchParams();
  const season = seasonFromParam(params.get("temporada"));

  function href(next: SeasonView) {
    // Pages that only exist in one season fall back to their nearest index.
    let path = pathname;
    if (path.startsWith("/debrief/")) path = "/debrief";
    if (next === "2026" && path === "/pretemporada") path = "/";
    const q = params.get("cat") === "f2" ? "?cat=f2" : "";
    return withSeason(`${path}${q}`, next);
  }

  return (
    <div className="season-switch">
      <nav aria-label="Temporada">
        {SEASONS.map((s) => (
          <Link
            key={s}
            href={href(s)}
            className={s === season ? "on" : undefined}
            aria-current={s === season ? "true" : undefined}
          >
            {s}
          </Link>
        ))}
      </nav>
    </div>
  );
}
