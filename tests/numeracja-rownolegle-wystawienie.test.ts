import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fromCounter, usedSeqFloor } from '@/lib/invoicing/ksef-numbering'

/**
 * FIN-R2-01 (red team 18.12.2026): 15 równoległych „Wystaw” w laboratorium dało numery 1, 3, 4, 5, 6, 12, 13…
 * zamiast 1–15. Przy wystawianiu „najwyższy zajęty numer” liczył też faktury, którym numer dał właśnie ten licznik
 * (wystawione równolegle) – licznik przeskakiwał je, zostawiając dziury. Teraz liczą się tylko numery spoza licznika
 * (KSeF, archiwum, wpisane ręcznie, inna seria).
 */
type Row = Record<string, unknown>
function fakeDb(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      const f: ((r: Row) => boolean)[] = []
      const q: Record<string, unknown> = {}
      Object.assign(q, {
        select: () => q,
        eq: (k: string, v: unknown) => (f.push(r => r[k] === v), q),
        not: (k: string) => (f.push(r => r[k] != null), q),
        gte: () => q,
        lte: () => q,
        order: () => q,
        range: () => q,
        maybeSingle: () => q,
        then: (res: (v: unknown) => void) =>
          res({ data: (tables[table] ?? []).filter(r => f.every(x => x(r))), error: null }),
      })
      return q
    },
  } as unknown as SupabaseClient
}

const inv = (seq: number, extra: Row = {}) => ({
  company_id: 'c',
  number: `${seq}/12/2026`,
  number_seq: seq,
  number_series: 'VAT',
  number_period: '2026-12',
  issue_date: '2026-12-18',
  ...extra,
})

describe('numeracja przy równoległym wystawianiu', () => {
  it('faktury z licznika tej serii nie podbijają progu (licznik już je zna)', async () => {
    const db = fakeDb({ sales_invoices: [inv(3), inv(4), inv(5)], ksef_imported_invoices: [], archived_invoices: [] })
    expect(await usedSeqFloor(db, 'c', '{NR}/{MM}/{RRRR}', 'monthly', '2026-12-18', 'VAT', false)).toBe(0)
  })

  it('numer wpisany ręcznie, z innej serii albo z KSeF nadal jest zajęty', async () => {
    const db = fakeDb({
      sales_invoices: [
        inv(3),
        inv(7, { number_series: null, number_seq: null }), // stara faktura bez licznika
        inv(9, { number_seq: 2 }), // numer zmieniony ręcznie po wystawieniu
      ],
      ksef_imported_invoices: [{ company_id: 'c', subject_type: 'Subject1', invoice_number: '11/12/2026' }],
      archived_invoices: [],
    })
    expect(await usedSeqFloor(db, 'c', '{NR}/{MM}/{RRRR}', 'monthly', '2026-12-18', 'VAT', false)).toBe(11)
    const bez = fakeDb({
      sales_invoices: [inv(3), inv(9, { number_seq: 2 })],
      ksef_imported_invoices: [],
      archived_invoices: [],
    })
    expect(await usedSeqFloor(bez, 'c', '{NR}/{MM}/{RRRR}', 'monthly', '2026-12-18', 'VAT', false)).toBe(9)
  })

  it('ustawienia faktur (z licznikiem) widzą wszystkie numery jak dawniej', async () => {
    const db = fakeDb({ sales_invoices: [inv(3), inv(5)], ksef_imported_invoices: [], archived_invoices: [] })
    expect(await usedSeqFloor(db, 'c', '{NR}/{MM}/{RRRR}', 'monthly', '2026-12-18', 'VAT')).toBe(5)
  })

  it('fromCounter: seria, okres i numer kolejny muszą się zgadzać', () => {
    expect(fromCounter(inv(4), 'VAT', '2026-12', 4)).toBe(true)
    expect(fromCounter(inv(4), 'KOR', '2026-12', 4)).toBe(false)
    expect(fromCounter(inv(4), 'VAT', '2026-11', 4)).toBe(false)
    expect(fromCounter(inv(4), 'VAT', '2026-12', 5)).toBe(false)
  })
})
