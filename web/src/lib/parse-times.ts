/**
 * Parses pasted times, one driver per line, for venues that are not on
 * Karteando: "JAVIER 38.512", "1. Juan Campos  0:38,512", "GIORGIO; 1:02.330".
 */
export interface ParsedTime {
  name: string;
  /** Seconds. Null when the line has no readable time. */
  time: number | null;
}

export function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase();
}

/** "38.512" | "38,512" | "1:02.330" -> seconds */
export function parseLap(raw: string): number | null {
  const m = raw.trim().match(/^(?:(\d{1,2}):)?(\d{1,3})(?:[.,](\d{1,3}))?$/);
  if (!m) return null;
  const [, min, sec, frac = "0"] = m;
  const value = Number(min ?? 0) * 60 + Number(sec) + Number(`0.${frac}`);
  return value > 0 ? Number(value.toFixed(3)) : null;
}

export function parseTimes(text: string): ParsedTime[] {
  const out: ParsedTime[] = [];
  for (const line of text.split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean) continue;
    const time = clean.match(/(?:\d{1,2}:)?\d{1,3}[.,]\d{1,3}(?=\s*s?\s*$)/i);
    const name = (time ? clean.slice(0, time.index) : clean)
      .replace(/^\s*\d{1,2}\s*[.)\-º°]?\s+/, "")
      .replace(/[\s;,:|\t\-–—]+$/, "")
      .trim();
    if (!name) continue;
    out.push({ name, time: time ? parseLap(time[0]) : null });
  }
  return out;
}

/** Exact match first, then ignoring accents, case and punctuation. */
export function matchDriver<T extends { alias: string }>(
  name: string,
  drivers: T[]
): T | null {
  const exact = drivers.find((d) => d.alias === name);
  if (exact) return exact;
  const target = normalizeName(name);
  return drivers.find((d) => normalizeName(d.alias) === target) ?? null;
}
