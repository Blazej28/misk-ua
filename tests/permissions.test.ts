import { describe, it, expect, vi, beforeEach } from 'vitest'

// „Tylko podgląd” i inne ograniczone role: zapisywane uprawnienia muszą działać w Fakturach i KSeF
let me: { id: string; role: string; email: string; name: string } | null = null
let rows: { user_id: string; company_id: string; role: string; permissions: string[] | null }[] = []

vi.mock('@/lib/session', async () => {
  const actual = await vi.importActual<typeof import('@/lib/session')>('@/lib/session')
  return { ...actual, getSessionUser: async () => me }
})
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      for (const op of ['select', 'is', 'limit']) q[op] = () => q
      q.eq = (k: string, v: unknown) => ((f[k] = v), q)
      q.then = (res: (v: unknown) => void) =>
        res({ data: rows.filter(r => r.user_id === f.user_id && r.company_id === f.company_id), error: null })
      return q
    },
  }),
}))

import { guardCompany } from '@/lib/invoicing/api-guard'
import { canAccessCompany } from '@/lib/auth/company-access'

beforeEach(() => {
  rows = [
    { user_id: 'v', company_id: 'A', role: 'viewer', permissions: null },
    { user_id: 'i', company_id: 'A', role: 'invoicer', permissions: null },
    { user_id: 'c', company_id: 'A', role: 'accountant', permissions: ['documents'] },
  ]
})
const as = (id: string) => (me = { id, role: 'client', email: id, name: id })

describe('guardCompany z uprawnieniem (Faktury)', () => {
  it('„Tylko podgląd” czyta, ale nie wystawia faktur', async () => {
    as('v')
    expect((await guardCompany('A')).error).toBeUndefined()
    const r = await guardCompany('A', 'invoices')
    expect(r.error?.status).toBe(403)
    expect(await r.error?.json()).toEqual({ error: 'Nie masz uprawnień do tej operacji' })
  })
  it('fakturzysta wystawia faktury, ale nie importuje wyciągów (finance)', async () => {
    as('i')
    expect((await guardCompany('A', 'invoices')).error).toBeUndefined()
    expect((await guardCompany('A', 'finance')).error?.status).toBe(403)
  })
  it('odebrane uprawnienie (zapisane w panelu Zespół) blokuje od razu', async () => {
    as('c')
    expect((await guardCompany('A', 'invoices')).error?.status).toBe(403)
    expect((await guardCompany('A', 'documents')).error).toBeUndefined()
  })
  it('cudza firma → 403 „Brak dostępu do firmy”', async () => {
    as('i')
    const r = await guardCompany('B', 'invoices')
    expect(r.error?.status).toBe(403)
    expect(await r.error?.json()).toEqual({ error: 'Brak dostępu do firmy' })
  })
  it('bez sesji → 401', async () => {
    me = null
    expect((await guardCompany('A')).error?.status).toBe(401)
  })
})

describe('canAccessCompany z uprawnieniem (KSeF)', () => {
  it('„Tylko podgląd” nie pobiera faktur z KSeF', async () => {
    expect(await canAccessCompany({ id: 'v', role: 'client' }, 'A')).toBe(true)
    expect(await canAccessCompany({ id: 'v', role: 'client' }, 'A', { permission: 'ksef' })).toBe(false)
    expect(await canAccessCompany({ id: 'i', role: 'client' }, 'A', { permission: 'ksef' })).toBe(true)
  })
  it('„Tylko podgląd” nie zmienia danych (write)', async () => {
    expect(await canAccessCompany({ id: 'v', role: 'client' }, 'A', { write: true })).toBe(false)
    expect(await canAccessCompany({ id: 'i', role: 'client' }, 'A', { write: true })).toBe(true)
  })
  it('accountant_admin nie ma dostępu globalnego', async () => {
    expect(await canAccessCompany({ id: 'x', role: 'accountant_admin' }, 'A')).toBe(false)
  })
  it('bez firmy – brak dostępu', async () => {
    expect(await canAccessCompany({ id: 'i', role: 'client' }, null)).toBe(false)
  })
})
