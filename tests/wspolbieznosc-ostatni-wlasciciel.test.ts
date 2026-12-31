import { AsyncLocalStorage } from 'node:async_hooks'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ChaosDb, gate } from './helpers/chaos-supabase'

// sprzeczne operacje dwóch administratorów. Firma ma dwóch Właścicieli,
// każdy w tej samej chwili odbiera dostęp (albo rolę Właściciela) drugiemu. Sprawdzenie „co najmniej jeden
// właściciel” liczy właścicieli przed zapisem – oba żądania widzą 2 i oba przechodzą.

let db: ChaosDb
const actor = new AsyncLocalStorage<{ id: string }>()
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/team-server', async () => {
  const { NextResponse } = await import('next/server')
  return {
    getTeamAccess: vi.fn(async () => {
      const me = actor.getStore()!
      return {
        access: {
          user: { id: me.id, name: me.id },
          isSuperAdmin: false,
          canManage: true,
          chiefOnly: false,
          membership: { role: 'company_owner' },
          permissions: [],
        },
      }
    }),
    forbidden: (msg = 'forbidden') => NextResponse.json({ success: false, error: msg }, { status: 403 }),
  }
})
vi.mock('@/lib/access-history', () => ({
  logAccessEvent: vi.fn(async () => undefined),
  personOf: vi.fn(async () => null),
}))
vi.mock('@/lib/accountant-share', () => ({ removeSharedByAccountant: vi.fn(async () => undefined) }))
vi.mock('@/lib/team-roles-server', () => ({
  getCustomRole: vi.fn(async () => null),
  syncMemberCustomRole: vi.fn(async () => undefined),
}))

import { DELETE, PATCH } from '@/app/api/team/members/[id]/route'

const owners = () => db.rows('company_users').filter(r => r.company_id === 'F' && r.role === 'company_owner')

beforeEach(() => {
  db = new ChaosDb()
  db.rows('company_users').push(
    { id: 'MA', company_id: 'F', user_id: 'A', role: 'company_owner', permissions: null },
    { id: 'MB', company_id: 'F', user_id: 'B', role: 'company_owner', permissions: null },
  )
  // Oba żądania liczą właścicieli, zanim którekolwiek zapisze zmianę (dwie karty, dwa komputery)
  const g = gate()
  let counts = 0
  db.before(async o => {
    if (o.table === 'company_users' && o.op === 'select' && ++counts >= 4) g.open()
    if (o.table === 'company_users' && (o.op === 'delete' || o.op === 'update')) {
      await Promise.race([g.wait(), new Promise(r => setTimeout(r, 200))])
    }
  })
})

const call = (who: string, fn: () => Promise<Response>) => actor.run({ id: who }, fn)
const del = (id: string) =>
  DELETE(new NextRequest('http://t/api/team/members/' + id, { method: 'DELETE' }), { params: Promise.resolve({ id }) })
const demote = (id: string) =>
  PATCH(
    new NextRequest('http://t/api/team/members/' + id, {
      method: 'PATCH',
      body: JSON.stringify({ role: 'company_admin' }),
    }),
    { params: Promise.resolve({ id }) },
  )

describe('dwóch Właścicieli odbiera sobie nawzajem dostęp w tej samej chwili', () => {
  it('DELETE + DELETE → firma zostaje z co najmniej jednym Właścicielem', async () => {
    const rs = await Promise.all([call('A', () => del('MB')), call('B', () => del('MA'))])
    expect(owners().length).toBeGreaterThanOrEqual(1)
    // co najmniej jedno żądanie dostaje odmowę, a przywrócony wiersz ma te same dane (id, osoba, rola)
    expect(rs.some(r => r.status === 409)).toBe(true)
    for (const o of owners()) expect(['MA', 'MB']).toContain(o.id)
  })

  it('zmiana roli + zmiana roli → co najmniej jeden Właściciel', async () => {
    await Promise.all([call('A', () => demote('MB')), call('B', () => demote('MA'))])
    expect(owners().length).toBeGreaterThanOrEqual(1)
  })

  it('DELETE + zmiana roli → co najmniej jeden Właściciel', async () => {
    await Promise.all([call('A', () => del('MB')), call('B', () => demote('MA'))])
    expect(owners().length).toBeGreaterThanOrEqual(1)
  })

  it('pojedyncze usunięcie drugiego Właściciela działa (bez zmian)', async () => {
    const r = await call('A', () => del('MB'))
    expect(r.status).toBe(200)
    expect(owners().map(o => o.id)).toEqual(['MA'])
  })
})
