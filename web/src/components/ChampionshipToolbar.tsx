"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { seasonFromParam, withSeason, type SeasonView } from "@/lib/season";

const LINKS: Record<SeasonView, ReadonlyArray<readonly [string, string]>> = {
  "2026": [
    ["/standings/pilotos", "Pilotos"],
    ["/standings/equipos", "Equipos"],
    ["/vuelta-rapida", "Vuelta Rápida"],
  ],
  "2027": [
    ["/pretemporada", "Pretemporada"],
    ["/standings/pilotos", "Pilotos"],
    ["/standings/equipos", "Equipos"],
    ["/vuelta-rapida", "Vuelta Rápida"],
  ],
};

export function ChampionshipToolbar() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const season = seasonFromParam(searchParams.get("temporada"));

  const showCat =
    pathname === "/standings/pilotos" || pathname === "/standings/equipos";
  // Escuderías of four only exist since 2027.
  const cats: Array<[string, string]> = [
    ["f1", "F1"],
    ["f2", "F2"],
  ];
  if (season === "2027" && pathname === "/standings/equipos") {
    cats.push(["esc", "Escuderías"]);
  }
  const param = searchParams.get("cat");
  const cat = cats.some(([id]) => id === param) ? param : "f1";

  function setCat(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "f1") params.delete("cat");
    else params.set("cat", next);
    const q = params.toString();
    router.push(q ? `${pathname}?${q}` : pathname);
  }

  return (
    <div className="championship-toolbar">
      <div className="container">
        <div
          className={`championship-toolbar-inner${showCat ? " has-cat" : ""}`}
        >
          <nav
            className={`champ-nav${LINKS[season].length > 3 ? " champ-nav-2x2" : ""}`}
            aria-label="Campeonato"
          >
            {LINKS[season].map(([href, label]) => (
              <Link
                key={href}
                href={withSeason(href, season)}
                className={`champ-nav-link${pathname === href ? " active" : ""}`}
              >
                {label}
              </Link>
            ))}
          </nav>
          {showCat && (
            <div className="champ-cat" role="tablist" aria-label="Categoría">
              {cats.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`champ-cat-btn${cat === id ? " active" : ""}`}
                  role="tab"
                  aria-selected={cat === id}
                  onClick={() => setCat(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
