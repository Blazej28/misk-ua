import { describe, expect, it, vi, beforeEach } from 'vitest'

// (test): Biuro → JPK klientów przy ponad 1000 plikach JPK w miesiącu
// (np. 200 klientów × kilka „Generuj” przed wysyłką). Supabase oddaje najwyżej 1000 wierszy (max-rows),
// a `.limit(5000)` niczego nie zmienia: najnowsze pliki (wstawione ostatnie) wypadały z wyniku i klient
// z UPO pokazywał się jako „plik gotowy” – „Generuj” masowo znów go obejmował. Długa lista id w `.in()`
// (1000 plików) to też zbyt długi adres GET.

const MAX_ROWS = 1000
const limits = { maxIn: 300 } // dłuższe listy w adresie GET: błąd (414/431), jak na bramce przed PostgREST

type Row = Record<string, unknown>
const db = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }))

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = []
  let order: string | null = null
  let range: [number, number] | null = null
  let tooLong = false
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => (filters.push(r => r[c] === v), q),
    in: (c: string, vs: unknown[]) => {
      if (vs.length > limits.maxIn) tooLong = true
      const s = new Set(vs)
      filters.push(r => s.has(r[c]))
      return q
    },
    is: (c: string, v: unknown) => (filters.push(r => (r[c] ?? null) === v), q),
    order: (c: string) => ((order ??= c), q),
    limit: () => q,
    range: (a: number, b: number) => ((range = [a, b]), q),
    then: (ok: (v: { data: Row[] | null; error: { message: string } | null }) => unknown) => {
      if (tooLong) return Promise.resolve({ data: null, error: { message: 'URI Too Long' } }).then(ok)
      let rows = (db.tables[table] ?? []).filter(r => filters.every(f => f(r)))
      if (order) rows = [...rows].sort((a, b) => String(a[order!]).localeCompare(String(b[order!])))
      if (range) rows = rows.slice(range[0], range[1] + 1)
      return Promise.resolve({ data: rows.slice(0, MAX_ROWS), error: null }).then(ok)
    },
  }
  return q
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: (t: string) => query(t) }) }))
vi.mock('@/lib/office/server', () => ({
  officeCompanies: async () =>
    Array.from({ length: 200 }, (_, i) => ({
      id: `c${String(i).padStart(3, '0')}`,
      name: `Klient ${i}`,
      nip: null,
      vat_payer: true,
    })),
}))

beforeEach(() => {
  limits.maxIn = 300
  const files: Row[] = []
  const subs: Row[] = []
  let n = 0
  // Najpierw 6 wersji roboczych u każdego klienta, na końcu plik ostateczny wysłany do MF z UPO
  for (let v = 0; v < 6; v++)
    for (let i = 0; i < 200; i++)
      files.push({
        id: `f${String(n++).padStart(5, '0')}`,
        company_id: `c${String(i).padStart(3, '0')}`,
        year: 2026,
        month: 11,
        variant: 'M',
        created_at: `2026-12-0${v + 1}T10:00:00Z`,
      })
  for (let i = 0; i < 200; i++) {
    const id = `f${String(n++).padStart(5, '0')}`
    files.push({
      id,
      company_id: `c${String(i).padStart(3, '0')}`,
      year: 2026,
      month: 11,
      variant: 'M',
      created_at: '2026-12-20T10:00:00Z',
    })
    subs.push({
      id: `s${i}`,
      source: 'jpk_v7',
      source_id: id,
      env: 'prod',
      status: 'done',
      created_at: '2026-12-20T11:00:00Z',
    })
  }
  db.tables = { jpk_files: files, mf_submissions: subs, invoice_settings: [] }
})

describe('Biuro → JPK klientów przy ponad 1000 plikach w miesiącu', () => {
  it('każdy klient z UPO ma stan „upo” (1400 plików, 200 klientów)', async () => {
    const { jpkClients } = await import('@/lib/jpk-klientow/server')
    const rows = await jpkClients(null, '2026-11')
    expect(rows).toHaveLength(200)
    const counts: Record<string, number> = {}
    for (const r of rows) counts[r.state] = (counts[r.state] ?? 0) + 1
    expect(counts).toEqual({ upo: 200 })
  })

  it('bez limitu długości adresu: najnowsze (wysłane) pliki nie wypadają przez max-rows', async () => {
    limits.maxIn = Infinity
    const { jpkClients } = await import('@/lib/jpk-klientow/server')
    const rows = await jpkClients(null, '2026-11')
    expect(rows.filter(r => r.state !== 'upo').map(r => r.company_id)).toEqual([])
  })
})
