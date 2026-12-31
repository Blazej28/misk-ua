import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * Guardian Omega 360 (19.12.2026), G-01: demo bez rejestracji (#461) zakłada anonimowe konto z firmą demo i limitem
 * MiSKi. Limit był tylko 10/h na adres IP i liczony po leadach – wiele adresów IP mogło założyć dowolnie dużo kont
 * (baza, dzienny limit kosztu AI całej platformy), a nieudany zapis leada nie podbijał limitu IP.
 * Teraz: limit globalny nowych gości na godzinę (DEMO_GUEST_GLOBAL_PER_HOUR, domyślnie 60), błąd odczytu limitu
 * zamyka wejście, a bez zapisanego leada konto jest wycofywane.
 */
type Row = Record<string, unknown>
let tables: Record<string, Row[]>
let failCount: string | null
let failInsert: string | null
const seeded: string[] = []

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = []
  let op: 'select' | 'insert' | 'delete' = 'select'
  let payload: Row | null = null
  const q = {
    select: () => q,
    insert: (row: Row) => ((op = 'insert'), (payload = row), q),
    delete: () => ((op = 'delete'), q),
    eq: (c: string, v: unknown) => (filters.push(r => r[c] === v), q),
    gte: (c: string, v: string) => (filters.push(r => String(r[c] ?? '') >= v), q),
    like: (c: string, pattern: string) => {
      const re = new RegExp(
        '^' +
          pattern
            .split('%')
            .map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .join('.*') +
          '$',
      )
      filters.push(r => re.test(String(r[c] ?? '')))
      return q
    },
    then(ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) {
      const rows = (tables[table] ??= [])
      let res: unknown
      if (op === 'insert') {
        if (failInsert === table) res = { data: null, error: { message: 'zapis odrzucony' } }
        else {
          rows.push({ created_at: new Date().toISOString(), ...payload })
          res = { data: null, error: null }
        }
      } else if (op === 'delete') {
        tables[table] = rows.filter(r => !filters.every(f => f(r)))
        res = { data: null, error: null }
      } else if (failCount === table) res = { data: null, error: { message: 'błąd odczytu' }, count: null }
      else res = { data: null, error: null, count: rows.filter(r => filters.every(f => f(r))).length }
      return Promise.resolve(res).then(ok, ko)
    },
  }
  return q
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: query }) }))
vi.mock('@/lib/demo/server', () => ({
  createDemoCompany: async (userId: string) => (seeded.push(userId), { companyId: `demo-${userId}` }),
  createDemoOffice: async (userId: string) => (seeded.push(userId), { companyId: `demo-${userId}` }),
}))
vi.mock('@/lib/demo/notify', () => ({ notifyDemoLead: async () => {} }))
vi.mock('next/server', async orig => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }))

let ipSeq = 0
const call = async (ip = `198.51.100.${++ipSeq % 250}`) => {
  const { POST } = await import('@/app/api/demo/guest/route')
  return POST(
    new NextRequest('https://misk.test/api/demo/guest', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ kind: 'tov' }),
    }),
  )
}
const guests = () => (tables.users ?? []).filter(u => String(u.email).startsWith('gosc-')).length

beforeEach(() => {
  process.env.SESSION_SECRET = 'test-guardian-demo-0123456789abcdef0123456789'
  tables = {}
  failCount = null
  failInsert = null
  seeded.length = 0
  delete process.env.DEMO_GUEST_GLOBAL_PER_HOUR
})

describe('demo bez rejestracji: limity zakładania kont gości', () => {
  it('zwykłe wejście działa: konto gościa, lead i firma demo', async () => {
    const res = await call()
    expect(res.status).toBe(200)
    expect(guests()).toBe(1)
    expect(tables.demo_leads).toHaveLength(1)
    expect(seeded).toHaveLength(1)
  })

  it('limit globalny: z wielu adresów IP najwyżej N nowych gości na godzinę', async () => {
    process.env.DEMO_GUEST_GLOBAL_PER_HOUR = '5'
    const codes: number[] = []
    for (let i = 0; i < 8; i++) codes.push((await call()).status)
    expect(codes.filter(c => c === 200)).toHaveLength(5)
    expect(codes.slice(5)).toEqual([429, 429, 429])
    expect(guests()).toBe(5)
    expect(seeded).toHaveLength(5)
  })

  it('domyślny limit globalny jest skończony (bez zmiennej środowiska)', async () => {
    const { guestGlobalPerHour } = await import('@/lib/demo/guest')
    expect(guestGlobalPerHour()).toBeGreaterThan(0)
    expect(guestGlobalPerHour()).toBeLessThanOrEqual(200)
    process.env.DEMO_GUEST_GLOBAL_PER_HOUR = 'abc'
    expect(guestGlobalPerHour()).toBe(60)
  })

  it('błąd odczytu limitu globalnego zamyka wejście (fail closed)', async () => {
    failCount = 'users'
    const res = await call()
    expect(res.status).toBe(503)
    expect(guests()).toBe(0)
    expect(seeded).toHaveLength(0)
  })

  it('nieudany zapis leada wycofuje konto – limit na IP nie może być obejściem', async () => {
    failInsert = 'demo_leads'
    const res = await call()
    expect(res.status).toBe(500)
    expect(guests()).toBe(0)
    expect(seeded).toHaveLength(0)
  })

  it('limit na IP dalej działa (10/h)', async () => {
    const codes: number[] = []
    for (let i = 0; i < 11; i++) codes.push((await call('203.0.113.7')).status)
    expect(codes.slice(0, 10).every(c => c === 200)).toBe(true)
    expect(codes[10]).toBe(429)
  })
})
