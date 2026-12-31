/**
 * ФОП: limity przychodu grup, jednolity podatek i військовий збір, ЄСВ.
 * Stałe w ./stawki-2026 – przed rozliczeniem sprawdzić z aktualnym Податковим кодексом.
 */
import { ESV_MIN_MONTHLY_UAH_2026, FOP_GROUPS_2026, type FopGroup, VAT_RATES, type UaVatRate } from './stawki-2026'

const round2 = (n: number) => Math.round(n * 100) / 100

export type LimitState = 'ok' | 'near' | 'exceeded' | 'none'

/** Stan limitu przychodu grupy ФОП (od 80% = „blisko limitu”). */
export function fopLimitStatus(group: FopGroup, incomeYtdUah: number) {
  const limit = FOP_GROUPS_2026[group].incomeLimitUah
  if (limit == null) return { limit: null, used: null, percent: null, state: 'none' as LimitState }
  const percent = round2((incomeYtdUah / limit) * 100)
  const state: LimitState = incomeYtdUah > limit ? 'exceeded' : percent >= 80 ? 'near' : 'ok'
  return { limit, used: incomeYtdUah, percent, state }
}

/**
 * Єдиний податок i військовий збір za miesiąc (grupy 1–2: kwota stała; grupa 3: % od przychodu miesiąca).
 * Grupa 4 (rolnicy) – liczona od hektarów, tu zwracamy null.
 */
export function fopMonthlyTaxes(group: FopGroup, monthIncomeUah = 0, vatPayer = false) {
  const rules = FOP_GROUPS_2026[group]
  let singleTax: number | null = null
  if (rules.singleTax.kind === 'max_monthly_uah') singleTax = rules.singleTax.value
  else if (rules.singleTax.kind === 'rate')
    singleTax = round2(monthIncomeUah * (vatPayer ? rules.singleTax.vatPayerValue : rules.singleTax.value))
  const militaryLevy =
    rules.militaryLevy.kind === 'monthly_uah'
      ? rules.militaryLevy.value
      : round2(monthIncomeUah * rules.militaryLevy.value)
  return { singleTax, militaryLevy, esvMin: ESV_MIN_MONTHLY_UAH_2026 }
}

export function isUaVatRate(v: unknown): v is UaVatRate {
  return (VAT_RATES as readonly unknown[]).includes(v)
}

/** ПДВ od kwoty netto albo brutto (zaokrąglenie do kopiejki). */
export function uaVat(amount: number, rate: UaVatRate, from: 'net' | 'gross' = 'net') {
  if (from === 'net') {
    const vat = round2((amount * rate) / 100)
    return { net: round2(amount), vat, gross: round2(amount + vat) }
  }
  const net = round2((amount * 100) / (100 + rate))
  return { net, vat: round2(amount - net), gross: round2(amount) }
}
