import { describe, expect, it } from 'vitest'
import { buildLedger, cashBankKind, isBranchCashFee, type CashEntry, type CashMove } from '@/lib/cash/cash-core'

const L = { opening: 'Stan początkowy', in: 'Wpłata do kasy', out: 'Wypłata z kasy' }
const mv = (key: string, date: string, amount: number, extra: Partial<CashMove> = {}): CashMove => ({
  key,
  date,
  amount,
  source: 'purchase',
  label: key,
  ref_type: 'purchase',
  ref_id: key,
  ...extra,
})
const entry = (e: Partial<CashEntry> & { kind: CashEntry['kind'] }): CashEntry => ({
  id: e.id ?? Math.random().toString(36).slice(2),
  entry_date: '2026-01-01',
  amount: 0,
  description: null,
  ref_type: null,
  ref_id: null,
  ...e,
})

describe('cashBankKind', () => {
  it('rozpoznaje wypłaty z bankomatu', () => {
    expect(cashBankKind('WYPŁATA W BANKOMACIE - KOD MOBILNY', 'Bankomat PKO BP', -500)).toBe('withdrawal')
    expect(cashBankKind('S1GD0557 4847 MOBILE-PAYMENT-ATM-TX-CODE', null, -3550)).toBe('withdrawal')
    expect(cashBankKind('Transakcja:6139 Bankomat:PKO BP S1GD0557', null, -8000)).toBe('withdrawal')
    expect(cashBankKind('Výber z bankomatu VUB', null, -100)).toBe('withdrawal')
    expect(cashBankKind('Зняття готівки в банкоматі', null, -1000)).toBe('withdrawal')
    // „в банкоматі” (без назви банкомата в контрагенті)
    expect(cashBankKind('ЗНЯТТЯ ГОТІВКИ В БАНКОМАТІ Картка 5168****1234 КИЇВ UA', null, -2000)).toBe('withdrawal')
    expect(cashBankKind('Зняття готівки', null, -500)).toBe('withdrawal')
  })
  it('видача в касі банку: «ВИДАЧА» з комісією за видачу готівки в касі того ж дня', () => {
    expect(isBranchCashFee('КОМІСІЯ ЗА ВИДАЧУ ГОТІВКИ В КАСІ')).toBe(true)
    expect(isBranchCashFee('Комісія за зняття готівки в банкоматі іншого банку')).toBe(false)
    expect(cashBankKind('ВИДАЧА', 'ІВАНЕНКО ІВАН', -30000, true)).toBe('withdrawal')
    expect(cashBankKind('ВИДАЧА', 'ІВАНЕНКО ІВАН', -30000)).toBeNull()
    expect(cashBankKind('ВИДАЧА ГОТІВКИ', null, -30000)).toBe('withdrawal')
    expect(cashBankKind('КОМІСІЯ ЗА ВИДАЧУ ГОТІВКИ В КАСІ', null, -150, true)).toBeNull()
  })
  it('rozpoznaje wpłaty gotówki na rachunek', () => {
    expect(cashBankKind('WPŁATA GOTÓWKI WE WPŁATOMACIE Transakcja:3889', null, 5000)).toBe('deposit')
  })
  it('pomija prowizje i wynagrodzenia', () => {
    expect(cashBankKind('PROWIZJA - WYPŁATA Z ATM KRAJOWEGO', null, -28)).toBeNull()
    expect(cashBankKind('WYPŁATA LISTOPAD TRANSFER', 'JAN KOWALSKI', -3929.05)).toBeNull()
  })
  it('słowo „gotówka” bez pewności = podpowiedź', () => {
    expect(cashBankKind('GOTÓWKA', 'JAN KOWALSKI', -75000)).toBe('maybe')
  })
})

describe('buildLedger', () => {
  it('liczy saldo: sprzedaż +, zakup −, wypłata z banku +', () => {
    const l = buildLedger(
      [
        mv('a', '2026-02-01', -100),
        mv('b', '2026-02-02', 300, { source: 'sale' }),
        mv('c', '2026-02-03', 500, { source: 'bank', ref_type: 'bank_tx' }),
      ],
      [],
      L,
    )
    expect(l.balance).toBe(700)
    expect(l.totals).toEqual({ in: 800, out: 100 })
    expect(l.moves[0].key).toBe('c')
    expect(l.moves[0].running).toBe(700)
  })
  it('stan początkowy pomija starsze pozycje', () => {
    const l = buildLedger(
      [mv('old', '2025-12-31', -50), mv('new', '2026-01-05', -20)],
      [entry({ kind: 'opening', entry_date: '2026-01-01', amount: 1000 })],
      L,
    )
    expect(l.balance).toBe(980)
    expect(l.beforeOpening).toBe(1)
    expect(l.opening?.amount).toBe(1000)
  })
  it('„Nie licz” wyłącza pozycję z salda, ręczne KP/KW wchodzą', () => {
    const l = buildLedger(
      [mv('a', '2026-02-01', -100), mv('b', '2026-02-01', -40)],
      [
        entry({ kind: 'exclude', ref_type: 'purchase', ref_id: 'a' }),
        entry({ kind: 'in', entry_date: '2026-02-02', amount: 200 }),
        entry({ kind: 'out', entry_date: '2026-02-03', amount: 30, description: 'wpłata na rachunek' }),
      ],
      L,
    )
    expect(l.balance).toBe(130)
    expect(l.moves.find(m => m.key === 'a')?.excluded).toBe(true)
    expect(l.moves.find(m => m.label === 'wpłata na rachunek')?.amount).toBe(-30)
  })
  it('nie liczy tej samej pozycji dwa razy', () => {
    const l = buildLedger([mv('a', '2026-02-01', -100), mv('a', '2026-02-01', -100)], [], L)
    expect(l.balance).toBe(-100)
  })
})
