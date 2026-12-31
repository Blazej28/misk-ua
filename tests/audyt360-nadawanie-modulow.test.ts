import { describe, expect, it } from 'vitest'
import { grantError } from '@/lib/team-guard'
import type { Permission } from '@/lib/team'
import type { TeamAccess } from '@/lib/team-server'

/** Audyt 360, SEC-06: osoba z prawem „Zespół” nie nada większego dostępu do modułu, niż sama ma. */
const actor = (role: string, permissions: string[], chiefOnly = false) =>
  ({
    user: { id: 'u1' },
    company: { id: 'c1', name: 'X', nip: null },
    membership: { id: 'm1', role, permissions },
    isSuperAdmin: false,
    canManage: true,
    chiefOnly,
  }) as unknown as TeamAccess
const perms = (...p: string[]) => p as Permission[]

describe('nadawanie dostępu do modułów', () => {
  const limited = actor('invoicer', ['invoices', 'team', 'module:projects:none'])

  it('bez dostępu do modułu: nie nada pełnego, podglądu ani „Wg roli”', () => {
    expect(grantError(limited, 'invoicer', perms('invoices', 'module:projects:full'))).toMatch(/Projekty/)
    expect(grantError(limited, 'invoicer', perms('invoices', 'module:projects:view'))).toMatch(/Projekty/)
    expect(grantError(limited, 'invoicer', perms('invoices'))).toMatch(/Projekty/)
    expect(grantError(limited, 'invoicer', perms('invoices', 'module:projects:none'))).toBeNull()
  })

  it('z podglądem nada podgląd, ale nie pełny dostęp', () => {
    const viewer = actor('invoicer', ['invoices', 'team', 'module:projects:view'])
    expect(grantError(viewer, 'invoicer', perms('invoices', 'module:projects:view'))).toBeNull()
    expect(grantError(viewer, 'invoicer', perms('invoices'))).toMatch(/Projekty/)
  })

  it('wpis „pełny dostęp” nie da modułu, którego nadający nie ma z uprawnień', () => {
    const plain = actor('invoicer', ['invoices', 'team'])
    expect(grantError(plain, 'invoicer', perms('invoices', 'module:legalization:full'))).toMatch(/Legalizacja/)
    expect(grantError(plain, 'invoicer', perms('invoices'))).toBeNull()
  })

  it('główna księgowa też nie wychodzi poza swój dostęp', () => {
    const chief = actor(
      'accountant',
      ['invoices', 'documents', 'fleet', 'chief_accountant', 'module:vehicles:none'],
      true,
    )
    expect(grantError(chief, 'accountant', perms('invoices', 'fleet'))).toMatch(/Pojazdy/)
    expect(grantError(chief, 'accountant', perms('invoices', 'fleet', 'module:vehicles:none'))).toBeNull()
  })

  it('właściciel i administrator nadają bez ograniczeń', () => {
    for (const role of ['company_owner', 'company_admin'])
      expect(grantError(actor(role, ['module:projects:none']), 'invoicer', perms('module:projects:full'))).toBeNull()
  })
})
