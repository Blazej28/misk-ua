import { describe, expect, it } from 'vitest'
import { accountantBlockedModule, isCompanyAccountantRole, isOwnerToolPath } from '@/lib/auth/accountant-hidden'

describe('moduły właściciela niewidoczne dla księgowej', () => {
  it('rozpoznaje strony modułów właściciela', () => {
    for (const p of [
      '/invoices/offers',
      '/invoices/offers/new',
      '/invoices/offers/protokoly',
      '/invoices/price-list',
      '/invoices/price-list/kalkulator',
      '/invoices/projects/pracownicy',
      '/invoices/protokoly-robot',
      '/przechowalnia',
    ])
      expect(isOwnerToolPath(p)).toBe(true)
    for (const p of [
      '/invoices',
      '/invoices?tab=sales',
      '/invoices/projects',
      '/invoices/wz',
      '/invoices/warehouse',
      '/invoices/noty',
      '/ksef',
    ])
      expect(isOwnerToolPath(p)).toBe(false)
  })

  it('blokuje tylko rolę księgowej w firmie', () => {
    expect(isCompanyAccountantRole('accountant')).toBe(true)
    expect(isCompanyAccountantRole('accountant_admin')).toBe(true)
    expect(isCompanyAccountantRole('company_owner')).toBe(false)
    expect(accountantBlockedModule('accountant', 'offers')).toBe(true)
    expect(accountantBlockedModule('accountant', 'site_protocols')).toBe(true)
    expect(accountantBlockedModule('accountant', 'wz')).toBe(false)
    expect(accountantBlockedModule('accountant', 'projects')).toBe(false)
    expect(accountantBlockedModule('company_owner', 'offers')).toBe(false)
    expect(accountantBlockedModule('invoicer', 'tire_storage')).toBe(false)
    expect(accountantBlockedModule('accountant', undefined)).toBe(false)
  })
})
