import { computePitAdvances, ownerHealth, type PitForm, type PitPeriodResult } from '@/lib/pit/advances'
import { healthRyczaltAmounts, pitParams, pitParamsForMonth } from '@/lib/pit/params'
import { socialZus, zusParams, type ZusVariant } from '@/lib/settlement/zus'
import type { KpirBook } from './book'
import { round2 } from '@/lib/utils'

/**
 * Zaliczki PIT firmy za rok z księgi (KPiR / ewidencji przychodów) i ustawień PIT.
 * Składki społeczne: wg wariantu ZUS z ustawień, odliczane w miesiącu, za który są należne.
 * Składka zdrowotna: skala i liniowy od dochodu z poprzedniego miesiąca, ryczałt wg przychodu od początku roku.
 */

export interface PitMonthView {
  month: number
  revenue: number
  costs: number
  income: number
  social: number
  /** składki do odliczenia: ryczałt bez Funduszu Pracy (art. 11 ust. 1 ustawy o ryczałcie, art. 26 ust. 1 pkt 2 PIT) */
  socialDeduct: number
  health: number
  healthNote: string | null
}

export interface PitYearView {
  form: PitForm | null
  formNote: string | null
  /** parametry niepotwierdzone (np. zdrowotna na ryczałcie bez komunikatu GUS) – kwoty są symulacją */
  paramNotes: string[]
  months: PitMonthView[]
  periods: PitPeriodResult[]
  totals: {
    revenue: number
    costs: number
    income: number
    social: number
    socialDeduct: number
    health: number
    advances: number
  }
}

export function pitFormOf(taxForm: string | null | undefined): PitForm | null {
  return taxForm === 'skala' || taxForm === 'liniowy' || taxForm === 'ryczalt' ? taxForm : null
}

/**
 * Wariant ZUS właściciela w miesiącu albo null, gdy działalność jeszcze nie ruszyła (składki nie są należne, więc nie
 * ma czego odliczyć – art. 26 ust. 1 pkt 2 ustawy o PIT). Ulga na start trwa 6 pełnych miesięcy (art. 18 Prawa
 * przedsiębiorców), po niej składki preferencyjne przez 24 pełne miesiące (art. 18a ustawy o systemie ubezpieczeń
 * społecznych), potem pełne. Bez daty rozpoczęcia składki liczymy od pierwszego miesiąca z zapisami w księdze.
 */
export function zusVariantInMonth(
  variant: ZusVariant,
  year: number,
  month: number,
  start: string | null,
  firstActive = 1,
): ZusVariant | null {
  if (!start) return month < firstActive ? null : variant
  const [sy, sm, sd] = start.split('-').map(Number)
  const passed = (year - sy) * 12 + (month - sm)
  if (passed < 0) return null
  if (variant !== 'ulga_na_start') return variant
  // Niepełny pierwszy miesiąc nie wlicza się do okresu ulgi
  const full = passed - (sd > 1 ? 1 : 0)
  return full < 6 ? 'ulga_na_start' : full < 30 ? 'preferencyjny' : 'duzy'
}

export function computePitYear(book: KpirBook): PitYearView {
  const s = book.settings
  const form = pitFormOf(book.company.tax_form)
  const p = pitParams(book.year)
  const share = s.income_share > 0 && s.income_share <= 100 ? s.income_share / 100 : 1
  const socialOf = (variant: ZusVariant) =>
    socialZus(
      {
        variant,
        sickness: !!s.zus_sickness,
        // Własna podstawa dotyczy wariantu z ustawień, nie tego, który wynika z upływu ulgi
        baseOverride: variant === s.zus_variant ? s.zus_base_override : null,
        accidentRate: s.zus_accident_rate,
      },
      zusParams(book.year),
    )
  const firstActive = book.months.find(m => m.revenue || m.costs)?.month ?? 1
  const start = book.businessStart ?? null
  const months: PitMonthView[] = []
  let revToDate = 0
  let prevIncome = 0
  let prevSocial = 0
  let insuranceToDate = 0
  for (const m of book.months) {
    const variant = zusVariantInMonth((s.zus_variant as ZusVariant) || 'duzy', book.year, m.month, start, firstActive)
    const z = variant ? socialOf(variant) : null
    const social = z?.social ?? 0
    const insurance = z ? round2(z.social - z.fp) : 0
    insuranceToDate = round2(insuranceToDate + insurance)
    revToDate += m.revenue
    const income = round2(m.revenue - m.costs)
    const health =
      form && variant
        ? ownerHealth(
            form,
            m.month === 1 ? 0 : round2(prevIncome * share),
            m.month === 1 ? 0 : prevSocial,
            // art. 81 ust. 2g ustawy zdrowotnej: przychód pomniejszony o składki społeczne; w spółce cywilnej udział wspólnika
            Math.max(0, round2(revToDate * share - insuranceToDate)),
            pitParamsForMonth(book.year, m.month),
          )
        : 0
    months.push({
      month: m.month,
      revenue: m.revenue,
      costs: m.costs,
      income,
      social,
      socialDeduct: form === 'ryczalt' ? insurance : social,
      health,
      healthNote:
        m.month === 1 && form !== 'ryczalt'
          ? 'Styczeń: składka od dochodu z grudnia poprzedniego roku; przyjęto minimum, sprawdź'
          : null,
    })
    prevIncome = income
    prevSocial = social
  }
  const periods = form
    ? computePitAdvances(
        book.year,
        book.months.map((m, i) => ({
          month: m.month,
          revenue: m.revenue,
          costs: m.costs,
          revenueByRate: m.byRate,
          social: months[i].socialDeduct,
          health: months[i].health,
        })),
        {
          form,
          period: s.settlement_period === 'quarterly' ? 'quarterly' : 'monthly',
          share: (s.income_share ?? 100) / 100,
          lossDeduction: s.loss_deduction ?? 0,
          deductSocial: s.zus_deduct !== false,
        },
        p,
      )
    : []
  const sum = (k: keyof PitMonthView) => round2(months.reduce((a, m) => a + (Number(m[k]) || 0), 0))
  const paramNotes: string[] = []
  if (form && !start && firstActive > 1)
    paramNotes.push(
      `Nie znamy daty rozpoczęcia działalności, więc składki ZUS właściciela odliczamy od ${String(firstActive).padStart(2, '0')}.${book.year}, czyli od pierwszego miesiąca z zapisami. Datę wpiszesz w Panelu biura → „ZUS klientów” → „Plik KEDU (DRA)” → „Data rozpoczęcia działalności”.`,
    )
  if (form === 'ryczalt') {
    const hr = healthRyczaltAmounts(p, { simulate: true })
    if (hr.simulated && hr.note) paramNotes.push(hr.note)
  }
  return {
    form,
    paramNotes,
    formNote: form ? null : 'Firma nie ma ustawionej formy opodatkowania PIT (skala, liniowy, ryczałt) w karcie firmy.',
    months,
    periods,
    totals: {
      revenue: sum('revenue'),
      costs: sum('costs'),
      income: sum('income'),
      social: sum('social'),
      socialDeduct: sum('socialDeduct'),
      health: sum('health'),
      advances: periods.reduce((a, x) => a + x.advance, 0),
    },
  }
}
