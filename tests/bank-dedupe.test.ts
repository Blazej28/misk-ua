import { describe, it, expect } from 'vitest'
import { pairExisting, pairScore, type StoredTx } from '@/lib/bank/dedupe'

const ACC = '11222233334444555566667777'
const tx = (booking_date: string, amount: number, title: string | null, extra: Record<string, unknown> = {}) => ({ booking_date, amount, currency: 'PLN', title, ...extra })
const row = (booking_date: string, amount: number, title: string | null, n: number, extra: Partial<StoredTx> = {}): StoredTx => ({
  booking_date,
  amount: amount.toFixed(2),
  currency: 'PLN',
  title,
  dedupe_key: `v2|${ACC}|${booking_date}|${amount.toFixed(2)}|PLN#${n}`,
  ...extra,
})

describe('pairScore', () => {
  it('różne opłaty 1,10 zł to różne operacje', () => {
    expect(pairScore(tx('2026-11-23', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.'), tx('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.'))).toBe(-1)
  })
  it('ten sam numer referencyjny łączy różne opisy (historia rachunku i wyciąg)', () => {
    const a = tx('2026-08-28', -588.96, 'Płatność web - kod mobilny Allegro.pl', { bank_ref: '00000012345678901' })
    const b = tx('2026-08-29', -588.96, 'Tel.:48500100200 Godz.18:32:35 Lokalizacja: Allegro.pl Nr ref: 00000012345678901')
    expect(pairScore(a, b)).toBe(4)
  })
  it('brak opisu po jednej stronie nie wyklucza pary', () => {
    expect(pairScore(tx('2026-10-14', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.'), tx('2026-10-14', -1.1, null))).toBe(1)
    expect(pairScore(tx('2026-10-11', 1915.22, '/VAT/1915,22/IDC/1234567890'), tx('2026-10-11', 1915.22, '1234FE00200100000'))).toBe(1)
  })
})

describe('pairExisting', () => {
  it('3 operacje w pliku, 1 w bazie: tylko pasująca jest duplikatem, pozostałe dostają wolne numery', () => {
    const file = [tx('2026-11-23', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.'), tx('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.'), tx('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.')]
    const r = pairExisting(ACC, file, [row('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.', 1)])
    expect([...r.dup]).toEqual([1])
    expect(r.keys.map(k => k.split('#')[1])).toEqual(['2', '1', '3'])
  })
  it('identyczne operacje bez rozróżnienia: liczy się ich liczba', () => {
    const file = [1, 2, 3].map(() => tx('2026-11-20', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.'))
    const r = pairExisting(ACC, file, [row('2026-11-20', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.', 1)])
    expect(r.dup.size).toBe(1)
    expect(new Set(r.keys).size).toBe(3)
  })
  it('jedyna operacja z innym opisem niż zapisana nie jest duplikatem', () => {
    const r = pairExisting(ACC, [tx('2026-11-23', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.')], [row('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.', 1)])
    expect(r.dup.size).toBe(0)
    expect(r.keys[0].endsWith('#2')).toBe(true)
  })
  it('ponowne wgranie tego samego: wszystko jest duplikatem z tymi samymi kluczami', () => {
    const file = [tx('2026-11-18', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.'), tx('2026-11-18', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.')]
    const stored = [row('2026-11-18', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.', 1), row('2026-11-18', -1.1, 'PROWIZJA SPLIT-PAYMENT ZEW.', 2)]
    const r = pairExisting(ACC, file, stored)
    expect(r.dup.size).toBe(2)
    expect(r.keys).toEqual(stored.map(s => s.dedupe_key))
  })
  it('data przesunięta o dzień (karta) z historii rachunku', () => {
    const file = [tx('2026-08-28', -588.96, 'Płatność web - kod mobilny Allegro.pl', { bank_ref: '00000012345678901' })]
    const stored = [row('2026-08-29', -588.96, 'Lokalizacja: Allegro.pl Nr ref: 00000012345678901', 1)]
    expect(pairExisting(ACC, file, stored, { near: false }).dup.size).toBe(0)
    const r = pairExisting(ACC, file, stored, { near: 'all' })
    expect([...r.otherDate]).toEqual([0])
  })
  it('pomyłka odczytu daty (zamieniony dzień z miesiącem)', () => {
    const r = pairExisting(ACC, [tx('2026-05-11', -100, 'ORLEN')], [row('2026-11-05', -100, 'ORLEN', 1)])
    expect([...r.otherDate]).toEqual([0])
  })
  it('operacje z innego rachunku nie są brane pod uwagę', () => {
    const other = { ...row('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.', 1), dedupe_key: 'v2|99888877776666555544443333|2026-11-23|-1.10|PLN#1' }
    expect(pairExisting(ACC, [tx('2026-11-23', -1.1, 'OPŁATA PRZELEW ZEW.DOWOL.')], [other]).dup.size).toBe(0)
  })
})

describe('różni kontrahenci przy przesuniętej dacie', () => {
  it('wypłaty o tej samej kwocie dla różnych osób kilka dni później nie są duplikatem historii', () => {
    const file = [tx('2024-12-06', -3547.67, 'WYPŁATA LISTOPAD', { counterparty_name: 'LINOV DMYTRO' })]
    const stored = [row('2024-12-09', -3547.67, 'WYPŁATA LISTOPAD TRANSFER', 1, { counterparty_name: 'FILATOV VIKTOR' })]
    expect(pairExisting(ACC, file, stored, { near: 'all' }).dup.size).toBe(0)
  })
  it('ten sam kontrahent z datą przesuniętą o 2 dni nadal jest duplikatem', () => {
    const file = [tx('2024-12-06', -3547.67, 'WYPŁATA LISTOPAD', { counterparty_name: 'FILATOV VIKTOR' })]
    const stored = [row('2024-12-08', -3547.67, 'WYPŁATA LISTOPAD TRANSFER', 1, { counterparty_name: 'FILATOV VIKTOR' })]
    expect(pairExisting(ACC, file, stored, { near: 'all' }).dup.size).toBe(1)
  })
})
