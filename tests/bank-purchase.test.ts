import { describe, it, expect } from 'vitest'
import {
  autoPickPurchase,
  noInvoiceReason,
  parseSplitPayment,
  purchaseMatchWarnings,
  rankPurchaseCandidates,
  type PurchaseInvoice,
  type TxLike,
} from '@/lib/bank/purchase-rank'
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
    expect(parseSplitPayment('/VAT/230,00/IDC/526-025-02-74/INV/FV/12/11/2026/TXT/zapłata')).toEqual({
      vat: 230,
      nip: '5260250274',
      invoice: 'FV/12/11/2026',
    })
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
    expect(
      autoPickPurchase(t, [
        inv({ number: 'X/99' }),
        inv({ id: 'z', number: 'Y/1', gross: 500, seller_nip: null, seller_name: 'Inna' }),
      ])?.[0].id,
    ).toBe('i1')
  })
  it('inna waluta jest pomijana', () => {
    expect(rankPurchaseCandidates(tx({ currency: 'EUR', title: 'FV/12/11/2026' }), [inv({})])).toEqual([])
  })
  it('kilka faktur w jednym przelewie', () => {
    const t = tx({ amount: -1730, title: 'FV/1/2026 FV/2/2026' })
    const pick = autoPickPurchase(t, [
      inv({ id: 'a', number: 'FV/1/2026', gross: 1230 }),
      inv({ id: 'b', number: 'FV/2/2026', gross: 500, vat: 0 }),
    ])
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
    expect([1, 2, 5, 12, 22, 25].map(n => plural(n, 'wydatek', 'wydatki', 'wydatków'))).toEqual([
      'wydatek',
      'wydatki',
      'wydatków',
      'wydatków',
      'wydatki',
      'wydatków',
    ])
  })
})

describe('opisowy komunikat MPP i błędne dopasowania (SARDAW)', () => {
  const sardaw = (o: Partial<PurchaseInvoice>) =>
    inv({ seller_name: 'Firma Handlowo-Usługowa SARDAW Marcin Plichta', seller_nip: '5921843983', ...o })
  const fs172 = sardaw({
    id: 'fs172',
    number: 'FS 172/07/2026',
    issue_date: '2026-07-14',
    net: 450,
    vat: 36,
    gross: 486,
  })
  const fs32 = sardaw({
    id: 'fs32',
    number: 'FS 32/11/2026',
    issue_date: '2026-11-02',
    net: 2450,
    vat: 196,
    gross: 2646,
  })
  const t = (title: string, amount: number, booking_date: string) =>
    tx({ title, amount, booking_date, counterparty_name: 'FIRMA HANDLOWO-USŁUGOWA SARDAW MARCIN PLICHTA' })

  it('czyta „Kwota VAT / ID Dostawcy / Nr faktury”', () => {
    expect(
      parseSplitPayment('Kwota VAT:36,00 ID Dostawcy:5921843983 Nr faktury lub okres zbiorczości:FS 172/07/2026'),
    ).toEqual({
      vat: 36,
      nip: '5921843983',
      invoice: 'FS 172/07/2026',
    })
  })
  it('przelew za FS 172/07 nie trafia na FS 32/11 wystawioną 3 miesiące później', () => {
    const x = t(
      'Kwota VAT:36,00 ID Dostawcy:5921843983 Nr faktury lub okres zbiorczości:FS 172/07/2026',
      -486,
      '2026-08-03',
    )
    const c = rankPurchaseCandidates(x, [fs32, fs172])
    expect(c.map(k => k.id)).toEqual(['fs172'])
    expect(autoPickPurchase(x, [fs32, fs172])?.[0].id).toBe('fs172')
    // nawet gdy FS 172/07 jest już zapłacona, FS 32/11 nie jest propozycją
    expect(rankPurchaseCandidates(x, [fs32])).toEqual([])
  })
  it('przelew z marca za FS 169/02 nie trafia na fakturę z lipca o tej samej kwocie', () => {
    const x = t(
      'Kwota VAT:36,00 ID Dostawcy:5921843983 Nr faktury lub okres zbiorczości:FS 169/02/2026',
      -486,
      '2026-03-18',
    )
    expect(rankPurchaseCandidates(x, [fs172])).toEqual([])
  })
  it('inny numer w tytule: kandydat z karą i bez automatu', () => {
    const x = t(
      'Kwota VAT:196,00 ID Dostawcy:5921843983 Nr faktury lub okres zbiorczości:FS 99/11/2026',
      -2646,
      '2026-11-20',
    )
    const [c] = rankPurchaseCandidates(x, [fs32])
    expect(c.reasons).toContain('w tytule inny numer faktury')
    expect(autoPickPurchase(x, [fs32])).toBeNull()
  })
  it('właściwy przelew za FS 32/11 łączy się automatycznie', () => {
    const x = t('/VAT/196,00/IDC/5921843983/INV/FS 32/11/2026', -2646, '2026-11-20')
    expect(autoPickPurchase(x, [fs32, fs172])?.[0].id).toBe('fs32')
  })
  it('proforma przed fakturą nadal pasuje', () => {
    const f = sardaw({ id: 'pf', number: 'FS 2565/001/04/2026', issue_date: '2026-04-13', vat: 1933.5, gross: 10340 })
    const x = t(
      'Kwota VAT:1933,50 ID Dostawcy:5921843983 Nr faktury lub okres zbiorczości:PRO FORMA 15153/001/04/2026',
      -10340,
      '2026-04-08',
    )
    expect(rankPurchaseCandidates(x, [f])[0]?.id).toBe('pf')
  })
})

describe('purchaseMatchWarnings (ręczne łączenie)', () => {
  const fs32 = { number: 'FS 32/11/2026', issue_date: '2026-11-02' }
  it('przelew za FS 172/07 przy FS 32/11 wymaga potwierdzenia', () => {
    const w = purchaseMatchWarnings(
      {
        title: 'Kwota VAT:36,00 ID Dostawcy:5921843983 Nr faktury lub okres zbiorczości:FS 172/07/2026',
        booking_date: '2026-08-03',
      },
      fs32,
    )
    expect(w).toHaveLength(2)
    expect(w[0]).toContain('FS 172/07/2026')
  })
  it('właściwy przelew przechodzi bez pytania', () => {
    expect(
      purchaseMatchWarnings(
        { title: '/VAT/196,00/IDC/5921843983/INV/FS 32/11/2026', booking_date: '2026-11-20' },
        fs32,
      ),
    ).toEqual([])
  })
  it('zwykły tytuł bez MPP i z rozsądną datą nie ostrzega', () => {
    expect(purchaseMatchWarnings({ title: 'zapłata', booking_date: '2026-10-25' }, fs32)).toEqual([])
  })
  it('proforma w tytule nie blokuje', () => {
    expect(
      purchaseMatchWarnings(
        {
          title: 'Kwota VAT:196,00 ID Dostawcy:5921843983 Nr faktury lub okres zbiorczości:PRO FORMA 1/10/2026',
          booking_date: '2026-10-28',
        },
        fs32,
      ),
    ).toEqual([])
  })
})

describe('pewne dopasowanie: pełny numer w tytule i ta sama kwota (9.12.2026)', () => {
  const met = inv({
    id: 'met',
    number: '023 / 26 / Met-P',
    seller_name: 'HANDELSGESELLSCHAFT',
    seller_nip: 'DE119369236',
    issue_date: '2026-03-03',
    currency: 'EUR',
    gross: 150,
    net: 150,
    vat: 0,
  })
  const met2 = inv({
    id: 'met2',
    number: '030 / 26 / Met-P',
    seller_name: 'HANDELSGESELLSCHAFT',
    seller_nip: 'DE119369236',
    issue_date: '2026-04-06',
    currency: 'EUR',
    gross: 150,
    net: 150,
    vat: 0,
  })
  const hotel = inv({
    id: 'h',
    number: '26-04-01',
    seller_name: 'Hotel.Pension.Apartaments',
    seller_nip: null,
    issue_date: '2026-04-07',
    currency: 'EUR',
    gross: 210,
    net: 210,
    vat: 0,
  })
  const fs6 = inv({
    id: 'fs6',
    number: 'FS/6/2026',
    seller_name: '3xM Błysk Damian Pielużek',
    seller_nip: '7712845921',
    issue_date: '2026-04-16',
    gross: 3040,
    net: 3040,
    vat: 0,
  })
  const uta = inv({
    id: 'uta',
    number: '1234910',
    seller_name: 'UNION-TANK ECKSTEIN GESELLSCHAFT',
    seller_nip: '5262966924',
    issue_date: '2026-03-15',
    gross: 2940.23,
    vat: 274.9,
  })

  it('inna nazwa sprzedawcy niż odbiorca, ale numer i kwota się zgadzają → auto', () => {
    const t = tx({
      amount: -150,
      currency: 'EUR',
      booking_date: '2026-04-07',
      title: '023/26/MET-P PICO BELLO HOME FOREIGN-TRANSFER',
      counterparty_name: 'METALCOOP',
    })
    expect(autoPickPurchase(t, [met, met2])?.map(x => x.id)).toEqual(['met'])
  })
  it('numer ze spacjami w tytule („RECHNUNG NR. 26 04 01”) → auto', () => {
    const t = tx({
      amount: -210,
      currency: 'EUR',
      booking_date: '2026-04-07',
      title: 'RECHNUNG NR. 26 04 01 FOREIGN-TRANSFER',
      counterparty_name: 'PHILIPP STEIN',
    })
    expect(autoPickPurchase(t, [hotel])?.map(x => x.id)).toEqual(['h'])
  })
  it('różne kwoty (8700 zł vs faktura 3040 zł) zostają propozycją', () => {
    const t = tx({
      amount: -8700,
      booking_date: '2026-04-03',
      title: 'FS/6/2026 TRANSFER',
      counterparty_name: '3XM BŁYSK DAMIAN PIELUŻEK',
    })
    expect(autoPickPurchase(t, [fs6])).toBeNull()
  })
  it('różnica kilku groszy zostaje propozycją', () => {
    const t = tx({
      amount: -2940.2,
      booking_date: '2026-03-30',
      title: 'NR. FAKTURY: 1234910 NR. KLIENTA: 43 26 55 TRANSFER',
      counterparty_name: 'UTA',
    })
    expect(autoPickPurchase(t, [uta])).toBeNull()
  })
  it('dwie faktury z tym samym numerem i kwotą od różnych sprzedawców → bez auto', () => {
    const t = tx({
      amount: -210,
      currency: 'EUR',
      booking_date: '2026-04-07',
      title: 'RECHNUNG NR. 26 04 01',
      counterparty_name: 'PHILIPP STEIN',
    })
    expect(autoPickPurchase(t, [hotel, { ...hotel, id: 'h2', seller_name: 'Inna Firma GmbH' }])).toBeNull()
  })
})
