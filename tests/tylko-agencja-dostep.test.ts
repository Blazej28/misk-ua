import { describe, expect, it } from 'vitest'
import { canView, effectivePermissions, isAgencyOnly, moduleLevels } from '@/lib/team'
import { cleanCustomRoleInput, customRoleGrant } from '@/lib/team-roles'
import { roleTemplatesFor, templateAccess } from '@/lib/team-role-templates'

describe('rola „Tylko agencja pracy”', () => {
  it('szablon jest tylko w firmie z włączoną agencją i daje sam moduł agencji', () => {
    const name = 'Tylko agencja pracy'
    expect(roleTemplatesFor('uslugi').some(t => t.name === name)).toBe(false)
    const t = roleTemplatesFor('uslugi', { agency: true }).find(x => x.name === name)!
    const input = cleanCustomRoleInput({ ...t, access: templateAccess(t) })
    if (!input.ok) throw new Error(input.error)
    const g = customRoleGrant(input.value)
    expect(isAgencyOnly(g.role, g.permissions)).toBe(true)
    expect(moduleLevels(g.role, g.permissions).work_agency).toBe('full')
    const perms = effectivePermissions(g.role, g.permissions)
    for (const s of ['invoices', 'documents', 'finance', 'hr', 'team'] as const)
      expect(canView(g.role, perms, s)).toBe(false)
  })
  it('każdy inny dostęp oznacza zwykły widok firmy', () => {
    expect(isAgencyOnly('invoicer', null)).toBe(false)
    expect(isAgencyOnly('hr', null)).toBe(false)
    expect(isAgencyOnly('company_owner', ['module:work_agency:full'])).toBe(false)
    expect(isAgencyOnly('viewer', ['module:work_agency:full'])).toBe(false)
  })
})
