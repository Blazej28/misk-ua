import { describe, expect, it } from 'vitest'
import {
  describePurchases,
  idsByName,
  isSpendingQuestion,
  normalizeName,
  resolvePeriod,
  selectPurchases,
  sellerMatches,
  type PurchaseInvoice,
} from '@/lib/si-msk/purchases-core'
import { buildSystemPrompt } from '@/lib/si-msk/scope'

const inv = (p: Partial<PurchaseInvoice>): PurchaseInvoice => ({
  id: Math.random().toString(36).slice(2),
  invoice_number: 'FV/1',
  seller_name: 'TOI TOI Polska Sp. z o.o.',
  seller_nip: '5260300434',
  issue_date: '2026-03-10',
  net: 100,
  vat: 23,
  gross: 123,
  currency: 'UAH',
  paid: true,
  left: 0,
  category_id: null,
  project_id: null,
  ...p,
})

describe('dopasowanie dostawcy', () => {
  it('ignoruje wielkość liter, spacje, myślniki i polskie znaki', () => {
    expect(normalizeName('TOI TOI Polska Sp. z o.o.')).toBe('toitoipolskaspzoo')
    expect(sellerMatches('toitoi', 'TOI TOI Polska Sp. z o.o.', null)).toBe(true)
    expect(sellerMatches('Toi-Toi', 'TOI TOI Polska', null)).toBe(true)
    expect(sellerMatches('łódź', 'Hurtownia LODZ', null)).toBe(true)
    expect(sellerMatches('orlen', 'TOI TOI Polska', null)).toBe(false)
  })
  it('dopasowuje po NIP', () => {
    expect(sellerMatches('526-030-04-34', 'X', '5260300434')).toBe(true)
    expect(sellerMatches('PL5260300434', 'X', '5260300434')).toBe(true)
    expect(sellerMatches('5260300435', 'X', '5260300434')).toBe(false)
  })
  it('kategorie i projekty po fragmencie nazwy', () => {
    const list = [
      { id: 'a', name: 'Paliwo' },
      { id: 'b', name: 'Budowa Kraków – Nowa Huta' },
      { id: 'c', name: 'Budowa Gdańsk' },
    ]
    expect(idsByName(list, 'paliwa')).toEqual([])
    expect(idsByName(list, 'paliwo')).toEqual(['a'])
    expect(idsByName(list, 'krakow')).toEqual(['b'])
    expect(idsByName(list, 'budowa')).toEqual(['b', 'c'])
  })
})

describe('suma zakupów', () => {
  const invoices = [
    inv({ issue_date: '2026-01-15', net: 1000, vat: 230, gross: 1230 }),
    inv({ issue_date: '2026-02-15', net: 500, vat: 115, gross: 615, paid: false, left: 615 }),
    inv({ issue_date: '2025-12-31', net: 9999, vat: 0, gross: 9999 }),
    inv({ seller_name: 'ORLEN S.A.', seller_nip: '7740001454', net: 300, vat: 69, gross: 369 }),
    inv({
      issue_date: '2026-04-01',
      net: 200,
      vat: 46,
      gross: 246,
      lines: [
        { net: 150, category_id: 'cat1', project_id: 'p1' },
        { net: 50, category_id: 'cat2', project_id: null },
      ],
    }),
  ]
  const names = {
    categories: new Map([
      ['cat1', 'Usługi'],
      ['cat2', 'Inne'],
    ]),
    projects: new Map([['p1', 'Budowa A']]),
  }

  it('liczy dostawcę w roku: liczba faktur, netto, brutto, do zapłaty', () => {
    const f = { seller: 'toitoi', from: '2026-01-01', to: '2026-12-31' }
    const parts = selectPurchases(invoices, f)
    const text = describePurchases(parts, f, names)
    expect(text).toContain('Wynik: 3 faktur')
    expect(text).toMatch(/netto 1\s?700,00 грн/)
    expect(text).toMatch(/brutto 2\s?091,00 грн/)
    expect(text).toContain('Nieopłacone z tego: 615,00 грн')
    expect(text).toContain('TOI TOI Polska Sp. z o.o. (NIP 5260300434)')
    expect(text).not.toContain('ORLEN')
    expect(text).toContain('Wg miesięcy:')
  })

  it('kategoria/projekt liczy tylko pasującą część faktury podzielonej', () => {
    const f = { from: '2026-01-01', to: '2026-12-31', projectIds: ['p1'] }
    const parts = selectPurchases(invoices, f)
    expect(parts).toHaveLength(1)
    expect(parts[0].net).toBe(150)
    expect(parts[0].gross).toBeCloseTo(184.5)
    expect(describePurchases(parts, f, names, { project: 'Budowa A' })).toContain('Projekt: Budowa A')
  })

  it('pusty wynik mówi wprost 0 faktur', () => {
    const f = { seller: 'nieistniejacy', from: '2026-01-01', to: '2026-12-31' }
    expect(describePurchases(selectPurchases(invoices, f), f, names)).toContain('0 faktur')
  })

  it('waluty obce osobno', () => {
    const f = { from: '2026-01-01', to: '2026-12-31' }
    const parts = selectPurchases([inv({ currency: 'EUR', net: 10, gross: 12.3 }), inv({})], f)
    const text = describePurchases(parts, f, names)
    expect(text).toContain('Wynik: 1 faktur')
    expect(text).toContain('EUR')
  })
})

describe('okres i rozpoznawanie pytań', () => {
  it('domyślnie od początku roku do dziś, odwraca zamienione daty', () => {
    expect(resolvePeriod(null, null, '2026-11-25')).toEqual({ from: '2026-01-01', to: '2026-11-25' })
    expect(resolvePeriod('2026-12-31', '2026-01-01', '2026-11-25')).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(resolvePeriod('1990-01-01', '2026-01-01', '2026-11-25').from).toBe('2020-01-01')
  })
  it('pytania o wydatki idą do MiSKi', () => {
    expect(isSpendingQuestion('ile wydaliśmy na toitoi w 2026')).toBe(true)
    expect(isSpendingQuestion('Ile zapłaciliśmy Orlenowi w marcu?')).toBe(true)
    expect(isSpendingQuestion('koszty paliwa w tym roku')).toBe(true)
    expect(isSpendingQuestion('kiedy termin VAT')).toBe(false)
  })
  it('instrukcje MiSKi wspominają narzędzie tylko, gdy rola widzi zakupy', () => {
    const base = {
      companyName: 'F',
      role: 'company_owner',
      isSuperAdmin: false,
      sections: ['costs' as const],
      dataBlock: '',
      today: '25 listopada 2026',
    }
    expect(buildSystemPrompt({ ...base, purchaseTool: true })).toContain('suma_zakupow')
    expect(buildSystemPrompt({ ...base, purchaseTool: false })).not.toContain('suma_zakupow')
  })
})
