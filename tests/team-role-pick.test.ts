import { describe, expect, it } from 'vitest'
import { DEFAULT_PERMISSIONS } from '@/lib/team'
import { roleTemplatesFor } from '@/lib/team-role-templates'
import { applyRolePick, rolePickValue } from '@/lib/team-role-pick'

const templates = roleTemplatesFor('budownictwo')
const firm = [{ id: 'r1', base_role: 'invoicer' as const, access: ['documents', 'module:projects:view'] }]

describe('jedno pole „Rola” (role programu, role firmy, stanowiska)', () => {
  it('rola programu po stanowisku czyści stanowisko i jego moduły', () => {
    const t = applyRolePick('tpl:kierownik_robot', firm, templates)!
    expect(t.template?.name).toBe('Kierownik robót')
    expect(t.modules).toMatchObject({ projects: 'full' })
    const owner = applyRolePick('role:company_owner', firm, templates)!
    expect({ ...t, ...owner }).toEqual({
      role: 'company_owner',
      permissions: DEFAULT_PERMISSIONS.company_owner,
      modules: {},
      customRoleId: null,
      template: null,
    })
  })

  it('rola firmy bierze zapisany zestaw', () => {
    expect(applyRolePick('firm:r1', firm, templates)).toEqual({
      role: 'invoicer',
      permissions: ['documents'],
      modules: { projects: 'view' },
      customRoleId: 'r1',
      template: null,
    })
  })

  it('wartość na liście wraca do tej samej pozycji, także dla każdego stanowiska', () => {
    for (const v of ['role:viewer', 'firm:r1', ...templates.map(t => `tpl:${t.key}`)])
      expect(rolePickValue(applyRolePick(v, firm, templates)!)).toBe(v)
  })

  it('nieznana pozycja niczego nie zmienia', () => {
    for (const v of ['role:szef', 'firm:brak', 'tpl:brak', 'none', ''])
      expect(applyRolePick(v, firm, templates)).toBeNull()
  })
})
