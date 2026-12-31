import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Nocne sprzątanie demo: 7 dni bez wejścia, tylko firmy i konta demo, nigdy konto z firmą. */

type Row = Record<string, unknown>
const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()
let db: Record<string, Row[]> = {}
let failCount = false

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = []
  let mode: 'select' | 'delete' = 'select'
  let head = false
  const like = (col: string, pattern: string) => {
    const [start, end] = pattern.split('%')
    return (r: Row) => String(r[col]).startsWith(start) && String(r[col]).endsWith(end)
  }
  const rows = () => (db[table] ?? []).filter(r => filters.every(f => f(r)))
  const run = () => {
    if (head) return failCount ? { count: null, error: { message: 'x' } } : { count: rows().length, error: null }
    const hit = rows()
    if (mode === 'delete') {
      db[table] = (db[table] ?? []).filter(r => !hit.includes(r))
      // company_users znika kaskadowo z firmą
      if (table === 'companies') db.company_users = db.company_users.filter(l => !hit.some(c => c.id === l.company_id))
    }
    return { data: hit, error: null }
  }
  const q = {
    select: (_c: string, o?: { head?: boolean }) => ((head = !!o?.head), q),
    delete: () => ((mode = 'delete'), q),
    eq: (c: string, v: unknown) => (filters.push(r => r[c] === v), q),
    lt: (c: string, v: string) => (filters.push(r => String(r[c]) < v), q),
    or: (expr: string) => {
      const parts = expr.split(',').map(p => {
        const [col, op, ...rest] = p.split('.')
        expect(op).toBe('like')
        return like(col, rest.join('.'))
      })
      filters.push(r => parts.some(f => f(r)))
      return q
    },
    limit: () => q,
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, bad),
  }
  return q
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: query }) }))

import { cleanupStaleDemoCompanies } from '@/lib/demo/server'
import { cleanupGuestDemoUsers, guestDemoEmail } from '@/lib/demo/guest'
import { demoAccountantEmail } from '@/lib/demo/accountant-view'

const ids = (t: string) => db[t].map(r => r.id).sort()

beforeEach(() => {
  failCount = false
  db = {
    companies: [
      { id: 'stare', is_demo: true, demo_last_used_at: ago(7.1) },
      { id: 'uzywane', is_demo: true, demo_last_used_at: ago(6.9) },
      { id: 'prawdziwa', is_demo: false, demo_last_used_at: ago(100) },
    ],
    company_users: [
      { company_id: 'stare', user_id: 'gosc-stary' },
      { company_id: 'stare', user_id: 'ksiegowa-stara' },
      { company_id: 'uzywane', user_id: 'gosc-aktywny' },
      { company_id: 'prawdziwa', user_id: 'klient' },
    ],
    users: [
      { id: 'gosc-stary', is_demo: true, email: guestDemoEmail(), created_at: ago(20) },
      { id: 'ksiegowa-stara', is_demo: true, email: demoAccountantEmail('gosc-stary'), created_at: ago(20) },
      { id: 'gosc-aktywny', is_demo: true, email: guestDemoEmail(), created_at: ago(20) },
      { id: 'gosc-nowy', is_demo: true, email: guestDemoEmail(), created_at: ago(1) },
      { id: 'klient', is_demo: false, email: 'jan@firma.pl', created_at: ago(300) },
      { id: 'klient-bez-firmy', is_demo: false, email: 'ola@firma.pl', created_at: ago(300) },
    ],
  }
})

describe('sprzątanie nieużywanych demo', () => {
  it('po 7 dniach bez wejścia znika firma demo i jej konta; używane demo i prawdziwe konta zostają', async () => {
    expect(await cleanupStaleDemoCompanies()).toEqual({ removed: 1 })
    expect(ids('companies')).toEqual(['prawdziwa', 'uzywane'])
    expect(await cleanupGuestDemoUsers()).toEqual({ removed: 2 })
    expect(ids('users')).toEqual(['gosc-aktywny', 'gosc-nowy', 'klient', 'klient-bez-firmy'])
  })

  it('gdy nie da się sprawdzić firm konta, konto zostaje', async () => {
    failCount = true
    expect(await cleanupGuestDemoUsers()).toEqual({ removed: 0 })
  })
})
