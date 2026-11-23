import { computePitAdvances, ownerHealth, type PitForm, type PitPeriodResult } from '@/lib/pit/advances'
import { pitParams } from '@/lib/pit/params'
import { socialZus, type ZusVariant } from '@/lib/settlement/zus'
import type { KpirBook } from './book'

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
  health: number
  healthNote: string | null
}

export interface PitYearView {
  form: PitForm | null
  formNote: string | null
  months: PitMonthView[]
  periods: PitPeriodResult[]
  totals: { revenue: number; costs: number; income: number; social: number; health: number; advances: number }
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function pitFormOf(taxForm: string | null | undefined): PitForm | null {
  return taxForm === 'skala' || taxForm === 'liniowy' || taxForm === 'ryczalt' ? taxForm : null
}

export function computePitYear(book: KpirBook): PitYearView {
  const s = book.settings
  const form = pitFormOf(book.company.tax_form)
  const p = pitParams(book.year)
  const zus = socialZus({
    variant: (s.zus_variant as ZusVariant) || 'duzy',
    sickness: !!s.zus_sickness,
    baseOverride: s.zus_base_override,
    accidentRate: s.zus_accident_rate,
  })
  const months: PitMonthView[] = []
  let revToDate = 0
  let prevIncome = 0
  let prevSocial = 0
  for (const m of book.months) {
    revToDate += m.revenue
    const income = r2(m.revenue - m.costs)
    const health = form ? ownerHealth(form, m.month === 1 ? 0 : prevIncome, m.month === 1 ? 0 : prevSocial, revToDate, p) : 0
    months.push({
      month: m.month,
      revenue: m.revenue,
      costs: m.costs,
      income,
      social: zus.social,
      health,
      healthNote: m.month === 1 && form !== 'ryczalt' ? 'Styczeń: składka od dochodu z grudnia poprzedniego roku; przyjęto minimum, sprawdź' : null,
    })
    prevIncome = income
    prevSocial = zus.social
  }
  const periods = form
    ? computePitAdvances(
        book.year,
        book.months.map((m, i) => ({
          month: m.month,
          revenue: m.revenue,
          costs: m.costs,
          revenueByRate: m.byRate,
          social: months[i].social,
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
  const sum = (k: keyof PitMonthView) => r2(months.reduce((a, m) => a + (Number(m[k]) || 0), 0))
  return {
    form,
    formNote: form ? null : 'Firma nie ma ustawionej formy opodatkowania PIT (skala, liniowy, ryczałt) w karcie firmy.',
    months,
    periods,
    totals: {
      revenue: sum('revenue'),
      costs: sum('costs'),
      income: sum('income'),
      social: sum('social'),
      health: sum('health'),
      advances: periods.reduce((a, x) => a + x.advance, 0),
    },
  }
}
