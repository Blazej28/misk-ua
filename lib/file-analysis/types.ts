import { z } from 'zod'

/**
 * Analiza plików (Excel/CSV) poleceniem do MiSKI.
 *
 * Zasada: plik czyta się w przeglądarce i nie trafia na serwer. Do AI idą tylko nazwy kolumn
 * i kilka przykładowych wierszy, AI zwraca PLAN (listę kroków z zamkniętej listy), a kroki
 * na całym pliku wykonuje kod (engine.ts) – kwoty liczy kod, nie model.
 */

export type Value = string | number | boolean | null

export interface DataTable {
  /** identyfikator do planu, np. „T1” */
  id: string
  /** nazwa dla człowieka: „plik.xlsx – Arkusz1” */
  name: string
  columns: string[]
  rows: Value[][]
  /** wydruk blokowy rozłożony automatycznie przy wczytaniu: liczba bloków (np. list płac) */
  flattened?: number
  /** pominięte przy odczycie ze względów bezpieczeństwa: makra, osadzone obiekty, łącza zewnętrzne */
  safety?: ('macros' | 'embedded' | 'external')[]
}

/** Opis tabeli wysyłany do AI (bez całych danych). */
export interface TableBrief {
  id: string
  name: string
  rowCount: number
  columns: { name: string; type: 'liczba' | 'tekst' | 'data' | 'pusta' }[]
  sample: Value[][]
  /** najczęściej powtarzające się opisy w kolumnach tekstowych (np. nazwy składników na wydruku listy płac) */
  labels?: { col: string; top: [string, number][] }[]
  /** wydruk rozłożony przy wczytaniu (liczba bloków) – pierwsze kolumny to osoba i numer listy */
  flattened?: number
  /** podpowiedź dla wydruku blokowego: opis, który jest w pierwszym wierszu każdego bloku */
  blockStart?: { col: string; value: string; count: number }
  /** rodzaj pliku rozpoznany w przeglądarce (suggest.ts) – AI lepiej rozumie krótkie pytania */
  kind?: 'bank' | 'invoices' | 'payroll' | 'ledger'
}

const col = z.string().min(1).max(200)
const scalar = z.union([z.string().max(500), z.number(), z.boolean(), z.null()])

export const condSchema = z.object({
  col,
  op: z.enum([
    'eq',
    'neq',
    'contains',
    'not_contains',
    'starts_with',
    'ends_with',
    'gt',
    'gte',
    'lt',
    'lte',
    'empty',
    'not_empty',
    'in',
  ]),
  value: z.union([scalar, z.array(scalar).max(200)]).optional(),
})
export type Cond = z.infer<typeof condSchema>

const stepSchema = z.discriminatedUnion('op', [
  // Zmień tabelę roboczą (np. drugi plik) – kolejne kroki działają na niej
  z.object({ op: z.literal('use'), table: z.string() }),
  // Pierwszy wiersz danych jako nagłówki (gdy plik nie ma nagłówka w pierwszym wierszu)
  z.object({ op: z.literal('header_row'), row: z.number().int().min(1).max(50) }),
  z.object({
    op: z.literal('filter'),
    all: z.array(condSchema).max(20).optional(),
    any: z.array(condSchema).max(20).optional(),
  }),
  z.object({
    op: z.literal('sort'),
    by: z
      .array(z.object({ col, desc: z.boolean().optional() }))
      .min(1)
      .max(5),
  }),
  z.object({ op: z.literal('select'), cols: z.array(col).min(1).max(100) }),
  z.object({
    op: z.literal('rename'),
    map: z
      .array(z.object({ from: col, to: z.string().min(1).max(200) }))
      .min(1)
      .max(100),
  }),
  // Nowa kolumna z formuły (expr.ts): [Kolumna], + - * /, IF, AND, OR, ROUND, ABS, CONTAINS, STARTS, MONTH, YEAR, TEXT…
  z.object({ op: z.literal('add_column'), name: col, expr: z.string().min(1).max(1000) }),
  z.object({
    op: z.literal('group'),
    by: z.array(col).max(5),
    aggs: z
      .array(
        z.object({
          col: z.string().max(200).optional(),
          fn: z.enum(['sum', 'count', 'avg', 'min', 'max', 'first', 'last', 'count_distinct', 'join']),
          as: z.string().max(200).optional(),
        }),
      )
      .min(1)
      .max(20),
  }),
  z.object({
    op: z.literal('pivot'),
    rows: z.array(col).min(1).max(3),
    cols: col,
    value: col,
    fn: z.enum(['sum', 'count', 'avg', 'min', 'max']).optional(),
  }),
  z.object({ op: z.literal('dedupe'), cols: z.array(col).max(20).optional() }),
  // Porównanie tabeli roboczej (A) z inną (B) po kluczu: statusy „tylko w A”, „tylko w B”, „różnica”, „zgodne”
  z.object({
    op: z.literal('compare'),
    with: z.string(),
    keys: z
      .array(z.object({ a: col, b: col }))
      .min(1)
      .max(5),
    values: z
      .array(z.object({ a: col, b: col }))
      .max(40)
      .optional(),
    // porównaj wszystkie kolumny liczbowe o tej samej nazwie w obu tabelach (np. wszystkie składniki listy płac)
    all_values: z.boolean().optional(),
    // wynik „w dół”: jeden wiersz na klucz i pozycję (Pozycja, A, B, Różnica) – czytelne przy wielu kolumnach
    long: z.boolean().optional(),
    show: z.enum(['differences', 'all']).optional(),
    tolerance: z.number().min(0).max(1000).optional(),
  }),
  // Wydruk blokowy (np. lista płac z programu kadrowego): kilka wierszy na osobę/dokument → jeden wiersz,
  // opisy z kwotami obok (np. „wynagr.zasad./m | 8898”) stają się kolumnami
  z.object({
    op: z.literal('blocks'),
    start: z.array(condSchema).min(1).max(5),
    stop: z.array(condSchema).max(5).optional(),
    carry: z
      .array(z.object({ col, as: z.string().min(1).max(100), when: condSchema.optional() }))
      .max(5)
      .optional(),
    fields: z
      .array(z.object({ col, as: z.string().min(1).max(100), when: condSchema.optional() }))
      .max(5)
      .optional(),
  }),
  // Zapamiętaj bieżącą tabelę pod nazwą (np. spłaszczony drugi plik), żeby użyć jej w compare/lookup/append/use
  z.object({ op: z.literal('save'), as: z.string().min(1).max(30) }),
  // Dołącz kolumny z innej tabeli po kluczu (jak WYSZUKAJ.PIONOWO)
  z.object({
    op: z.literal('lookup'),
    from: z.string(),
    keys: z
      .array(z.object({ a: col, b: col }))
      .min(1)
      .max(5),
    cols: z.array(col).min(1).max(20),
    keep_unmatched: z.boolean().optional(),
    // "text": klucz to nazwa (np. „Kowalski Jan”), a w drugiej tabeli jest ona częścią dłuższego opisu
    // (np. „Składki ZUS – Kowalski Jan 12/2026”); słowa w dowolnej kolejności, bez wielkości liter i polskich znaków
    match: z.enum(['exact', 'text']).optional(),
    // kilka pasujących wierszy: "sum" sumuje kwoty (np. kilka wierszy ZUS jednej osoby), "first" bierze pierwszy
    fn: z.enum(['first', 'sum']).optional(),
  }),
  // Dopisz pod spodem wiersze innych tabel (kolumny łączone po nazwie)
  z.object({ op: z.literal('append'), tables: z.array(z.string()).min(1).max(20) }),
  // Podział na osobne arkusze wg wartości kolumny
  z.object({ op: z.literal('split'), by: col }),
  // Wiersz „RAZEM” z sumami wskazanych kolumn (domyślnie wszystkich liczbowych)
  z.object({ op: z.literal('total'), cols: z.array(col).max(50).optional() }),
  z.object({ op: z.literal('limit'), n: z.number().int().min(1).max(1_000_000) }),
])
export type Step = z.infer<typeof stepSchema>

export const planSchema = z.object({
  /** tabela, od której zaczynamy */
  start: z.string(),
  steps: z.array(stepSchema).max(40),
  /** 1–3 zdania prostym językiem: co zostanie zrobione */
  explanation: z.string().max(1500),
  /** krótka nazwa wyniku (nazwa pliku do pobrania) */
  title: z.string().max(120),
  /** gdy polecenie jest niejasne albo niewykonalne – pytanie do użytkownika zamiast kroków */
  question: z.string().max(600).nullable().optional(),
  /** sugerowany format do pobrania */
  format: z.enum(['xlsx', 'csv', 'pdf']).nullable().optional(),
})
export type Plan = z.infer<typeof planSchema>

const briefValue = z.union([z.string().max(200), z.number(), z.boolean(), z.null()])

/**
 * Treść zapytania POST /api/analiza-plikow/plan. Id firmy to tekst w rodzaju „company-1779530428120-abc”,
 * nie UUID – walidacja .uuid() odrzucała każde zapytanie (400 → „MiSKA nie ułożyła planu”).
 */
export const planRequestSchema = z.object({
  company_id: z.string().trim().min(1).max(100),
  instruction: z.string().trim().min(2).max(2000),
  tables: z
    .array(
      z.object({
        id: z.string().max(10),
        name: z.string().max(300),
        rowCount: z.number().int().min(0),
        columns: z
          .array(z.object({ name: z.string().max(200), type: z.enum(['liczba', 'tekst', 'data', 'pusta']) }))
          .max(200),
        sample: z.array(z.array(briefValue).max(200)).max(60),
        labels: z
          .array(
            z.object({
              col: z.string().max(200),
              top: z.array(z.tuple([z.string().max(60), z.number().int().min(0)])).max(40),
            }),
          )
          .max(200)
          .optional(),
        flattened: z.number().int().min(0).optional(),
        blockStart: z
          .object({ col: z.string().max(200), value: z.string().max(60), count: z.number().int().min(0) })
          .optional(),
        kind: z.enum(['bank', 'invoices', 'payroll', 'ledger']).optional(),
      }),
    )
    .min(1)
    .max(40),
  previous: planSchema.nullable().optional(),
  error: z.string().max(1000).nullable().optional(),
})
export type PlanRequestBody = z.infer<typeof planRequestSchema>

export interface ResultSheet {
  name: string
  columns: string[]
  rows: Value[][]
  /** ostatni wiersz to „Razem” (pogrubiony w Excelu/PDF) */
  totalRow?: boolean
}

export interface RunResult {
  sheets: ResultSheet[]
  /** podsumowanie policzone przez kod (liczba wierszy, sumy) */
  stats: { rows: number; sums: { col: string; sum: number }[]; statuses?: Record<string, number> }
  warnings: string[]
}
