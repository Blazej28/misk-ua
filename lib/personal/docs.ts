/**
 * Dokumenty podatkowe osoby prywatnej: PIT-11 od pracodawcy/zleceniodawcy, PIT-11A (ZUS), PIT-8C (biuro maklerskie),
 * PIT-40A, IFT-1, UPO i poprzednie zeznania pobrane przez użytkownika z e-Urzędu Skarbowego.
 * Tu jest prompt dla AI i bezpieczne parsowanie odpowiedzi (bez zależności od serwera, do testów).
 */

export const DOC_KINDS = ['PIT-11', 'PIT-11A', 'PIT-8C', 'PIT-40A', 'IFT-1', 'UPO', 'ZEZNANIE', 'INNE'] as const
export type DocKind = (typeof DOC_KINDS)[number]

export const DOC_KIND_LABELS: Record<DocKind, string> = {
  'PIT-11': 'PIT-11 (pracodawca, zlecenia, dzieło)',
  'PIT-11A': 'PIT-11A (emerytura, renta z ZUS)',
  'PIT-8C': 'PIT-8C (giełda, fundusze)',
  'PIT-40A': 'PIT-40A (rozliczenie przez ZUS)',
  'IFT-1': 'IFT-1 (dochody nierezydenta)',
  UPO: 'UPO (potwierdzenie wysłania zeznania)',
  ZEZNANIE: 'Poprzednie zeznanie (PIT-37, PIT-36, PIT-38…)',
  INNE: 'Inny dokument',
}

/** Kwoty z jednego źródła PIT-11 (jak w EmploymentSource kalkulatora). */
export interface DocIncome {
  /** np. „Umowa o pracę”, „Umowa zlecenia”, „Umowa o dzieło” */
  label: string
  revenue: number
  costs: number
  social: number
  advance: number
}

export interface DocExtract {
  kind: DocKind
  year: number | null
  payer_name: string | null
  payer_nip: string | null
  /** PIT-11 / PIT-11A / PIT-40A: źródła przychodu */
  incomes: DocIncome[]
  /** składka zdrowotna pobrana (informacyjnie) */
  health: number
  /** PIT-8C: przychód i koszty z papierów wartościowych */
  capital: { revenue: number; costs: number } | null
  /** zeznanie / UPO */
  form: string | null
  /** korekta zeznania (cel złożenia: 2) */
  correction: boolean
  /** data złożenia / wysłania (RRRR-MM-DD) */
  filed_at: string | null
  upo_number: string | null
  tax_due: number | null
  to_pay: number | null
  refund: number | null
  /** PIT-28: przychód z ryczałtu (np. najem) i wpłacony ryczałt */
  ryczalt: { revenue: number; advances: number } | null
  /** przychód z zeznania – potrzebny jako „kwota autoryzująca” przy wysyłce następnego zeznania */
  total_revenue: number | null
  summary: string | null
}

export const PERSONAL_DOC_PROMPT = `Jesteś asystentem podatkowym. Odczytaj polski dokument podatkowy: informację od płatnika (PIT-11, PIT-11A, PIT-8C, PIT-40A, IFT-1), UPO (urzędowe poświadczenie odbioru) albo dowolne zeznanie lub informację roczną (PIT-37, PIT-36, PIT-36L, PIT-28, PIT-38, PIT-39, PIT-DZ, PIT-OP, PIT-CFC, z załącznikami PIT/O, PIT/D, PIT/ZG, PIT/B).
Rozpoznaj rodzaj sam, niezależnie od nazwy pliku. Dla zeznania i dla UPO zawsze podaj w "form" symbol zeznania (np. "PIT-28"). Rok to rok podatkowy, za który składa się zeznanie, a nie rok wysyłki.
Odpowiedz WYŁĄCZNIE jednym obiektem JSON bez komentarzy, w tym kształcie:
{
  "kind": "PIT-11" | "PIT-11A" | "PIT-8C" | "PIT-40A" | "IFT-1" | "UPO" | "ZEZNANIE" | "INNE",
  "year": rok podatkowy (liczba) albo null,
  "payer_name": nazwa płatnika (pracodawca, ZUS, biuro maklerskie) albo null,
  "payer_nip": NIP płatnika (same cyfry) albo null,
  "incomes": [ { "label": "Umowa o pracę" | "Umowa zlecenia" | "Umowa o dzieło" | "Emerytura/renta" | inne, "revenue": przychód, "costs": koszty uzyskania, "social": składki społeczne pobrane, "advance": zaliczka na podatek pobrana } ],
  "health": składka zdrowotna pobrana (suma) albo 0,
  "capital": { "revenue": przychód, "costs": koszty } albo null (tylko PIT-8C),
  "form": symbol zeznania (np. "PIT-37", "PIT-28", "PIT-36L") albo null,
  "correction": true jeśli to korekta zeznania (cel złożenia "korekta zeznania", pole 2) albo UPO korekty, inaczej false,
  "filed_at": data złożenia/wysłania w formacie "RRRR-MM-DD" albo null,
  "ryczalt": { "revenue": przychód opodatkowany ryczałtem (np. z najmu), "advances": ryczałt wpłacony w roku } albo null (tylko PIT-28),
  "upo_number": numer referencyjny z UPO albo null,
  "tax_due": podatek należny z zeznania albo null,
  "to_pay": kwota do zapłaty z zeznania albo null,
  "refund": nadpłata do zwrotu z zeznania albo null,
  "total_revenue": łączny przychód wykazany w zeznaniu albo null,
  "summary": jedno krótkie zdanie po polsku, co to za dokument
}
Kwoty jako liczby w złotych z kropką dziesiętną (np. 1234.56). Wiersze PIT-11 z zerami pomiń.`

const num = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0
  if (typeof v === 'string') {
    const x = Number(v.replace(/\s|zł/g, '').replace(',', '.'))
    return Number.isFinite(x) ? Math.round(x * 100) / 100 : 0
  }
  return 0
}
const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : num(v))
const str = (v: unknown, max = 200): string | null => {
  if (typeof v !== 'string') return null
  const s = v.trim().slice(0, max)
  return s || null
}

/** Wyciąga obiekt JSON z odpowiedzi modelu i normalizuje pola. Nieznane wartości → bezpieczne domyślne. */
export function parsePersonalDoc(text: string, fallbackKind?: DocKind): DocExtract {
  let raw: Record<string, unknown> = {}
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start !== -1 && end > start) {
    try {
      raw = JSON.parse(text.slice(start, end + 1))
    } catch {
      raw = {}
    }
  }
  const kindRaw = String(raw.kind ?? '').toUpperCase().replace(/\s/g, '')
  const kind: DocKind = (DOC_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as DocKind) : fallbackKind ?? 'INNE'
  const yearN = Math.trunc(num(raw.year))
  const incomes = Array.isArray(raw.incomes)
    ? (raw.incomes as Record<string, unknown>[])
        .map(i => ({ label: str(i?.label, 80) ?? 'Przychód', revenue: num(i?.revenue), costs: num(i?.costs), social: num(i?.social), advance: num(i?.advance) }))
        .filter(i => i.revenue || i.costs || i.social || i.advance)
        .slice(0, 20)
    : []
  const cap = raw.capital as Record<string, unknown> | null | undefined
  return {
    kind,
    year: yearN >= 2000 && yearN <= 2100 ? yearN : null,
    payer_name: str(raw.payer_name),
    payer_nip: str(raw.payer_nip, 20)?.replace(/\D/g, '') || null,
    incomes,
    health: num(raw.health),
    capital: cap && typeof cap === 'object' ? { revenue: num(cap.revenue), costs: num(cap.costs) } : null,
    ryczalt: raw.ryczalt && typeof raw.ryczalt === 'object' ? { revenue: num((raw.ryczalt as Record<string, unknown>).revenue), advances: num((raw.ryczalt as Record<string, unknown>).advances) } : null,
    form: normalizeForm(raw.form),
    correction: raw.correction === true || raw.correction === 'true',
    filed_at: typeof raw.filed_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.filed_at.trim()) ? raw.filed_at.trim() : null,
    upo_number: str(raw.upo_number, 100),
    tax_due: numOrNull(raw.tax_due),
    to_pay: numOrNull(raw.to_pay),
    refund: numOrNull(raw.refund),
    total_revenue: numOrNull(raw.total_revenue),
    summary: str(raw.summary, 300),
  }
}

/** „pit 28” / „PIT28” / „PIT-28(25)” → „PIT-28”. */
export function normalizeForm(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const m = /PIT[\s_-]*(36L|37|36|38|39|28|DZ|OP|CFC|11A|11|8C|40A)/i.exec(v)
  return m ? `PIT-${m[1].toUpperCase()}` : str(v, 20)
}

/** Formularze, które liczymy w koncie prywatnym. */
export const PERSONAL_FORMS = ['PIT-37', 'PIT-36', 'PIT-38', 'PIT-28'] as const
export type PersonalFormId = (typeof PERSONAL_FORMS)[number]

export interface FormSuggestion {
  form: PersonalFormId | null
  /** formularz z dokumentów, gdy nie liczymy go w koncie prywatnym (np. PIT-36L, PIT-39) */
  detected: string | null
  reason: string
}

/**
 * Podpowiedź formularza na dany rok na podstawie wgranych dokumentów:
 * 1) ostatnie zeznanie lub UPO z poprzednich lat (ta sama forma co ostatnio),
 * 2) informacje za ten rok: PIT-8C → PIT-38, PIT-11 / PIT-11A / PIT-40A → PIT-37,
 * 3) brak danych → wybór z listy.
 */
export function suggestForm(docs: { kind: string; year: number | null; extracted: Partial<DocExtract> }[], year: number): FormSuggestion {
  const filed = docs
    .filter(d => (d.kind === 'ZEZNANIE' || d.kind === 'UPO') && d.extracted?.form && d.year && d.year <= year)
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
  const thisYear = docs.filter(d => d.year === year)
  const hasCapital = thisYear.some(d => d.kind === 'PIT-8C')
  const hasWork = thisYear.some(d => d.kind === 'PIT-11' || d.kind === 'PIT-11A' || d.kind === 'PIT-40A')
  if (filed.length) {
    const last = filed[0]
    const f = normalizeForm(last.extracted.form) ?? ''
    const when = last.year === year ? `za ${year}` : `za ${last.year}`
    if ((PERSONAL_FORMS as readonly string[]).includes(f)) return { form: f as PersonalFormId, detected: f, reason: `Twoje zeznanie ${when} to ${f}, więc proponujemy tę samą formę.` }
    return { form: hasWork ? 'PIT-37' : null, detected: f, reason: `Twoje zeznanie ${when} to ${f}. Tego formularza nie liczymy jeszcze w koncie prywatnym${f === 'PIT-36L' || f === 'PIT-28' ? ' (działalność rozliczasz w koncie firmowym)' : ''}.` }
  }
  if (hasCapital && !hasWork) return { form: 'PIT-38', detected: null, reason: `Masz PIT-8C za ${year}, więc zyski z giełdy rozliczasz w PIT-38.` }
  if (hasWork) return { form: 'PIT-37', detected: null, reason: `Masz PIT-11 za ${year}, więc proponujemy PIT-37.${hasCapital ? ' Do PIT-8C złóż dodatkowo PIT-38.' : ''}` }
  return { form: null, detected: null, reason: 'Nie znamy jeszcze Twoich dokumentów. Wgraj zeznanie z poprzedniego roku albo PIT-11, a podpowiemy formularz, albo wybierz go z listy.' }
}

/** Rodzaj dokumentu z nazwy pliku (podpowiedź, gdy AI nie rozpozna). */
export function kindFromFileName(name: string): DocKind | undefined {
  const s = name.toUpperCase().replace(/[\s_]/g, '-')
  if (/UPO/.test(s)) return 'UPO'
  if (/PIT-?11A/.test(s)) return 'PIT-11A'
  if (/PIT-?11/.test(s)) return 'PIT-11'
  if (/PIT-?8C/.test(s)) return 'PIT-8C'
  if (/PIT-?40A/.test(s)) return 'PIT-40A'
  if (/IFT-?1/.test(s)) return 'IFT-1'
  if (/PIT-?(37|36L?|38|28|39|DZ|OP)/.test(s)) return 'ZEZNANIE'
  return undefined
}

/** Źródła z PIT-11 danego roku → wiersze „Etat, zlecenia, dzieło” zeznania. */
export function incomesForReturn(docs: { kind: string; year: number | null; payer_name: string | null; extracted: Partial<DocExtract> }[], year: number) {
  return docs
    .filter(d => d.year === year && (d.kind === 'PIT-11' || d.kind === 'PIT-11A' || d.kind === 'PIT-40A'))
    .flatMap(d =>
      (d.extracted.incomes ?? []).map(i => ({
        payer: [d.payer_name, i.label].filter(Boolean).join(' · '),
        revenue: i.revenue,
        costs: i.costs,
        social: i.social,
        advance: i.advance,
      })),
    )
}

/** Suma PIT-8C danego roku → kapitały w PIT-38. */
export function capitalForReturn(docs: { kind: string; year: number | null; extracted: Partial<DocExtract> }[], year: number) {
  return docs
    .filter(d => d.year === year && d.kind === 'PIT-8C' && d.extracted.capital)
    .reduce((s, d) => ({ revenue: s.revenue + (d.extracted.capital?.revenue ?? 0), costs: s.costs + (d.extracted.capital?.costs ?? 0) }), { revenue: 0, costs: 0 })
}
