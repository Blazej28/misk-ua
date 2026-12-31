import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// Która firma jest biurem bez pytania osoby: tylko pewna; firma klienta nie może stać się wystawcą faktur biura.
let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/auth/company-access', () => ({ requireUser: async () => ({ user: { id: 'U' } }) }))

import { GET } from '@/app/api/office/my-office/route'

const member = (id: string, role: string, is_demo = false) => ({
  user_id: 'U',
  role,
  companies: { id, name: `Firma ${id}`, nip: null, is_demo, deleted_at: null },
})
const load = async (rows: object[]) => {
  db.tables.company_users = rows as never
  return (await GET()).json() as Promise<{ companies: { id: string }[]; suggested: string | null }>
}
beforeEach(() => {
  db = new ChaosDb()
})

describe('firma biura bez wyboru', () => {
  it('jedyna firma Właściciela obok klientów jest biurem', async () => {
    const r = await load([member('biuro', 'company_owner'), member('k', 'accountant')])
    expect(r.companies.map(c => c.id)).toEqual(['biuro'])
    expect(r.suggested).toBe('biuro')
  })
  it('klient dodany przez księgową (Właściciel i Księgowa) nie jest biurem', async () => {
    const r = await load([member('k', 'company_owner'), member('k', 'accountant'), member('k2', 'accountant')])
    expect(r.companies.map(c => c.id)).toEqual(['k'])
    expect(r.suggested).toBeNull()
  })
  it('demo: firma Właściciela to przykładowy klient, więc program pyta', async () => {
    const r = await load([member('budowa', 'company_owner', true), member('k', 'accountant', true)])
    expect(r.suggested).toBeNull()
  })
})
