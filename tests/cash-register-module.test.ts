import { describe, expect, it } from 'vitest'
import { effectivePermissions } from '@/lib/team'
import { moduleFlags } from '@/lib/modules'
import { canWriteCash, cashScope } from '@/app/api/invoicing/cash-reports/shared'
import type { CompanyAccess } from '@/lib/auth/company-access'

const acc = (role: string, saved?: string[]): CompanyAccess => ({
  user: { id: 'u1' } as CompanyAccess['user'],
  isSuperAdmin: false,
  role,
  permissions: effectivePermissions(role, saved),
  ownOnly: role === 'employee',
})

describe('kasa fiskalna: moduł i Kasjer', () => {
  it('moduł cash_register da się wyłączyć', () => {
    expect(moduleFlags(['cash_register']).cash_register).toBe(false)
    expect(moduleFlags([]).cash_register).toBe(true)
  })
  it('Pracownik z „Kasjer” dodaje raporty i widzi tylko swoje', () => {
    const a = acc('employee', ['documents', 'cash_reports'])
    expect(a.permissions).toContain('cash_reports')
    expect(canWriteCash(a.permissions)).toBe(true)
    expect(cashScope(a)).toEqual({ ownOnly: true })
  })
  it('Pracownik bez „Kasjer” nie ma dostępu do raportów z kasy', () => {
    expect(cashScope(acc('employee'))).toBeNull()
    expect(effectivePermissions('employee', ['documents', 'invoices'])).toEqual(['documents'])
  })
  it('Fakturzysta widzi wszystkie raporty', () => {
    expect(cashScope(acc('invoicer'))).toEqual({ ownOnly: false })
  })
  it('Kadry z zaznaczonym „Kasjer” widzą tylko swoje', () => {
    expect(cashScope(acc('hr', ['hr', 'cash_reports']))).toEqual({ ownOnly: true })
  })
})
