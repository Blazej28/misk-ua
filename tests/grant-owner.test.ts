import { describe, expect, it } from 'vitest'
import { grantError } from '@/lib/team-guard'
import type { TeamAccess } from '@/lib/team-server'

const access = (role: string | null, isSuperAdmin = false) =>
  ({ isSuperAdmin, membership: role ? { id: 'm', role, permissions: null } : null }) as unknown as TeamAccess

describe('grantError: rola Właściciel w zaproszeniach', () => {
  it('właściciel może nadać rolę właściciela', () => {
    expect(grantError(access('company_owner'), 'company_owner', [])).toBeNull()
  })
  it('superadmin może nadać rolę właściciela', () => {
    expect(grantError(access(null, true), 'company_owner', [])).toBeNull()
  })
  it('administrator nie może nadać roli właściciela', () => {
    expect(grantError(access('company_admin'), 'company_owner', [])).toMatch(/właściciel/)
  })
  it('fakturzysta nie może nadać roli właściciela', () => {
    expect(grantError(access('invoicer'), 'company_owner', [])).toMatch(/właściciel/)
  })
  it('administrator nadal może zaprosić z inną rolą', () => {
    expect(grantError(access('company_admin'), 'invoicer', ['invoices'])).toBeNull()
  })
})
