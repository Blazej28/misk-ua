import { describe, expect, it } from 'vitest'
import { blocking, runChecks, warnings, type CheckEntry, type CheckInput } from '@/lib/gl/checks'
import { entryHash } from '@/lib/gl/hash'

const accounts = [
  { number: '100', name: 'Kasa', type: 'aktywne', settlement: false },
  { number: '130', name: 'Rachunek bankowy', type: 'aktywne', settlement: false },
  { number: '201', name: 'Rozrachunki z odbiorcami', type: 'aktywno-pasywne', settlement: true },
  { number: '700', name: 'Przychody ze sprzedaży', type: 'wynikowe', settlement: false },
]

let n = 0
function entry(p: Partial<CheckEntry> & { lines: CheckEntry['lines'] }): CheckEntry {
  n++
  return {
    id: `e${n}`,
    company_id: 'c1',
    year: 2026,
    entry_no: null,
    journal: 'PK',
    doc_number: `D/${n}`,
    doc_date: '2026-03-10',
    booking_date: '2026-03-10',
    description: 'opis',
    status: 'posted',
    ...p,
  }
}

/** Zaksięgowane dowody z poprawnym łańcuchem sum kontrolnych. */
function chain(es: CheckEntry[]): CheckEntry[] {
  let prev: string | null = null
  return es.map((e, i) => {
    const withNo = { ...e, entry_no: i + 1 }
    const hash = entryHash(withNo, prev)
    const out = { ...withNo, hash, prev_hash: prev }
    prev = hash
    return out
  })
}

const sale = (amount: number, extra: Partial<CheckEntry> = {}) =>
  entry({
    lines: [
      { account_number: '201', side: 'Wn', amount, counterparty_name: 'ABC' },
      { account_number: '700', side: 'Ma', amount },
    ],
    ...extra,
  })

const base = (entries: CheckEntry[], p: Partial<CheckInput> = {}): CheckInput => ({
  month: '2026-03',
  accounts,
  entries,
  periods: { '2026-01': 'closed', '2026-02': 'closed' },
  prevYearClosing: null,
  bank: null,
  ksefDiffs: null,
  depreciationDue: null,
  ...p,
})
const byCode = (rs: ReturnType<typeof runChecks>, code: string) => rs.find(r => r.code === code)

describe('entryHash', () => {
  it('nie zależy od kolejności zapisów, zależy od treści i poprzedniego hasha', () => {
    const e = sale(100)
    const reversed = { ...e, lines: [...e.lines].reverse() }
    expect(entryHash(e, null)).toBe(entryHash(reversed, null))
    expect(entryHash(e, null)).not.toBe(entryHash(e, 'abc'))
    expect(entryHash(e, null)).not.toBe(entryHash({ ...e, lines: e.lines.map(l => ({ ...l, amount: 100.01 })) }, null))
    expect(entryHash(e, null)).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('runChecks', () => {
  it('poprawny miesiąc: brak błędów i ostrzeżeń', () => {
    const rs = runChecks(base(chain([sale(100), sale(50)])))
    expect(blocking(rs)).toEqual([])
    expect(warnings(rs)).toEqual([])
    expect(byCode(rs, 'result')?.title).toContain('150,00')
  })

  it('bufor blokuje zamknięcie', () => {
    const rs = runChecks(base([...chain([sale(100)]), sale(20, { status: 'buffer' })]))
    expect(byCode(rs, 'buffer')?.level).toBe('error')
  })

  it('niezbilansowany dowód i konto spoza planu', () => {
    const bad = entry({
      lines: [
        { account_number: '999', side: 'Wn', amount: 10 },
        { account_number: '700', side: 'Ma', amount: 9 },
      ],
    })
    const rs = runChecks(base(chain([bad])))
    expect(byCode(rs, 'balance')?.level).toBe('error')
    expect(byCode(rs, 'accounts')?.level).toBe('error')
    expect(byCode(rs, 'trial')?.level).toBe('error')
  })

  it('luka w numeracji', () => {
    const es = chain([sale(1), sale(2), sale(3)])
    const rs = runChecks(base([es[0], es[2]]))
    expect(byCode(rs, 'numbering')?.level).toBe('error')
    expect(byCode(rs, 'numbering')?.refs?.[0]).toBe('brak poz. 2')
  })

  it('zmiana kwoty poza aplikacją przerywa łańcuch sum kontrolnych', () => {
    const es = chain([sale(100), sale(50)])
    es[0] = { ...es[0], lines: es[0].lines.map(l => ({ ...l, amount: 90 })) }
    const rs = runChecks(base(es))
    expect(byCode(rs, 'hash')?.level).toBe('error')
  })

  it('dowody bez sum kontrolnych to tylko informacja', () => {
    const rs = runChecks(base([{ ...sale(100), entry_no: 1 }]))
    expect(byCode(rs, 'hash')?.level).toBe('info')
  })

  it('otwarty wcześniejszy miesiąc z zapisami: ostrzeżenie', () => {
    const feb = sale(10, { booking_date: '2026-02-10', doc_date: '2026-02-10' })
    const rs = runChecks(base(chain([feb, sale(20)]), { periods: {} }))
    expect(byCode(rs, 'order')?.level).toBe('warning')
  })

  it('kasa z saldem Ma to błąd', () => {
    const e = entry({
      lines: [
        { account_number: '700', side: 'Wn', amount: 10 },
        { account_number: '100', side: 'Ma', amount: 10 },
      ],
    })
    expect(byCode(runChecks(base(chain([e]))), 'cash')?.level).toBe('error')
  })

  it('konto rozrachunkowe bez kontrahenta: ostrzeżenie', () => {
    const e = entry({
      lines: [
        { account_number: '201', side: 'Wn', amount: 10 },
        { account_number: '700', side: 'Ma', amount: 10 },
      ],
    })
    expect(byCode(runChecks(base(chain([e]))), 'counterparty')?.level).toBe('warning')
  })

  it('bank: obroty 130 porównane z wyciągami', () => {
    const e = entry({
      journal: 'BANK',
      lines: [
        { account_number: '130', side: 'Wn', amount: 100 },
        { account_number: '201', side: 'Ma', amount: 100, counterparty_name: 'ABC' },
      ],
    })
    expect(byCode(runChecks(base(chain([e]), { bank: { inflow: 100, outflow: 0, count: 1 } })), 'bank')?.level).toBe(
      'ok',
    )
    expect(byCode(runChecks(base(chain([e]), { bank: { inflow: 120, outflow: 0, count: 2 } })), 'bank')?.level).toBe(
      'warning',
    )
  })

  it('bilans otwarcia porównany z bilansem zamknięcia poprzedniego roku', () => {
    const bo = entry({
      journal: 'BO',
      booking_date: '2026-01-01',
      doc_date: '2026-01-01',
      lines: [
        { account_number: '130', side: 'Wn', amount: 500 },
        { account_number: '201', side: 'Ma', amount: 500, counterparty_name: 'X' },
      ],
    })
    const ok = runChecks(base(chain([bo]), { prevYearClosing: { '130': 500, '201': -500 } }))
    expect(byCode(ok, 'bo')?.level).toBe('ok')
    const bad = runChecks(base(chain([bo]), { prevYearClosing: { '130': 400, '201': -400 } }))
    expect(byCode(bad, 'bo')?.level).toBe('error')
  })

  it('różnice KSeF i brak amortyzacji to ostrzeżenia', () => {
    const rs = runChecks(base(chain([sale(1)]), { ksefDiffs: 2, depreciationDue: 300 }))
    expect(byCode(rs, 'ksef')?.level).toBe('warning')
    expect(byCode(rs, 'depreciation')?.level).toBe('warning')
  })
})
