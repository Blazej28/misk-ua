import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { amountInWords, num } from '@/lib/invoicing/calc'
import { buildInvoice, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import {
  chance,
  findCounterexample,
  int,
  isCalendarDate,
  nastyAmount,
  nastyString,
  pick,
  seedFromEnv,
  type Rng,
} from './fuzz-helpers'

/**
 * formularz faktury z błędnymi danymi ma dostać czytelny błąd (400),
 * a nie przejść dalej i wywrócić zapis w bazie (500: „date/time field value out of range”, „numeric field overflow”)
 * albo zapisać nonsens (ujemny kurs waluty, kwota 1000× za mała z „1.234,56”).
 */

vi.mock('@/lib/session', () => ({ getRequestUser: async () => ({ id: 'u1' }) }))

const SEED = seedFromEnv(20261216)
const MAX_MONEY = 9_999_999_999_999.99 // numeric(15,2)
const MAX_RATE = 999_999.999999 // sales_invoices.exchange_rate numeric(12,6)

const VALID_RATES = ['23', '8', '5', '0 KR', '0 WDT', '0 EX', 'zw', 'np I', 'np II', 'oo', 'marza', 'OSS 19']

const base = (over: Partial<InvoiceInput> = {}): InvoiceInput =>
  ({
    company_id: 'c1',
    kind: 'VAT',
    issue_date: '2026-03-29',
    sale_date: '2026-03-28',
    currency: 'UAH',
    buyer_id_type: 'NIP',
    buyer_nip: '7010317790',
    buyer_name: 'Nabywca sp. z o.o.',
    calc_from: 'net',
    items: [{ name: 'Usługa', quantity: 1, unit_price: 100, vat_rate: '23' }],
    ...over,
  }) as InvoiceInput

function genInput(r: Rng): InvoiceInput {
  return base({
    kind: pick(r, ['VAT', 'KOR', 'ZAL', 'UPR', 'PRO', 'XXX']),
    issue_date: pick(r, [
      '2026-03-29',
      '2024-02-29',
      '2025-02-29',
      '2026-02-30',
      '2026-13-01',
      '2026-00-10',
      '0000-00-00',
      '',
    ]),
    sale_date: pick(r, [null, '2026-03-28', '2026-04-31', '2023-02-29']),
    due_date: pick(r, [null, '2026-04-12', '2026-06-31']),
    currency: pick(r, ['UAH', 'EUR', 'USD', 'CHF', 'GBP', 'JPY']),
    exchange_rate: pick(r, [4.3, '4,3215', -4.3, '-0,01', 0, 1e-9, 1e6, 2e6, nastyAmount(r)]),
    paid_amount: nastyAmount(r),
    advance_amount: nastyAmount(r),
    corrected_invoice_id: 'x',
    correction_reason: 'pomyłka',
    exemption_basis: 'art. 43 ust. 1 pkt 37',
    buyer_country: 'DE',
    items: Array.from({ length: int(r, 1, 4) }, () => ({
      name: pick(r, ['Usługa', nastyString(r, 2) || 'x']),
      quantity: chance(r, 0.5) ? nastyAmount(r) : pick(r, [1, 2, 1e6, 1e7, 1e9]),
      unit_price: chance(r, 0.5) ? nastyAmount(r) : pick(r, [100, 1e6, 1e7, 1e9]),
      discount_pct: pick(r, [0, 10, nastyAmount(r)]),
      vat_rate: pick(r, VALID_RATES),
      is_before: chance(r, 0.15),
    })),
  } as Partial<InvoiceInput>)
}

describe('buildInvoice – dane przyjęte do zapisu mieszczą się w kolumnach bazy', () => {
  it(`3000 losowych formularzy (szkic i wystawienie): poprawne daty, skończone kwoty ≤ 10^13, kurs > 0; seed ${SEED}`, () => {
    const ce = findCounterexample({
      seed: SEED,
      runs: 3000,
      gen: genInput,
      prop: input => {
        for (const issue of [false, true]) {
          const b = buildInvoice(input, issue, { skipClassification: true })
          if ('errors' in b) continue
          const row = b.row
          for (const k of ['issue_date', 'sale_date', 'due_date'] as const) {
            const v = row[k] as string | null
            if (v != null && !isCalendarDate(v)) return `${issue ? 'wystawienie' : 'szkic'}: ${k} = ${v}`
          }
          for (const k of [
            'net_total',
            'vat_total',
            'gross_total',
            'vat_total_pln',
            'paid_amount',
            'advance_amount',
            'order_total',
          ]) {
            const v = row[k] as number | null
            if (v == null) continue
            if (!Number.isFinite(v) || Math.abs(v) > MAX_MONEY) return `${k} = ${v}`
          }
          // pozycje: kwoty numeric(15,2), ilość numeric(18,6), cena numeric(18,4)
          const LIMIT: Record<string, number> = {
            net: MAX_MONEY,
            vat: MAX_MONEY,
            gross: MAX_MONEY,
            quantity: 999_999_999_999.999999,
            unit_price: 99_999_999_999_999.9999,
          }
          for (const it of b.items)
            for (const k of Object.keys(LIMIT))
              if (!Number.isFinite(it[k] as number) || Math.abs(it[k] as number) > LIMIT[k])
                return `pozycja ${k} = ${it[k]}`
          const rate = row.exchange_rate as number | null
          if (rate != null && !(rate > 0 && rate <= MAX_RATE)) return `exchange_rate = ${rate}`
        }
        return true
      },
    })
    expect(
      ce,
      ce ? `seed ${ce.seed} run ${ce.run}: ${ce.message}\n${JSON.stringify(ce.minimal).slice(0, 1500)}` : '',
    ).toBeNull()
  })

  it('29 lutego: 2024 i 2028 tak, 2025/2026 nie; 31 kwietnia i 13. miesiąc nie', () => {
    expect('errors' in buildInvoice(base({ issue_date: '2024-02-29' }), true)).toBe(false)
    expect('errors' in buildInvoice(base({ issue_date: '2028-02-29' }), false)).toBe(false)
    for (const d of ['2025-02-29', '2026-02-29', '2026-04-31', '2026-13-01', '2026-00-10'])
      expect(buildInvoice(base({ issue_date: d }), false), d).toHaveProperty('errors')
    expect(buildInvoice(base({ sale_date: '2026-06-31' }), false)).toHaveProperty('errors')
    expect(buildInvoice(base({ due_date: '2026-02-30' }), false)).toHaveProperty('errors')
  })

  it('ujemny, zerowy albo zbyt duży kurs waluty – błąd, a nie faktura z VAT w UAH = 0 lub ujemnym', () => {
    for (const rate of [-4.3, '-4,3', 1e6, 1e-9])
      expect(buildInvoice(base({ currency: 'EUR', exchange_rate: rate as number }), true), String(rate)).toHaveProperty(
        'errors',
      )
    const ok = buildInvoice(base({ currency: 'EUR', exchange_rate: '4,3215' as unknown as number }), true)
    expect('errors' in ok).toBe(false)
    if (!('errors' in ok)) expect(ok.row.vat_total_pln).toBe(99.39) // 23 EUR × 4,3215 = 99,3945 → 99,39
  })

  it('kwota ponad zakres numeric(15,2) – błąd zamiast „numeric field overflow” (500) albo NaN', () => {
    const big = buildInvoice(
      base({ items: [{ name: 'x', quantity: 1e7, unit_price: 1e7, vat_rate: '23' }] } as Partial<InvoiceInput>),
      false,
    )
    expect(big).toHaveProperty('errors')
    const nan = buildInvoice(
      base({ items: [{ name: 'x', quantity: 1e10, unit_price: 1e10, vat_rate: '23' }] } as Partial<InvoiceInput>),
      false,
    )
    expect(nan).toHaveProperty('errors')
  })
})

describe('buildInvoice – stawka VAT spoza listy nigdy nie zamienia się po cichu w 23%', () => {
  it(`3000 formularzy z losowymi stawkami: brak wyjątku, nieznana stawka = błąd; seed ${SEED + 1}`, () => {
    const ce = findCounterexample({
      seed: SEED + 1,
      runs: 3000,
      gen: r =>
        base({
          currency: pick(r, ['UAH', 'EUR']),
          exchange_rate: 4.3,
          exemption_basis: 'art. 43',
          items: Array.from({ length: int(r, 1, 4) }, () => ({
            name: pick(r, ['Usługa', '', nastyString(r, 2)]),
            quantity: nastyAmount(r),
            unit_price: nastyAmount(r),
            vat_rate: pick(r, [...VALID_RATES, '', '24', '23%', 'ZW', 'OSS 0', 'OSS 101', 'np', nastyString(r, 1)]),
          })),
        } as Partial<InvoiceInput>),
      prop: input => {
        for (const issue of [false, true]) {
          const b = buildInvoice(input, issue, { skipClassification: true })
          // pozycja liczy się, gdy ma nazwę albo niezerową cenę (jak w formularzu)
          const counted = (input.items ?? []).filter(i => String(i.name ?? '').trim() || num(i.unit_price) !== 0)
          const unknown = counted.some(
            i => !VALID_RATES.includes(String(i.vat_rate)) && !/^OSS \d{1,2}(\.\d{1,2})?$/.test(String(i.vat_rate)),
          )
          if (unknown && !('errors' in b)) return `nieznana stawka przyjęta: ${b.items.map(i => i.vat_rate).join(',')}`
        }
        return true
      },
    })
    expect(
      ce,
      ce ? `seed ${ce.seed} run ${ce.run}: ${ce.message}\n${JSON.stringify(ce.minimal).slice(0, 1500)}` : '',
    ).toBeNull()
  })
})

describe('kwoty tekstem', () => {
  it('num: separator tysięcy z kropką albo przecinkiem nie zmniejsza kwoty 1000×', () => {
    expect(num('1.234,56')).toBe(1234.56)
    expect(num('1,234.56')).toBe(1234.56)
    expect(num('1 234,56')).toBe(1234.56)
    expect(num('12.345.678,9')).toBe(12345678.9)
    expect(num('12,5')).toBe(12.5)
    expect(num('12.5')).toBe(12.5)
    expect(num('-1.234,50')).toBe(-1234.5)
    expect(num('abc')).toBe(0)
    expect(num('Infinity')).toBe(0)
  })

  it('amountInWords: kwoty do 9 999 999 999 999,99 грн bez wyjątku (biliony)', () => {
    for (const v of [999_999_999_999.99, 1e12, 1_234_567_890_123.45, MAX_MONEY, -1e12])
      expect(() => amountInWords(v), String(v)).not.toThrow()
    expect(amountInWords(1e12)).toBe('один трильйон гривень 00 копійок')
    expect(amountInWords(2_000_000_000_000)).toBe('два трильйони гривень 00 копійок')
  })

  it('amountInWords: Infinity i NaN bez zawieszenia (pętla bez końca przed poprawką)', () => {
    const t = Date.now()
    expect(typeof amountInWords(Infinity)).toBe('string')
    expect(typeof amountInWords(NaN)).toBe('string')
    expect(Date.now() - t).toBeLessThan(1000)
  })
})

describe('data wystawienia domyślnie w strefie Polski', () => {
  afterEach(() => vi.useRealTimers())
  it('31.12.2026 23:30 UTC = 1.01.2027 00:30 w Warszawie → data wystawienia 2027-01-01 (okres VAT i numeracja stycznia)', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-31T23:30:00Z'))
    const b = buildInvoice(base({ issue_date: undefined }), false)
    expect('errors' in b).toBe(false)
    if (!('errors' in b)) expect(b.row.issue_date).toBe('2027-01-01')
  })
  it('zmiana czasu: 29.03.2026 22:30 UTC (00:30 czasu letniego 30.03) → 2026-03-30', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-29T22:30:00Z'))
    const b = buildInvoice(base({ issue_date: undefined }), false)
    if (!('errors' in b)) expect(b.row.issue_date).toBe('2026-03-30')
  })
})

describe('GET /api/invoicing/exchange-rate – nieistniejąca data', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('2026-02-30 i 2026-13-01 → 400 (wcześniej 200 z kursem dla 2.03 albo 502 „Invalid time value”), bez zapytania do NBP', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', async (u: string) => {
      calls.push(u)
      return new Response(JSON.stringify([{ cc: 'EUR', rate: 44.2, exchangedate: '02.03.2026' }]))
    })
    const { GET } = await import('@/app/api/invoicing/exchange-rate/route')
    for (const d of ['2026-02-30', '2026-13-01']) {
      const res = await GET(new NextRequest(`http://localhost/api/invoicing/exchange-rate?currency=EUR&date=${d}`))
      expect(res.status, d).toBe(400)
    }
    expect(calls).toHaveLength(0)
    const ok = await GET(new NextRequest('http://localhost/api/invoicing/exchange-rate?currency=EUR&date=2026-03-02'))
    expect(ok.status).toBe(200)
  })
})
