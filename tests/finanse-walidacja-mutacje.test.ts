import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * Rozliczenie walutowe, zamknięty miesiąc ksiąg i identyfikatory – testy dopisane po teście mutacyjnym
 *. Oczekiwane kwoty policzone ręcznie w komentarzach (nie funkcją testowaną).
 */

const periods: { company_id: string; period: string; status: string }[] = []
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const f: [string, unknown][] = []
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (f.push([k, v]), q),
        maybeSingle: async () => ({
          data: periods.find(r => f.every(([k, v]) => (r as Record<string, unknown>)[k] === v)) ?? null,
          error: null,
        }),
      }
      return q
    },
  }),
}))

import { fxSettlement } from '@/lib/invoicing/fx-settlement'
import { periodClosedError } from '@/lib/gl/periods-server'
import { isValidAccount, isValidNip, isValidPesel, isValidRegon } from '@/lib/country/pl/identifiers'
import { buildInvoice, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import { calcInvoice, num } from '@/lib/invoicing/calc'
import { validateNumberPattern } from '@/lib/invoicing/numbering'
import { normalizeBlockedSender } from '@/lib/email/inbound-core'
import { advanceBreakdown, type VatBreakdownRow } from '@/lib/invoicing/calc'
import { getVatRate } from '@/lib/invoicing/vat'
import { rateDateError } from '@/lib/invoicing/mpp-rate'
import { formatInvoiceNumber } from '@/lib/invoicing/numbering'
import { daysLate } from '@/lib/invoicing/late-interest'

describe('fxSettlement: dodatnie i ujemne różnice kursowe osobno', () => {
  it('faktura 4,30; wpłata 100 EUR po 4,35 (+5,00 przychód) i 100 EUR po 4,20 (−10,00 koszt)', () => {
    // 100 × 4,35 = 435,00 − 430,00 = +5,00; 100 × 4,20 = 420,00 − 430,00 = −10,00; razem −5,00
    const r = fxSettlement(4.3, [
      { amount: 100, payment_date: '2026-11-10', exchange_rate: 4.35 },
      { amount: 100, payment_date: '2026-11-20', exchange_rate: 4.2 },
    ])
    expect(r.positive).toBe(5)
    expect(r.negative).toBe(-10)
    expect(r.total).toBe(-5)
    expect(r.rows.map(x => x.diff)).toEqual([5, -10])
  })
})

describe('periodClosedError: zamknięty miesiąc pełnej księgowości', () => {
  it('data w zamkniętym miesiącu → komunikat; inny miesiąc, otwarty miesiąc i inna firma → null', async () => {
    periods.push(
      { company_id: 'A', period: '2026-09', status: 'closed' },
      { company_id: 'A', period: '2026-10', status: 'open' },
    )
    expect(await periodClosedError('A', '2026-09-15')).toMatch(/Miesiąc 2026-09 jest zamknięty/)
    expect(await periodClosedError('A', '2026-10-01')).toBeNull()
    expect(await periodClosedError('A', '2026-08-31')).toBeNull()
    expect(await periodClosedError('B', '2026-09-15')).toBeNull()
  })
})

describe('identyfikatory: długość', () => {
  it('NIP z 11 cyframi (poprawne pierwsze 10) jest nieprawidłowy', () => {
    expect(isValidNip('5260250274')).toBe(true)
    expect(isValidNip('52602502741')).toBe(false)
  })
  it('numer rachunku z samych cyfr musi mieć 26 cyfr (NRB), nawet gdy suma kontrolna się zgadza', () => {
    // „45” + 20 cyfr: cyfry kontrolne policzone dla PL (mod 97 = 1), ale to nie jest 26-cyfrowy NRB
    expect(isValidAccount('4510901014000000000001')).toBe(false)
    expect(isValidAccount('PL61109010140000071219812874')).toBe(true)
  })
  it('PESEL z cyfrą kontrolną 0 i REGON z resztą 10 (cyfra kontrolna 0) są poprawne', () => {
    // PESEL 4405140109|0: 4+12+0+45+1+12+0+9+0+27 = 110, 110 mod 10 = 0 → (10 − 0) mod 10 = 0
    expect(isValidPesel('44051401090')).toBe(true)
    expect(isValidPesel('44051401091')).toBe(false)
    // REGON 12345616|0: 8+18+6+12+20+30+6+42 = 142, 142 mod 11 = 10 → 10 mod 10 = 0
    expect(isValidRegon('123456160')).toBe(true)
    expect(isValidRegon('123456161')).toBe(false)
  })
})

describe('buildInvoice: wystawienie odrzuca błędne dane (każde pole osobno)', () => {
  const base = (o: Partial<InvoiceInput> = {}): InvoiceInput => ({
    company_id: 'c',
    kind: 'VAT',
    issue_date: '2026-12-10',
    sale_date: '2026-12-10',
    currency: 'UAH',
    buyer_id_type: 'NIP',
    buyer_nip: '14360570',
    buyer_name: 'Nabywca',
    buyer_country: 'UA',
    items: [{ name: 'Usługa', quantity: 1, unit_price: 100, vat_rate: '20' }],
    ...o,
  })
  const errs = (o: Partial<InvoiceInput>) => {
    const r = buildInvoice(base(o), true)
    return 'errors' in r ? r.errors.join(' | ') : ''
  }

  it('poprawna faktura krajowa przechodzi: 100 netto, 20 ПДВ, 120 brutto', () => {
    const r = buildInvoice(base(), true)
    expect('errors' in r ? r.errors : []).toEqual([])
    if ('row' in r) expect([r.row.net_total, r.row.vat_total, r.row.gross_total]).toEqual([100, 20, 120])
  })

  it.each([
    [{ issue_date: '2026-13-45x' }, /Nieprawidłowa data wystawienia/],
    [{ sale_date: '10.12.2026' }, /Nieprawidłowa data sprzedaży/],
    [{ currency: 'EURO' }, /Nieprawidłowa waluta/],
    [{ buyer_nip: '14360571' }, /[Кк]од/],
    [{ currency: 'EUR' }, /Вкажіть курс валюти/],
    [{ items: [{ name: 'Paliwo', quantity: 1, unit_price: 100, vat_rate: '23', gtu: 'GTU_14' }] }, /zły kod GTU/],
    [{ items: [{ name: 'Usługa', quantity: 1, unit_price: 100, vat_rate: '19' }] }, /nieznana stawka VAT/],
    [{ items: [{ name: 'Szkolenie', quantity: 1, unit_price: 100, vat_rate: 'zw' }] }, /Podaj podstawę zwolnienia/],
    [{ kind: 'KOR', corrected_invoice_id: 'f1' }, /Podaj przyczynę korekty/],
    [{ kind: 'ZAL', advance_amount: 0 }, /Podaj kwotę otrzymanej zaliczki/],
  ] as [Partial<InvoiceInput>, RegExp][])('%o → błąd %s', (o, re) => {
    expect(errs(o)).toMatch(re)
  })

  it('zaliczka 200 przy zamówieniu za 120 brutto → odrzucona; 100 → przyjęta', () => {
    expect(errs({ kind: 'ZAL', advance_amount: 200 })).toMatch(/Zaliczka nie może być wyższa/)
    const ok = buildInvoice(base({ kind: 'ZAL', advance_amount: 100 }), true)
    expect('row' in ok && ok.row.gross_total).toBe(100)
  })
})

describe('calcInvoice / num: rabat i liczby spoza zakresu', () => {
  it('rabat −10% nie podnosi ceny, rabat 150% nie daje ujemnej wartości', () => {
    // 1 × 100 zł, rabat obcięty do 0% → 100,00; rabat obcięty do 100% → 0,00
    expect(calcInvoice([{ quantity: 1, unit_price: 100, discount_pct: -10, vat_rate: '23' }], 'net').net_total).toBe(
      100,
    )
    expect(calcInvoice([{ quantity: 1, unit_price: 100, discount_pct: 150, vat_rate: '23' }], 'net').net_total).toBe(0)
  })
  it('NaN i Infinity → 0', () => {
    expect(num(NaN)).toBe(0)
    expect(num(Infinity)).toBe(0)
  })
})

describe('validateNumberPattern i lista zablokowanych nadawców', () => {
  it('wzór bez {NR} i numeracja miesięczna bez roku są odrzucane', () => {
    expect(validateNumberPattern('FV/{MM}/{RRRR}', 'monthly')).toMatch(/\{NR\}/)
    expect(validateNumberPattern('{NR}/{MM}', 'monthly')).toMatch(/\{MM\} i \{RRRR\}/)
    expect(validateNumberPattern('{NR}/{MM}/{RRRR}', 'monthly')).toBeNull()
  })
  it('„a@b” (bez domeny najwyższego poziomu) nie jest adresem do blokowania', () => {
    expect(normalizeBlockedSender('a@b')).toHaveProperty('error')
    expect(normalizeBlockedSender('jan@firma.pl')).toEqual({ sender: 'jan@firma.pl' })
  })
})

describe('calcInvoice: zaokrąglenia do groszy (kwoty policzone ręcznie)', () => {
  const line = (unit_price: number, vat_rate: string, quantity = 1) => ({ name: 'x', quantity, unit_price, vat_rate })

  it('od brutto: 123,00 brutto 23% → 100,00 netto + 23,00 VAT', () => {
    const r = calcInvoice([line(123, '23')], 'gross')
    expect([r.net_total, r.vat_total, r.gross_total]).toEqual([100, 23, 123])
  })
  it('VAT od sumy w stawce (art. 106e ust. 10): 3 × 0,07 zł → 0,21 × 23% = 0,0483 → 0,05 (nie 3 × 0,02)', () => {
    expect(calcInvoice([line(0.07, '23'), line(0.07, '23'), line(0.07, '23')], 'net').vat_total).toBe(0.05)
  })
  it('wartość pozycji zaokrąglona: 3 × 0,335 = 1,005 → 1,01', () => {
    expect(calcInvoice([line(0.335, '23', 3)], 'net').items[0].net).toBe(1.01)
  })
  it('suma grupy i suma netto bez szumu float: 0,10 + 0,20 = 0,30', () => {
    expect(calcInvoice([line(0.1, '23'), line(0.2, '23')], 'net').breakdown[0].net).toBe(0.3)
    expect(calcInvoice([line(0.1, '23'), line(0.2, '8')], 'net').net_total).toBe(0.3)
  })
  it('VAT grupy rozłożony na pozycje co do grosza: 3 × 0,43 → VAT 0,30 = 0,10 + 0,10 + 0,10', () => {
    // 1,29 × 23% = 0,2967 → 0,30; pozycje 0,43 × 23% = 0,0989 → 0,10, ostatnia = 0,30 − 0,20 = 0,10
    const r = calcInvoice([line(0.43, '23'), line(0.43, '23'), line(0.43, '23')], 'net')
    expect(r.items.map(i => i.vat)).toEqual([0.1, 0.1, 0.1])
  })
  it('stawka 5% trafia do grupy 3 (P_13_3), np II do grupy 9 (P_13_9), nieznany kod liczy się jak 20%', () => {
    expect(calcInvoice([line(100, '5')], 'net').breakdown[0]).toMatchObject({ group: '3', vat: 5 })
    expect(getVatRate('np II').group).toBe('9')
    expect(getVatRate('XX').percent).toBe(20)
  })
})

describe('advanceBreakdown: zaliczka rozłożona na stawki', () => {
  const row = (rate: string, gross: number): VatBreakdownRow => ({ rate, group: '1', net: gross, vat: 0, gross })
  it('zaliczka 100 zł przy trzech stawkach po 100 zł brutto → 33,33 + 33,33 + 33,34 = 100,00', () => {
    const r = advanceBreakdown([row('23', 100), row('8', 100), row('5', 100)], 100)
    expect(r.map(x => x.gross)).toEqual([33.33, 33.33, 33.34])
  })
  it('zamówienie o wartości 0 → brak rozkładu (bez dzielenia przez zero)', () => {
    expect(advanceBreakdown([row('23', 0), row('8', 0)], 100)).toEqual([])
  })
})

describe('numer faktury, odsetki, JPK', () => {
  it('{RR} = dwie ostatnie cyfry roku, {NR3} z zerami', () => {
    expect(formatInvoiceNumber('FV {NR3}/{MM}/{RR}', 5, '2026-12-10')).toBe('FV 005/12/26')
  })
  it('zapłata przed terminem = 0 dni opóźnienia', () => {
    expect(daysLate('2026-12-10', '2026-12-01')).toBe(0)
    expect(daysLate('2026-12-10', '2026-12-13')).toBe(3)
  })
})
