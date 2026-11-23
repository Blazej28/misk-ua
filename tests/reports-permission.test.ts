import { describe, expect, it } from 'vitest'
import { canView, DEFAULT_PERMISSIONS, effectivePermissions } from '@/lib/team'

describe('uprawnienie „Zestawienia” (reports)', () => {
  it('Właściciel zawsze widzi zestawienia', () => {
    expect(canView('company_owner', effectivePermissions('company_owner', null), 'reports')).toBe(true)
  })
  it('domyślnie nie ma go żadna inna rola', () => {
    for (const role of ['company_admin', 'accountant', 'hr', 'invoicer', 'viewer'] as const) {
      expect(canView(role, effectivePermissions(role, null), 'reports')).toBe(false)
      expect(DEFAULT_PERMISSIONS[role]).not.toContain('reports')
    }
  })
  it('zapisane uprawnienia sprzed zmiany (bez reports) nie dają dostępu', () => {
    const p = effectivePermissions('company_admin', ['invoices', 'documents', 'ksef', 'finance', 'bank', 'hr', 'team'])
    expect(canView('company_admin', p, 'reports')).toBe(false)
  })
  it('można je nadać ręcznie, także roli Tylko podgląd', () => {
    expect(canView('company_admin', effectivePermissions('company_admin', ['reports']), 'reports')).toBe(true)
    expect(canView('viewer', effectivePermissions('viewer', ['reports']), 'reports')).toBe(true)
  })
})
