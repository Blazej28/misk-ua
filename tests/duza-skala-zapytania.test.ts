import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { distinctValues } from '@/lib/supabase/fetch-all'
import { countUnread } from '@/lib/messages/counts'

/** Odczyty, które przy dużej firmie albo wielu firmach czytały za dużo (migracja 539). Dane syntetyczne. */

type Row = Record<string, unknown>
let tables: Record<string, Row[]> = {}
let calls: { table: string; gt: [string, unknown][]; offset: boolean }[] = []

function from(table: string) {
  const call = { table, gt: [] as [string, unknown][], offset: false }
  calls.push(call)
  let rows = [...(tables[table] ?? [])]
  let limit = 1000
  const cmp = (a: unknown, b: unknown) => (a === b ? 0 : (a as string) < (b as string) ? -1 : 1)
  const q = {
    select: () => q,
    not: () => q,
    eq: (c: string, v: unknown) => ((rows = rows.filter(r => !(c in r) || r[c] === v)), q),
    neq: (c: string, v: unknown) => ((rows = rows.filter(r => r[c] !== v)), q),
    in: (c: string, v: unknown[]) => ((rows = rows.filter(r => !(c in r) || v.includes(r[c]))), q),
    gt: (c: string, v: unknown) => {
      call.gt.push([c, v])
      rows = rows.filter(r => cmp(r[c], v) > 0 || typeof v === 'number')
      return q
    },
    order: (c: string, o?: { ascending?: boolean }) => (
      rows.sort((a, b) => cmp(a[c], b[c]) * (o?.ascending === false ? -1 : 1)),
      q
    ),
    limit: (n: number) => ((limit = Math.min(n, 1000)), q),
    range: () => ((call.offset = true), q),
    then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows.slice(0, limit), error: null }).then(ok),
  }
  return q
}
const db = { from } as unknown as SupabaseClient
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from }) }))

beforeEach(() => {
  tables = {}
  calls = []
})

describe('distinctValues ze stroną wielu wierszy', () => {
  it('oddaje każdą wartość raz, bez zapytania na każdą firmę', async () => {
    const all = Array.from({ length: 2500 }, (_, i) => `c${String(i).padStart(5, '0')}`)
    const list = all.flatMap(c => (c === 'c00700' ? Array(3000).fill(c) : [c, c])) as string[]
    let n = 0
    const out = await distinctValues(async after => {
      n++
      const rest = after === null ? list : list.filter(c => c > after)
      return { data: rest.slice(0, 1000).map(company_id => ({ company_id })), error: null }
    }, 'company_id')
    expect(out).toEqual(all)
    expect(n).toBeLessThan(10)
  })
})

describe('licznik nieprzeczytanych wiadomości', () => {
  const msg = (thread_id: string, day: number, sender_id = 'u2') => ({
    thread_id,
    sender_id,
    created_at: `2026-12-${String(day).padStart(2, '0')}T10:00:00+00:00`,
  })
  const member = (thread_id: string, last_read_at: string | null) => ({ thread_id, last_read_at })
  beforeEach(() => {
    tables.messages = [msg('a', 1), msg('a', 12), msg('b', 5), msg('b', 21), msg('b', 22, 'u1')]
  })

  it('czyta tylko wiadomości nowsze niż najdawniejsze odczytanie', async () => {
    tables.message_thread_members = [member('a', '2026-12-10T00:00:00+00:00'), member('b', '2026-12-20T00:00:00+00:00')]
    expect((await countUnread(db, 'c1', 'u1')).unread).toBe(2)
    expect(calls.find(c => c.table === 'messages')?.gt).toEqual([['created_at', '2026-12-10T00:00:00+00:00']])
  })

  it('nieotwarta rozmowa: liczą się wszystkie jej wiadomości', async () => {
    tables.message_thread_members = [member('a', null), member('b', '2026-12-20T00:00:00+00:00')]
    expect((await countUnread(db, 'c1', 'u1')).unread).toBe(3)
    expect(calls.find(c => c.table === 'messages')?.gt).toEqual([])
  })
})

describe('otwarte faktury zakupowe', () => {
  it('strony po kluczu, komplet i dotychczasowa kolejność (bez daty, najnowsze, potem id)', async () => {
    const { openPurchaseInvoices } = await import('@/lib/bank/purchase')
    tables.ksef_imported_invoices = Array.from({ length: 2345 }, (_, i) => ({
      id: `id-${String(i).padStart(5, '0')}`,
      issue_date: i === 1500 ? null : `2026-${String(1 + (i % 12)).padStart(2, '0')}-01`,
    }))
    const out = await openPurchaseInvoices('c1')
    expect(out).toHaveLength(2345)
    expect(out[0].id).toBe('id-01500')
    const key = (r: { issue_date: string | null }) => r.issue_date ?? '9999'
    for (let i = 1; i < out.length; i++)
      expect(key(out[i - 1]) > key(out[i]) || (key(out[i - 1]) === key(out[i]) && out[i - 1].id < out[i].id)).toBe(true)
    expect(calls.map(c => c.offset)).toEqual([false, false, false])
  })
})
