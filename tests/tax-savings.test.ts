import { IS_UA } from '@/lib/country'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: vi.fn() }))
import { scaleTax } from '@/lib/pit/advances'
import { pitParams } from '@/lib/pit/params'
import { socialZus, zusParams } from '@/lib/settlement/zus'
import { compareTaxForms } from '@/lib/tax-form-compare'
import type { CompanyTaxForm, LegalForm } from '@/lib/tax-forms'
import {
  buildSavings,
  childRelief,
  familyDelta,
  formChoiceYear,
  savingsText,
  type SavingsFacts,
} from '@/lib/tax-savings/core'
import { groupUncovered } from '@/lib/tax-savings/server'

const FULL = socialZus({ variant: 'duzy', sickness: false }, zusParams(2026))

function facts(
  o: Partial<SavingsFacts> & { form: CompanyTaxForm; legal?: LegalForm; revenue: number; costs: number; rate?: number },
): SavingsFacts {
  const { form, legal = 'jdg', revenue, costs, rate, ...rest } = o
  const company = legal === 'spolka_zoo'
  return {
    today: '2026-12-30',
    legalForm: legal,
    taxForm: form,
    ryczaltRateKnown: rate != null,
    pkd: [],
    vatPayer: true,
    result: compareTaxForms({
      year: 2026,
      legalForm: legal,
      revenue,
      costs,
      social: company ? 0 : Math.round(FULL.social * 12),
      laborFund: company ? 0 : FULL.fp * 12,
      ryczaltRate: rate ?? null,
      ipBoxShare: 0,
      eurRate: 4.25,
    }),
    months: 12,
    soleZoo: null,
    zus: company ? null : { variant: 'duzy', sickness: false, baseOverride: null },
    uncovered: null,
    drafts: null,
    carsHalfVat: [],
    privateCars: 0,
    employees: 0,
    badDebts: null,
    ...rest,
  }
}
const tip = (r: ReturnType<typeof buildSavings>, id: string) => r.tips.find(t => t.id === id)

describe('jak płacić mniej podatków – JDG', () => {
  it('tańsza forma: kwota to różnica z porównania form, na kolejny rok', () => {
    const f = facts({ form: 'skala', revenue: 240_000, costs: 40_000, rate: 12 })
    const t = tip(buildSavings(f), 'forma')!
    const [now, best] = ['skala', 'ryczalt'].map(k => f.result.options.find(o => o.key === k)!.total)
    expect(t.saving).toBe(now - best)
    expect(t.text).toContain('na 2027 r.')
    expect(t.text).toContain('koszty nie obniżają podatku')
  })

  it('nieznana stawka ryczałtu: tylko wskazówka do sprawdzenia, bez obiecanej oszczędności', () => {
    const r = buildSavings(facts({ form: 'liniowy', revenue: 260_000, costs: 40_000 }))
    expect(tip(r, 'forma')).toBeUndefined()
    expect(tip(r, 'ryczalt')).toMatchObject({ kind: 'do_sprawdzenia', saving: null })
  })

  it('1000 zł kosztu: 12% + 9% nad progiem 32% daje 41%, na ryczałcie zero', () => {
    expect(buildSavings(facts({ form: 'skala', revenue: 240_000, costs: 40_000 })).per1000).toBe(410)
    const r = buildSavings(facts({ form: 'ryczalt', revenue: 100_000, costs: 10_000, rate: 8.5 }))
    expect(r.per1000).toBe(0)
    expect(tip(r, 'koszty')!.text).toContain('Na ryczałcie koszty nie obniżają podatku')
    // odpisy, strata i 75% kosztów auta nie dotyczą ryczałtu
    expect(tip(r, 'amortyzacja_jednorazowa')).toBeUndefined()
    expect(tip(r, 'strata')).toBeUndefined()
  })

  it('ryczałt bez VAT: dodatkowe faktury nie dają oszczędności, wydatków z konta nie wytykamy', () => {
    const r = buildSavings(
      facts({
        form: 'ryczalt',
        revenue: 100_000,
        costs: 0,
        rate: 8.5,
        vatPayer: false,
        uncovered: { count: 5, sum: 900, top: [] },
      }),
    )
    expect(tip(r, 'wydatki_bez_faktury')).toBeUndefined()
    expect(tip(r, 'koszty')!.text).toContain('nie dają oszczędności')
  })

  it('mały ZUS plus tylko do 120 000 zł przychodu, przy pełnym ZUS i bez własnej podstawy', () => {
    const low = facts({ form: 'skala', revenue: 110_000, costs: 40_000 })
    const t = tip(buildSavings(low), 'maly_zus_plus')!
    // podstawa 70 000 / 12 / 2 = 2916,67 zł; oszczędność po podatku jest mniejsza niż różnica składek
    const social = socialZus({ variant: 'duzy', sickness: false, baseOverride: 2916.67 }, zusParams(2026)).social
    expect(t.saving!).toBeGreaterThan(0)
    expect(t.saving!).toBeLessThan((FULL.social - social) * 12)
    expect(
      tip(buildSavings(facts({ form: 'skala', revenue: 120_001, costs: 40_000 })), 'maly_zus_plus'),
    ).toBeUndefined()
    for (const zus of [
      { variant: 'preferencyjny' as const, sickness: false, baseOverride: null },
      { variant: 'duzy' as const, sickness: false, baseOverride: 2000 },
    ])
      expect(tip(buildSavings({ ...low, zus }), 'maly_zus_plus')).toBeUndefined()
  })

  it('bez składek społecznych (etat) nie ma wakacji składkowych ani pytania o etat', () => {
    const r = buildSavings(
      facts({
        form: 'liniowy',
        revenue: 200_000,
        costs: 50_000,
        zus: { variant: 'brak', sickness: false, baseOverride: null },
      }),
    )
    expect(tip(r, 'wakacje_skladkowe')).toBeUndefined()
    expect(r.questions.join()).not.toContain('etat')
  })

  it('IKZE na liniowym: 19% limitu', () => {
    expect(tip(buildSavings(facts({ form: 'liniowy', revenue: 300_000, costs: 50_000 })), 'ikze')!.saving).toBe(
      Math.round(16_956 * 0.19),
    )
  })

  it('brak przychodu: żadnych kwot, pytanie o prognozę', () => {
    const r = buildSavings(facts({ form: 'skala', revenue: 0, costs: 0, months: 0 }))
    expect(r.tips.every(t => t.saving === null)).toBe(true)
    expect(r.questions[0]).toContain('Jaki przychód')
  })
})

describe('rodzina', () => {
  const p = pitParams(2026)
  it('ulga na dzieci: 1112,04 zł na dziecko, trzecie 2000,04 zł, czwarte 2700 zł', () => {
    expect(childRelief(1)).toBe(1112.04)
    expect(childRelief(4)).toBe(6924.12)
  })
  it('wspólne rozliczenie z małżonkiem bez dochodu i limit dochodu przy jednym dziecku', () => {
    expect(familyDelta('skala', 200_000, { spouseIncome: 0 }, p)).toBe(2 * scaleTax(100_000, p) - scaleTax(200_000, p))
    expect(familyDelta('liniowy', 200_000, { spouseIncome: 0, children: 2 }, p)).toBe(0)
    expect(familyDelta('skala', 60_000, { children: 1 }, p)).toBe(0)
    expect(familyDelta('skala', 50_000, { children: 1 }, p)).toBeCloseTo(-1112.04, 2)
  })
  it.skipIf(IS_UA)('małżonek bez dochodu może odwrócić wynik porównania form', () => {
    const f = facts({ form: 'liniowy', revenue: 260_000, costs: 40_000, rate: 17 })
    const alone = tip(buildSavings(f), 'forma')
    const together = tip(buildSavings(f, { spouseIncome: 0, children: 2 }), 'forma')
    expect(alone).toBeUndefined()
    expect(together!.title).toContain('Skala')
  })
})

describe('spółki', () => {
  it.skipIf(IS_UA)('CIT 19% u małego podatnika → 9%; estoński CIT tylko jako warunkowa wskazówka', () => {
    const r = buildSavings(facts({ form: 'cit_19', legal: 'spolka_zoo', revenue: 500_000, costs: 300_000 }))
    expect(tip(r, 'forma')!.title).toContain('CIT 9%')
    expect(tip(r, 'estonski')).toMatchObject({ kind: 'do_sprawdzenia', saving: null })
    expect(tip(r, 'ikze')).toBeUndefined()
    expect(r.per1000).toBe(190)
  })
  it('spółka cywilna: bez kwot, podatek płaci każdy wspólnik', () => {
    const r = buildSavings(facts({ form: 'skala', legal: 'spolka_cywilna', revenue: 500_000, costs: 100_000 }))
    expect(r.summary).toContain('każdy wspólnik')
    expect(r.tips.every(t => t.saving === null)).toBe(true)
    expect(r.per1000).toBeNull()
  })
})

describe('zasady', () => {
  it('każda wskazówka ma podstawę prawną, a ostrzeżenie o prywatnych zakupach jest zawsze', () => {
    for (const form of ['skala', 'liniowy', 'ryczalt'] as const) {
      const r = buildSavings(facts({ form, revenue: 200_000, costs: 50_000, rate: 8.5 }))
      expect(r.tips.every(t => /art\. \d/.test(t.basis))).toBe(true)
      expect(tip(r, 'prywatne_zakupy')).toBeDefined()
    }
  })
  it('paragon z NIP: do końca 2026 r. faktura, od 2027 r. już nie', () => {
    const f = facts({ form: 'skala', revenue: 200_000, costs: 50_000 })
    expect(tip(buildSavings(f), 'paragony')!.text).toContain('Do 31.12.2026')
    expect(tip(buildSavings({ ...f, today: '2027-01-02' }), 'paragony')!.text).toContain('nie jest już fakturą')
  })
  it('formę na bieżący rok wybiera się do 20 lutego', () => {
    expect(formChoiceYear('2027-02-20')).toBe(2027)
    expect(formChoiceYear('2027-02-21')).toBe(2028)
  })
  it.skipIf(IS_UA)('tekst dla modelu: VAT do odzyskania jest jednorazowy', () => {
    const f = facts({ form: 'skala', revenue: 200_000, costs: 50_000, badDebts: { count: 1, vat: 2300 } })
    expect(savingsText(f, buildSavings(f))).toContain('[ok. 2300 zł jednorazowo]')
  })
  it('wydatki bez faktury: suma niepokrytych kwot i najwięksi odbiorcy', () => {
    const t = (amount: number, name: string | null, matched = 0) => ({
      id: 'x',
      amount,
      matched_amount: matched,
      status: 'new',
      title: null,
      counterparty_name: name,
    })
    expect(groupUncovered([t(-100, 'A'), t(-50, 'B', 20), t(-5, null), t(-40, 'A')])).toEqual({
      count: 4,
      sum: 175,
      top: [
        { name: 'A', sum: 140 },
        { name: 'B', sum: 30 },
      ],
    })
  })
  it.skipIf(IS_UA)('narzędzie tylko dla osób z dostępem do podatków (czat i WhatsApp)', () => {
    for (const file of ['app/api/si-msk/chat/route.ts', 'lib/si-msk/ask.ts']) {
      const src = readFileSync(file, 'utf8')
      const at = src.indexOf('jak_placic_mniej:')
      expect(src.slice(at - 80, at)).toContain("sections.includes('taxes')")
    }
  })
})
