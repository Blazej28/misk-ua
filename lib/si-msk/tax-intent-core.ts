/**
 * Rozpoznawanie pytań o podatki i składki (ZUS, VAT, CIT, PIT, PPE…) oraz odpowiedź z danych.
 * Jeden mechanizm dla panelu (czat MiSKA) i WhatsAppa: „ZUS”, „Ile mam VAT?”, „Ile podatków mam do zapłaty?”,
 * „Ile CIT w tym miesiącu?”, „Ile ZUS we wszystkich moich firmach?”, „Ile VAT w firmie X?”.
 *
 * Bez zależności serwerowych (testowalne). Słowa i teksty kraju są w lib/si-msk/tax-locale.ts –
 * ten plik jest taki sam w wersjach PL, SK i UA.
 *
 * Zasada: kwoty WYŁĄCZNIE z tabeli tax_obligations (rozliczenia od księgowej). Gdy danych brak,
 * piszemy to wprost i podpowiadamy, jak przekazać pytanie księgowej – nigdy nie liczymy „na oko”.
 */

// ==================== NORMALIZACJA ====================

/** Małe litery, bez znaków diakrytycznych (ą→a, č→c, й→и), ł→l, interpunkcja → spacja. Działa też dla cyrylicy. */
export function normalizeTaxText(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ł/g, 'l')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Wzorzec całych słów: `words('zus', 'skladk\\p{L}*')`. Źródło też jest normalizowane,
 * więc w słownikach można pisać naturalnie („składk”, „податок”).
 */
export function words(...alts: string[]): RegExp {
  const src = alts.map(a => a.normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l')).join('|')
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${src})(?![\\p{L}\\p{N}])`, 'u')
}

// ==================== SŁOWNIK KRAJU ====================

export interface TaxKind {
  /** Klucz rodzaju, np. 'ZUS' */
  key: string
  /** Nazwa w odpowiedzi, np. „ZUS”, „DPH”, „ЄСВ” */
  label: string
  /** Typy w kolumnie tax_obligations.tax_type */
  dbTypes: string[]
  re: RegExp
}

export interface TaxTexts {
  /** Ogólne „podatki i składki” (pytanie bez konkretnego podatku) */
  allTaxes: string
  /** Nazwy typów z bazy w odpowiedzi */
  typeLabels: Record<string, string>
  toPay: string // „do zapłaty”
  paid: string
  partlyPaid: string
  overdue: string
  approved: string // „zatwierdzone przez księgową”
  waiting: string // „czeka na zatwierdzenie przez księgową”
  draftNoAmount: string // „księgowa jeszcze przygotowuje – kwota po zatwierdzeniu”
  dueWord: string // „termin”
  forPeriod: (p: string) => string // „za 11.2026”
  header: {
    open: (what: string, date: string) => string
    due: (what: string, monthName: string) => string
    period: (what: string, period: string) => string
    year: (what: string, year: string) => string
  }
  total: string // „Razem do zapłaty”
  totalAll: (n: number) => string // „Suma do zapłaty we wszystkich firmach (3)”
  withoutWaiting: string // „bez kwot czekających na zatwierdzenie”
  nothingOpen: string // „nic do zapłaty”
  lastSettled: string // „ostatnie rozliczenie”
  noData: string // „brak rozliczeń od księgowej”
  noDataNote: (what: string) => string // „Nie podaję kwoty, bo księgowa nie przekazała jeszcze rozliczenia …”
  forwardWhatsApp: (question: string) => string
  forwardApp: (url: string) => string
  noAccess: string
  noAccessCompany: (name: string) => string
  noCompanies: string
  loadError: string
  months: string[] // nazwy miesięcy (mianownik) do nagłówka
}

export interface TaxLocale {
  timeZone: string
  kinds: TaxKind[]
  /** Ogólne słowa o podatkach („podatki”, „dane”, „податки”) – wszystkie rodzaje naraz */
  general: RegExp
  /** Słowa pytania o kwotę / płatność („ile”, „do zapłaty”, „termin”) */
  ask: RegExp
  /** Pytania, na które odpowiada MiSKA, a nie zestawienie (przepisy, „dlaczego”, faktury, przychody…) */
  explain: RegExp
  /** „we wszystkich firmach” */
  allCompanies: RegExp
  thisMonth: RegExp
  nextMonth: RegExp
  prevMonth: RegExp
  /** Przyimek przed miesiącem oznaczający miesiąc płatności („w listopadzie”), a nie okres rozliczenia („za listopad”) */
  duePrep: RegExp
  /** 12 wzorców miesięcy (styczeń … grudzień) */
  monthRes: RegExp[]
  /** Typy pomijane przy pytaniu ogólnym (np. faktura za księgowość) */
  skipInGeneral: string[]
  money: (n: number) => string
  texts: TaxTexts
}

// ==================== ROZPOZNANIE ====================

export type TaxPeriod =
  | { mode: 'open' } // wszystko nieopłacone (domyślnie)
  | { mode: 'due'; month: string } // termin płatności w miesiącu RRRR-MM
  | { mode: 'period'; month: string } // rozliczenie za miesiąc RRRR-MM
  | { mode: 'year'; year: string }

export interface TaxIntent {
  /** Klucze rodzajów; puste = wszystkie podatki i składki */
  kinds: string[]
  /** Typy tax_obligations; null = wszystkie (bez skipInGeneral) */
  dbTypes: string[] | null
  period: TaxPeriod
  allCompanies: boolean
}

const MAX_SHORT_WORDS = 4

/**
 * Czy wiadomość pyta o podatki / składki do zapłaty. `today` = RRRR-MM-DD (strefa kraju).
 * Pojedyncze słowo („ZUS”, „VAT?”) i krótkie hasło („ZUS listopad”) wystarczą; dłuższe zdanie musi pytać
 * o kwotę lub płatność („ile”, „do zapłaty”, „termin”). Pytania o przepisy, „dlaczego”, faktury czy przychody
 * zostają dla MiSKI.
 */
export function detectTaxIntent(text: string, locale: TaxLocale, today: string): TaxIntent | null {
  const n = normalizeTaxText(text)
  if (!n) return null
  const kinds = locale.kinds.filter(k => k.re.test(n))
  const general = locale.general.test(n)
  if (!kinds.length && !general) return null
  if (locale.explain.test(n)) return null
  const count = n.split(' ').length
  if (count > MAX_SHORT_WORDS && !locale.ask.test(n)) return null
  const dbTypes = kinds.length ? [...new Set(kinds.flatMap(k => k.dbTypes))] : null
  return { kinds: kinds.map(k => k.key), dbTypes, period: parsePeriod(n, locale, today), allCompanies: locale.allCompanies.test(n) }
}

function addMonths(month: string, d: number): string {
  const [y, m] = month.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + d, 1))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`
}

export function parsePeriod(n: string, locale: TaxLocale, today: string): TaxPeriod {
  const cur = today.slice(0, 7)
  if (locale.thisMonth.test(n)) return { mode: 'due', month: cur }
  if (locale.nextMonth.test(n)) return { mode: 'due', month: addMonths(cur, 1) }
  if (locale.prevMonth.test(n)) return { mode: 'period', month: addMonths(cur, -1) }
  const yearM = n.match(/(?<!\d)(20\d\d)(?!\d)/)
  for (let i = 0; i < 12; i++) {
    const m = locale.monthRes[i].exec(n)
    if (!m) continue
    const curY = Number(today.slice(0, 4))
    const y = yearM ? Number(yearM[1]) : i + 1 > Number(today.slice(5, 7)) ? curY - 1 : curY
    const month = `${y}-${String(i + 1).padStart(2, '0')}`
    const before = n.slice(0, m.index).trim().split(' ').pop() ?? ''
    return locale.duePrep.test(before) ? { mode: 'due', month } : { mode: 'period', month }
  }
  if (yearM) return { mode: 'year', year: yearM[1] }
  return { mode: 'open' }
}

// ==================== ODPOWIEDŹ ====================

export interface TaxRow {
  company_id: string
  tax_type: string
  month: string
  amount: number | null
  paid_amount: number | null
  due_date: string | null
  status: string | null
  approved: boolean | null
  sent_at: string | null
}

export interface TaxCompany {
  id: string
  name: string
}

/** Czy wiersz pasuje do rodzaju i okresu z pytania. */
export function rowMatches(r: TaxRow, intent: TaxIntent, locale: TaxLocale): boolean {
  if (intent.dbTypes ? !intent.dbTypes.includes(r.tax_type) : locale.skipInGeneral.includes(r.tax_type)) return false
  const p = intent.period
  if (p.mode === 'due') return (r.due_date ?? '').slice(0, 7) === p.month
  if (p.mode === 'period') return (r.month ?? '').slice(0, 7) === p.month
  if (p.mode === 'year') return (r.month ?? '').startsWith(p.year)
  return true
}

const isApproved = (r: TaxRow) => !!r.sent_at || !!r.approved
const left = (r: TaxRow) => Math.max(0, Number(r.amount || 0) - Number(r.paid_amount || 0))
const isPaid = (r: TaxRow) => r.status === 'paid' || (Number(r.amount || 0) > 0 && left(r) === 0)
const fmtDate = (d: string | null) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '–')
const fmtPeriod = (m: string) => (/^\d{4}-\d{2}/.test(m) ? `${m.slice(5, 7)}.${m.slice(0, 4)}` : m)

function rowLine(r: TaxRow, locale: TaxLocale, today: string, showDraftAmounts: boolean): string {
  const t = locale.texts
  const name = `${t.typeLabels[r.tax_type] ?? r.tax_type} ${t.forPeriod(fmtPeriod(r.month))}`
  if (!isApproved(r) && !showDraftAmounts) return `- ${name}: ${t.draftNoAmount}`
  const paid = isPaid(r)
  const late = !paid && (r.status === 'overdue' || (!!r.due_date && r.due_date.slice(0, 10) < today))
  const state = paid ? t.paid : r.status === 'partially_paid' ? t.partlyPaid : late ? t.overdue : t.toPay
  const amount = paid ? Number(r.amount || 0) : left(r)
  return `- ${name}: ${locale.money(amount)}, ${t.dueWord} ${fmtDate(r.due_date)}, ${state} – ${isApproved(r) ? t.approved : t.waiting}`
}

export interface TaxAnswerInput {
  intent: TaxIntent
  locale: TaxLocale
  today: string
  companies: TaxCompany[]
  /** Wiersze tax_obligations tych firm (dowolny zakres – filtr robi ta funkcja) */
  rows: TaxRow[]
  /** Księgowa / superadmin widzą kwoty szkiców; klient tylko informację, że rozliczenie jest w przygotowaniu */
  showDraftAmounts: boolean
  channel: 'app' | 'whatsapp'
  question: string
  appUrl: string
}

export interface TaxAnswer {
  text: string
  /** true, gdy dla co najmniej jednej firmy nie ma żadnych danych w pytanym zakresie */
  missing: boolean
}

/** Zestawienie: każda firma osobno, przy kilku firmach suma; brak danych = jasna informacja i przekazanie do księgowej. */
export function buildTaxAnswer(input: TaxAnswerInput): TaxAnswer {
  const { intent, locale, today, companies, channel } = input
  const t = locale.texts
  const what = intent.kinds.length
    ? intent.kinds.map(k => locale.kinds.find(x => x.key === k)?.label ?? k).join(', ')
    : t.allTaxes
  const p = intent.period
  const header =
    p.mode === 'due'
      ? t.header.due(what, `${t.months[Number(p.month.slice(5, 7)) - 1]} ${p.month.slice(0, 4)}`)
      : p.mode === 'period'
        ? t.header.period(what, fmtPeriod(p.month))
        : p.mode === 'year'
          ? t.header.year(what, p.year)
          : t.header.open(what, fmtDate(today))

  const multi = companies.length > 1
  const blocks: string[] = []
  let grand = 0
  let anyWaiting = false
  let missing = false
  for (const c of companies) {
    const all = input.rows.filter(r => r.company_id === c.id && rowMatches(r, intent, locale))
    const sorted = [...all].sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? '') || a.tax_type.localeCompare(b.tax_type))
    // Domyślnie: tylko to, co jeszcze do zapłaty (i rozliczenia w przygotowaniu)
    const shown = p.mode === 'open' ? sorted.filter(r => !isPaid(r)) : sorted
    const lines = shown.map(r => rowLine(r, locale, today, input.showDraftAmounts))
    const sum = shown.filter(r => isApproved(r) && !isPaid(r)).reduce((s, r) => s + left(r), 0)
    if (shown.some(r => !isApproved(r))) anyWaiting = true
    grand += sum
    if (!lines.length) {
      if (p.mode === 'open' && sorted.length) {
        // Wszystko zapłacone: pokazujemy ostatnie rozliczenie każdego rodzaju (z danych, nie z głowy)
        const last = new Map<string, TaxRow>()
        for (const r of [...sorted].sort((a, b) => b.month.localeCompare(a.month))) if (!last.has(r.tax_type)) last.set(r.tax_type, r)
        lines.push(`- ${t.nothingOpen}. ${t.lastSettled}:`, ...[...last.values()].slice(0, 4).map(r => '  ' + rowLine(r, locale, today, input.showDraftAmounts)))
      } else {
        missing = true
        lines.push(`- ${t.noData}`)
      }
    } else if (shown.length > 1 || multi) {
      lines.push(`${t.total}: ${locale.money(sum)}`)
    }
    blocks.push(multi ? `${channel === 'whatsapp' ? '*' : '**'}${c.name}${channel === 'whatsapp' ? '*' : '**'}\n${lines.join('\n')}` : `${c.name}:\n${lines.join('\n')}`)
  }

  const out = [header, '', blocks.join('\n\n')]
  if (multi) out.push('', `${t.totalAll(companies.length)}: ${locale.money(grand)}${anyWaiting ? ` (${t.withoutWaiting})` : ''}`)
  if (missing) {
    out.push('', t.noDataNote(what))
    out.push(channel === 'whatsapp' ? t.forwardWhatsApp(input.question.trim().slice(0, 300)) : t.forwardApp(`${input.appUrl}/messages`))
  }
  return { text: out.join('\n').trim(), missing }
}

/** Zakres miesięcy (kolumna month) do pobrania z bazy dla pytania – z zapasem na „ostatnie rozliczenie”. */
export function monthRange(intent: TaxIntent, today: string): { from: string; to: string } {
  const p = intent.period
  if (p.mode === 'period') return { from: p.month, to: p.month }
  if (p.mode === 'year') return { from: `${p.year}-01`, to: `${p.year}-12` }
  if (p.mode === 'due') return { from: addMonths(p.month, -4), to: p.month }
  return { from: addMonths(today.slice(0, 7), -24), to: addMonths(today.slice(0, 7), 1) }
}

/** Dzisiejsza data RRRR-MM-DD w strefie kraju. */
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}
