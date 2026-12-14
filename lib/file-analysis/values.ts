import type { Value } from "./types";

/**
 * Liczba z komórki: liczby z Excela, „1 234,56”, „1.234,56”, „-12,5 zł”, „(100)”.
 * Zwraca null, gdy to nie liczba.
 */
export function toNum(v: Value | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v ? 1 : 0;
  let s = String(v).trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s
    .replace(/[\s  ]/g, "")
    .replace(/(zł|pln|eur|€|usd|\$|uah|₴|грн|kč|czk)$/i, "");
  if (!/^[-+]?[\d.,]+$/.test(s)) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    // separator dziesiętny to ten, który jest dalej
    s =
      lastComma > lastDot
        ? s.replace(/\./g, "").replace(",", ".")
        : s.replace(/,/g, "");
  } else if (lastComma > -1) {
    s =
      (s.match(/,/g)?.length ?? 0) > 1
        ? s.replace(/,/g, "")
        : s.replace(",", ".");
  } else if ((s.match(/\./g)?.length ?? 0) > 1) {
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

/**
 * Data z komórki jako „RRRR-MM-DD”: liczba seryjna Excela (gdy kolumna wygląda na daty),
 * „1.01.2026”, „01/01/2026”, „2026-01-01”.
 */
export function toDate(v: Value | undefined, serialOk = true): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") {
    if (!serialOk || v < 20000 || v > 80000) return null;
    const d = new Date(EXCEL_EPOCH + Math.round(v) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  return null;
}
function iso(y: number, mo: number, d: number): string | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export const isEmpty = (v: Value | undefined) =>
  v === null || v === undefined || String(v).trim() === "";

export const text = (v: Value | undefined) =>
  v === null || v === undefined ? "" : String(v);

/** Porównanie tekstu bez wielkości liter, polskich/słowackich znaków i nadmiarowych spacji. */
export function norm(v: Value | undefined): string {
  return text(v)
    .toLocaleLowerCase("pl")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ł/g, "l")
    .replace(/\s+/g, " ")
    .trim();
}

/** Zaokrąglenie do groszy bez błędów zmiennoprzecinkowych. */
export const round2 = (n: number) =>
  Math.round((n + Number.EPSILON) * 100) / 100;

/** Wartość do porównań i sortowania: liczba, gdy się da, w przeciwnym razie tekst znormalizowany. */
export function key(v: Value | undefined): string {
  const n = toNum(v);
  if (n !== null) return `#${round2(n)}`;
  return norm(v);
}

export function compareValues(
  a: Value | undefined,
  b: Value | undefined,
): number {
  const ea = isEmpty(a);
  const eb = isEmpty(b);
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1; // puste na końcu
  const da = typeof a === "string" ? toDate(a, false) : null;
  const db = typeof b === "string" ? toDate(b, false) : null;
  if (da && db) return da < db ? -1 : da > db ? 1 : 0;
  const na = toNum(a);
  const nb = toNum(b);
  if (na !== null && nb !== null) return na - nb;
  return text(a).localeCompare(text(b), "pl", {
    numeric: true,
    sensitivity: "base",
  });
}
