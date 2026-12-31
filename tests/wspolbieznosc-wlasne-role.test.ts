import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { settleCustomRole } from '@/lib/team-roles-server'

type Role = { base_role: 'invoicer' | 'viewer' | 'hr' | 'employee'; access: string[] }

/**
 * Audyt runda 5 (R5-RACE-01): dwie równoległe zmiany tej samej własnej roli zostawiały osoby
 * z dostępem z „przegranej” wersji (w labie 6 z 15 rund). Po poprawce dostęp osób zawsze
 * kończy się na wersji roli zapisanej w bazie.
 */
describe('własne role – równoległe zmiany', () => {
  it('spóźniony zapis starej wersji jest poprawiany do wersji z bazy', async () => {
    let dbRole: Role = { base_role: 'invoicer', access: ['site_workers'] }
    let members: Role | null = null
    let first = true
    const read = async () => ({ ...dbRole })
    const apply = async (r: Role) => {
      if (first) {
        // w trakcie naszego nadawania ktoś inny zmienia rolę na „Podgląd” i nadaje ją osobom…
        first = false
        dbRole = { base_role: 'viewer', access: [] }
        members = { ...dbRole }
      }
      // …a nasz zapis starej wersji dociera później
      members = { ...r }
      return [{ id: 'm1' }]
    }
    const out = await settleCustomRole(read, apply)
    expect(members).toEqual({ base_role: 'viewer', access: [] })
    expect(out.role).toEqual({ base_role: 'viewer', access: [] })
  })

  it('bez równoległej zmiany nadaje rolę raz', async () => {
    const apply = vi.fn(async () => [{ id: 'm1' }])
    const out = await settleCustomRole(async () => ({ base_role: 'hr' as const, access: [] }), apply)
    expect(apply).toHaveBeenCalledTimes(1)
    expect(out.rows).toHaveLength(1)
  })

  it('rola usunięta w trakcie – kończy bez pętli', async () => {
    let n = 0
    const apply = vi.fn(async () => [])
    await settleCustomRole(async () => (n++ === 0 ? { base_role: 'employee' as const, access: [] } : null), apply)
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('ciągłe zmiany – najwyżej 5 rund', async () => {
    let n = 0
    const roles: Role[] = [
      { base_role: 'hr', access: [] },
      { base_role: 'viewer', access: [] },
    ]
    const apply = vi.fn(async () => [])
    await settleCustomRole(async () => roles[n++ % 2], apply)
    expect(apply).toHaveBeenCalledTimes(5)
  })
})
