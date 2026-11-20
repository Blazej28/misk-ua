import { describe, it, expect } from 'vitest'
import { autoPickPurchase, noInvoiceReason, parseSplitPayment, rankPurchaseCandidates, type PurchaseInvoice, type TxLike } from '@/lib/bank/purchase-rank'
import { plural } from '@/lib/bank/text'

const inv = (o: Partial<PurchaseInvoice>): PurchaseInvoice => ({
  id: 'i1',
  number: 'FV/12/11/2026',
  seller_name: 'Hurtownia Budmat Sp. z o.o.',
  seller_nip: '5260250274',
  issue_date: '2026-11-02',
  currency: 'PLN',
  net: 1000,
  vat: 230,
  gross: 1230,
  paid_amount: 0,
  payment_status: 'unpaid',
  ...o,
})
const tx = (o: Partial<TxLike>): TxLike => ({
  amount: -1230,
  matched_amount: 0,
  currency: 'PLN',
  booking_date: '2026-11-10',
  title: null,
  counterparty_name: null,
  ...o,
})

describe('parseSplitPayment', () => {
  it('czyta komunikat MPP', () => {
    expect(parseSplitPayment('/VAT/230,00/IDC/526-025-02-74/INV/FV/12/11/2026/TXT/zapłata')).toEqual({ vat: 230, nip: '5260250274', invoice: 'FV/12/11/2026' })
  })
  it('zwykły tytuł to nie MPP', () => {
    expect(parseSplitPayment('Zapłata za FV/12/11/2026')).toBeNull()
  })
})

describe('rankPurchaseCandidates', () => {
  it('numer faktury i kwota brutto → auto', () => {
    const t = tx({ title: 'Zapłata FV/12/11/2026', counterparty_name: 'BUDMAT SP Z O O' })
    const c = rankPurchaseCandidates(t, [inv({})])
    expect(c[0].reasons).toContain('numer faktury w tytule')
    expect(c[0].reasons).toContain('kwota zgodna')
    expect(autoPickPurchase(t, [inv({})])?.[0].id).toBe('i1')
  })
  it('wpływ nie jest dopasowywany do faktury zakupowej', () => {
    expect(rankPurchaseCandidates(tx({ amount: 1230, title: 'FV/12/11/2026' }), [inv({})])).toEqual([])
  })
  it('split payment: z rachunku głównego zeszła tylko kwota netto', () => {
    const t = tx({ amount: -1000, title: '/VAT/230,00/IDC/5260250274/INV/FV 12/11/2026/TXT/towar' })
    const [c] = rankPurchaseCandidates(t, [inv({})])
    expect(c.split_payment).toBe(true)
    expect(c.vat_amount).toBe(230)
    expect(c.reasons).toContain('kwota netto (split payment)')
    expect(c.reasons).toContain('NIP sprzedawcy')
    expect(autoPickPurchase(t, [inv({})])?.[0].amount).toBe(1000)
  })
  it('split payment: pełna kwota brutto z VAT w komunikacie', () => {
    const t = tx({ amount: -1230, title: '/VAT/230,00/IDC/5260250274/INV/FV/12/11/2026/TXT/' })
    const [c] = rankPurchaseCandidates(t, [inv({})])
    expect(c.split_payment).toBe(true)
    expect(c.reasons).toContain('kwota zgodna')
  })
  it('sama kwota przy dwóch takich samych fakturach nie wystarcza do auto', () => {
    const t = tx({ title: 'przelew' })
    expect(autoPickPurchase(t, [inv({ id: 'a', number: 'A/1' }), inv({ id: 'b', number: 'B/1' })])).toBeNull()
  })
  it('kwota + NIP + nazwa bez numeru → auto', () => {
    const t = tx({ title: 'Zapłata NIP 5260250274', counterparty_name: 'Hurtownia Budmat' })
    expect(autoPickPurchase(t, [inv({ number: 'X/99' }), inv({ id: 'z', number: 'Y/1', gross: 500, seller_nip: null, seller_name: 'Inna' })])?.[0].id).toBe('i1')
  })
  it('inna waluta jest pomijana', () => {
    expect(rankPurchaseCandidates(tx({ currency: 'EUR', title: 'FV/12/11/2026' }), [inv({})])).toEqual([])
  })
  it('kilka faktur w jednym przelewie', () => {
    const t = tx({ amount: -1730, title: 'FV/1/2026 FV/2/2026' })
    const pick = autoPickPurchase(t, [inv({ id: 'a', number: 'FV/1/2026', gross: 1230 }), inv({ id: 'b', number: 'FV/2/2026', gross: 500, vat: 0 })])
    expect(pick?.map(p => p.id).sort()).toEqual(['a', 'b'])
  })
})

describe('noInvoiceReason', () => {
  it.each([
    ['ZAKŁAD UBEZPIECZEŃ SPOŁECZNYCH', 'składki 11/2026', 'ZUS'],
    ['URZĄD SKARBOWY', 'PIT-4R', 'podatek'],
    ['Jan Kowalski', 'Wynagrodzenie za 10/2026', 'wynagrodzenie'],
    [null, 'Opłata za prowadzenie rachunku', 'opłata bankowa'],
    [null, 'Przelew własny', 'przelew własny'],
  ])('%s / %s → %s', (name, title, reason) => {
    expect(noInvoiceReason({ counterparty_name: name, title })).toBe(reason)
  })
  it('zwykła płatność za towar wymaga faktury', () => {
    expect(noInvoiceReason({ counterparty_name: 'Hurtownia Budmat', title: 'FV 12/11' })).toBeNull()
  })
  it('przelew MPP zawsze dotyczy faktury', () => {
    expect(noInvoiceReason({ counterparty_name: 'URZĄD', title: '/VAT/23,00/IDC/5260250274/INV/1/TXT/' })).toBeNull()
  })
})

describe('plural', () => {
  it('odmienia po polsku', () => {
    expect([1, 2, 5, 12, 22, 25].map(n => plural(n, 'wydatek', 'wydatki', 'wydatków'))).toEqual(['wydatek', 'wydatki', 'wydatków', 'wydatków', 'wydatki', 'wydatków'])
  })
})
