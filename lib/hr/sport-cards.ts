/**
 * Karty sportowe pracowników (Multisport i podobne): słowniki i rozliczenie miesiąca.
 *
 * Skutki podatkowe (stan na 12.2026, do sprawdzenia przez księgową przy każdej liście płac):
 * - karta opłacana ze środków firmy: część płacona przez firmę to przychód pracownika ze stosunku pracy
 *   (art. 12 ust. 1 ustawy o PIT) – podlega PIT i składkom ZUS,
 * - karta z ZFŚS: przychód w PIT (zwolnienie z art. 21 ust. 1 pkt 67 do rocznego limitu świadczeń z funduszu),
 *   bez składek ZUS (§ 2 ust. 1 pkt 19 rozporządzenia w sprawie podstawy wymiaru składek),
 * - karta opłacana w całości przez pracownika: brak przychodu, cała cena to potrącenie z wynagrodzenia.
 * Karta osoby towarzyszącej albo dziecka opłacona przez firmę to też przychód pracownika.
 */

import { round2 } from '@/lib/utils'

export type SportCardHolder = 'employee' | 'companion' | 'child' | 'senior'
export type SportCardFunding = 'company' | 'zfss' | 'employee'

export interface SportCard {
  id: string
  employee_id: string | null
  worker_id: string | null
  person_name: string
  provider: string
  variant: string | null
  holder: SportCardHolder
  holder_name: string | null
  card_number: string | null
  valid_from: string
  valid_to: string | null
  monthly_price: number
  employee_share: number
  funding: SportCardFunding
  notes: string | null
}

export const SPORT_CARD_PROVIDERS: { name: string; variants: string[] }[] = [
  { name: 'Multisport', variants: ['Plus', 'Classic', 'Active', 'Light', 'Kids', 'Kids Aqua', 'Senior', 'Student'] },
  { name: 'Medicover Sport', variants: ['Standard', 'Premium', 'Kids'] },
  { name: 'PZU Sport', variants: ['Standard', 'Premium', 'Dziecko'] },
  { name: 'FitProfit', variants: ['Standard', 'Premium', 'Kids'] },
  { name: 'Inna karta', variants: [] },
]

export const SPORT_CARD_HOLDERS: Record<SportCardHolder, string> = {
  employee: 'Pracownik',
  companion: 'Osoba towarzysząca',
  child: 'Dziecko',
  senior: 'Senior',
}

export const SPORT_CARD_FUNDING: Record<SportCardFunding, { label: string; hint: string }> = {
  company: {
    label: 'Firma (środki obrotowe)',
    hint: 'Część płacona przez firmę to przychód pracownika: PIT i składki ZUS.',
  },
  zfss: {
    label: 'ZFŚS (fundusz socjalny)',
    hint: 'Bez składek ZUS. PIT zwolniony do rocznego limitu świadczeń z ZFŚS (art. 21 ust. 1 pkt 67), nadwyżka opodatkowana.',
  },
  employee: {
    label: 'W całości pracownik',
    hint: 'Brak przychodu pracownika. Cała cena karty to potrącenie z wynagrodzenia.',
  },
}

/** Pierwszy i ostatni dzień miesiąca „RRRR-MM”. */
export function monthBounds(month: string): { start: string; end: string } {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, '0')}` }
}

/** Czy karta obowiązuje choćby jeden dzień w miesiącu. */
export function activeInMonth(card: Pick<SportCard, 'valid_from' | 'valid_to'>, month: string): boolean {
  const { start, end } = monthBounds(month)
  return card.valid_from <= end && (!card.valid_to || card.valid_to >= start)
}

/** Stan karty na dzień: aktywna, zaplanowana (od przyszłej daty) albo zakończona. */
export function cardStatus(
  card: Pick<SportCard, 'valid_from' | 'valid_to'>,
  today: string,
): 'active' | 'planned' | 'ended' {
  if (card.valid_from > today) return 'planned'
  if (card.valid_to && card.valid_to < today) return 'ended'
  return 'active'
}

export interface SportCardMonthRow {
  key: string
  person_name: string
  employee_id: string | null
  worker_id: string | null
  cards: number
  /** Łączna cena kart w miesiącu. */
  price: number
  /** Ile płaci firma (albo ZFŚS). */
  employer: number
  /** Potrącenie z wynagrodzenia pracownika. */
  deduction: number
  /** Przychód pracownika: PIT i ZUS (karta ze środków firmy). */
  incomeZus: number
  /** Przychód z ZFŚS: PIT z możliwym zwolnieniem do limitu, bez ZUS. */
  incomeZfss: number
}

/** Rozliczenie miesiąca: na osobę (pracownika) suma kart, potrąceń i przychodu do listy płac. */
export function monthSummary(cards: SportCard[], month: string) {
  const byPerson = new Map<string, SportCardMonthRow>()
  for (const c of cards) {
    if (!activeInMonth(c, month)) continue
    const key = c.employee_id ? `e:${c.employee_id}` : c.worker_id ? `w:${c.worker_id}` : `n:${c.person_name}`
    const row = byPerson.get(key) ?? {
      key,
      person_name: c.person_name,
      employee_id: c.employee_id,
      worker_id: c.worker_id,
      cards: 0,
      price: 0,
      employer: 0,
      deduction: 0,
      incomeZus: 0,
      incomeZfss: 0,
    }
    const price = Number(c.monthly_price) || 0
    const deduction = c.funding === 'employee' ? price : Math.min(Number(c.employee_share) || 0, price)
    const employer = round2(price - deduction)
    row.cards += 1
    row.price = round2(row.price + price)
    row.deduction = round2(row.deduction + deduction)
    row.employer = round2(row.employer + employer)
    if (c.funding === 'company') row.incomeZus = round2(row.incomeZus + employer)
    if (c.funding === 'zfss') row.incomeZfss = round2(row.incomeZfss + employer)
    byPerson.set(key, row)
  }
  const rows = [...byPerson.values()].sort((a, b) => a.person_name.localeCompare(b.person_name, 'pl'))
  const sum = (k: keyof Omit<SportCardMonthRow, 'key' | 'person_name' | 'employee_id' | 'worker_id'>) =>
    round2(rows.reduce((a, r) => a + r[k], 0))
  return {
    rows,
    totals: {
      cards: sum('cards'),
      price: sum('price'),
      employer: sum('employer'),
      deduction: sum('deduction'),
      incomeZus: sum('incomeZus'),
      incomeZfss: sum('incomeZfss'),
    },
  }
}

/** Liczba kart aktywnych na dzień według dostawcy i wariantu (np. „Multisport Plus: 4”). */
export function countByType(cards: SportCard[], today: string): { type: string; count: number }[] {
  const m = new Map<string, number>()
  for (const c of cards) {
    if (cardStatus(c, today) !== 'active') continue
    const type = [c.provider, c.variant].filter(Boolean).join(' ')
    m.set(type, (m.get(type) ?? 0) + 1)
  }
  return [...m.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count)
}

/**
 * Roczne zwolnienie z PIT świadczeń z ZFŚS (art. 21 ust. 1 pkt 67 ustawy o PIT) – 1000 zł w 2026 r.
 * Limit obejmuje wszystkie świadczenia rzeczowe i pieniężne z funduszu w roku, nie tylko karty.
 */
export const ZFSS_PIT_EXEMPT_LIMIT = 1000

export interface PayrollSportCard {
  incomeZus: number
  incomeZfss: number
  /** część przychodu z ZFŚS zwolniona z PIT w tym miesiącu */
  zfssExempt: number
  incomeZfssTaxable: number
  deduction: number
}

/**
 * Karta sportowa pracownika na liście płac za miesiąc: przychód ze środków firmy (ZUS i PIT), przychód z ZFŚS
 * (zwolniony z PIT do rocznego limitu, liczonego z wcześniejszych list w roku) i potrącenie z wynagrodzenia.
 */
export function payrollSportCard(
  cards: SportCard[],
  employeeId: string,
  month: string,
  zfssExemptUsedInYear: number,
): PayrollSportCard | null {
  const row = monthSummary(
    cards.filter(c => c.employee_id === employeeId),
    month,
  ).rows[0]
  if (!row) return null
  const zfssExempt = round2(Math.min(row.incomeZfss, Math.max(0, ZFSS_PIT_EXEMPT_LIMIT - zfssExemptUsedInYear)))
  return {
    incomeZus: row.incomeZus,
    incomeZfss: row.incomeZfss,
    zfssExempt,
    incomeZfssTaxable: round2(row.incomeZfss - zfssExempt),
    deduction: row.deduction,
  }
}
