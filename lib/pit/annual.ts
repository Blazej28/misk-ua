import { pitParams, type PitParams } from './params'
import { scaleTax } from './advances'

/**
 * Roczne zeznania PIT: PIT-36 (skala), PIT-36L (liniowy), PIT-28 (ryczałt), PIT-37 (etat, umowy),
 * PIT-38 (kapitały) oraz roczne rozliczenie składki zdrowotnej przedsiębiorcy.
 * Liczymy podstawę, podatek, ulgi i kwotę do zapłaty / zwrotu. Kwoty jak w zeznaniu: podstawa
 * i podatek w pełnych złotych.
 */

export type AnnualForm = 'PIT-36' | 'PIT-36L' | 'PIT-28' | 'PIT-37' | 'PIT-38'

export const ANNUAL_FORM_LABELS: Record<AnnualForm, string> = {
  'PIT-36': 'PIT-36: działalność na skali, etat i inne źródła',
  'PIT-36L': 'PIT-36L: działalność na podatku liniowym',
  'PIT-28': 'PIT-28: ryczałt od przychodów ewidencjonowanych',
  'PIT-37': 'PIT-37: etat, umowy zlecenia i o dzieło (bez działalności)',
  'PIT-38': 'PIT-38: zyski kapitałowe (giełda, kryptowaluty)',
}

export interface EmploymentSource {
  payer: string
  /** PIT-11: przychód, koszty, składki społeczne pobrane przez płatnika, zaliczka */
  revenue: number
  costs: number
  social: number
  advance: number
}

export interface AnnualInput {
  form: AnnualForm
  year: number
  /** działalność (z KPiR / ewidencji) */
  business?: {
    revenue: number
    costs: number
    /** ryczałt: przychód wg stawek */
    revenueByRate?: Record<string, number>
    social: number
    health: number
    advancesPaid: number
    lossDeduction?: number
  }
  employment?: EmploymentSource[]
  capital?: { revenue: number; costs: number; foreignTaxPaid: number; cryptoRevenue: number; cryptoCosts: number; cryptoLossFromPrevYears: number; /** dywidendy i odsetki z zagranicy (brutto, PLN) – część G PIT-38 */ dividends?: number; /** podatek pobrany za granicą od dywidend/odsetek */ dividendsTaxPaid?: number }
  deductions?: {
    ikze?: number
    donations?: number
    internet?: number
    rehabilitation?: number
    thermo?: number
    otherIncome?: number
  }
  children?: { months: number }[]
  /** wspólne rozliczenie z małżonkiem (skala): dochód i zaliczki małżonka */
  spouse?: { income: number; social: number; advances: number } | null
  /** 1,5% dla organizacji pożytku publicznego */
  oppKrs?: string | null
}

export interface AnnualResult {
  form: AnnualForm
  lines: { label: string; value: number; strong?: boolean }[]
  base: number
  tax: number
  reliefs: number
  taxDue: number
  advances: number
  toPay: number
  refund: number
  opp: number
  notes: string[]
}

const r2 = (n: number) => Math.round(n * 100) / 100
const r0 = (n: number) => Math.round(n)
const pos = (n: number | undefined | null) => Math.max(0, Number(n) || 0)

/** Ulga na dzieci (art. 27f): 1112,04 zł na 1. i 2. dziecko, 2000,04 zł na 3., 2700 zł na 4. i kolejne (za pełny rok). */
export function childRelief(children: { months: number }[], totalIncome: number, joint: boolean): number {
  if (!children.length) return 0
  // jedno dziecko: limit dochodu 112 000 zł (małżonkowie łącznie), 56 000 zł samotnie (uproszczenie)
  if (children.length === 1 && totalIncome > (joint ? 112_000 : 56_000)) return 0
  const yearly = [1112.04, 1112.04, 2000.04]
  return r2(children.reduce((s, c, i) => s + ((yearly[i] ?? 2700) * Math.min(12, Math.max(0, c.months))) / 12, 0))
}

function deductionsFromIncome(d: AnnualInput['deductions'], income: number) {
  const ikze = pos(d?.ikze)
  const internet = Math.min(760, pos(d?.internet))
  const rehab = pos(d?.rehabilitation)
  const thermo = Math.min(53_000, pos(d?.thermo))
  const beforeDonations = ikze + internet + rehab + thermo
  const donations = Math.min(pos(d?.donations), Math.max(0, income - beforeDonations) * 0.06)
  return { ikze, internet, rehab, thermo, donations, total: r2(beforeDonations + donations) }
}

export function computeAnnual(input: AnnualInput, params?: PitParams): AnnualResult {
  const p = params ?? pitParams(input.year)
  const lines: AnnualResult['lines'] = []
  const notes: string[] = []
  const emp = input.employment ?? []
  const empIncome = emp.reduce((s, e) => s + Math.max(0, e.revenue - e.costs), 0)
  const empSocial = emp.reduce((s, e) => s + pos(e.social), 0)
  const empAdvances = emp.reduce((s, e) => s + pos(e.advance), 0)
  const b = input.business
  let base = 0
  let tax = 0
  let reliefs = 0
  /** PIT-38 część G: podatek od dywidend i odsetek z zagranicy (osobno od części C/E) */
  let dividendTax = 0
  let advances = 0

  switch (input.form) {
    case 'PIT-37':
    case 'PIT-36': {
      const bizIncome = b ? b.revenue - b.costs : 0
      if (b) lines.push({ label: 'Dochód z działalności', value: r2(bizIncome) })
      if (emp.length) lines.push({ label: 'Dochód ze stosunku pracy i umów (PIT-11)', value: r2(empIncome) })
      const social = empSocial + (b ? pos(b.social) : 0)
      const loss = b ? Math.min(pos(b.lossDeduction), Math.max(0, bizIncome)) : 0
      const income = Math.max(0, bizIncome) + empIncome + pos(input.deductions?.otherIncome) - loss
      lines.push({ label: 'Składki społeczne do odliczenia', value: r2(social) })
      if (loss) lines.push({ label: 'Strata z lat ubiegłych', value: r2(loss) })
      const d = deductionsFromIncome(input.deductions, income - social)
      if (d.total) lines.push({ label: 'Odliczenia od dochodu (IKZE, internet, rehabilitacja, termomodernizacja, darowizny)', value: d.total })
      base = Math.max(0, r0(income - social - d.total))
      advances = empAdvances + (b ? pos(b.advancesPaid) : 0)
      if (input.spouse) {
        const spouseBase = Math.max(0, r0(input.spouse.income - input.spouse.social))
        const joint = base + spouseBase
        tax = 2 * scaleTax(joint / 2, p)
        lines.push({ label: 'Podstawa łączna z małżonkiem', value: joint })
        advances += pos(input.spouse.advances)
        notes.push('Wspólne rozliczenie z małżonkiem: podatek = 2 × podatek od połowy łącznej podstawy')
      } else {
        tax = scaleTax(base, p)
      }
      reliefs = Math.min(tax, childRelief(input.children ?? [], base + (input.spouse ? pos(input.spouse.income) : 0), !!input.spouse))
      if (input.children?.length && !reliefs) notes.push('Ulga na jedno dziecko nie przysługuje przy dochodzie ponad limit')
      if (b) {
        notes.push('Składka zdrowotna na skali nie jest odliczana od podatku ani dochodu')
      }
      break
    }
    case 'PIT-36L': {
      if (!b) throw new Error('PIT-36L wymaga danych z działalności')
      const income = b.revenue - b.costs
      const health = Math.min(pos(b.health), p.linearHealthLimit)
      const loss = Math.min(pos(b.lossDeduction), Math.max(0, income))
      const ikze = pos(input.deductions?.ikze)
      lines.push({ label: 'Dochód z działalności', value: r2(income) })
      lines.push({ label: 'Składki społeczne', value: r2(pos(b.social)) })
      lines.push({ label: `Składka zdrowotna (do limitu ${p.linearHealthLimit.toLocaleString('pl-PL')} zł)`, value: r2(health) })
      if (loss) lines.push({ label: 'Strata z lat ubiegłych', value: r2(loss) })
      if (ikze) lines.push({ label: 'IKZE', value: r2(ikze) })
      base = Math.max(0, r0(income - pos(b.social) - health - loss - ikze))
      tax = r0(base * p.linearRate)
      advances = pos(b.advancesPaid)
      if (input.children?.length) notes.push('Na podatku liniowym ulga na dzieci nie przysługuje')
      if (emp.length) notes.push('Dochody z etatu rozlicza się osobno w PIT-37 (nie łączą się z PIT-36L)')
      break
    }
    case 'PIT-28': {
      if (!b) throw new Error('PIT-28 wymaga danych z działalności')
      const rates = b.revenueByRate && Object.keys(b.revenueByRate).length ? b.revenueByRate : { '8.5': b.revenue }
      const total = Object.values(rates).reduce((s, v) => s + v, 0)
      const ded = pos(b.social) + pos(b.health) * p.ryczaltHealthDeductShare + pos(input.deductions?.ikze)
      lines.push({ label: 'Przychód ewidencjonowany', value: r2(total) })
      lines.push({ label: 'Składki społeczne + 50% zdrowotnej + IKZE', value: r2(ded) })
      for (const [k, v] of Object.entries(rates).sort((a, c) => Number(c[0]) - Number(a[0]))) {
        const part = total > 0 ? (v / total) * ded : 0
        const bb = Math.max(0, r0(v - part))
        base += bb
        tax += (bb * Number(k)) / 100
        lines.push({ label: `Stawka ${String(k).replace('.', ',')}%: podstawa ${bb.toLocaleString('pl-PL')} zł`, value: r2((bb * Number(k)) / 100) })
      }
      tax = r0(tax)
      advances = pos(b.advancesPaid)
      if (input.children?.length) notes.push('Na ryczałcie ulga na dzieci nie przysługuje')
      break
    }
    case 'PIT-38': {
      const c = input.capital ?? { revenue: 0, costs: 0, foreignTaxPaid: 0, cryptoRevenue: 0, cryptoCosts: 0, cryptoLossFromPrevYears: 0 }
      const gain = c.revenue - c.costs
      const crypto = c.cryptoRevenue - c.cryptoCosts - pos(c.cryptoLossFromPrevYears)
      lines.push({ label: 'Dochód z papierów wartościowych (PIT-8C)', value: r2(gain) })
      lines.push({ label: 'Dochód z kryptowalut', value: r2(crypto) })
      base = Math.max(0, r0(gain)) + Math.max(0, r0(crypto))
      tax = r0(base * 0.19)
      reliefs = Math.min(tax, pos(c.foreignTaxPaid))
      if (crypto < 0) notes.push(`Nadwyżka kosztów kryptowalut ${r2(-crypto).toLocaleString('pl-PL')} zł przechodzi na następny rok`)
      if (gain < 0) notes.push('Strata z papierów wartościowych: można odliczać przez 5 kolejnych lat (do 50% w roku albo do 5 mln zł jednorazowo)')
      // Część G: zryczałtowany podatek 19% od dywidend i odsetek z zagranicy minus podatek pobrany za granicą (najwyżej do 19%)
      const div = pos(c.dividends)
      if (div) {
        const divTax = r2(div * 0.19)
        const divPaid = Math.min(divTax, pos(c.dividendsTaxPaid))
        const divDue = Math.max(0, r0(divTax - divPaid))
        lines.push({ label: 'Dywidendy i odsetki z zagranicy (brutto)', value: r2(div) })
        lines.push({ label: 'Podatek 19% od dywidend minus pobrany za granicą', value: divDue })
        dividendTax = divDue
      }
      break
    }
  }

  const taxDue = Math.max(0, r0(tax - reliefs)) + dividendTax
  const diff = taxDue - r0(advances)
  const opp = input.oppKrs ? Math.floor(Math.max(0, taxDue) * 0.015 * 10) / 10 : 0
  lines.push({ label: 'Podstawa opodatkowania', value: base, strong: true })
  lines.push({ label: 'Podatek', value: tax })
  if (reliefs) lines.push({ label: input.form === 'PIT-38' ? 'Podatek zapłacony za granicą' : 'Ulga na dzieci', value: reliefs })
  lines.push({ label: 'Podatek należny', value: taxDue, strong: true })
  lines.push({ label: 'Zaliczki wpłacone / pobrane', value: r0(advances) })
  lines.push({ label: diff >= 0 ? 'Do zapłaty' : 'Nadpłata (zwrot)', value: Math.abs(diff), strong: true })
  if (opp) lines.push({ label: '1,5% dla OPP', value: opp })
  return { form: input.form, lines, base, tax: r0(tax), reliefs, taxDue, advances: r0(advances), toPay: Math.max(0, diff), refund: Math.max(0, -diff), opp, notes }
}

/**
 * Roczne rozliczenie składki zdrowotnej przedsiębiorcy (luty–styczeń; składane w ZUS DRA za kwiecień).
 * Skala 9%, liniowy 4,9% rocznego dochodu po składkach społecznych (nie mniej niż 12 × minimum),
 * ryczałt wg rocznego przychodu (60 000 / 300 000 zł) × 12.
 */
export function annualHealth(form: 'skala' | 'liniowy' | 'ryczalt', income: number, social: number, revenue: number, paid: number, year: number) {
  const p = pitParams(year)
  let due: number
  if (form === 'ryczalt') {
    const h = p.healthRyczalt
    due = 12 * (revenue > 300_000 ? h.above300k : revenue > 60_000 ? h.upTo300k : h.upTo60k)
  } else {
    const rate = form === 'liniowy' ? p.healthLinearRate : p.healthScaleRate
    due = Math.max(12 * p.healthMin, Math.max(0, income - social) * rate)
  }
  due = r2(due)
  return { due, paid: r2(paid), toPay: r2(Math.max(0, due - paid)), overpaid: r2(Math.max(0, paid - due)) }
}
