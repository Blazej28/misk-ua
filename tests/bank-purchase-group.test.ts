import { describe, expect, it } from 'vitest'
import {
  isMarketplaceTx,
  marketplacePool,
  maxParts,
  suggestPurchaseGroup,
  suggestPurchaseGroups,
  surePurchaseGroups,
} from '@/lib/bank/purchase-group'
import type { PurchaseInvoice, TxLike } from '@/lib/bank/purchase-rank'

const inv = (id: string, gross: number, o: Partial<PurchaseInvoice> = {}): PurchaseInvoice => ({
  id,
  number: `FV/${id}`,
  seller_name: `Sklep ${id}`,
  seller_nip: null,
  issue_date: '2026-12-11',
  currency: 'UAH',
  net: gross,
  vat: 0,
  gross,
  paid_amount: 0,
  payment_status: 'unpaid',
  ...o,
})
const tx = (amount: number, o: Partial<TxLike> & { id?: string } = {}) => ({
  id: 't1',
  amount,
  matched_amount: 0,
  currency: 'UAH',
  booking_date: '2026-12-10',
  title: 'Zakup BLIK',
  counterparty_name: 'Rozetka',
  ...o,
})
const ids = (g: { id: string }[] | null) => g?.map(p => p.id).sort() ?? null

describe('jedna płatność Allegro za kilka faktur', () => {
  it('1000 zł = 4 faktury po 250 zł', () => {
    const list = ['a', 'b', 'c', 'd'].map(x => inv(x, 250))
    const g = suggestPurchaseGroup(tx(-1000), list)
    expect(ids(g)).toEqual(['a', 'b', 'c', 'd'])
    expect(g!.reduce((s, p) => s + p.amount, 0)).toBe(1000)
  })

  it('pięć faktur po 250 zł: nie wiadomo, które cztery – bez propozycji', () => {
    expect(
      suggestPurchaseGroup(
        tx(-1000),
        ['a', 'b', 'c', 'd', 'e'].map(x => inv(x, 250)),
      ),
    ).toBeNull()
  })

  it('grosze liczone dokładnie, z zapłaconą już częścią faktury', () => {
    const g = suggestPurchaseGroup(tx(-180.3), [inv('a', 100.1), inv('b', 90.2, { paid_amount: 10 }), inv('c', 55)])
    expect(ids(g)).toEqual(['a', 'b'])
    expect(suggestPurchaseGroup(tx(-180.31), [inv('a', 100.1), inv('b', 80.2), inv('c', 55)])).toBeNull()
  })

  it('jedna faktura na całą kwotę zostaje zwykłą propozycją', () => {
    expect(suggestPurchaseGroup(tx(-300), [inv('a', 100), inv('b', 200), inv('c', 300)])).toBeNull()
  })

  it('tylko platformy, wydatki w PLN, bez podzielonej płatności, faktury z dni zakupu', () => {
    const list = [inv('a', 100), inv('b', 200)]
    expect(ids(suggestPurchaseGroup(tx(-300), list))).toEqual(['a', 'b'])
    expect(suggestPurchaseGroup(tx(-300, { counterparty_name: 'Hurtownia' }), list)).toBeNull()
    expect(suggestPurchaseGroup(tx(300), list)).toBeNull()
    expect(suggestPurchaseGroup(tx(-300, { currency: 'EUR' }), list)).toBeNull()
    expect(suggestPurchaseGroup(tx(-300, { title: '/VAT/56,10/IDC/5260250274/INV/X/TXT/' }), list)).toBeNull()
    expect(suggestPurchaseGroup(tx(-300, { booking_date: '2026-11-01' }), list)).toBeNull()
    expect(isMarketplaceTx({ title: 'ROZETKA.UA', counterparty_name: null })).toBe(true)
  })

  it('przy wielu fakturach i małej kwocie nie zgaduje', () => {
    expect(maxParts(40, 5_000)).toBe(1)
    expect(maxParts(4, 100_000)).toBe(4)
  })

  it('faktura trafia do jednej propozycji, a faktura równa innej płatności zostaje dla niej', () => {
    const list = [inv('a', 100), inv('b', 200)]
    const two = suggestPurchaseGroups([tx(-300), tx(-300, { id: 't2', booking_date: '2026-12-11' })], list)
    expect([...two.keys()]).toEqual(['t1'])
    expect(suggestPurchaseGroups([tx(-300), tx(-100, { id: 't2' })], list).size).toBe(0)
  })

  it('okno „Dopasuj…” dostaje pozostałe faktury z dni zakupu', () => {
    const list = [inv('a', 100), inv('b', 200), inv('c', 900), inv('d', 50, { issue_date: '2026-10-01' })]
    expect(ids(marketplacePool(tx(-300), list, new Set(['a'])))).toEqual(['b'])
    expect(marketplacePool(tx(-300, { counterparty_name: 'Hurtownia' }), list, new Set())).toEqual([])
  })
})

describe('zestawy łączone bez pytania', () => {
  const TODAY = '2026-12-30'
  const pay = tx(-1033.33)
  const pair = [inv('a', 611.11), inv('b', 422.22)]
  const sure = (txs = [pay], list = pair, others: ReturnType<typeof tx>[] = txs, today = TODAY) => [
    ...surePurchaseGroups(txs, others, list, today).keys(),
  ]

  it('jeden możliwy zestaw co do grosza, ponad 10 dni od płatności', () => {
    expect(sure()).toEqual(['t1'])
    expect(sure([pay], pair, [pay], '2026-12-20')).toEqual([])
    expect(sure([pay], pair, [pay], '2026-12-21')).toEqual(['t1'])
  })

  it('drugi zestaw w szerszym okresie: tylko propozycja', () => {
    const later = [inv('c', 1000, { issue_date: '2026-12-18' }), inv('d', 33.33, { issue_date: '2026-12-18' })]
    expect(suggestPurchaseGroup(pay, [...pair, ...later])).not.toBeNull()
    expect(sure([pay], [...pair, ...later])).toEqual([])
  })

  it('dwie płatności na tę samą kwotę: nie wiadomo, która', () => {
    expect(sure([pay, tx(-1033.33, { id: 't2' })])).toEqual([])
  })

  it('faktura równa innemu nierozliczonemu przelewowi zostaje dla niego', () => {
    const transfer = tx(-611.11, {
      id: 'p1',
      counterparty_name: 'Hurtownia',
      title: 'zapłata',
      booking_date: '2026-12-29',
    })
    expect(sure([pay], pair, [pay, transfer])).toEqual([])
  })

  it('duża szansa na przypadkową sumę: tylko propozycja', () => {
    const many = [inv('x', 12.3), inv('y', 17.7), ...[1, 2, 3, 4, 5, 6, 7].map(n => inv(`n${n}`, 5 + n / 100))]
    expect(suggestPurchaseGroup(tx(-30), many)).not.toBeNull()
    expect(sure([tx(-30)], many)).toEqual([])
  })
})
