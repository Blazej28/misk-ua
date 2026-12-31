import { healthRyczaltAmounts, pitParams, type PitParams } from './params'
import { round2, roundWhole } from '@/lib/utils'

/**
 * Zaliczki na podatek dochodowy przedsiębiorcy (PIT) liczone metodą narastającą, jak w programach
 * dla biur rachunkowych: od początku roku do danego miesiąca (kwartału), minus zaliczki należne
 * za poprzednie okresy.
 *
 * - skala: 12% podstawy do 120 000 zł, 32% nadwyżki, minus kwota zmniejszająca 3600 zł,
 *   składki społeczne odliczane od dochodu, składka zdrowotna nieodliczalna,
 * - liniowy: 19%, od dochodu odliczane składki społeczne i zdrowotna (do rocznego limitu),
 * - ryczałt: stawki od przychodu, od przychodu odliczane składki społeczne i 50% zdrowotnej.
 * Podstawa i podatek zaokrąglane do pełnych złotych (art. 63 Ordynacji podatkowej).
 */

export type PitForm = 'skala' | 'liniowy' | 'ryczalt'

export interface PitMonthInput {
  /** 1..12 */
  month: number
  revenue: number
  costs: number
  /** Przychód ryczałtu wg stawek, klucz to stawka w procentach, np. "8.5" */
  revenueByRate?: Record<string, number>
  /** składki społeczne właściciela do odliczenia w tym miesiącu */
  social: number
  /** składka zdrowotna właściciela za ten miesiąc */
  health: number
}

export interface PitSettingsInput {
  form: PitForm
  period: 'monthly' | 'quarterly'
  /** udział w zysku (spółka cywilna), 0..1 */
  share: number
  /** strata z lat ubiegłych odliczana w zaliczkach (kwota na cały rok) */
  lossDeduction: number
  /** odliczać składki społeczne od dochodu (przychodu) */
  deductSocial: boolean
}

export interface PitPeriodResult {
  /** ostatni miesiąc okresu */
  month: number
  revenueCum: number
  costsCum: number
  incomeCum: number
  socialCum: number
  healthDeductCum: number
  lossUsed: number
  baseCum: number
  taxCum: number
  paidBefore: number
  advance: number
  /** ryczałt: podatek wg stawek narastająco */
  byRate?: { rate: number; revenue: number; base: number; tax: number }[]
}

const r0 = roundWhole

/** Podatek wg skali od podstawy rocznej (narastającej), w pełnych złotych. */
export function scaleTax(base: number, p: PitParams): number {
  return r0(scaleTaxExact(base, p))
}

/** Podatek wg skali z groszami – w zeznaniu rocznym zaokrągla się dopiero podatek należny. */
export function scaleTaxExact(base: number, p: PitParams): number {
  if (base <= 0) return 0
  const t =
    base <= p.scaleThreshold
      ? base * p.scaleLow - p.taxReducingAmount
      : p.scaleThreshold * p.scaleLow - p.taxReducingAmount + (base - p.scaleThreshold) * p.scaleHigh
  return Math.max(0, round2(t))
}

export function computePitAdvances(
  year: number,
  months: PitMonthInput[],
  s: PitSettingsInput,
  params?: PitParams,
): PitPeriodResult[] {
  const p = params ?? pitParams(year)
  const byMonth = new Map(months.map(m => [m.month, m]))
  const share = s.share > 0 && s.share <= 1 ? s.share : 1
  const ends = s.period === 'quarterly' ? [3, 6, 9, 12] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
  const out: PitPeriodResult[] = []
  let paid = 0
  for (const end of ends) {
    let revenue = 0,
      costs = 0,
      social = 0,
      health = 0
    const rates: Record<string, number> = {}
    for (let m = 1; m <= end; m++) {
      const x = byMonth.get(m)
      if (!x) continue
      revenue += x.revenue
      costs += x.costs
      if (s.deductSocial) social += x.social
      health += x.health
      for (const [k, v] of Object.entries(x.revenueByRate ?? {})) rates[k] = (rates[k] ?? 0) + v
    }
    revenue = round2(revenue * share)
    costs = round2(costs * share)
    const income = round2(revenue - costs)
    let healthDeduct = 0
    let lossUsed = 0
    let base = 0
    let tax = 0
    let byRate: PitPeriodResult['byRate']
    if (s.form === 'ryczalt') {
      healthDeduct = round2(health * p.ryczaltHealthDeductShare)
      const total = Object.values(rates).reduce((a, b) => a + b, 0) * share
      // Strata z lat ubiegłych też obniża przychód na ryczałcie (art. 11 ust. 1 ustawy o ryczałcie)
      lossUsed = round2(Math.max(0, Math.min(s.lossDeduction, total - social - healthDeduct)))
      byRate = []
      // Odliczenia (strata i składki) rozkładamy na stawki proporcjonalnie do przychodu
      for (const [k, v] of Object.entries(rates).sort((a, b) => Number(b[0]) - Number(a[0]))) {
        const rev = round2(v * share)
        const part = total > 0 ? (rev / total) * (lossUsed + social + healthDeduct) : 0
        const b = Math.max(0, r0(rev - part))
        const rate = Number(k)
        const t = (b * rate) / 100
        byRate.push({ rate, revenue: rev, base: b, tax: round2(t) })
        base += b
        tax += t
      }
      tax = Math.max(0, r0(tax))
    } else {
      const afterSocial = income - social
      if (s.form === 'liniowy') healthDeduct = round2(Math.min(health, p.linearHealthLimit))
      const beforeLoss = afterSocial - healthDeduct
      lossUsed = round2(Math.max(0, Math.min(s.lossDeduction, beforeLoss)))
      base = Math.max(0, r0(beforeLoss - lossUsed))
      tax = s.form === 'liniowy' ? Math.max(0, r0(base * p.linearRate)) : scaleTax(base, p)
    }
    const advance = Math.max(0, r0(tax - paid))
    out.push({
      month: end,
      revenueCum: revenue,
      costsCum: costs,
      incomeCum: income,
      socialCum: round2(social),
      healthDeductCum: healthDeduct,
      lossUsed,
      baseCum: base,
      taxCum: tax,
      paidBefore: paid,
      advance,
      ...(byRate ? { byRate } : {}),
    })
    paid += advance
  }
  return out
}

/**
 * Składka zdrowotna właściciela za miesiąc.
 * Skala i liniowy: od dochodu z poprzedniego miesiąca (po odliczeniu składek społecznych), nie mniej niż minimum.
 * Ryczałt: kwota wg przychodu od początku roku.
 */
export function ownerHealth(
  form: PitForm | string | null | undefined,
  prevMonthIncome: number,
  prevMonthSocial: number,
  yearRevenueToDate: number,
  p: PitParams,
): number {
  if (form === 'ryczalt') {
    // brak komunikatu GUS: symulacja (oznaczana w widokach, blokuje KEDU) – nigdy zero
    const h = healthRyczaltAmounts(p, { simulate: true }).amounts
    if (!h) throw new Error(`Brak kwot składki zdrowotnej na ryczałcie na ${p.year} r.`)
    return yearRevenueToDate > 300_000 ? h.above300k : yearRevenueToDate > 60_000 ? h.upTo300k : h.upTo60k
  }
  const base = Math.max(0, prevMonthIncome - prevMonthSocial)
  const rate = form === 'liniowy' ? p.healthLinearRate : p.healthScaleRate
  return round2(Math.max(p.healthMin, base * rate))
}
