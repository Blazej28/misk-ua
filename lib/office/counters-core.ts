/**
 * Liczniki dokumentów przy klientach biura (Moi klienci → Czas pracy → „Liczniki dokumentów”).
 * Dobrane pod to, od czego biura rachunkowe w Polsce zwykle liczą opłatę: liczba dokumentów / pozycji w księdze,
 * pracownicy i zleceniobiorcy, deklaracje (ZUS, JPK, PIT), wyciągi bankowe, kasa fiskalna, środki trwałe.
 * Liczy baza (funkcja office_document_counters, skrypt 146); tu czyste funkcje (testy: tests/office-counters-core.test.ts).
 */

export const COUNTER_KEYS = [
  'sales',
  'purchases',
  'corrections',
  'other_docs',
  'book_entries',
  'bank',
  'cash_reports',
  'employees',
  'contractors',
  'payroll_lists',
  'zus_declarations',
  'zus_registrations',
  'jpk',
  'tax_declarations',
  'fixed_assets',
] as const

export type CounterKey = (typeof COUNTER_KEYS)[number]

export interface CounterDef {
  key: CounterKey
  /** Krótka nazwa (nagłówek kolumny). */
  label: string
  /** Co dokładnie jest liczone (podpowiedź). */
  hint: string
  /** Wliczany do „Dokumenty razem”. */
  document: boolean
}

export const COUNTERS: CounterDef[] = [
  {
    key: 'sales',
    label: 'Faktury sprzedaży',
    hint: 'Faktury wystawione w programie (bez szkiców i proform) i faktury sprzedaży z KSeF, wg daty wystawienia; ta sama faktura liczy się raz.',
    document: true,
  },
  {
    key: 'purchases',
    label: 'Faktury zakupu',
    hint: 'Faktury kosztowe z KSeF i ze zdjęć oraz papierowe faktury kosztowe dodane w dokumentach, wg daty wystawienia.',
    document: true,
  },
  {
    key: 'corrections',
    label: 'Korekty',
    hint: 'Faktury korygujące sprzedaży i zakupu (są też wliczone w faktury sprzedaży i zakupu).',
    document: false,
  },
  {
    key: 'other_docs',
    label: 'Inne dokumenty',
    hint: 'Pozostałe dokumenty klienta: paragony, umowy, polisy, pisma i skany dodane w miesiącu.',
    document: true,
  },
  {
    key: 'book_entries',
    label: 'Zapisy w księgach',
    hint: 'Wpisy w KPiR / ewidencji przychodów i zapisy w księdze głównej (pełna księgowość) w miesiącu.',
    document: false,
  },
  {
    key: 'bank',
    label: 'Operacje bankowe',
    hint: 'Operacje z wyciągów bankowych zaksięgowane w miesiącu.',
    document: false,
  },
  {
    key: 'cash_reports',
    label: 'Raporty kasy fiskalnej',
    hint: 'Raporty dobowe i miesięczne z kasy fiskalnej za miesiąc.',
    document: true,
  },
  {
    key: 'employees',
    label: 'Pracownicy (UoP)',
    hint: 'Aktywni pracownicy na umowę o pracę w kadrach klienta.',
    document: false,
  },
  {
    key: 'contractors',
    label: 'Zleceniobiorcy',
    hint: 'Osoby na umowach zlecenie / o dzieło z umową trwającą w miesiącu (ewidencja obecności).',
    document: false,
  },
  { key: 'payroll_lists', label: 'Listy płac', hint: 'Listy płac za okres w miesiącu.', document: false },
  {
    key: 'zus_declarations',
    label: 'Deklaracje ZUS',
    hint: 'Deklaracje rozliczeniowe ZUS za miesiąc (DRA, RCA, RSA, RZA; wysłana paczka KEDU liczy się co najmniej jako jedna).',
    document: false,
  },
  {
    key: 'zus_registrations',
    label: 'Zgłoszenia ZUS',
    hint: 'Zgłoszenia i wyrejestrowania ZUS (ZUA, ZZA, ZWUA) przygotowane w miesiącu.',
    document: false,
  },
  { key: 'jpk', label: 'JPK_V7', hint: 'Pliki JPK_V7 (z deklaracją VAT) za miesiąc, z korektami.', document: false },
  {
    key: 'tax_declarations',
    label: 'Deklaracje PIT/CIT',
    hint: 'Deklaracje i informacje podatkowe (PIT-11, PIT-4R, PIT-8AR) oraz zeznania roczne przygotowane w miesiącu.',
    document: false,
  },
  {
    key: 'fixed_assets',
    label: 'Środki trwałe',
    hint: 'Środki trwałe i wartości niematerialne w ewidencji, amortyzowane w miesiącu.',
    document: false,
  },
]

export const COUNTER_LABEL: Record<CounterKey, string> = Object.fromEntries(
  COUNTERS.map(c => [c.key, c.label]),
) as Record<CounterKey, string>

export type Counts = Record<CounterKey, number>

export const emptyCounts = (): Counts => Object.fromEntries(COUNTER_KEYS.map(k => [k, 0])) as Counts

const isKey = (v: unknown): v is CounterKey => typeof v === 'string' && (COUNTER_KEYS as readonly string[]).includes(v)

/** Zostawia tylko znane klucze, bez powtórzeń (do zapisu ukrytych liczników). */
export function sanitizeHidden(list: unknown): CounterKey[] {
  if (!Array.isArray(list)) return []
  return [...new Set(list.filter(isKey))]
}

/** Wiersze z bazy (firma, licznik, liczba) → liczniki każdej firmy; firmy bez dokumentów mają same zera. */
export function countsByCompany(
  companyIds: string[],
  rows: { company_id: string; counter: string; n: number | string }[],
): Record<string, Counts> {
  const out: Record<string, Counts> = Object.fromEntries(companyIds.map(id => [id, emptyCounts()]))
  for (const r of rows) {
    const c = out[r.company_id]
    if (!c || !isKey(r.counter)) continue
    c[r.counter] += Number(r.n) || 0
  }
  return out
}

/** Dokumenty razem: faktury sprzedaży i zakupu, inne dokumenty i raporty kasy (wśród widocznych liczników). */
export function documentsTotal(c: Counts, hidden: CounterKey[] = []): number {
  return COUNTERS.filter(d => d.document && !hidden.includes(d.key)).reduce((s, d) => s + (c[d.key] ?? 0), 0)
}

/** Suma liczników po wszystkich klientach. */
export function sumCounts(list: Counts[]): Counts {
  const t = emptyCounts()
  for (const c of list) for (const k of COUNTER_KEYS) t[k] += c[k] ?? 0
  return t
}

/** Opłata miesięczna ÷ dokumenty razem (zł za dokument); null bez opłaty albo bez dokumentów. */
export function feePerDocument(fee: number | null | undefined, documents: number): number | null {
  if (fee == null || !(documents > 0)) return null
  return Math.round((Number(fee) / documents) * 100) / 100
}
