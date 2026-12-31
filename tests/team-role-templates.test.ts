import { describe, expect, it } from 'vitest'
import { INDUSTRIES, type IndustryKey } from '@/lib/onboarding/rules'
import { canView, effectiveModuleLevel, effectivePermissions, moduleLevels } from '@/lib/team'
import { cleanCustomRoleInput, customRoleGrant, CUSTOM_ROLE_DESC_MAX, CUSTOM_ROLE_NAME_MAX } from '@/lib/team-roles'
import { roleTemplatesFor, templateAccess, templateIndustry } from '@/lib/team-role-templates'

const industries = Object.keys(INDUSTRIES) as IndustryKey[]
const all = industries.flatMap(i => roleTemplatesFor(i).map(t => ({ industry: i, t })))

/** Dostęp osoby z rolą z szablonu – dokładnie tak, jak liczy go serwer (company_users.role + permissions). */
function grantOf(t: ReturnType<typeof roleTemplatesFor>[number]) {
  const input = cleanCustomRoleInput({
    name: t.name,
    description: t.description,
    base_role: t.base_role,
    access: templateAccess(t),
  })
  if (!input.ok) throw new Error(`szablon ${t.name}: ${input.error}`)
  const g = customRoleGrant(input.value)
  return { ...g, perms: effectivePermissions(g.role, g.permissions), levels: moduleLevels(g.role, g.permissions) }
}

describe('Gotowe szablony ról wg branży', () => {
  it('każda branża ma kilka szablonów, nazwy bez dubli', () => {
    for (const i of industries) {
      const list = roleTemplatesFor(i)
      expect(list.length).toBeGreaterThanOrEqual(8)
      const names = list.map(t => t.name.toLowerCase())
      expect(new Set(names).size).toBe(names.length)
      for (const common of ['biuro', 'asystent', 'kadrowa', 'pracownik', 'magazynier']) expect(names).toContain(common)
    }
  })

  it('role z prośby użytkownika są dostępne', () => {
    const names = new Set(all.map(x => x.t.name.toLowerCase()))
    for (const n of [
      'brygadzista',
      'kadrowa',
      'asystent',
      'mechanik',
      'serwisant',
      'uczeń / praktykant',
      'pracownik',
      'biuro',
    ])
      expect(names).toContain(n)
  })

  it('szablon przechodzi walidację serwera bez utraty uprawnień i modułów', () => {
    for (const { t } of all) {
      expect(t.name.length).toBeLessThanOrEqual(CUSTOM_ROLE_NAME_MAX)
      expect(t.description.length).toBeLessThanOrEqual(CUSTOM_ROLE_DESC_MAX)
      const input = cleanCustomRoleInput({
        name: t.name,
        description: t.description,
        base_role: t.base_role,
        access: templateAccess(t),
      })
      expect(input.ok).toBe(true)
      if (input.ok) expect([...input.value.access].sort()).toEqual([...templateAccess(t)].sort())
    }
  })

  it('żaden szablon nie daje Administratora, zarządzania zespołem, banku, podatków ani Zestawień', () => {
    for (const { t } of all) {
      const g = grantOf(t)
      expect(g.role).not.toBe('company_admin')
      expect(g.role).not.toBe('company_owner')
      for (const p of ['team', 'chief_accountant', 'bank', 'bank_balance', 'finance', 'reports'] as const)
        expect(g.perms, `${t.name}: ${p}`).not.toContain(p)
      expect(canView(g.role, g.perms, 'team')).toBe(false)
      expect(canView(g.role, g.perms, 'bank')).toBe(false)
      expect(canView(g.role, g.perms, 'finance')).toBe(false)
    }
  })

  it('Brygadzista: budowy i protokoły, podgląd projektów, bez księgowości', () => {
    const t = roleTemplatesFor('budownictwo').find(x => x.name === 'Brygadzista')!
    const g = grantOf(t)
    expect(canView(g.role, g.perms, 'site_workers')).toBe(true)
    expect(canView(g.role, g.perms, 'accounting')).toBe(false)
    expect(canView(g.role, g.perms, 'hr')).toBe(false)
    expect(effectiveModuleLevel(g.role, g.perms, g.levels, 'projects')).toBe('view')
    expect(effectiveModuleLevel(g.role, g.perms, g.levels, 'offers')).toBe('none')
  })

  it('Mechanik: przechowalnia opon, bez faktur i kadr', () => {
    const g = grantOf(roleTemplatesFor('motoryzacja').find(x => x.name === 'Mechanik')!)
    expect(effectiveModuleLevel(g.role, g.perms, g.levels, 'tire_storage')).toBe('full')
    expect(effectiveModuleLevel(g.role, g.perms, g.levels, 'bookings')).toBe('view')
    expect(canView(g.role, g.perms, 'invoices')).toBe(false)
    expect(canView(g.role, g.perms, 'hr')).toBe(false)
  })

  it('Uczeń i Pracownik widzą tylko własne dokumenty (rola Pracownik)', () => {
    for (const n of ['Uczeń / praktykant', 'Pracownik']) {
      const g = grantOf(roleTemplatesFor('motoryzacja').find(x => x.name === n)!)
      expect(g.role).toBe('employee')
      expect(canView(g.role, g.perms, 'invoices')).toBe(false)
      expect(effectiveModuleLevel(g.role, g.perms, g.levels, 'projects')).toBe('none')
    }
  })

  it('Kadrowa: tylko kadry', () => {
    const g = grantOf(roleTemplatesFor('handel').find(x => x.name === 'Kadrowa')!)
    expect(g.role).toBe('hr')
    expect(canView(g.role, g.perms, 'hr')).toBe(true)
    expect(canView(g.role, g.perms, 'accounting')).toBe(false)
  })

  it('nieznana branża → usługi', () => {
    expect(templateIndustry('cokolwiek')).toBe('uslugi')
    expect(templateIndustry('budownictwo')).toBe('budownictwo')
  })
})
