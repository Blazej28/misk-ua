import { describe, it, expect } from 'vitest'
import { buildMt940, mtAccount, mtAmount, openingFromBankBalance } from '@/lib/bank/mt940-export'
import { mtBookingDate, parseMt940 } from '@/lib/bank/parse'
import { toCp1250 } from '@/lib/bank/elixir'

const txs = [
  {
    booking_date: '2026-11-05',
    amount: -1234.5,
    currency: 'PLN',
    counterparty_name: 'Hurtownia Budowlana Żółć Sp. z o.o. oddział w Łodzi',
    counterparty_account: '12 1020 1811 0000 0902 0387 2199',
    title: 'Faktura FV/123/11/2026 zapłata za materiały budowlane i transport na budowę',
    bank_ref: 'REF-001',
  },
  {
    booking_date: '2026-11-03',
    amount: 5000,
    currency: 'PLN',
    counterparty_name: 'Klient ~ Test',
    counterparty_account: null,
    title: 'FV 1/2026',
    bank_ref: null,
  },
]

describe('MT940 z operacji w MiSK', () => {
  it('kwoty i rachunki w zapisie MT940', () => {
    expect(mtAmount(-1234.5)).toBe('1234,50')
    expect(mtAmount(0)).toBe('0,00')
    expect(mtAccount('12 1020 1811 0000 0902 0387 2199')).toBe('PL12102018110000090203872199')
    expect(mtAccount('PL12102018110000090203872199')).toBe('PL12102018110000090203872199')
  })

  it('saldo otwarcia, zamknięcia i kolejność operacji', () => {
    const f = buildMt940({
      account: '12102018110000090203872199',
      currency: 'PLN',
      from: '2026-11-01',
      to: '2026-11-30',
      opening: 100,
      transactions: txs,
      number: 11,
      reference: 'MISK1',
    })
    expect(f).toContain(':25:/PL12102018110000090203872199\r\n')
    expect(f).toContain(':28C:00011\r\n')
    expect(f).toContain(':60F:C261101PLN100,00\r\n')
    expect(f).toContain(':62F:C261130PLN3865,50\r\n')
    expect(f.indexOf('C5000,00')).toBeLessThan(f.indexOf('D1234,50'))
    expect(f).toContain(':61:2611051105D1234,50NTRFNONREF//REF001')
    expect(f.endsWith('-\r\n')).toBe(true)
    // żadna linia nie jest dłuższa niż 65 znaków
    for (const l of f.split('\r\n')) expect(l.length).toBeLessThanOrEqual(65)
  })

  it('ujemne saldo jako D', () => {
    const f = buildMt940({
      account: 'PL12102018110000090203872199',
      currency: 'PLN',
      from: '2026-11-01',
      to: '2026-11-30',
      opening: -50,
      transactions: [],
    })
    expect(f).toContain(':60F:D261101PLN50,00')
    expect(f).toContain(':62F:D261130PLN50,00')
  })

  it('plik czyta się z powrotem naszym importem (te same operacje)', () => {
    const f = buildMt940({
      account: '12102018110000090203872199',
      currency: 'PLN',
      from: '2026-11-01',
      to: '2026-11-30',
      opening: 0,
      transactions: txs,
    })
    const back = parseMt940(f)
    expect(back.account).toContain('12102018110000090203872199')
    expect(back.transactions).toHaveLength(2)
    const out = back.transactions.find(t => t.amount < 0)!
    expect(out.amount).toBe(-1234.5)
    expect(out.booking_date).toBe('2026-11-05')
    expect(out.counterparty_name).toBe('Hurtownia Budowlana Żółć Sp. z o.o. oddział w Łodzi'.slice(0, 54))
    expect(out.counterparty_account).toContain('12102018110000090203872199')
    expect(out.title).toContain('FV/123/11/2026')
    const inc = back.transactions.find(t => t.amount > 0)!
    expect(inc.counterparty_name).toBe('Klient Test')
    // polskie znaki w Windows-1250
    expect(Array.from(toCp1250(f)).includes(0x3f)).toBe(false)
  })

  it('saldo otwarcia wstecz od salda z banku', () => {
    expect(openingFromBankBalance(1000, [{ amount: 200 }, { amount: -50 }])).toBe(850)
    expect(openingFromBankBalance(null, [{ amount: 1 }])).toBeNull()
  })
})

describe('MT940 — data księgowania', () => {
  it(':61: YYMMDD (waluta) + MMDD (księgowanie) — bierzemy datę księgowania', () => {
    expect(mtBookingDate('261030', '1101')).toBe('2026-11-01')
    expect(mtBookingDate('261230', '0102')).toBe('2027-01-02')
    expect(mtBookingDate('260128', null)).toBe('2026-01-28')
    const f =
      ':20:X\n:25:/PL89102023130000390211898196\n:60F:C261031PLN100,00\n:61:2610301101D20,00NTRFNONREF//1\n:86:020~20FACEBK *CB774BJ874\n:62F:C261101PLN80,00\n-'
    expect(parseMt940(f).transactions[0].booking_date).toBe('2026-11-01')
  })
})
