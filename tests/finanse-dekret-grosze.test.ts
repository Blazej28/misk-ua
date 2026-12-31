import { describe, expect, it } from 'vitest'
import { validateEntry, type GlEntryInput, type GlLineInput } from '@/lib/gl/auto'
import { findCounterexample, int, pick, seedFromEnv, shrinkArray } from './fuzz-helpers'

/**
 * dowód przyjęty przez validateEntry ma się bilansować także PO zapisie –
 * insertEntry (lib/gl/store.ts) zaokrągla każdą pozycję do groszy (gl_lines.amount numeric(15,2)).
 * Niezależne sprawdzenie: sumy w groszach (liczby całkowite) z pozycji zaokrąglonych połówką od zera.
 */

const SEED = seedFromEnv(20261216)
const entry = (lines: GlLineInput[]): GlEntryInput => ({
  journal: 'PK',
  doc_number: 'PK/1',
  doc_date: '2026-03-31',
  booking_date: '2026-03-31',
  description: 'test',
  lines,
})
/** grosze jak w bazie: zaokrąglenie połówki od zera na zapisie dziesiętnym */
const cents = (x: number) => {
  const [w, f = ''] = Math.abs(x).toFixed(10).split('.')
  const c = Number(w) * 100 + Number(f.slice(0, 2)) + (Number(f[2]) >= 5 ? 1 : 0)
  return x < 0 ? -c : c
}

describe('dekret Wn = Ma po zapisie do bazy', () => {
  it('0,005 + 0,005 po Wn i 0,01 po Ma – odrzucony (w bazie byłoby 0,02 ≠ 0,01)', () => {
    const e = entry([
      { account_number: '402', side: 'Wn', amount: 0.005 },
      { account_number: '403', side: 'Wn', amount: 0.005 },
      { account_number: '202', side: 'Ma', amount: 0.01 },
    ])
    expect(validateEntry(e)).toMatch(/nie bilansuje/)
  })

  it('3 × 100,004 Wn i 300,01 Ma – odrzucony (w bazie 300,00 ≠ 300,01)', () => {
    const e = entry([
      ...[1, 2, 3].map(() => ({ account_number: '402', side: 'Wn' as const, amount: 100.004 })),
      { account_number: '202', side: 'Ma', amount: 300.01 },
    ])
    expect(validateEntry(e)).toMatch(/nie bilansuje/)
  })

  it('kwota 0,004 (w bazie 0,00 – naruszenie gl_lines_amount_check) i strona „X” – czytelny błąd zamiast 500', () => {
    expect(
      validateEntry(
        entry([
          { account_number: '402', side: 'Wn', amount: 0.004 },
          { account_number: '202', side: 'Ma', amount: 0.004 },
        ]),
      ),
    ).toMatch(/konto i kwotę/)
    expect(
      validateEntry(
        entry([
          { account_number: '402', side: 'Wn', amount: 10 },
          { account_number: '202', side: 'Ma', amount: 10 },
          { account_number: '999', side: 'X' as 'Wn', amount: 5 },
        ]),
      ),
    ).toMatch(/Wn albo Ma/)
  })

  it(`5000 losowych dowodów: przyjęty ⇒ suma Wn = suma Ma w groszach po zaokrągleniu pozycji; seed ${SEED}`, () => {
    const ce = findCounterexample({
      seed: SEED,
      runs: 5000,
      gen: r =>
        Array.from({ length: int(r, 2, 6) }, (): GlLineInput => ({
          account_number: pick(r, ['402', '202', '131', '221']),
          side: pick(r, ['Wn', 'Ma'] as const),
          amount: pick(r, [0.005, 0.004, 0.015, 100.004, 100.005, 0.01, 1, int(r, 1, 100000) / 1000, -0.005]),
        })),
      prop: lines => {
        if (validateEntry(entry(lines)) !== null) return true
        const wn = lines.filter(l => l.side === 'Wn').reduce((s, l) => s + cents(l.amount), 0)
        const ma = lines.filter(l => l.side === 'Ma').reduce((s, l) => s + cents(l.amount), 0)
        if (lines.some(l => cents(l.amount) === 0)) return 'przyjęto pozycję 0,00'
        return wn === ma ? true : `przyjęty, a w bazie Wn ${wn / 100} ≠ Ma ${ma / 100}`
      },
      shrink: shrinkArray,
    })
    expect(ce, ce ? `seed ${ce.seed} run ${ce.run}: ${ce.message}\n${JSON.stringify(ce.minimal)}` : '').toBeNull()
  })
})
