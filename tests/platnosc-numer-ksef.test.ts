import { describe, it, expect } from 'vitest'
import { autoPick } from '@/lib/bank/matching'
import {
  autoPickPurchase,
  purchaseMatchWarnings,
  rankPurchaseCandidates,
  type PurchaseInvoice,
  type TxLike,
} from '@/lib/bank/purchase-rank'
import { toTarget, TARGET_COLUMNS } from '@/lib/invoicing/payments'
import { purchaseTransferTitle } from '@/lib/bank/elixir'

/** Od 1.01.2027 w tytule przelewu jest numer KSeF, często bez numeru faktury (art. 108g ustawy o VAT). */
const K1 = '5260250274-20261103-0100001AF629-AF'
const K2 = '5260250274-20261203-0200002BE730-1C'

const sale = (id: string, number: string, ksef_number: string) =>
  toTarget('app', {
    id,
    company_id: 'c',
    number,
    ksef_number,
    buyer_name: 'Klient Próbny Sp. z o.o.',
    buyer_nip: '1234563218',
    issue_date: '2026-12-03',
    currency: 'PLN',
    gross_total: 615,
    status: 'issued',
  })
const inTx = (title: string) => ({
  amount: 615,
  currency: 'PLN',
  title,
  counterparty_name: 'KLIENT PROBNY SP. Z O.O.',
  matched_amount: 0,
})
const buy = (id: string, number: string, ksef_number: string): PurchaseInvoice => ({
  id,
  number,
  ksef_number,
  seller_name: 'Dostawca Próbny Sp. z o.o.',
  seller_nip: '5260250274',
  issue_date: '2026-12-03',
  currency: 'PLN',
  net: 1000,
  vat: 230,
  gross: 1230,
  paid_amount: 0,
  payment_status: 'unpaid',
})
const outTx = (title: string): TxLike => ({
  amount: -1230,
  matched_amount: 0,
  currency: 'PLN',
  booking_date: '2027-01-05',
  title,
  counterparty_name: 'DOSTAWCA PROBNY SP. Z O.O.',
})

describe('wpływ z numerem KSeF w tytule', () => {
  const two = [sale('s1', 'FV/11/2026', K1), sale('s2', 'FV/12/2026', K2)]
  it('dwie faktury na tę samą kwotę: numer KSeF wskazuje właściwą', () => {
    expect(autoPick(inTx(K2), two)?.map(x => x.id)).toEqual(['s2'])
  })
  it('numer złamany przez bank na wiersze', () => {
    expect(autoPick(inTx('5260250274-20261203-0200002B E730-1C'), two)?.map(x => x.id)).toEqual(['s2'])
  })
  it('numer KSeF innej faktury: nie łączy sam po kwocie i nazwie', () => {
    expect(autoPick(inTx(K1), [two[1]])).toBeNull()
  })
  it('kolumny odczytu zawierają numer KSeF', () => {
    expect(TARGET_COLUMNS.app).toContain('ksef_number')
    expect(TARGET_COLUMNS.ksef).toContain('ksef_number')
  })
})

describe('zakup z numerem KSeF w tytule', () => {
  const two = [buy('p1', 'FV/11/2026', K1), buy('p2', 'FV/12/2026', K2)]
  it('zwykły przelew i MPP wskazują właściwą z dwóch równych faktur', () => {
    expect(autoPickPurchase(outTx(K1), two)?.map(x => x.id)).toEqual(['p1'])
    expect(autoPickPurchase(outTx(`/VAT/230,00/IDC/5260250274/INV/${K1}/TXT/zapłata`), two)?.map(x => x.id)).toEqual([
      'p1',
    ])
  })
  it('numer KSeF innej faktury obniża pozycję', () => {
    expect(rankPurchaseCandidates(outTx(K1), [two[1]])[0].reasons).toContain('w tytule inny numer faktury')
    expect(autoPickPurchase(outTx(K1), [two[1]])).toBeNull()
  })
  it('ręczne łączenie z inną fakturą ostrzega, z właściwą nie', () => {
    expect(purchaseMatchWarnings(outTx(K1), two[1])).toHaveLength(1)
    expect(purchaseMatchWarnings(outTx(K1), two[0])).toEqual([])
  })
})

describe('tytuł z okna „Zapłać”', () => {
  it('zwykły: numer KSeF, potem numer faktury', () => {
    expect(purchaseTransferTitle({ number: 'FV/1', ksef: K1, nip: '5260250274' })).toBe(`${K1} FV/1 NIP 5260250274`)
  })
  it('MPP: numer KSeF w polu INV (35 znaków), numer faktury w TXT (do 33)', () => {
    const t = purchaseTransferTitle({ number: 'FV/1', ksef: K1, nip: '5260250274', mppVat: 4600 })
    expect(t).toBe(`/VAT/4600,00/IDC/5260250274/INV/${K1}/TXT/FV/1`)
    expect(t.length).toBeLessThanOrEqual(140)
  })
  it('bez numeru KSeF zostaje numer faktury', () => {
    expect(purchaseTransferTitle({ number: 'FV/1', ksef: null, nip: null })).toBe('Faktura FV/1')
    expect(purchaseTransferTitle({ number: 'FV/1', ksef: '', nip: '5260250274', mppVat: 23 })).toBe(
      '/VAT/23,00/IDC/5260250274/INV/FV/1/TXT/',
    )
  })
})
