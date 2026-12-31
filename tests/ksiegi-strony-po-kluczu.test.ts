/**
 * obroty i salda, bilans, księga główna (lib/gl/ledger.ts → loadLines) dla dużej firmy.
 *
 * Dowody roku z liniami szły stronami przez OFFSET: baza na każdej stronie przechodzi wszystkie wcześniejsze
 * wiersze (razem z osadzonymi liniami dekretu), więc praca rośnie z kwadratem liczby dowodów. Pomiar na danych
 * syntetycznych (prawdziwy kod przez supabase-js, 145 tys. dowodów w roku): 105 s – ponad limit trasy 60 s.
 *
 * Atrapa bazy liczy wiersze, które baza musi przejść (pominięte przez OFFSET + zwrócone), i oddaje najwyżej
 * 1000 wierszy na zapytanie jak Supabase. Oczekiwane wyniki liczone niezależnie z danych testowych.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

type Row = Record<string, unknown>
const MAX_ROWS = 1000
const state = { entries: [] as Row[], lines: new Map<unknown, Row[]>(), visited: 0, queries: 0 }

class Q implements PromiseLike<{ data: Row[] | null; error: null }> {
  private f: ((r: Row) => boolean)[] = []
  private ord: { col: string; asc: boolean; nullsFirst: boolean }[] = []
  private off = 0
  private lim: number | null = null
  private embedLines = false
  constructor(private table: string) {}
  select(cols: string) {
    this.embedLines = /gl_lines\(/.test(cols)
    return this
  }
  eq(c: string, v: unknown) {
    this.f.push(r => r[c] === v)
    return this
  }
  lte(c: string, v: string) {
    this.f.push(r => String(r[c]) <= v)
    return this
  }
  gt(c: string, v: string) {
    this.f.push(r => String(r[c]) > v)
    return this
  }
  order(col: string, o?: { ascending?: boolean; nullsFirst?: boolean }) {
    this.ord.push({ col, asc: o?.ascending !== false, nullsFirst: !!o?.nullsFirst })
    return this
  }
  range(a: number, b: number) {
    this.off = a
    this.lim = b - a + 1
    return this
  }
  limit(n: number) {
    this.lim = n
    return this
  }
  then<A, B>(
    ok?: ((v: { data: Row[] | null; error: null }) => A | PromiseLike<A>) | null,
    ko?: ((e: unknown) => B | PromiseLike<B>) | null,
  ) {
    return Promise.resolve(this.run()).then(ok, ko)
  }
  private run() {
    state.queries++
    if (this.table !== 'gl_entries') return { data: [], error: null }
    const rows = state.entries.filter(r => this.f.every(fn => fn(r)))
    rows.sort((a, b) => {
      for (const o of this.ord) {
        const x = a[o.col] as string | number | null
        const y = b[o.col] as string | number | null
        if (x === y) continue
        if (x === null) return o.nullsFirst ? -1 : 1
        if (y === null) return o.nullsFirst ? 1 : -1
        return (x < y ? -1 : 1) * (o.asc ? 1 : -1)
      }
      return 0
    })
    const lim = Math.min(this.lim ?? MAX_ROWS, MAX_ROWS)
    const page = rows.slice(this.off, this.off + lim)
    // OFFSET: baza wylicza (z osadzonymi liniami) i odrzuca wszystkie wcześniejsze wiersze
    state.visited += this.off + page.length
    return {
      data: page.map(e => ({
        ...e,
        ...(this.embedLines ? { gl_lines: (state.lines.get(e.id) ?? []).map(l => ({ ...l })) } : {}),
      })),
      error: null,
    }
  }
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: (t: string) => new Q(t) }) }))

// Generator z ziarnem (mulberry32) – powtarzalne dane
function rng(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const hex = (r: () => number) =>
  Array.from({ length: 32 }, () => Math.floor(r() * 16).toString(16))
    .join('')
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')

const SEED = 20261216
const N = 12_000

beforeEach(() => {
  const r = rng(SEED)
  state.entries = []
  state.lines = new Map()
  state.visited = 0
  state.queries = 0
  for (let i = 0; i < N; i++) {
    const company = i % 10 === 9 ? 'co-B' : 'co-A'
    const year = i % 13 === 12 ? 2025 : 2026
    const month = 1 + Math.floor(r() * 12)
    const day = 1 + Math.floor(r() * 28)
    const id = hex(r)
    state.entries.push({
      id,
      company_id: company,
      year,
      entry_no: r() < 0.05 ? null : 1 + Math.floor(r() * 50_000),
      journal: r() < 0.01 ? 'BO' : 'PK',
      doc_number: `PK/${i}`,
      booking_date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      description: 'Dekret',
      status: r() < 0.1 ? 'buffer' : 'posted',
    })
    const amount = Math.round(r() * 100_000) / 100 + 0.01
    state.lines.set(id, [
      { entry_id: id, account_number: '402', side: 'Wn', amount },
      { entry_id: id, account_number: '202', side: 'Ma', amount },
    ])
  }
})

describe('Księgi: dowody roku stronami po kluczu', () => {
  it('baza przechodzi liniowo wiele wierszy, wynik i kolejność bez zmian', async () => {
    const { loadLines } = await import('@/lib/gl/ledger')
    const lines = await loadLines('co-A', 2026, { to: '2026-10-31' })

    // Niezależnie: zaksięgowane dowody co-A z 2026 do 31.10, po dacie, numerze (bez numeru na końcu), id
    const want = state.entries
      .filter(
        e =>
          e.company_id === 'co-A' && e.year === 2026 && e.status === 'posted' && String(e.booking_date) <= '2026-10-31',
      )
      .sort((a, b) => {
        const d = String(a.booking_date).localeCompare(String(b.booking_date))
        if (d) return d
        const x = a.entry_no as number | null
        const y = b.entry_no as number | null
        if (x !== y) return x === null ? 1 : y === null ? -1 : x - y
        return String(a.id) < String(b.id) ? -1 : 1
      })
    expect(want.length).toBeGreaterThan(7000)
    expect(lines.length).toBe(want.length * 2)
    expect([...new Set(lines.map(l => l.entry_id))]).toEqual(want.map(e => e.id))
    const wn = lines.filter(l => l.side === 'Wn').reduce((s, l) => s + Math.round(l.amount * 100), 0)
    const ma = lines.filter(l => l.side === 'Ma').reduce((s, l) => s + Math.round(l.amount * 100), 0)
    expect(wn).toBe(ma)

    // OFFSET: ~ n²/2000 wierszy (dla ~7,7 tys. dowodów ~ 35 tys.); po kluczu: ~ n
    expect(state.visited).toBeLessThanOrEqual(Math.ceil(want.length * 1.05))
  })

  it('pusta firma: jedno zapytanie, brak linii', async () => {
    const { loadLines } = await import('@/lib/gl/ledger')
    expect(await loadLines('co-Z', 2026)).toEqual([])
    expect(state.queries).toBe(1)
  })
})
