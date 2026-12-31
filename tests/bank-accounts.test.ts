import { describe, it, expect } from 'vitest'
import {
  accountId,
  checkAccount,
  computeTransfers,
  coreName,
  detectOwnAccounts,
  isOwnName,
  type TxTransferState,
} from '@/lib/bank/accounts'

// Rachunki z poprawną sumą kontrolną (PKO BP)
const MAIN = '85102018110000090203872199'
const VAT = '85102018110000060203872249'
const EXTRA = '39102018110000010204606739'
const OTHER_BANK = '61109010140000071219812874' // inny bank (Santander)

const tx = (
  id: string,
  acc: string | null,
  amount: number,
  cpAcc: string | null,
  extra: Partial<TxTransferState> = {},
): TxTransferState => ({
  id,
  bank_account_id: acc,
  booking_date: '2026-01-08',
  amount,
  currency: 'PLN',
  counterparty_name: 'FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ',
  counterparty_account: cpAcc,
  title: null,
  transfer_kind: null,
  transfer_manual: false,
  counter_account_id: null,
  paired_tx_id: null,
  ...extra,
})

describe('numer rachunku', () => {
  it('sprawdza sumę kontrolną NRB i IBAN', () => {
    expect(checkAccount(MAIN).valid).toBe(true)
    expect(checkAccount(`PL${MAIN}`).number).toBe(MAIN)
    expect(checkAccount('85 1020 1811 0000 0902 0387 2199').valid).toBe(true)
    expect(checkAccount(MAIN.replace(/9$/, '8')).valid).toBe(false)
    expect(checkAccount(OTHER_BANK).valid).toBe(true)
  })
  it('wykrywa błędny odczyt (za dużo cyfr)', () => {
    const c = checkAccount('8510201811000006060203872249')
    expect(c.valid).toBe(false)
    expect(c.problem).toMatch(/28 cyfr/)
  })
  it('PKO rozpoznane po numerze rozliczeniowym', () => {
    expect(checkAccount(MAIN).bank).toMatch(/PKO/)
  })
  it('accountId porównuje numery niezależnie od zapisu', () => {
    expect(accountId(`PL ${MAIN.slice(0, 2)} ${MAIN.slice(2)}`)).toBe(MAIN)
    expect(accountId('DE89370400440532013000')).toBe('DE89370400440532013000')
  })
})

describe('nazwa firmy', () => {
  it('rdzeń nazwy bez formy prawnej', () => {
    expect(coreName('FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ')).toBe('fachowcy')
    expect(coreName('V TASK SP. Z O.O.')).toBe('v task')
  })
  it('kontrahent z adresem i skróconą formą to ta sama firma', () => {
    const name = 'FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ'
    expect(isOwnName('FACHOWCY SP. Z O.O.', name)).toBe(true)
    expect(
      isOwnName('FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ UL. POLNA 72 M.5 83-050 LUBLEWO GDAŃSKIE', name),
    ).toBe(true)
    expect(isOwnName('FACHOWCY24 SP. Z O.O.', name)).toBe(false)
    expect(isOwnName('DOPIESZCZANIE WNĘTRZ', name)).toBe(false)
  })
})

describe('wykrywanie rachunków firmy w operacjach', () => {
  it('rachunek VAT po przeksięgowaniach „Kwota VAT”, rachunek dodatkowy po zasileniach', () => {
    const txs = [
      tx('1', 'm', -1472, VAT, { title: 'Kwota VAT:1472,00 ID Dostawcy:6040226558 Nr faktury FMPP/178/11/2025' }),
      tx('2', 'm', 816.96, VAT, { title: 'Kwota VAT:816,96 ID Dostawcy:7712600740' }),
      tx('3', 'm', -3000, EXTRA, { title: 'ZASILENIE' }),
      tx('4', 'm', -100, OTHER_BANK, { counterparty_name: 'OBCA FIRMA SP. Z O.O.' }),
    ]
    const found = detectOwnAccounts(txs, 'FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ', new Set([MAIN]))
    expect(found).toEqual([
      { number: VAT, kind: 'vat', name: 'Rachunek VAT', count: 2 },
      { number: EXTRA, kind: 'additional', name: null, count: 1 },
    ])
  })
  it('pomija znane i błędne numery', () => {
    const txs = [tx('1', 'm', -5, VAT), tx('2', 'm', -5, '8510201811000006060203872249')]
    expect(detectOwnAccounts(txs, 'FACHOWCY SP. Z O.O.', new Set([VAT]))).toEqual([])
  })
})

describe('przelewy między rachunkami', () => {
  const accounts = [
    { id: 'm', account_number: MAIN, kind: 'main' as const },
    { id: 'v', account_number: VAT, kind: 'vat' as const },
    { id: 'x', account_number: OTHER_BANK, kind: 'additional' as const },
  ]
  const byId = (u: ReturnType<typeof computeTransfers>, id: string) => u.find(x => x.id === id)

  it('oznacza przeksięgowanie VAT, gdy jest tylko jedna strona', () => {
    const u = computeTransfers([tx('1', 'm', -1472, VAT)], accounts)
    expect(byId(u, '1')).toEqual({ id: '1', transfer_kind: 'vat', counter_account_id: 'v', paired_tx_id: null })
  })

  it('paruje obie strony przelewu własnego między bankami (wpływ 2 dni później)', () => {
    const u = computeTransfers(
      [
        tx('o', 'm', -5000, OTHER_BANK, { title: 'PRZELEW WŁASNY' }),
        tx('i', 'x', 5000, MAIN, { booking_date: '2026-01-10' }),
      ],
      accounts,
    )
    expect(byId(u, 'o')).toEqual({ id: 'o', transfer_kind: 'own', counter_account_id: 'x', paired_tx_id: 'i' })
    expect(byId(u, 'i')).toEqual({ id: 'i', transfer_kind: 'own', counter_account_id: 'm', paired_tx_id: 'o' })
  })

  it('paruje, gdy numer jest tylko po jednej stronie, ale nie po 4 dniach ani przy innej kwocie', () => {
    const base = tx('o', 'm', -700, OTHER_BANK)
    expect(
      byId(computeTransfers([base, tx('i', 'x', 700, null, { counterparty_name: null })], accounts), 'i')?.paired_tx_id,
    ).toBe('o')
    expect(
      byId(computeTransfers([base, tx('i', 'x', 700, null, { booking_date: '2026-01-12' })], accounts), 'o')
        ?.paired_tx_id,
    ).toBeNull()
    expect(byId(computeTransfers([base, tx('i', 'x', 701, null)], accounts), 'o')?.paired_tx_id).toBeNull()
  })

  it('paruje po samym tytule, gdy żadna strona nie ma numeru', () => {
    const u = computeTransfers(
      [tx('o', 'm', -300, null, { title: 'ZASILENIE' }), tx('i', 'x', 300, null, { title: 'Zasilenie rachunku' })],
      accounts,
    )
    expect(byId(u, 'o')?.paired_tx_id).toBe('i')
  })

  it('zwykła płatność od klienta nie jest przelewem własnym', () => {
    const u = computeTransfers(
      [
        tx('o', 'm', -300, null, { title: 'ZASILENIE' }),
        tx('i', 'x', 300, '18102018530000920201437466', { title: 'FV 1/2026' }),
      ],
      accounts,
    )
    expect(u).toEqual([])
  })

  it('nie rusza oznaczeń ręcznych „to nie przelew własny”', () => {
    const u = computeTransfers([tx('1', 'm', -1472, VAT, { transfer_kind: 'none', transfer_manual: true })], accounts)
    expect(u).toEqual([])
  })

  it('zdejmuje oznaczenie, gdy rachunek przestał być rachunkiem firmy', () => {
    const u = computeTransfers(
      [tx('1', 'm', -1472, VAT, { transfer_kind: 'vat', counter_account_id: 'v' })],
      accounts.filter(a => a.id !== 'v'),
    )
    expect(byId(u, '1')).toEqual({ id: '1', transfer_kind: null, counter_account_id: null, paired_tx_id: null })
  })

  it('przelew na ten sam rachunek nie jest parowany sam ze sobą', () => {
    expect(computeTransfers([tx('1', 'm', -10, MAIN), tx('2', 'm', 10, MAIN)], accounts)).toEqual([])
  })
})

describe('operacje rozliczone z fakturą', () => {
  it('nie są automatycznie oznaczane jako przelew własny', () => {
    const accounts = [
      { id: 'm', account_number: MAIN, kind: 'main' as const },
      { id: 'v', account_number: VAT, kind: 'vat' as const },
    ]
    expect(computeTransfers([tx('1', 'm', -1472, VAT, { matched_amount: 1472 })], accounts)).toEqual([])
  })
})

import { splitPayment, vatFromTitle } from '@/lib/bank/accounts'

describe('netto / VAT / brutto', () => {
  it('dzieli zapłatę proporcjonalnie do faktury', () => {
    expect(splitPayment(1230, { net: 1000, vat: 230, gross: 1230 })).toEqual({ net: 1000, vat: 230, gross: 1230 })
    expect(splitPayment(615, { net: 1000, vat: 230, gross: 1230 })).toEqual({ net: 500, vat: 115, gross: 615 })
    expect(splitPayment(-1230, { net: 1000, vat: 230, gross: 1230 })).toEqual({ net: 1000, vat: 230, gross: 1230 })
  })
  it('płatność podzielona: z rachunku poszło samo netto', () => {
    expect(splitPayment(1000, { net: 1000, vat: 230, gross: 1230 }, { splitPayment: true })).toEqual({
      net: 1000,
      vat: 0,
      gross: 1000,
    })
  })
  it('faktura zwolniona z VAT', () => {
    expect(splitPayment(500, { net: 500, vat: 0, gross: 500 })).toEqual({ net: 500, vat: 0, gross: 500 })
  })
  it('VAT z tytułu przelewu MPP', () => {
    expect(vatFromTitle('Kwota VAT:1472,00 ID Dostawcy:6040226558 Nr faktury FMPP/178/11/2025')).toBe(1472)
    expect(vatFromTitle('/VAT/27 115,46/IDC/6040226558/INV/FV 1/2026/TXT/x')).toBe(27115.46)
    expect(vatFromTitle('FAKTURA VAT 01/12/2025')).toBeNull()
  })
})
