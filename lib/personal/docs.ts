/**
 * Dokumenty podatkowe osoby prywatnej: PIT-11 od pracodawcy/zleceniodawcy, PIT-11A (ZUS), PIT-8C (biuro maklerskie),
 * PIT-40A, IFT-1, UPO i poprzednie zeznania pobrane przez użytkownika z e-Urzędu Skarbowego.
 * Tu jest prompt dla AI i bezpieczne parsowanie odpowiedzi (bez zależności od serwera, do testów).
 */

export const DOC_KINDS = ['PIT-11', 'PIT-11A', 'PIT-8C', 'PIT-40A', 'IFT-1', 'ZESTAWIENIE', 'UPO', 'ZEZNANIE', 'INNE'] as const
export type DocKind = (typeof DOC_KINDS)[number]

export const DOC_KIND_LABELS: Record<DocKind, string> = {
  'PIT-11': 'PIT-11 (pracodawca, zlecenia, dzieło)',
  'PIT-11A': 'PIT-11A (emerytura, renta z ZUS)',
  'PIT-8C': 'PIT-8C (giełda, fundusze)',
  'PIT-40A': 'PIT-40A (rozliczenie przez ZUS)',
  'IFT-1': 'IFT-1 (dochody nierezydenta)',
  ZESTAWIENIE: 'Zestawienie roczne od brokera lub banku (akcje, dywidendy, odsetki, krypto)',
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
  /** PIT-28: przychód z ryczałtu (najem albo działalność), przychód wg stawek, odliczenia i wpłacony ryczałt */
  ryczalt: { revenue: number; advances: number; byRate?: Record<string, number>; social?: number; health?: number } | null
  /** KRS organizacji pożytku publicznego (1,5%) z zeznania */
  opp_krs: string | null
  /** odliczenia z zeznania (IKZE, darowizny, internet, rehabilitacja, termomodernizacja) */
  deductions: { ikze: number; donations: number; internet: number; rehabilitation: number; thermo: number } | null
  /** wersja odczytu (starsze odczytujemy ponownie, gdy dochodzą nowe pola) */
  extract_v: number
  /** zestawienie roczne od brokera / banku / giełdy krypto (kwoty w PLN, gdy dokument je podaje) */
  statement: BrokerStatement | null
  /** przychód z zeznania – potrzebny jako „kwota autoryzująca” przy wysyłce następnego zeznania */
  total_revenue: number | null
  summary: string | null
}

/** Podnieś, gdy odczyt zeznań dostaje nowe pola – starsze zeznania zostaną odczytane ponownie (raz). */
export const EXTRACT_VERSION = 2

export interface BrokerStatement {
  institution: string | null
  /** waluta kwot poniżej; „PLN”, gdy dokument podaje kwoty przeliczone na złote */
  currency: string
  foreign: boolean
  securities: { revenue: number; costs: number }
  dividends: { gross: number; taxPaid: number }
  interest: { gross: number; taxPaid: number }
  crypto: { revenue: number; costs: number }
}

export const PERSONAL_DOC_PROMPT = `Jesteś asystentem podatkowym. Odczytaj polski dokument podatkowy: informację od płatnika (PIT-11, PIT-11A, PIT-8C, PIT-40A, IFT-1), UPO (urzędowe poświadczenie odbioru) albo dowolne zeznanie lub informację roczną (PIT-37, PIT-36, PIT-36L, PIT-28, PIT-38, PIT-39, PIT-DZ, PIT-OP, PIT-CFC, z załącznikami PIT/O, PIT/D, PIT/ZG, PIT/B).
Może to być też roczne zestawienie od brokera, banku lub giełdy kryptowalut (np. raport podatkowy, "tax report", "annual statement", zestawienie zysków i strat, dywidend i odsetek) – wtedy "kind": "ZESTAWIENIE" i wypełnij "statement".
Rozpoznaj rodzaj sam, niezależnie od nazwy pliku. Dla zeznania i dla UPO zawsze podaj w "form" symbol zeznania (np. "PIT-28"). Rok to rok podatkowy, za który składa się zeznanie, a nie rok wysyłki.
Odpowiedz WYŁĄCZNIE jednym obiektem JSON bez komentarzy, w tym kształcie:
{
  "kind": "PIT-11" | "PIT-11A" | "PIT-8C" | "PIT-40A" | "IFT-1" | "ZESTAWIENIE" | "UPO" | "ZEZNANIE" | "INNE",
  "year": rok podatkowy (liczba) albo null,
  "payer_name": nazwa płatnika (pracodawca, ZUS, biuro maklerskie) albo null,
  "payer_nip": NIP płatnika (same cyfry) albo null,
  "incomes": [ { "label": "Umowa o pracę" | "Umowa zlecenia" | "Umowa o dzieło" | "Emerytura/renta" | inne, "revenue": przychód, "costs": koszty uzyskania, "social": składki społeczne pobrane, "advance": zaliczka na podatek pobrana } ],
  "health": składka zdrowotna pobrana (suma) albo 0,
  "capital": { "revenue": przychód, "costs": koszty } albo null (PIT-8C oraz zeznanie PIT-38: przychód i koszty z papierów wartościowych/pochodnych),
  "form": symbol zeznania (np. "PIT-37", "PIT-28", "PIT-36L") albo null,
  "correction": true jeśli to korekta zeznania (cel złożenia "korekta zeznania", pole 2) albo UPO korekty, inaczej false,
  "filed_at": data złożenia/wysłania w formacie "RRRR-MM-DD" albo null,
  "ryczalt": { "revenue": łączny przychód opodatkowany ryczałtem, "byRate": { "5.5": przychód, "8.5": przychód, "12": przychód, ... } (klucz = stawka w %, tylko niezerowe), "social": składki społeczne odliczone, "health": składka zdrowotna odliczona, "advances": ryczałt wpłacony w roku (suma zaliczek) } albo null (tylko PIT-28),
  "statement": tylko dla ZESTAWIENIE, inaczej null: {
    "institution": nazwa brokera/banku/giełdy,
    "currency": waluta kwot ("PLN", jeśli dokument podaje kwoty przeliczone na złote – wtedy użyj kwot w PLN),
    "foreign": true jeśli instytucja jest zagraniczna (nie wystawia PIT-8C),
    "securities": { "revenue": przychód ze sprzedaży akcji/ETF/obligacji/instrumentów pochodnych, "costs": koszty nabycia + prowizje },
    "dividends": { "gross": dywidendy brutto, "taxPaid": podatek pobrany u źródła },
    "interest": { "gross": odsetki brutto, "taxPaid": podatek pobrany },
    "crypto": { "revenue": przychód ze zbycia kryptowalut, "costs": koszty nabycia kryptowalut }
  },
  "opp_krs": numer KRS organizacji pożytku publicznego (1,5% podatku) z zeznania, same cyfry, albo null,
  "deductions": odliczenia wykazane w zeznaniu albo null: { "ikze": wpłaty na IKZE, "donations": darowizny, "internet": ulga internetowa, "rehabilitation": ulga rehabilitacyjna, "thermo": ulga termomodernizacyjna },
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

const RATE_KEYS = ['2', '3', '5.5', '8.5', '10', '12', '12.5', '14', '15', '17']
function parseRyczalt(v: unknown): DocExtract['ryczalt'] {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  const byRate: Record<string, number> = {}
  if (r.byRate && typeof r.byRate === 'object') {
    for (const [k, val] of Object.entries(r.byRate as Record<string, unknown>)) {
      const key = String(k).replace('%', '').replace(',', '.').trim()
      const amt = num(val)
      if (RATE_KEYS.includes(key) && amt > 0) byRate[key] = amt
    }
  }
  return {
    revenue: num(r.revenue),
    advances: num(r.advances),
    ...(Object.keys(byRate).length ? { byRate } : {}),
    ...(r.social !== undefined && r.social !== null ? { social: num(r.social) } : {}),
    ...(r.health !== undefined && r.health !== null ? { health: num(r.health) } : {}),
  }
}

function parseStatement(v: unknown): BrokerStatement | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, Record<string, unknown> | unknown>
  const pair = (o: unknown, a: string, b: string) => {
    const x = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>
    return [num(x[a]), num(x[b])] as const
  }
  const [sr, sc] = pair(r.securities, 'revenue', 'costs')
  const [dg, dt] = pair(r.dividends, 'gross', 'taxPaid')
  const [ig, it] = pair(r.interest, 'gross', 'taxPaid')
  const [cr, cc] = pair(r.crypto, 'revenue', 'costs')
  const cur = (str(r.currency, 8) ?? 'PLN').toUpperCase().replace(/[^A-Z]/g, '') || 'PLN'
  return {
    institution: str(r.institution, 120),
    currency: cur === 'ZL' || cur === 'ZLOTY' ? 'PLN' : cur,
    foreign: r.foreign === true || r.foreign === 'true',
    securities: { revenue: sr, costs: sc },
    dividends: { gross: dg, taxPaid: dt },
    interest: { gross: ig, taxPaid: it },
    crypto: { revenue: cr, costs: cc },
  }
}

/**
 * Suma zestawień od brokerów/banków danego roku do PIT-38 (tylko kwoty w PLN).
 * Polskie dywidendy i odsetki rozlicza płatnik, więc do PIT-38 idą tylko te z zagranicznych instytucji.
 */
export function statementsForReturn(docs: { kind: string; year: number | null; extracted: Partial<DocExtract> }[], year: number) {
  const out = { revenue: 0, costs: 0, cryptoRevenue: 0, cryptoCosts: 0, dividends: 0, dividendsTaxPaid: 0, count: 0, foreign: false, otherCurrency: [] as string[] }
  for (const d of docs) {
    const st = d.extracted?.statement
    if (d.year !== year || !st) continue
    if (st.currency !== 'PLN') {
      out.otherCurrency.push(`${st.institution ?? 'zestawienie'} (${st.currency})`)
      continue
    }
    out.count++
    out.revenue += st.securities.revenue
    out.costs += st.securities.costs
    out.cryptoRevenue += st.crypto.revenue
    out.cryptoCosts += st.crypto.costs
    if (st.foreign) {
      out.foreign = true
      out.dividends += st.dividends.gross + st.interest.gross
      out.dividendsTaxPaid += st.dividends.taxPaid + st.interest.taxPaid
    }
  }
  const r = (x: number) => Math.round(x * 100) / 100
  return { ...out, revenue: r(out.revenue), costs: r(out.costs), cryptoRevenue: r(out.cryptoRevenue), cryptoCosts: r(out.cryptoCosts), dividends: r(out.dividends), dividendsTaxPaid: r(out.dividendsTaxPaid) }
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
    ryczalt: parseRyczalt(raw.ryczalt),
    statement: parseStatement(raw.statement),
    opp_krs: (() => { const k = String(raw.opp_krs ?? '').replace(/\D/g, ''); return k.length >= 5 && k.length <= 10 ? k.padStart(10, '0') : null })(),
    deductions: (() => {
      const d = raw.deductions as Record<string, unknown> | null | undefined
      if (!d || typeof d !== 'object') return null
      const out = { ikze: num(d.ikze), donations: num(d.donations), internet: num(d.internet), rehabilitation: num(d.rehabilitation), thermo: num(d.thermo) }
      return Object.values(out).some(Boolean) ? out : null
    })(),
    extract_v: EXTRACT_VERSION,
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
  /** wszystkie liczone u nas formularze złożone w ostatnim roku (np. PIT-28 i PIT-38) */
  forms: PersonalFormId[]
}

/**
 * Podpowiedź formularza na dany rok na podstawie wgranych dokumentów:
 * 1) ostatnie zeznanie lub UPO z poprzednich lat (ta sama forma co ostatnio),
 * 2) informacje za ten rok: PIT-8C → PIT-38, PIT-11 / PIT-11A / PIT-40A → PIT-37,
 * 3) brak danych → wybór z listy.
 */
export function suggestForm(docs: { kind: string; year: number | null; extracted: Partial<DocExtract> }[], year: number): FormSuggestion {
  const filed = docs.filter(d => (d.kind === 'ZEZNANIE' || d.kind === 'UPO') && d.extracted?.form && d.year && d.year <= year)
  const thisYear = docs.filter(d => d.year === year)
  const hasCapital = thisYear.some(d => d.kind === 'PIT-8C' || !!d.extracted?.statement)
  const hasWork = thisYear.some(d => d.kind === 'PIT-11' || d.kind === 'PIT-11A' || d.kind === 'PIT-40A')
  if (filed.length) {
    const lastYear = Math.max(...filed.map(d => d.year ?? 0))
    const all = Array.from(new Set(filed.filter(d => d.year === lastYear).map(d => normalizeForm(d.extracted.form) ?? '').filter(Boolean)))
    const ours = all.filter(f => (PERSONAL_FORMS as readonly string[]).includes(f)) as PersonalFormId[]
    const other = all.filter(f => !ours.includes(f as PersonalFormId))
    const when = `za ${lastYear}`
    if (ours.length) {
      const list = ours.join(' i ')
      return {
        form: ours[0],
        forms: ours,
        detected: other[0] ?? null,
        reason: ours.length > 1
          ? `Za ${lastYear} złożyłeś ${list}, więc proponujemy te same formularze (każdy liczysz osobno).`
          : `Twoje zeznanie ${when} to ${list}, więc proponujemy tę samą formę.`,
      }
    }
    const f = other[0]
    return { form: hasWork ? 'PIT-37' : null, forms: hasWork ? ['PIT-37'] : [], detected: f, reason: `Twoje zeznanie ${when} to ${f}. Tego formularza nie liczymy jeszcze w koncie prywatnym${f === 'PIT-36L' ? ' (działalność rozliczasz w koncie firmowym)' : ''}.` }
  }
  if (hasCapital && !hasWork) return { form: 'PIT-38', forms: ['PIT-38'], detected: null, reason: `Masz PIT-8C albo zestawienie od brokera za ${year}, więc zyski z giełdy rozliczasz w PIT-38.` }
  if (hasWork) return { form: 'PIT-37', forms: hasCapital ? ['PIT-37', 'PIT-38'] : ['PIT-37'], detected: null, reason: `Masz PIT-11 za ${year}, więc proponujemy PIT-37.${hasCapital ? ' Do PIT-8C złóż dodatkowo PIT-38.' : ''}` }
  return { form: null, forms: [], detected: null, reason: 'Nie znamy jeszcze Twoich dokumentów. Wgraj zeznanie z poprzedniego roku albo PIT-11, a podpowiemy formularz, albo wybierz go z listy.' }
}

/** Kwoty do zeznania danego roku i formularza z wgranych dokumentów (złożone zeznanie ma pierwszeństwo przed informacjami od płatników). */
export function filedReturn<T extends { kind: string; year: number | null; extracted: Partial<DocExtract>; created_at?: string }>(docs: T[], year: number, form: string): T | null {
  return docs
    .filter(d => d.kind === 'ZEZNANIE' && d.year === year && normalizeForm(d.extracted?.form) === form)
    .sort((a, b) => Number(!!b.extracted.correction) - Number(!!a.extracted.correction) || String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))[0] ?? null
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
  if (/TAX-?REPORT|ANNUAL-?STATEMENT|RAPORT-?PODATK|ZESTAWIENIE|ACTIVITY-?STATEMENT/.test(s)) return 'ZESTAWIENIE'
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
