import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * (test, regresja po #157): crony brały listę firm, pobierając CAŁĄ tabelę
 * wierszami po 1000 (warehouse_scans / costing_purchase_scans mają wiersz na każdą fakturę zakupu, marketplace_orders
 * – na każde zamówienie). Powyżej 200 000 wierszy fetchAll rzuca błąd, a cron zakupów łapał go `.catch(() => [])`
 * i nie przeglądał ŻADNEJ firmy (bez błędu w monitoringu); poniżej – setki zapytań przy każdym przebiegu.
 * Atrapa bazy z wirtualną tabelą (wiersze liczone, nie trzymane), dane syntetyczne.
 */

type Row = Record<string, unknown>
/** Tabela wirtualna: posortowana po company_id lista [firma, liczba wierszy, platforma]. */
let tables: Record<string, { company: string; rows: number; platform?: string; createdAt?: string }[]> = {}
const calls: Record<string, number> = {}
const inserted: Row[] = []

function virtualRows(table: string): Row[] {
  const out: Row[] = []
  for (const g of tables[table] ?? [])
    for (let i = 0; i < g.rows; i++)
      out.push({ company_id: g.company, platform: g.platform ?? 'x', created_at: g.createdAt ?? '2026-12-01' })
  return out
}

function query(table: string) {
  const f: { gt?: [string, string]; eq: [string, unknown][]; gte: [string, string][] } = { eq: [], gte: [] }
  let range: [number, number] | null = null
  let limit: number | null = null
  let cols = '*'
  const q: Record<string, unknown> = {
    select: (c: string) => ((cols = c), q),
    order: () => q,
    eq: (c: string, v: unknown) => (f.eq.push([c, v]), q),
    gte: (c: string, v: string) => (f.gte.push([c, v]), q),
    gt: (c: string, v: string) => ((f.gt = [c, v]), q),
    in: () => q,
    insert: (r: Row) => (inserted.push({ table, ...r }), q),
    range: (a: number, b: number) => ((range = [a, b]), q),
    limit: (n: number) => ((limit = n), q),
    then: (res: (v: unknown) => unknown) => {
      calls[table] = (calls[table] ?? 0) + 1
      let rows = virtualRows(table)
      for (const [c, v] of f.eq) rows = rows.filter(r => r[c] === v)
      for (const [c, v] of f.gte) rows = rows.filter(r => String(r[c]) >= v)
      if (f.gt) {
        const [c, v] = f.gt
        rows = rows.filter(r => String(r[c]) > v)
      }
      if (cols === 'platform') rows.sort((a, b) => String(a.platform).localeCompare(String(b.platform)))
      // PostgREST: najwyżej 1000 wierszy na zapytanie
      if (range) rows = rows.slice(range[0], Math.min(range[1] + 1, range[0] + 1000))
      else rows = rows.slice(0, Math.min(limit ?? 1000, 1000))
      return Promise.resolve({ data: rows, error: null }).then(res)
    },
  }
  return q
}
const fake = { from: (t: string) => query(t) }

const scannedWarehouse: string[] = []
const scannedPrices: string[] = []
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fake }))
vi.mock('@/lib/security/cron-auth', () => ({ cronAuthorized: () => true }))
vi.mock('@/lib/cron/run', () => ({ withCronRun: (_j: string, h: unknown) => h }))
vi.mock('@/lib/cron/self-call', () => ({ startCronJob: async () => 'started' }))
vi.mock('@/lib/warehouse/project-issues', () => ({ syncProjectIssues: async () => null }))
vi.mock('@/lib/warehouse/store', () => ({
  scanWarehouseInvoices: async (c: string) => (scannedWarehouse.push(c), { scanned: 0, remaining: 0 }),
}))
vi.mock('@/lib/invoicing/purchase-prices-store', () => ({
  scanPurchaseInvoices: async (c: string) => (scannedPrices.push(c), { scanned: 0, remaining: 0 }),
}))

import { GET } from '@/app/api/cron/purchase-scans/route'
import { distinctValues } from '@/lib/supabase/fetch-all'

beforeEach(() => {
  tables = {}
  for (const k of Object.keys(calls)) delete calls[k]
  scannedWarehouse.length = 0
  scannedPrices.length = 0
  inserted.length = 0
})

describe('crony: lista firm z dużych tabel', () => {
  it('purchase-scans: 250 000 skanów w 3 firmach → przegląda wszystkie 3 firmy, kilka zapytań zamiast 250', async () => {
    tables.warehouse_scans = [
      { company: 'co-a', rows: 120_000 },
      { company: 'co-b', rows: 100_000 },
      { company: 'co-c', rows: 30_000 },
    ]
    tables.costing_purchase_scans = [
      { company: 'co-b', rows: 2_500 },
      { company: 'co-d', rows: 10 },
    ]
    const res = await GET(new NextRequest('http://x/api/cron/purchase-scans'))
    expect(res.status).toBe(200)
    expect(scannedWarehouse).toEqual(['co-a', 'co-b', 'co-c'])
    expect(scannedPrices).toEqual(['co-b', 'co-d'])
    // jedno zapytanie na firmę + 1 (koniec listy), a nie strona na każde 1000 wierszy
    expect(calls.warehouse_scans).toBeLessThanOrEqual(4)
    expect(calls.costing_purchase_scans).toBeLessThanOrEqual(3)
  })

  it('distinctValues: zapytanie bez .gt(after) przerywa zamiast pętli bez końca', async () => {
    await expect(
      distinctValues(async () => ({ data: [{ company_id: 'co-a' }], error: null }), 'company_id'),
    ).rejects.toThrow(/gt/)
  })

  it('distinctValues: błąd bazy nie jest połykany', async () => {
    await expect(
      distinctValues(async () => ({ data: null, error: { message: 'timeout', code: '57014' } }), 'company_id'),
    ).rejects.toThrow(/timeout/)
  })
})
