/**
 * Podpowiedź kodu tytułu ubezpieczenia właściciela JDG na dany miesiąc (stan przepisów 2026):
 * - 05 40 ulga na start: 6 pełnych miesięcy kalendarzowych od rozpoczęcia działalności, tylko zdrowotna,
 * - 05 70 preferencyjny: kolejne 24 pełne miesiące (podstawa 30% minimalnego wynagrodzenia, w 2026 r. 1441,80 zł),
 * - 05 90 Mały ZUS Plus: przychód z poprzedniego roku do 120 000 zł (proporcjonalnie, gdy działalność trwała krócej),
 *   działalność w poprzednim roku co najmniej 60 dni, najwyżej 36 miesięcy w ciągu 60 miesięcy działalności,
 *   podstawa 50% przeciętnego miesięcznego dochodu z poprzedniego roku, od 1441,80 do 5652 zł (2026),
 * - 05 10 pełny ZUS: podstawa 60% prognozowanego przeciętnego wynagrodzenia (2026: 5652 zł).
 * Zmiana kodu = wyrejestrowanie ZWUA ze starym kodem i zgłoszenie ZUA (przy uldze na start ZZA) z nowym w ciągu 7 dni.
 * Czysty moduł – dane podaje API (data rozpoczęcia, przychód i dochód z KPiR za poprzedni rok).
 */
import { APP_LOCALE } from '@/lib/country'
import type { TitleCode } from '@/lib/zus/kedu'
import { round2 } from '@/lib/utils'

export const MZP_REVENUE_LIMIT = 120_000
export const MZP_MIN_DAYS = 60

export interface TitleCodeAdviceInput {
  /** okres deklaracji YYYY-MM */
  month: string
  /** kod wybrany teraz w oknie */
  current: TitleCode
  /** data rozpoczęcia działalności YYYY-MM-DD */
  businessStart: string | null
  /** czy właściciel korzystał z ulgi na start (w KPiR albo wcześniej wybrany kod 05 40) */
  usedUlga: boolean
  /** przychód i dochód z KPiR / ewidencji za poprzedni rok (null = brak ksiąg) */
  prevYear: { revenue: number; income: number } | null
  /** forma opodatkowania – przy ryczałcie dochód do Małego ZUS Plus liczy się inaczej, bez szacunku podstawy */
  taxForm: 'skala' | 'liniowy' | 'ryczalt' | null
  params: { prefBase: number; bigBase: number }
  /** ile miesięcy Małego ZUS Plus zostało (z licznika po weryfikacji); 0 = limit wykorzystany */
  mzpLeft?: number | null
}

export interface TitleCodeAdvice {
  /** kod, który według danych powinien być w tym miesiącu (null = nie wiadomo) */
  expected: TitleCode | null
  /** krótko, dlaczego */
  reason: string
  /** ostatni miesiąc ulgi na start i okresu preferencyjnego (YYYY-MM), gdy znana data rozpoczęcia */
  ulgaLast: string | null
  prefLast: string | null
  /** Mały ZUS Plus w roku miesiąca */
  mzp: {
    eligible: boolean | null
    limit: number | null
    revenue: number | null
    baseEstimate: number | null
    note: string
  } | null
  /** gdy wybrany kod różni się od oczekiwanego – co zrobić */
  change: string | null
}

const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  const i = y * 12 + (m - 1) + n
  return ym(Math.floor(i / 12), (i % 12) + 1)
}
const fmt = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmtMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return `${String(m).padStart(2, '0')}.${y}`
}
const CODE_LABEL: Record<TitleCode, string> = {
  '0510': '05 10 (pełny ZUS)',
  '0570': '05 70 (preferencyjny)',
  '0590': '05 90 (Mały ZUS Plus)',
  '0540': '05 40 (ulga na start)',
}

/** Okresy ulgi na start i preferencyjnego ZUS z daty rozpoczęcia. */
export function startPeriods(
  businessStart: string,
  usedUlga: boolean,
): { firstFull: string; ulgaLast: string | null; prefLast: string } {
  const [y, m, d] = businessStart.split('-').map(Number)
  const startMonth = ym(y, m)
  const firstFull = d === 1 ? startMonth : addMonths(startMonth, 1)
  if (usedUlga) {
    const ulgaLast = addMonths(firstFull, 5)
    return { firstFull, ulgaLast, prefLast: addMonths(ulgaLast, 24) }
  }
  return { firstFull, ulgaLast: null, prefLast: addMonths(firstFull, 23) }
}

/** Dni działalności w roku (od daty rozpoczęcia albo od 1 stycznia). */
function daysActiveIn(year: number, businessStart: string | null): number {
  const yearDays = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000
  if (!businessStart) return yearDays
  const s = Date.parse(`${businessStart}T00:00:00Z`)
  const from = Math.max(s, Date.UTC(year, 0, 1))
  const to = Date.UTC(year + 1, 0, 1)
  return Math.max(0, Math.round((to - from) / 86_400_000))
}

export function adviseTitleCode(a: TitleCodeAdviceInput): TitleCodeAdvice {
  const year = Number(a.month.slice(0, 4))
  const periods = a.businessStart ? startPeriods(a.businessStart, a.usedUlga) : null

  // Mały ZUS Plus – warunki z poprzedniego roku
  let mzp: TitleCodeAdvice['mzp'] = null
  const prev = year - 1
  const days = daysActiveIn(prev, a.businessStart)
  const yearDays = (Date.UTC(prev + 1, 0, 1) - Date.UTC(prev, 0, 1)) / 86_400_000
  if (days < MZP_MIN_DAYS) {
    mzp = {
      eligible: false,
      limit: null,
      revenue: a.prevYear?.revenue ?? null,
      baseEstimate: null,
      note: `W ${prev} r. działalność trwała krócej niż ${MZP_MIN_DAYS} dni – Mały ZUS Plus dopiero od kolejnego roku.`,
    }
  } else if (a.prevYear) {
    const limit = round2((MZP_REVENUE_LIMIT * days) / yearDays)
    const eligible = a.prevYear.revenue <= limit
    let baseEstimate: number | null = null
    if (eligible && a.taxForm !== 'ryczalt') {
      const months = (12 * days) / yearDays
      baseEstimate = round2(
        Math.min(a.params.bigBase, Math.max(a.params.prefBase, (0.5 * Math.max(0, a.prevYear.income)) / months)),
      )
    }
    mzp = {
      eligible,
      limit,
      revenue: round2(a.prevYear.revenue),
      baseEstimate,
      note: eligible
        ? `Przychód za ${prev} r. ${fmt(a.prevYear.revenue)} zł ≤ limit ${fmt(limit)} zł – można płacić Mały ZUS Plus (05 90), o ile nie wykorzystano już 36 miesięcy w ciągu ostatnich 60.`
        : `Przychód za ${prev} r. ${fmt(a.prevYear.revenue)} zł > limit ${fmt(limit)} zł – Mały ZUS Plus w ${year} r. nie przysługuje.`,
    }
  }

  if (a.mzpLeft === 0) {
    mzp = {
      eligible: false,
      limit: mzp?.limit ?? null,
      revenue: mzp?.revenue ?? null,
      baseEstimate: null,
      note: `Limit ${36} miesięcy Małego ZUS Plus jest wykorzystany (licznik w tym oknie) – dalej pełny ZUS.`,
    }
  }

  let expected: TitleCode | null = null
  let reason = ''
  if (periods && a.businessStart && a.month < a.businessStart.slice(0, 7)) {
    reason = `Działalność rozpoczęta ${a.businessStart} – po tym miesiącu.`
  } else if (periods) {
    if (periods.ulgaLast && a.month <= periods.ulgaLast) {
      expected = '0540'
      reason = `Ulga na start do ${fmtMonth(periods.ulgaLast)} (6 pełnych miesięcy od rozpoczęcia ${a.businessStart}).`
    } else if (a.month <= periods.prefLast) {
      expected = '0570'
      reason = `Preferencyjny ZUS do ${fmtMonth(periods.prefLast)} (24 pełne miesiące${periods.ulgaLast ? ' po uldze na start' : ' od rozpoczęcia'}).`
    } else {
      expected = mzp?.eligible ? '0590' : '0510'
      reason = `Preferencyjny ZUS skończył się w ${fmtMonth(periods.prefLast)}.${mzp?.eligible ? ' Przysługuje Mały ZUS Plus.' : ''}`
    }
  } else if (a.current === '0590' && mzp?.eligible === false) {
    expected = '0510'
    reason = mzp.note
  } else if (a.current === '0510' && mzp?.eligible) {
    expected = '0590'
    reason = 'Przychód z poprzedniego roku mieści się w limicie Małego ZUS Plus.'
  }

  let change: string | null = null
  if (expected && expected !== a.current) {
    // pełny ZUS zamiast Małego ZUS Plus albo preferencyjnego to wybór właściciela, nie błąd
    const voluntary = a.current === '0510' && (expected === '0590' || expected === '0570')
    change = voluntary
      ? `Można przejść na ${CODE_LABEL[expected]} – niższe składki. Wymaga ZWUA z kodem 05 10 i ZUA z kodem ${expected.slice(0, 2)} ${expected.slice(2)}${expected === '0590' ? ' (na początek roku do 31 stycznia)' : ''}.`
      : `Według danych w ${fmtMonth(a.month)} powinien być kod ${CODE_LABEL[expected]}, a wybrany jest ${CODE_LABEL[a.current]}. Po zmianie złóż w ePłatniku w ciągu 7 dni ZWUA ze starym kodem i ${a.current === '0540' ? 'ZUA' : expected === '0540' ? 'ZZA' : 'ZUA'} z nowym.`
  }

  return { expected, reason, ulgaLast: periods?.ulgaLast ?? null, prefLast: periods?.prefLast ?? null, mzp, change }
}
