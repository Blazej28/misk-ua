import { describe, expect, it } from 'vitest'
import { annualHealth, childRelief, computeAnnual, incomeDeductions } from '@/lib/pit/annual'

describe('roczne PIT', () => {
  it('PIT-37: etat, skala, ulga na dwoje dzieci, zwrot', () => {
    const r = computeAnnual({
      form: 'PIT-37',
      year: 2026,
      employment: [{ payer: 'X', revenue: 100_000, costs: 3000, social: 13_710, advance: 7_500 }],
      children: [{ months: 12 }, { months: 12 }],
    })
    expect(r.base).toBe(83_290)
    expect(r.tax).toBe(Math.round(83_290 * 0.12 - 3600))
    expect(r.reliefs).toBeCloseTo(2224.08, 2)
    expect(r.refund).toBe(7500 - r.taxDue)
  })
  it('wspólne rozliczenie zmniejsza podatek przy progu', () => {
    const solo = computeAnnual({
      form: 'PIT-37',
      year: 2026,
      employment: [{ payer: 'X', revenue: 200_000, costs: 0, social: 0, advance: 0 }],
    })
    const joint = computeAnnual({
      form: 'PIT-37',
      year: 2026,
      employment: [{ payer: 'X', revenue: 200_000, costs: 0, social: 0, advance: 0 }],
      spouse: { income: 0, social: 0, advances: 0 },
    })
    expect(joint.tax).toBeLessThan(solo.tax)
    expect(joint.tax).toBe(2 * (100_000 * 0.12 - 3600))
  })
  it('PIT-36L z limitem zdrowotnej', () => {
    const r = computeAnnual({
      form: 'PIT-36L',
      year: 2026,
      business: { revenue: 300_000, costs: 50_000, social: 20_000, health: 20_000, advancesPaid: 40_000 },
    })
    expect(r.base).toBe(250_000 - 20_000 - 14_100)
    expect(r.tax).toBe(Math.round(r.base * 0.19))
  })
  it('PIT-28 wg stawek', () => {
    const r = computeAnnual({
      form: 'PIT-28',
      year: 2026,
      business: { revenue: 100_000, costs: 0, revenueByRate: { '12': 100_000 }, social: 0, health: 0, advancesPaid: 0 },
    })
    expect(r.tax).toBe(12_000)
  })
  it('PIT-28: strata z lat ubiegłych obniża przychód', () => {
    const business = {
      revenue: 100_000,
      costs: 0,
      revenueByRate: { '12': 100_000 },
      social: 0,
      health: 0,
      advancesPaid: 0,
    }
    const r = computeAnnual({ form: 'PIT-28', year: 2026, business: { ...business, lossDeduction: 20_000 } })
    expect(r.tax).toBe(9_600)
    expect(r.lines).toContainEqual({ label: 'Strata z lat ubiegłych', value: 20_000 })
    // Strata większa niż przychód nie daje ujemnej podstawy
    expect(computeAnnual({ form: 'PIT-28', year: 2026, business: { ...business, lossDeduction: 150_000 } }).tax).toBe(0)
  })
  it('PIT-38 krypto i papiery', () => {
    const r = computeAnnual({
      form: 'PIT-38',
      year: 2026,
      capital: {
        revenue: 10_000,
        costs: 4_000,
        foreignTaxPaid: 100,
        cryptoRevenue: 1_000,
        cryptoCosts: 3_000,
        cryptoLossFromPrevYears: 0,
      },
    })
    expect(r.base).toBe(6000)
    expect(r.taxDue).toBe(1140 - 100)
  })
  it('ulga na jedno dziecko z limitem dochodu', () => {
    expect(childRelief([{ months: 12 }], 60_000, false)).toBe(0)
    expect(childRelief([{ months: 6 }], 50_000, false)).toBeCloseTo(556.02, 2)
  })
  it('roczna zdrowotna skala', () => {
    const h = annualHealth('skala', 200_000, 20_000, 0, 10_000, 2026)
    expect(h.due).toBe(16_200)
    expect(h.toPay).toBe(6_200)
  })
})

describe('ulgi i wspólne rozliczenie (premium)', () => {
  const etat = (revenue: number, advance = 0) => ({ payer: 'X', revenue, costs: 3000, social: 0, advance, health: 0 })
  it('termomodernizacja: limit 53 000 zł i przeniesienie na kolejne lata', () => {
    const r = computeAnnual({ form: 'PIT-37', year: 2026, employment: [etat(43_000)], deductions: { thermo: 60_000 } })
    expect(r.base).toBe(0)
    expect(r.thermoCarryForward).toBe(53_000 - 40_000)
    expect(r.attachments).toContain('PIT/O')
    const used = computeAnnual({
      form: 'PIT-37',
      year: 2026,
      employment: [etat(203_000)],
      deductions: { thermo: 20_000, thermoUsedBefore: 45_000 },
    })
    expect(used.reliefItems?.find(i => i.label.includes('termo'))?.amount).toBe(8000)
  })
  it('IKZE z limitem, darowizny do 6%, krwiodawstwo i internet', () => {
    const d = incomeDeductions({ ikze: 50_000, internet: 2000, donations: 100_000, bloodLiters: 2 }, 100_000, 'scale', {
      year: 2026,
      businessIncome: 0,
    })
    const by = (t: string) => d.items.find(i => i.label.includes(t))?.amount
    expect(by('IKZE')).toBe(11_304)
    expect(by('internet')).toBe(760)
    expect(by('Darowizny')).toBeCloseTo((100_000 - 11_304 - 760) * 0.06, 2)
  })
  it('liniowy: termomodernizacja i IKZE tak, darowizny i internet nie', () => {
    const r = computeAnnual({
      form: 'PIT-36L',
      year: 2026,
      business: { revenue: 200_000, costs: 0, social: 0, health: 0, advancesPaid: 0 },
      deductions: { ikze: 20_000, thermo: 10_000, internet: 760, donations: 1000 },
    })
    expect(r.base).toBe(200_000 - 16_956 - 10_000)
    expect(r.notes.some(n => n.includes('darowizn'))).toBe(true)
  })
  it('wspólne rozliczenie: odliczenia małżonka i oszczędność', () => {
    const r = computeAnnual({
      form: 'PIT-37',
      year: 2026,
      employment: [etat(203_000)],
      spouse: { income: 30_000, social: 0, advances: 0, deductions: { thermo: 10_000 } },
    })
    expect(r.base).toBe(200_000)
    expect(r.tax).toBe(2 * Math.round(110_000 * 0.12 - 3600))
    expect(r.jointComparison?.saving).toBeGreaterThan(0)
    expect(r.reliefItems?.some(i => i.who === 'spouse')).toBe(true)
  })
  it('samotny rodzic: 2 × podatek od połowy dochodu', () => {
    const r = computeAnnual({
      form: 'PIT-37',
      year: 2026,
      employment: [etat(163_000)],
      singleParent: true,
      children: [{ months: 12 }],
    })
    expect(r.tax).toBe(2 * Math.round(80_000 * 0.12 - 3600))
    expect(r.jointComparison?.mode).toBe('single-parent')
  })
  it('zwrot niewykorzystanej ulgi na dzieci do wysokości składek', () => {
    const r = computeAnnual({
      form: 'PIT-37',
      year: 2026,
      employment: [{ payer: 'X', revenue: 33_000, costs: 3000, social: 1000, advance: 0, health: 500 }],
      children: [{ months: 12 }, { months: 12 }, { months: 12 }],
    })
    // dochód 29 000 → podatek 0 (poniżej kwoty wolnej), ulga 4224,12 niewykorzystana; zwrot do 1500 zł składek
    expect(r.taxDue).toBe(0)
    expect(r.childRefund).toBe(1500)
    expect(r.refund).toBe(1500)
  })
  it('ulga dla młodych zwalnia przychód z etatu do 85 528 zł', () => {
    const r = computeAnnual({
      form: 'PIT-37',
      year: 2026,
      exemption: { kind: 'mlodzi' },
      employment: [{ payer: 'X', revenue: 100_000, costs: 3000, social: 0, advance: 0 }],
    })
    expect(r.exemptRevenue).toBe(85_528)
    expect(r.base).toBe(Math.round((100_000 - 85_528) * (1 - 0.03)))
  })
  it('ulga 4+ obejmuje też działalność na ryczałcie', () => {
    const r = computeAnnual({
      form: 'PIT-28',
      year: 2026,
      exemption: { kind: 'rodzina4' },
      business: { revenue: 100_000, costs: 0, revenueByRate: { '12': 100_000 }, social: 0, health: 0, advancesPaid: 0 },
    })
    expect(r.base).toBe(100_000 - 85_528)
  })
  it('ulga na dzieci dzielona z drugim rodzicem i dziecko z niepełnosprawnością bez limitu', () => {
    expect(
      childRelief(
        [
          { months: 12, share: 50 },
          { months: 12, share: 50 },
        ],
        0,
        false,
      ),
    ).toBeCloseTo(1112.04, 2)
    expect(childRelief([{ months: 12, disabled: true }], 500_000, false)).toBeCloseTo(1112.04, 2)
  })
  it('PIT/D: ulga budowlana od podatku i odsetkowa od dochodu', () => {
    const r = computeAnnual({
      form: 'PIT-37',
      year: 2026,
      employment: [etat(103_000)],
      deductions: { housingInterest: 5000, housingTax: 1000 },
    })
    expect(r.base).toBe(95_000)
    expect(r.taxDue).toBe(Math.round(95_000 * 0.12 - 3600) - 1000)
    expect(r.attachments).toContain('PIT/D')
  })
})
