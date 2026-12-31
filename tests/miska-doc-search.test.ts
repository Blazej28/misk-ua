import { describe, expect, it } from 'vitest'
import {
  amountOf,
  describeItems,
  itemMatches,
  mergeItems,
  searchPeriod,
  selectItems,
  whereText,
  type DsDocument,
  type DsPurchase,
  type DsTexts,
} from '@/lib/si-msk/doc-search-core'

const T: DsTexts = {
  eInvoice: 'KSeF',
  currency: 'PLN',
  movedNote: 'przeniesiono',
  taxId: 'NIP',
  statusLabels: {
    received: 'Otrzymany',
    to_verify: 'Do weryfikacji',
    to_clarify: 'Wymaga wyjaśnienia',
    approved: 'Zatwierdzony',
    booked: 'Zaksięgowany',
    rejected: 'Odrzucony',
  },
}

const purchase = (o: Partial<DsPurchase>): DsPurchase => ({
  id: 'p1',
  company_id: 'gold',
  origin: 'photo',
  invoice_number: 'FU/1/20261202',
  ksef_number: null,
  seller_name: 'Kaufland Polska Markety Sp. z o.o. Sp.j.',
  seller_nip: '1234567890',
  issue_date: '2026-12-02',
  created_at: '2026-12-10T09:04:54Z',
  gross: 49.95,
  currency: 'PLN',
  payment_status: 'paid',
  review_status: 'new',
  photo_review_status: 'approved',
  booking_type: null,
  booked_at: null,
  category: 'Paliwo i transport',
  description: 'Zimowy płyn do spryskiwaczy',
  document_id: 'd1',
  ...o,
})

const doc = (o: Partial<DsDocument>): DsDocument => ({
  id: 'd1',
  company_id: 'gold',
  document_type: 'receipt',
  status: 'received',
  verification_status: null,
  verification_note: null,
  source: 'whatsapp',
  counterparty: 'Kaufland Polska Markety Sp. z o.o. Sp.j.',
  contractor_nip: null,
  number: 'FU/1/20261202',
  amount: 49.95,
  currency: 'PLN',
  doc_date: '2026-12-02',
  created_at: '2026-12-10T09:04:22Z',
  ksef_invoice_id: 'p1',
  sales_invoice_id: null,
  duplicate_of: null,
  purchase_ai_error: null,
  file_name: 'zdjecie.jpg',
  description: null,
  ...o,
})

describe('MiSKa – szukaj_dokumentow', () => {
  it('domyślny okres to 4 miesiące, nie tydzień', () => {
    expect(searchPeriod(null, null, '2026-12-10')).toEqual({ from: '2026-08-12', to: '2026-12-10' })
    expect(searchPeriod('2026-12-31', '2026-12-01', '2026-12-10')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })

  it('kwota z frazy', () => {
    expect(amountOf('90,39')).toBe(90.39)
    expect(amountOf('49.95 zł')).toBe(49.95)
    expect(amountOf('kaufland')).toBeNull()
  })

  it('dokument i jego zakup to jedna pozycja', () => {
    const items = mergeItems([purchase({})], [doc({})])
    expect(items).toHaveLength(1)
    expect(items[0].purchase?.id).toBe('p1')
    expect(items[0].doc?.id).toBe('d1')
  })

  it('dopasowanie: nazwa bez wielkości liter, słowo „paragon”, kwota, NIP', () => {
    const [it0] = mergeItems([purchase({})], [doc({})])
    expect(itemMatches('kaufland', it0)).toBe(true)
    expect(itemMatches('paragon z Kauflandu', it0)).toBe(true) // odmiana
    expect(itemMatches('paragon kaufland', it0)).toBe(true)
    expect(itemMatches('49,95', it0)).toBe(true)
    expect(itemMatches('1234567890', it0)).toBe(true)
    expect(itemMatches('bricomarche', it0)).toBe(false)
  })

  it('paragon z 2.12 dodany 10.12 jest w okresie „od 3.12” (data dodania się liczy)', () => {
    const all = mergeItems([purchase({})], [doc({})])
    expect(selectItems(all, { query: 'kaufland', from: '2026-12-03', to: '2026-12-10' }).total).toBe(1)
    expect(selectItems(all, { query: 'kaufland', from: '2026-12-11', to: '2026-12-20' }).total).toBe(0)
  })

  it('gdzie jest: zatwierdzony zakup ze zdjęcia, szkic, dubel, brak zakupu', () => {
    const [ok] = mergeItems([purchase({})], [doc({})])
    expect(whereText(ok, T)).toContain('Faktury → Zakupy, miesiąc grudzień 2026')
    expect(whereText(ok, T)).toContain('zapłacony')
    const [draft] = mergeItems([purchase({ photo_review_status: 'pending' })], [doc({})])
    expect(whereText(draft, T)).toContain('SZKIC do zatwierdzenia')
    const [dub] = mergeItems([], [doc({ duplicate_of: 'x', ksef_invoice_id: null })])
    expect(whereText(dub, T)).toContain('DUBEL')
    const [none] = mergeItems([], [doc({ ksef_invoice_id: null, purchase_ai_error: 'nieczytelne' })])
    expect(whereText(none, T)).toContain('Odczytaj ponownie')
  })

  it('wynik podaje firmę, przeszukane firmy, przeniesienie i link', () => {
    const all = mergeItems(
      [purchase({ company_id: 'dop', id: 'p2', seller_name: 'Bricomarche Kapiri', gross: 90.39, document_id: 'd2' })],
      [
        doc({
          id: 'd2',
          company_id: 'dop',
          ksef_invoice_id: 'p2',
          counterparty: 'Bricomarche Kapiri',
          amount: 90.39,
          document_type: 'cost_invoice',
          verification_note: 'przeniesiono',
        }),
      ],
    )
    const r = selectItems(all, { query: 'bricomarche', from: '2026-08-12', to: '2026-12-10' })
    const companies = [
      { id: 'fach', name: 'KUPCY' },
      { id: 'dop', name: 'MALOWANIE WNĘTRZ' },
      { id: 'gold', name: 'ZEFIR' },
    ]
    const text = describeItems(
      r,
      {
        query: 'bricomarche',
        from: '2026-08-12',
        to: '2026-12-10',
        companies,
        searched: companies,
        link: it => `/x/${it.company_id}`,
      },
      T,
    )
    expect(text).toContain('Przeszukane firmy: KUPCY, MALOWANIE WNĘTRZ, ZEFIR')
    expect(text).toContain('[MALOWANIE WNĘTRZ] Faktura zakupu – Bricomarche Kapiri')
    expect(text).toContain('jest TYLKO tutaj')
    expect(text).toContain('Link: /x/dop')
    const empty = describeItems(
      selectItems(all, { query: 'leroy', from: '2026-08-12', to: '2026-12-10' }),
      { query: 'leroy', from: '2026-08-12', to: '2026-12-10', companies, searched: companies, link: () => '' },
      T,
    )
    expect(empty).toContain('nic nie znaleziono w żadnej z przeszukanych firm')
  })
})
