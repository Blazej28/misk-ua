import { describe, expect, it } from 'vitest'
import {
  buildInvoice,
  issueDateRangeError,
  MAX_ISSUE_DAYS_AHEAD,
  type InvoiceInput,
} from '@/lib/invoicing/invoice-service'

/**
 * Wystawienie faktury: ujemna faktura zwykła i data z literówką w roku (2099) przechodziły
 * i dostawały numer (audyt 17.12.2026, ST-FUZ-003). Szkic dalej zapisuje się bez tych kontroli.
 */
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Kyiv' }).format(new Date())
const plusDays = (n: number) => {
  const d = new Date(`${today}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const base = (over: Partial<InvoiceInput> = {}): InvoiceInput =>
  ({
    company_id: 'c1',
    kind: 'VAT',
    issue_date: today,
    sale_date: today,
    currency: 'UAH',
    buyer_id_type: 'NIP',
    buyer_nip: '7010317790',
    buyer_name: 'Nabywca sp. z o.o.',
    calc_from: 'net',
    items: [{ name: 'Usługa', quantity: 1, unit_price: 100, vat_rate: '23' }],
    ...over,
  }) as InvoiceInput
const errorsOf = (r: ReturnType<typeof buildInvoice>) => ('errors' in r ? r.errors : [])

describe('wystawienie faktury – zakres danych', () => {
  it('ujemna faktura zwykła nie wystawi się, z podpowiedzią o korekcie', () => {
    const r = buildInvoice(base({ items: [{ name: 'Zwrot', quantity: 1, unit_price: -500, vat_rate: '23' }] }), true)
    expect(errorsOf(r).join(' ')).toMatch(/nie może być ujemna.*korygując/)
  })

  it('pozycja rabatowa z minusem przy dodatniej sumie przechodzi', () => {
    const r = buildInvoice(
      base({
        items: [
          { name: 'Usługa', quantity: 1, unit_price: 1000, vat_rate: '23' },
          { name: 'Rabat', quantity: 1, unit_price: -100, vat_rate: '23' },
        ],
      }),
      true,
    )
    expect(errorsOf(r)).toEqual([])
  })

  it('szkic z ujemną kwotą dalej się zapisuje (kontrola dopiero przy wystawieniu)', () => {
    const r = buildInvoice(base({ items: [{ name: 'X', quantity: 1, unit_price: -5, vat_rate: '23' }] }), false)
    expect(errorsOf(r)).toEqual([])
  })

  it('data wystawienia 2099 i 1026 jest odrzucona, dziś i za 31 dni – przyjęta', () => {
    expect(errorsOf(buildInvoice(base({ issue_date: '2099-01-01' }), true)).join(' ')).toMatch(/najwyżej 31 dni/)
    expect(errorsOf(buildInvoice(base({ issue_date: '1026-05-01' }), true)).join(' ')).toMatch(/sprawdź rok/)
    expect(errorsOf(buildInvoice(base(), true))).toEqual([])
    expect(issueDateRangeError(plusDays(MAX_ISSUE_DAYS_AHEAD), today)).toBeNull()
    expect(issueDateRangeError(plusDays(MAX_ISSUE_DAYS_AHEAD + 1), today)).not.toBeNull()
  })

  it('granica liczy się od dnia w Polsce, także na przełomie roku', () => {
    expect(issueDateRangeError('2027-01-31', '2026-12-31')).toBeNull()
    expect(issueDateRangeError('2027-02-01', '2026-12-31')).not.toBeNull()
  })
})
