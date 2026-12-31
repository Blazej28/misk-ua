import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { usedSeqFloor } from '@/lib/invoicing/ksef-numbering'

/**
 * ST-PERF-009: Supabase oddaje najwyżej 1000 wierszy, a usedSeqFloor czytał .limit(5000) – w firmie z ponad
 * 1000 faktur „najwyższy zajęty numer” bywał zaniżony. Teraz czyta stronami po 1000.
 */
type Row = Record<string, unknown>
function fakeDb(tables: Record<string, Row[]>, failTable?: string) {
  return {
    from(table: string) {
      const f: ((r: Row) => boolean)[] = []
      let range: [number, number] | null = null
      const q: Record<string, unknown> = {}
      Object.assign(q, {
        select: () => q,
        eq: (k: string, v: unknown) => (f.push(r => r[k] === v), q),
        not: (k: string) => (f.push(r => r[k] != null), q),
        gte: (k: string, v: string) => (f.push(r => String(r[k]) >= v), q),
        lte: (k: string, v: string) => (f.push(r => String(r[k]) <= v), q),
        order: () => q,
        range: (a: number, b: number) => ((range = [a, b]), q),
        then: (res: (v: unknown) => void) => {
          if (table === failTable) return res({ data: null, error: { message: 'boom' } })
          // jak PostgREST: bez range najwyżej 1000 wierszy
          const rows = (tables[table] ?? []).filter(r => f.every(x => x(r)))
          const [a, b] = range ?? [0, 999]
          res({ data: rows.slice(a, Math.min(b, a + 999) + 1), error: null })
        },
      })
      return q
    },
  } as unknown as SupabaseClient
}

const sales = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ company_id: 'c', number: `${i + 1}/2026`, issue_date: '2026-06-01' }))

describe('usedSeqFloor – firmy z ponad 1000 faktur', () => {
  it('widzi numer 2500, a nie tylko pierwsze 1000', async () => {
    const db = fakeDb({ sales_invoices: sales(2500), ksef_imported_invoices: [], archived_invoices: [] })
    expect(await usedSeqFloor(db, 'c', '{NR}/{RRRR}', 'yearly', '2026-12-17', 'VAT', false)).toBe(2500)
  })

  it('błąd odczytu jednej tabeli nie wywraca wystawienia (reszta się liczy)', async () => {
    const db = fakeDb(
      {
        sales_invoices: sales(10),
        ksef_imported_invoices: [],
        archived_invoices: [{ company_id: 'c', kind: 'sale', number: '40/2026', issue_date: '2026-01-02' }],
      },
      'ksef_imported_invoices',
    )
    expect(await usedSeqFloor(db, 'c', '{NR}/{RRRR}', 'yearly', '2026-12-17', 'VAT', false)).toBe(40)
  })
})
