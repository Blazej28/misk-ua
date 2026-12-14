import { colName } from "@/lib/export/xlsx-write";
import type { DataTable, TableBrief, Value } from "./types";
import { isEmpty, text, toDate, toNum } from "./values";

/**
 * Odczyt plików do analizy (w przeglądarce): Excel – wszystkie arkusze, CSV/TXT.
 * Wykrywa wiersz nagłówka (wiersze tytułowe nad nim są pomijane); arkusz bez nagłówków dostaje
 * nazwy kolumn jak w Excelu (A, B, C…).
 */

export const MAX_ANALYSIS_FILE = 50 * 1024 * 1024;
export const MAX_ANALYSIS_FILES = 10;
export const ANALYSIS_ACCEPT = ".xlsx,.xlsm,.csv,.txt,.tsv";

const DATE_HEADER = /(^|\s)(data|date|dátum|datum|дата|termin|splatnost)/i;

/** Komórki z czytnika (lib/import) → wartości tabeli. */
function cell(v: unknown): Value {
  if (v === null || v === undefined) return null;
  if (typeof v === "number" || typeof v === "boolean") return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v);
  return s.trim() === "" ? null : s;
}

const isHeaderLike = (v: Value) =>
  typeof v === "string" &&
  toNum(v) === null &&
  !toDate(v, false) &&
  v.trim().length <= 80;

/** Indeks wiersza nagłówka albo -1 (brak nagłówka). */
export function detectHeader(rows: Value[][]): number {
  const look = rows.slice(0, 30);
  const width = Math.max(
    0,
    ...look.map((r) => r.filter((v) => !isEmpty(v)).length),
  );
  if (width < 2) return -1;
  for (let i = 0; i < Math.min(look.length, 15); i++) {
    const filled = look[i].filter((v) => !isEmpty(v));
    if (filled.length < Math.max(2, Math.ceil(width * 0.5))) continue;
    if (!filled.every(isHeaderLike)) continue;
    // pod nagłówkiem musi być coś, co wygląda na dane (liczba albo data)
    const next = look.slice(i + 1, i + 6);
    if (
      next.some((r) =>
        r.some(
          (v) =>
            typeof v === "number" || toNum(v) !== null || !!toDate(v, false),
        ),
      )
    )
      return i;
  }
  return -1;
}

export function tableFromRows(
  id: string,
  name: string,
  raw: unknown[][],
): DataTable | null {
  let rows: Value[][] = raw.map((r) => (r ?? []).map(cell));
  rows = rows.filter((r) => r.some((v) => !isEmpty(v)));
  if (!rows.length) return null;
  const width = Math.max(...rows.map((r) => r.length));
  const h = detectHeader(rows);
  let columns: string[];
  if (h > -1) {
    const head = rows[h];
    columns = [];
    for (let i = 0; i < width; i++) {
      let c = text(head[i]).replace(/\s+/g, " ").trim() || colName(i);
      if (columns.includes(c)) c = `${c} (${colName(i)})`;
      columns.push(c);
    }
    rows = rows.slice(h + 1);
  } else {
    columns = Array.from({ length: width }, (_, i) => colName(i));
    // tytuł nad danymi („Zapisy księgowe”): wiersz z jedną komórką tekstu, gdy dane są szersze
    while (
      rows.length > 1 &&
      width > 3 &&
      rows[0].filter((v) => !isEmpty(v)).length === 1 &&
      typeof rows[0].find((v) => !isEmpty(v)) === "string"
    )
      rows = rows.slice(1);
  }
  // puste kolumny na końcu
  let last = width - 1;
  while (
    last > 0 &&
    rows.every((r) => isEmpty(r[last])) &&
    /^[A-Z]+$/.test(columns[last])
  )
    last--;
  columns = columns.slice(0, last + 1);
  rows = rows.map((r) =>
    Array.from({ length: columns.length }, (_, i) => r[i] ?? null),
  );
  // liczby seryjne Excela w kolumnach z datą → „RRRR-MM-DD”
  columns.forEach((c, i) => {
    if (!DATE_HEADER.test(c)) return;
    const nums = rows.filter((r) => typeof r[i] === "number");
    if (nums.length && nums.every((r) => toDate(r[i]) !== null))
      for (const r of rows) if (typeof r[i] === "number") r[i] = toDate(r[i]);
  });
  return { id, name, columns, rows };
}

/** Wczytuje pliki do tabel: T1, T2… (każdy arkusz to osobna tabela). */
export async function readAnalysisFiles(
  files: File[],
  startIndex = 1,
): Promise<DataTable[]> {
  const out: DataTable[] = [];
  let n = startIndex;
  for (const file of files) {
    if (file.size > MAX_ANALYSIS_FILE) throw new Error(`too_big:${file.name}`);
    const lower = file.name.toLowerCase();
    if (/\.(xls|ods|numbers)$/.test(lower))
      throw new Error(`old_format:${file.name}`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (/\.(xlsx|xlsm)$/.test(lower)) {
      const { readXlsxSheets } = await import("@/lib/import/xlsx");
      const sheets = readXlsxSheets(bytes);
      for (const s of sheets) {
        const name = sheets.length > 1 ? `${file.name} – ${s.name}` : file.name;
        const t = tableFromRows(`T${n}`, name, s.rows as unknown[][]);
        if (t) {
          out.push(t);
          n++;
        }
      }
    } else {
      const { decodeText, parseCsv } = await import("@/lib/import/text");
      const t = tableFromRows(`T${n}`, file.name, parseCsv(decodeText(bytes)));
      if (t) {
        out.push(t);
        n++;
      }
    }
  }
  return out;
}

function columnType(
  rows: Value[][],
  i: number,
): TableBrief["columns"][number]["type"] {
  let filled = 0;
  let nums = 0;
  let dates = 0;
  for (const r of rows.slice(0, 500)) {
    const v = r[i];
    if (isEmpty(v)) continue;
    filled++;
    if (typeof v === "string" && toDate(v, false)) dates++;
    else if (toNum(v) !== null) nums++;
  }
  if (!filled) return "pusta";
  if (dates / filled >= 0.6) return "data";
  if (nums / filled >= 0.6) return "liczba";
  return "tekst";
}

/** Opis tabel dla AI: nazwy i typy kolumn, liczba wierszy i do `sampleRows` przykładowych wierszy (z początku i z dalszej części). */
export function briefOf(t: DataTable, sampleRows = 20): TableBrief {
  const pick: Value[][] = [];
  const head = t.rows.slice(0, Math.ceil(sampleRows * 0.6));
  pick.push(...head);
  const rest = t.rows.slice(head.length);
  const need = sampleRows - head.length;
  if (rest.length && need > 0) {
    const step = Math.max(1, Math.floor(rest.length / need));
    for (let i = 0; i < rest.length && pick.length < sampleRows; i += step)
      pick.push(rest[i]);
  }
  return {
    id: t.id,
    name: t.name,
    rowCount: t.rows.length,
    columns: t.columns.map((c, i) => ({
      name: c,
      type: columnType(t.rows, i),
    })),
    sample: pick.map((r) =>
      r.map((v) =>
        typeof v === "string" && v.length > 60 ? `${v.slice(0, 60)}…` : v,
      ),
    ),
  };
}
