import { describe, expect, it } from 'vitest'
import { canView, DEFAULT_PERMISSIONS, effectivePermissions, PERMISSION_KEYS } from '@/lib/team'

describe('uprawnienie „Rachunki bankowe i wyciągi” (bank)', () => {
  it('jest osobnym polem obok podatków', () => {
    expect(PERMISSION_KEYS).toContain('bank')
    expect(PERMISSION_KEYS).toContain('finance')
  })
  it('Administrator z odznaczonym bankiem nie widzi rachunków i wyciągów, ale widzi podatki', () => {
    const p = effectivePermissions('company_admin', ['invoices', 'documents', 'ksef', 'finance', 'hr', 'team'])
    expect(canView('company_admin', p, 'bank')).toBe(false)
    expect(canView('company_admin', p, 'finance')).toBe(true)
  })
  it('domyślnie Administrator i Księgowa mają bank, Fakturzysta nie', () => {
    expect(DEFAULT_PERMISSIONS.company_admin).toContain('bank')
    expect(DEFAULT_PERMISSIONS.accountant).toContain('bank')
    expect(canView('invoicer', DEFAULT_PERMISSIONS.invoicer, 'bank')).toBe(false)
  })
  it('Właściciel zawsze ma bank', () => {
    expect(canView('company_owner', effectivePermissions('company_owner', []), 'bank')).toBe(true)
  })
})

describe('uprawnienie „Stan konta” (bank_balance)', () => {
  it('domyślnie Księgowa widzi salda, Administrator nie, Właściciel zawsze', async () => {
    const { DEFAULT_PERMISSIONS, effectivePermissions } = await import('@/lib/team')
    expect(DEFAULT_PERMISSIONS.accountant).toContain('bank_balance')
    expect(DEFAULT_PERMISSIONS.company_admin).not.toContain('bank_balance')
    expect(DEFAULT_PERMISSIONS.company_admin).toContain('bank')
    expect(effectivePermissions('company_owner')).toContain('bank_balance')
  })
})
