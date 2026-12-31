/** Rejestry, które nie odpowiadają, i paragony z NIP od 2027 r.: „nie wiemy” zamiast zgadywania. */
import { IS_UA } from '@/lib/country'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkVies } from '@/lib/invoicing/vies'
import { purchaseDoubts, receiptNeedsKsefInvoice } from '@/lib/documents/late-period-core'
import { bookingFor, PurchaseAi, purchaseBuyer, toPurchaseReading } from '@/lib/documents/photo-purchase-core'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('rejestry', () => {
  it.each([
    [429, { code: 'WL-191' }, null],
    [200, { result: { subject: null } }, false],
    [200, { result: { subject: { name: 'Firma', statusVat: 'Czynny' } } }, true],
  ])('wykaz VAT: HTTP %i → status VAT %#', async (status, wl, expected) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const gus =
      '<DaneSzukajPodmiotyResult><![CDATA[<dane><Nazwa>Firma</Nazwa></dane>]]></DaneSzukajPodmiotyResult><ZalogujResult>S</ZalogujResult>'
    vi.stubEnv('GUS_API_KEY', 'test')
    vi.resetModules()
    const { lookupCompanyByNip: lookup } = await import('@/lib/registry/company-lookup')
    vi.stubGlobal('fetch', async (u: string) =>
      String(u).includes('stat.gov.pl') ? new Response(gus) : Response.json(wl, { status }),
    )
    const r = await lookup('5260250995')
    vi.unstubAllEnvs()
    expect(r.ok && r.data.isVatPayer).toBe(expected)
  })

  it.each([200, 500])('VIES przeciążony (HTTP %i) → „nie wiadomo”, nie „nieważny”', async status => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ actionSucceed: false, errorWrappers: [{ error: 'MS_MAX_CONCURRENT_REQ' }] }, { status }),
    )
    expect(await checkVies('DE', '811569869')).toMatchObject({ status: 'unavailable', error: 'MS_MAX_CONCURRENT_REQ' })
  })

  it('VIES: wyraźne „nie” nadal znaczy nieważny', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ valid: false }))
    expect((await checkVies('DE', '811569869')).status).toBe('invalid')
  })
})

describe('paragon z NIP', () => {
  const OUR = '5260250995'
  const read = (issue_date: string, name = 'Paliwo') =>
    toPurchaseReading(
      PurchaseAi.parse({
        doc_kind: 'receipt',
        number: 'W1',
        issue_date,
        seller_name: 'Stacja',
        seller_nip: '5260250274',
        buyer_nip: OUR,
        gross_total: 123,
        vat_total: 23,
        prices: 'gross',
        confidence: 0.99,
        items: [{ name, quantity: 1, vat_rate: 23, value: 123 }],
      }),
      { ourNip: OUR },
    )
  const doubts = (r: ReturnType<typeof read>) => purchaseDoubts(r, { today: '2027-02-01' })

  it('do 31.12.2026 jak dotąd: pełne odliczenie', () => {
    const r = read('2026-12-31')
    expect(r.kind).toBe('simplified')
    expect(doubts(r)).toEqual([])
    expect(bookingFor(r.kind, receiptNeedsKsefInvoice(r)).vat_deduction).toBeNull()
  })
  it('przejazd autostradą i bilet to wyjątki', () => {
    for (const n of ['Przejazd autostradą A4', 'Bilet jednorazowy'])
      expect(receiptNeedsKsefInvoice(read('2027-01-15', n))).toBe(false)
  })
  it.skipIf(IS_UA)('kwit z taksówki to nie bilet: bez automatycznego odliczenia', () => {
    for (const n of ['Przejazd taxi', 'Przejazd taksówką', 'Taxi 12 km', 'Przejazd Uber'])
      expect(receiptNeedsKsefInvoice(read('2027-01-15', n)), n).toBe(true)
    expect(receiptNeedsKsefInvoice(read('2026-12-31', 'Przejazd taxi'))).toBe(false)
  })
})

describe('nabywca na fakturze', () => {
  const firm = { name: 'Firma', nip: '5260250995' }
  it('faktura na osobę prywatną zachowuje jej dane i nie dostaje NIP-u firmy', () => {
    const r = { kind: 'invoice' as const, foreign: false, buyerName: 'Jan Kowalski', buyerNip: null }
    expect(purchaseBuyer(r, firm)).toEqual({ name: 'Jan Kowalski', nip: null })
  })
  it('paragon bez nabywcy dostaje dane firmy', () => {
    expect(purchaseBuyer({ kind: 'receipt', foreign: false, buyerName: null, buyerNip: null }, firm)).toEqual(firm)
  })
})
