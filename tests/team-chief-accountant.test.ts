import { describe, expect, it } from 'vitest'
import { effectivePermissions, isChiefMember, memberRoleLabel, permissionsForRole, canView } from '@/lib/team'
import { grantError } from '@/lib/team-guard'
import type { TeamAccess } from '@/lib/team-server'

const access = (role: string, chiefOnly: boolean): TeamAccess =>
  ({
    user: { id: 'u1' },
    company: { id: 'c1', name: 'X', nip: null },
    // Główna księgowa ma w swoim wierszu uprawnienie chief_accountant (obok domyślnych księgowej)
    membership: {
      id: 'm1',
      role,
      permissions: chiefOnly
        ? ['invoices', 'documents', 'ksef', 'finance', 'fleet', 'bank', 'hr', 'chief_accountant']
        : null,
    },
    isSuperAdmin: false,
    canManage: true,
    chiefOnly,
  }) as unknown as TeamAccess

describe('Główna księgowa', () => {
  it('to Księgowa z uprawnieniem chief_accountant', () => {
    expect(isChiefMember('accountant', ['finance', 'chief_accountant'])).toBe(true)
    expect(isChiefMember('accountant', ['finance'])).toBe(false)
    expect(isChiefMember('company_admin', ['chief_accountant'])).toBe(false)
    expect(memberRoleLabel('accountant', ['chief_accountant'])).toBe('Główna księgowa')
    expect(memberRoleLabel('accountant', [])).toBe('Księgowa')
  })

  it('uprawnienie ma sens tylko przy roli Księgowa', () => {
    expect(permissionsForRole('viewer', ['chief_accountant', 'finance'])).toEqual(['finance'])
    expect(effectivePermissions('company_admin', ['chief_accountant', 'team'])).toEqual(['team'])
    expect(effectivePermissions('company_owner')).not.toContain('chief_accountant')
    expect(effectivePermissions('accountant', ['finance', 'chief_accountant'])).toContain('chief_accountant')
  })

  it('widzi Dostępy firmy', () => {
    expect(canView('accountant', ['finance', 'chief_accountant'], 'team')).toBe(true)
    expect(canView('accountant', ['finance'], 'team')).toBe(false)
  })

  it('nadaje tylko rolę Księgowa (także główną), bez zarządzania zespołem', () => {
    const chief = access('accountant', true)
    expect(grantError(chief, 'accountant', ['finance', 'chief_accountant'])).toBeNull()
    expect(grantError(chief, 'viewer', [])).toMatch(/tylko rolę Księgowa/)
    expect(grantError(chief, 'company_admin', [])).toMatch(/tylko rolę Księgowa/)
    expect(grantError(chief, 'accountant', ['team'])).toMatch(/zarządzania zespołem/)
    // Uprawnienia, którego sama nie ma, nie nada (audyt B-05)
    expect(grantError(chief, 'accountant', ['reports'])).toMatch(/które sam masz/)
  })

  it('właściciel może wskazać główną księgową', () => {
    expect(grantError(access('company_owner', false), 'accountant', ['chief_accountant'])).toBeNull()
  })
})
