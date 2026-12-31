import { describe, expect, it } from 'vitest'
import { analyzeNumbering, findingKeys, missingCount, type CheckRow } from '@/lib/invoicing/numbering-check'

let n = 0
const row = (number: string, issue_date: string, extra: Partial<CheckRow> = {}): CheckRow => ({
  source: 'ksef',
  id: `id-${++n}`,
  number,
  issue_date,
  gross: 100 + n,
  buyer_nip: null,
  ...extra,
})

describe('kontrola ciągłości numeracji', () => {
  it('znajduje brakujący numer w serii zerowanej co rok (jak OBE/…/MM/RRRR)', () => {
    const rows = [
      row('OBE/01/01/2026', '2026-01-30'),
      row('OBE/02/01/2026', '2026-01-30'),
      row('OBE/03/02/2026', '2026-02-06'),
      row('OBE/22/08/2026', '2026-08-14'),
      row('OBE/23/08/2026', '2026-08-14'),
      row('OBE/24/08/2026', '2026-08-18'),
      row('OBE/26/08/2026', '2026-08-21'),
      row('OBE/27/08/2026', '2026-08-21'),
    ]
    const r = analyzeNumbering(rows, { windowFrom: '2026-01-01' })
    const nums = r.gaps.flatMap(g => g.numbers)
    expect(nums).toContain('OBE/25/08/2026')
    const big = r.gaps.find(g => g.after === 'OBE/03/02/2026')!
    expect(big.count).toBe(18)
    expect(big.from).toBe('OBE/04/02/2026')
    expect(r.duplicates).toHaveLength(0)
  })

  it('numer równy miesiącowi (OBE/10/10/2025) nie tworzy osobnej serii', () => {
    const rows = [
      row('OBE/07/10/2025', '2025-10-01'),
      row('OBE/08/10/2025', '2025-10-02'),
      row('OBE/09/10/2025', '2025-10-03'),
      row('OBE/10/10/2025', '2025-10-11'),
      row('OBE/11/11/2025', '2025-11-11'),
    ]
    const r = analyzeNumbering(rows, { windowFrom: '2025-01-01' })
    expect(r.gaps).toHaveLength(0)
    expect(r.series).toHaveLength(1)
  })

  it('luka na początku roku tylko wtedy, gdy znamy poprzedni rok', () => {
    const rows = [
      row('FV/5/2025', '2025-03-01'),
      row('FV/6/2025', '2025-03-02'),
      row('FV/7/2025', '2025-03-03'),
      row('FV/3/2026', '2026-01-10'),
    ]
    const r = analyzeNumbering(rows, { windowFrom: '2025-01-01' })
    expect(r.gaps.map(g => `${g.from}-${g.to}`)).toEqual(['FV/1/2026-FV/2/2026'])
  })

  it('ten sam numer dwa razy = duplikat; ten sam numer KSeF w dwóch źródłach = jedna faktura', () => {
    const rows = [
      row('FV/1/12/2026', '2026-12-01', { source: 'app', ksef_number: 'K1', gross: 500 }),
      row('FV/1/12/2026', '2026-12-01', { source: 'ksef', ksef_number: 'K1', gross: 500 }),
      row('FV/2/12/2026', '2026-12-02', { source: 'ksef', gross: 200 }),
      row('FV/2/12/2026', '2026-12-02', { source: 'import', gross: 200 }),
      row('FV/3/12/2026', '2026-12-03', { source: 'app', gross: 300 }),
      row('FV/3/12/2026', '2026-12-05', { source: 'file', gross: 999 }),
    ]
    const r = analyzeNumbering(rows, { windowFrom: '2026-01-01' })
    expect(r.duplicates.map(d => [d.number, d.kind])).toEqual([
      ['FV/2/12/2026', 'same'],
      ['FV/3/12/2026', 'different'],
    ])
    expect(r.sources.app).toBe(2)
  })

  it('możliwy duplikat: inny numer, ten sam nabywca, kwota i dzień', () => {
    const rows = [
      row('FV/1/2026', '2026-05-01', { buyer_nip: '123-456-32-18', gross: 1230 }),
      row('FV/2/2026', '2026-05-01', { buyer_nip: '1234563218', gross: 1230 }),
      row('FV/3/2026', '2026-05-01', { buyer_nip: '1234563218', gross: 50 }),
    ]
    const r = analyzeNumbering(rows, { windowFrom: '2026-01-01' })
    expect(r.possible).toHaveLength(1)
    expect(r.possible[0].entries.map(e => e.number)).toEqual(['FV/1/2026', 'FV/2/2026'])
  })

  it('wyjaśnione pozycje nie wracają', () => {
    const rows = [row('FV/1/2026', '2026-01-02'), row('FV/2/2026', '2026-01-03'), row('FV/4/2026', '2026-01-04')]
    const first = analyzeNumbering(rows, { windowFrom: '2026-01-01' })
    expect(missingCount(first)).toBe(1)
    const again = analyzeNumbering(rows, { windowFrom: '2026-01-01', dismissed: findingKeys(first) })
    expect(again.gaps).toHaveLength(0)
    expect(again.dismissed).toBe(1)
  })

  it('stare okresy poza oknem kontroli są pomijane', () => {
    const rows = [row('FV/1/2024', '2024-01-02'), row('FV/2/2024', '2024-01-03'), row('FV/9/2024', '2024-05-04')]
    expect(analyzeNumbering(rows, { windowFrom: '2025-01-01' }).gaps).toHaveLength(0)
  })
})

describe('numer kolejny równy rokowi', () => {
  const rows = (nr: (n: number) => string) =>
    [2024, 2025, 2026, 2027, 2028].map(n => ({
      source: 'app' as const,
      id: String(n),
      number: nr(n),
      issue_date: '2026-11-10',
      gross: n,
    }))

  it('FV/2026/2026 należy do serii FV/{NR}/{RRRR} i nie jest brakująca', () => {
    for (const nr of [(n: number) => `FV/${n}/2026`, (n: number) => `FV/2026/${n}`]) {
      const { gaps } = analyzeNumbering(rows(nr), { windowFrom: '2026-01-01' })
      expect(gaps.flatMap(g => g.numbers)).not.toContain('FV/2026/2026')
    }
  })
})
