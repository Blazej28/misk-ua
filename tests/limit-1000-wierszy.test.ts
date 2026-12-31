import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Produkcyjna baza oddaje najwyżej 1000 wierszy na zapytanie. Atrapa robi to samo, więc zapytanie bez stron widać od razu
 * (nocna runda 27.12.2026: 948 fałszywych braków w numeracji, 5 z 10 aut z przebiegiem 0 km).
 */
const MAX = 1000
type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}

function query(table: string) {
  let rows = db[table] ?? []
  let from = 0
  let to = Infinity
  const q: Record<string, unknown> = {}
  const same = () => q
  for (const m of ['select', 'order', 'neq', 'is', 'or', 'gte', 'lte', 'not', 'limit', 'match']) q[m] = same
  q.eq = (k: string, v: unknown) => ((rows = rows.filter(r => !(k in r) || r[k] === v)), q)
  q.in = (k: string, v: unknown[]) => ((rows = rows.filter(r => !(k in r) || v.includes(r[k]))), q)
  q.range = (a: number, b: number) => ((from = a), (to = b + 1), q)
  q.then = (ok: (v: unknown) => unknown) =>
    Promise.resolve({ data: rows.slice(from, Math.min(to, from + MAX)), error: null }).then(ok)
  return q
}
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: query }) }))

import { loadSalesNumbers } from '@/lib/invoicing/numbering-check-server'
import { analyzeNumbering } from '@/lib/invoicing/numbering-check'
import { vehiclesWithOdometer } from '@/lib/vehicles/service'
import { listFlowItems } from '@/lib/documents/flow-server'

beforeEach(() => Object.keys(db).forEach(k => delete db[k]))
const supabase = { from: query } as never

describe('firma z ponad 1000 wierszy', () => {
  it('kontrola numeracji czyta wszystkie faktury i nie zgłasza fałszywych braków', async () => {
    // wiersze w kolejności, w jakiej oddaje je baza po zapisaniu wpłat: co druga faktura na końcu
    const all = Array.from({ length: 2400 }, (_, i) => ({
      id: `f${i + 1}`,
      number: `FV/${i + 1}/2026`,
      issue_date: `2026-${String(Math.floor(i / 200) + 1).padStart(2, '0')}-10`,
      gross_total: 100 + i,
      kind: 'VAT',
    }))
    db.sales_invoices = [...all.filter((_, i) => i % 2), ...all.filter((_, i) => !(i % 2))]
    const rows = await loadSalesNumbers(supabase, 'c', '2025-01-01')
    expect(rows).toHaveLength(2400)
    expect(analyzeNumbering(rows, { windowFrom: '2025-01-01', dismissed: [] }).gaps).toEqual([])
  })

  it('każde auto ma swój przebieg, także gdy flota ma ponad 1000 tankowań', async () => {
    db.vehicles = Array.from({ length: 10 }, (_, v) => ({ id: `a${v}`, registration: `EL${v}`, initial_odometer: 0 }))
    db.vehicle_events = db.vehicles.flatMap(v =>
      Array.from({ length: 200 }, (_, n) => ({ vehicle_id: v.id, odometer: (n + 1) * 500, status: 'done' })),
    )
    const list = await vehiclesWithOdometer(supabase, 'c')
    expect(list.map(v => v.lastOdometer)).toEqual(Array(10).fill(100_000))
  })

  it('lista dokumentów pokazuje do 2000 najnowszych i mówi, że są starsze', async () => {
    const docs = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `d${i}`, company_id: 'c', status: 'received', file_name: 'a.pdf' }))
    db.documents = docs(1600)
    const opts = { companyIds: ['c'], ksefCompanyIds: [] }
    expect(await listFlowItems(opts)).toMatchObject({ items: { length: 1600 }, truncated: false })
    db.documents = docs(2300)
    expect(await listFlowItems(opts)).toMatchObject({ items: { length: 2000 }, truncated: true })
  })
})
