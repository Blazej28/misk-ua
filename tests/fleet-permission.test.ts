import { describe, expect, it } from 'vitest'
import { canView, DEFAULT_PERMISSIONS, effectivePermissions } from '@/lib/team'

describe('uprawnienie „Polisy, pojazdy i leasingi” (fleet)', () => {
  it('Właściciel, Administrator i Księgowa mają je domyślnie, Fakturzysta i Kadry nie', () => {
    expect(effectivePermissions('company_owner')).toContain('fleet')
    expect(DEFAULT_PERMISSIONS.company_admin).toContain('fleet')
    expect(DEFAULT_PERMISSIONS.accountant).toContain('fleet')
    expect(DEFAULT_PERMISSIONS.invoicer).not.toContain('fleet')
    expect(DEFAULT_PERMISSIONS.hr).not.toContain('fleet')
  })

  it('włącza i wyłącza obszar niezależnie od finansów', () => {
    expect(canView('company_admin', ['finance'], 'fleet')).toBe(false)
    expect(canView('company_admin', ['documents', 'fleet'], 'fleet')).toBe(true)
    expect(canView('company_admin', ['fleet'], 'finance')).toBe(false)
  })

  it('Pracownik go nie dostaje, Tylko podgląd widzi', () => {
    expect(effectivePermissions('employee', ['documents', 'fleet'])).not.toContain('fleet')
    expect(canView('viewer', [], 'fleet')).toBe(true)
  })
})
