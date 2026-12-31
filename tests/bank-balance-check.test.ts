import { describe, it, expect } from 'vitest'
import { balanceChecks, diagnoseBalance, mirrorEstimate, type DiagTx } from '@/lib/bank/balance-check'
import { bookedBalance, pendingSum } from '@/lib/enable-banking/map'

const A = 'acc-1'
const tx = (booking_date: string, amount: number) => ({ bank_account_id: A, booking_date, amount })

describe('kontrola salda z bankiem', () => {
  it('zgodne saldo daje różnicę 0', () => {
    const c = balanceChecks(
      [tx('2026-12-01', 100), tx('2026-12-02', -40.5)],
      [{ bank_account_id: A, balance_amount: '59.50', balance_currency: 'PLN', balance_at: '2026-12-07T18:29:00Z' }],
    ).get(A)!
    expect(c.diff).toBe(0)
    expect(c.first).toBe('2026-12-01')
  })
  it('brakujące operacje pokazują różnicę', () => {
    const c = balanceChecks(
      [tx('2026-12-01', 100)],
      [{ bank_account_id: A, balance_amount: 80, balance_currency: 'PLN', balance_at: '2026-12-07T10:00:00Z' }],
    ).get(A)!
    expect(c.diff).toBe(-20)
  })
  it('operacje po dniu salda nie liczą się', () => {
    const c = balanceChecks(
      [tx('2026-12-01', 100), tx('2026-12-08', 5)],
      [{ bank_account_id: A, balance_amount: 100, balance_currency: 'PLN', balance_at: '2026-12-07T21:30:00Z' }],
    ).get(A)!
    // 21:30 UTC = 23:30 w Kijowie, nadal 7.12
    expect(c.diff).toBe(0)
  })
  it('rachunek bez salda z banku nie ma kontroli', () => {
    expect(balanceChecks([tx('2026-12-01', 100)], []).size).toBe(0)
  })
})

describe('saldo księgowe i blokady kart', () => {
  it('porównuje saldo księgowe, a pokazuje dostępne środki', () => {
    const c = balanceChecks(
      [tx('2026-12-04', 3642.5)],
      [
        {
          bank_account_id: A,
          balance_amount: '3462.50',
          booked_amount: '3642.50',
          pending_amount: '-180',
          balance_currency: 'PLN',
          balance_at: '2026-12-08T10:54:00Z',
        },
      ],
    ).get(A)!
    expect(c.diff).toBe(0)
    expect(c.available).toBe(3462.5)
    expect(c.pending).toBe(-180)
  })
  it('bez salda księgowego porównuje saldo z banku jak dawniej', () => {
    const c = balanceChecks(
      [tx('2026-12-04', 3642.5)],
      [{ bank_account_id: A, balance_amount: '3462.50', balance_currency: 'PLN', balance_at: '2026-12-08T10:54:00Z' }],
    ).get(A)!
    expect(c.diff).toBe(-180)
  })
})

describe('szukanie przyczyny różnicy salda', () => {
  const d = (
    id: string,
    booking_date: string,
    amount: number,
    title: string,
    import_id: string,
    extra: Partial<DiagTx> = {},
  ): DiagTx => ({ id, bank_account_id: A, booking_date, amount, title, import_id, ...extra })
  const check = (txs: DiagTx[], bank: number, at = '2026-12-08T10:00:00Z') =>
    balanceChecks(txs, [{ bank_account_id: A, balance_amount: bank, balance_currency: 'PLN', balance_at: at }]).get(A)!

  it('płatność kartą z wyciągu i z połączenia z bankiem 9 dni później – duplikat, który wyjaśnia różnicę', () => {
    const txs = [
      d('a', '2026-06-01', 1000, 'ZASILENIE', 'imp-mt'),
      d('b', '2026-06-11', -497.17, '4569910004396508PRUSZCZ GDANSPL BP-PRUSZCZ593 TAAS', 'imp-mt'),
      d('c', '2026-06-20', -497.17, 'PRUSZCZ GDANSBP-PRUSZCZ 593 TAASPL CARD-PAYMENT', 'imp-eb', { bank_ref: 'O;792' }),
      ...Array.from({ length: 5 }, (_, i) => d(`x${i}`, `2026-12-0${i + 1}`, -1, 'OPŁATA', 'imp-eb')),
    ]
    const c = check(txs, 497.83)
    expect(c.diff).toBe(497.17)
    const r = diagnoseBalance(txs, c, A)
    expect(r.duplicatesExplain).toBe(true)
    expect(r.hints.filter(h => h.kind === 'duplicate').map(h => [h.tx_id, h.twin_id])).toEqual([['c', 'b']])
  })
  it('ta sama operacja w jednym pliku (np. 7 opłat po 1 zł) to nie duplikat', () => {
    const txs = Array.from({ length: 7 }, (_, i) => d(`o${i}`, '2024-10-14', -1, 'OPŁATA PRZELEW ZEW.DOWOL.', 'imp-1'))
    const c = check(txs, 0)
    expect(diagnoseBalance(txs, c, A).hints.filter(h => h.kind === 'duplicate')).toEqual([])
  })
  it('historia wgrana dwa razy: ten sam numer referencyjny w dwóch importach', () => {
    const txs = [
      d('a', '2026-03-02', -120.5, 'Przelew', 'imp-1', { bank_ref: '174959730618' }),
      d('b', '2026-03-02', -120.5, 'Przelew', 'imp-2', { bank_ref: '174959730618' }),
    ]
    const r = diagnoseBalance(txs, check(txs, -120.5), A)
    expect(r.duplicatesExplain).toBe(true)
  })
  it('brak historii od otwarcia rachunku i nie pobrane ostatnie dni', () => {
    const txs = [d('a', '2026-11-20', -10, 'OPŁATA', 'imp-1')]
    const hints = diagnoseBalance(txs, check(txs, 449.72), A).hints.map(h => h.kind)
    expect(hints).toContain('before_first')
    expect(hints).toContain('not_synced')
  })
  it('wskazuje lukę w ruchliwym rachunku (brakujący wyciąg)', () => {
    const days = [
      ...Array.from({ length: 25 }, (_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`),
      '2026-05-02',
      '2026-05-03',
    ]
    const txs = days.map((day, i) => d(`t${i}`, day, -(i + 1), `Zakup ${i}`, 'imp-1'))
    const gap = diagnoseBalance(txs, check(txs, 0, '2026-05-03T10:00:00Z'), A).hints.find(h => h.kind === 'gap')
    expect(gap?.text).toContain('25.01.2026')
  })
})

describe('saldo księgowe z połączenia z bankiem', () => {
  const bal = (balance_type: string, amount: string) => ({ balance_type, balance_amount: { amount, currency: 'PLN' } })
  it('ITBD z banku ma pierwszeństwo', () => {
    expect(bookedBalance([bal('ITAV', '3462.50'), bal('ITBD', '3642.50')], -180)).toBe(3642.5)
  })
  it('same dostępne środki: dostępne minus blokady kart', () => {
    expect(bookedBalance([bal('ITAV', '3462.50')], -180)).toBe(3642.5)
  })
  it('suma operacji oczekujących z listy transakcji', () => {
    const t = (status: string, amount: string, ind: string) => ({
      status,
      transaction_amount: { amount, currency: 'PLN' },
      credit_debit_indicator: ind,
      booking_date: '2026-12-07',
    })
    expect(
      pendingSum([t('PDNG', '100.00', 'DBIT'), t('PDNG', '80.00', 'DBIT'), t('BOOK', '5.00', 'DBIT')] as never),
    ).toBe(-180)
  })
})

describe('saldo rachunku VAT wyliczone z rachunku głównego', () => {
  const VAT = 'vat-1'
  const MAIN = 'main-1'
  const t = (id: string, acc: string, d: string, amount: number, extra: Record<string, unknown> = {}) => ({
    id,
    bank_account_id: acc,
    booking_date: d,
    amount,
    ...extra,
  })
  it('Kupcy 8.12.2026: 39 220,04 z wyciągu VAT minus 10 337,05 pobrane dziś na płatność MPP = 28 882,99', () => {
    const txs = [
      t('v1', VAT, '2026-12-07', 39220.04),
      // przeksięgowanie z 7.12 ma parę na wyciągu VAT – nie liczy się drugi raz
      t('m1', MAIN, '2026-12-07', -23665.28, { transfer_kind: 'vat', counter_account_id: VAT, paired_tx_id: 'v9' }),
      t('m2', MAIN, '2026-12-08', 10337.05, { transfer_kind: 'vat', counter_account_id: VAT, paired_tx_id: null }),
      t('m3', MAIN, '2026-12-08', -139550.22, { transfer_kind: null }),
    ]
    const e = mirrorEstimate(txs, VAT)!
    expect(e.amount).toBe(28882.99)
    expect(e.mirrored).toBe(1)
    expect(e.last).toBe('2026-12-07')
  })
  it('wpływ z podzieloną płatnością zwiększa wyliczone saldo VAT', () => {
    const e = mirrorEstimate(
      [
        t('v1', VAT, '2026-12-01', 100),
        t('m1', MAIN, '2026-12-03', -2300, { transfer_kind: 'vat', counter_account_id: VAT }),
      ],
      VAT,
    )!
    expect(e.amount).toBe(2400)
  })
  it('stare przeksięgowania bez pary sprzed ostatniego wyciągu VAT są pomijane', () => {
    const e = mirrorEstimate(
      [
        t('v1', VAT, '2026-12-05', 100),
        t('m1', MAIN, '2026-11-03', -50, { transfer_kind: 'vat', counter_account_id: VAT }),
      ],
      VAT,
    )!
    expect(e.amount).toBe(100)
  })
})

describe('VAT-7 z rachunku głównego w saldzie wyliczonym', () => {
  it('pobranie VAT na VAT-7 (na głównym plus od własnej firmy) zmniejsza saldo rachunku VAT', () => {
    const txs = [
      { id: 'v1', bank_account_id: 'vat', booking_date: '2026-11-20', amount: 20000 },
      {
        id: 'm1',
        bank_account_id: 'main',
        booking_date: '2026-11-25',
        amount: 10231.1,
        transfer_kind: 'vat',
        counter_account_id: 'vat',
        paired_tx_id: null,
      },
      { id: 'm2', bank_account_id: 'main', booking_date: '2026-11-25', amount: -56400, transfer_kind: null },
    ]
    expect(mirrorEstimate(txs, 'vat')!.amount).toBe(9768.9)
  })
})

describe('saldo otwarcia i limit kredytowy', () => {
  it('saldo otwarcia z banku wyrównuje historię, która nie zaczyna się od otwarcia rachunku', () => {
    const txs = [tx('2025-01-31', 1000), tx('2026-12-02', -500)]
    const bal = [
      { bank_account_id: A, balance_amount: '1839.07', balance_currency: 'EUR', balance_at: '2026-12-09T09:07:00Z' },
    ]
    expect(balanceChecks(txs, bal).get(A)!.diff).toBe(1339.07)
    const c = balanceChecks(txs, bal, new Map([[A, { amount: 1339.07, date: '2024-12-08', source: 'bank' }]])).get(A)!
    expect(c.diff).toBe(0)
    expect(c.first).toBe('2025-01-31')
  })
  it('operacje do dnia salda otwarcia (np. starsza historia z pliku) nie liczą się podwójnie', () => {
    const txs = [tx('2024-11-01', 700), tx('2024-12-08', 639.07), tx('2025-01-31', 1000)]
    const c = balanceChecks(
      txs,
      [{ bank_account_id: A, balance_amount: 2339.07, balance_currency: 'EUR', balance_at: '2026-12-09T09:07:00Z' }],
      new Map([[A, { amount: 1339.07, date: '2024-12-08' }]]),
    ).get(A)!
    expect(c.diff).toBe(0)
    const d = diagnoseBalance([], c, A)
    expect(d.hints.some(h => h.kind === 'before_first')).toBe(false)
  })
  it('przy saldzie otwarcia nie podpowiada wgrania historii od otwarcia', () => {
    const txs: DiagTx[] = [{ id: '1', bank_account_id: A, booking_date: '2025-01-31', amount: 100 }]
    const c = balanceChecks(
      txs,
      [{ bank_account_id: A, balance_amount: 50, balance_currency: 'PLN', balance_at: '2026-12-09T09:07:00Z' }],
      new Map([[A, { amount: 0, date: '2025-01-30' }]]),
    ).get(A)!
    expect(diagnoseBalance(txs, c, A).hints.some(h => h.kind === 'before_first')).toBe(false)
  })
  it('limit kredytowy: dostępne środki ponad saldo księgowe', () => {
    const c = balanceChecks(
      [tx('2026-12-01', -124272.69)],
      [
        {
          bank_account_id: A,
          balance_amount: '69727.31',
          booked_amount: '-124272.69',
          pending_amount: '0',
          balance_currency: 'PLN',
          balance_at: '2026-12-09T09:07:00Z',
        },
      ],
    ).get(A)!
    expect(c.diff).toBe(0)
    expect(c.credit).toBe(194000)
  })
  it('blokady kart to nie limit', () => {
    const c = balanceChecks(
      [tx('2026-12-04', 3642.5)],
      [
        {
          bank_account_id: A,
          balance_amount: '3462.50',
          booked_amount: '3642.50',
          pending_amount: '-180',
          balance_currency: 'PLN',
          balance_at: '2026-12-08T10:54:00Z',
        },
      ],
    ).get(A)!
    expect(c.credit).toBe(0)
  })
})

describe('duble z historii rachunku i połączenia z bankiem (5–10 dni)', () => {
  const A2 = 'acc-2'
  const d = (
    id: string,
    booking_date: string,
    amount: number,
    title: string,
    import_id: string,
    bank_ref?: string,
  ): DiagTx => ({
    id,
    bank_account_id: A2,
    booking_date,
    amount,
    title,
    import_id,
    bank_ref: bank_ref ?? null,
  })
  it('odsetki i prowizja zapisane dwa razy wyjaśniają różnicę co do grosza', () => {
    const txs = [
      d('e1', '2025-12-23', -3674.73, 'KAPITALIZACJA ODSETEK-OBCIĄŻENIE INTEREST', 'eb'),
      d('e2', '2025-12-23', -18.48, 'PROW.OD NIEWYK.CZĘŚCI KREDYTU FEE', 'eb'),
      d('p1', '2025-12-29', -3674.73, 'KAPITALIZACJA ODSETEK-OBCIĄŻENIE', 'pdf'),
      d('p2', '2025-12-28', -18.48, 'PROW.OD NIEWYK.CZĘŚCI KREDYTU', 'pdf'),
      ...Array.from({ length: 5 }, (_, i) => d(`x${i}`, `2026-12-0${i + 1}`, -1, 'OPŁATA', 'eb')),
    ]
    const c = balanceChecks(txs, [
      { bank_account_id: A2, balance_amount: -3698.21, balance_currency: 'PLN', balance_at: '2026-12-08T10:00:00Z' },
    ]).get(A2)!
    expect(c.diff).toBe(3693.21)
    const r = diagnoseBalance(txs, c, A2)
    expect(r.duplicatesExplain).toBe(true)
  })
  it('wypłaty z bankomatu z historii i z połączenia kilka dni później', () => {
    const txs = [
      d('h1', '2026-12-05', -8000, 'Wypłata z bankomatu UL. SZCZESLIWA 3, GDANSK', 'pdf'),
      d('c1', '2026-12-11', -8000, 'GDANSKUL. SZCZESLIWA 3PL CARD-ATM', 'eb', 'O;1840'),
      d('c2', '2026-12-02', -8000, 'GDANSKUL. SZCZESLIWA 3PL CARD-ATM', 'eb2', 'O;1833'),
    ]
    const c = balanceChecks(txs, [
      { bank_account_id: A2, balance_amount: -16000, balance_currency: 'PLN', balance_at: '2026-12-12T10:00:00Z' },
    ]).get(A2)!
    const r = diagnoseBalance(txs, c, A2)
    expect(r.duplicatesExplain).toBe(true)
    expect(r.hints.filter(h => h.kind === 'duplicate')).toHaveLength(1)
  })
})
