import { describe, it, expect } from 'vitest'
import { hasOfficePanel, isOfficeOnlyPath } from '@/lib/auth/office-paths'

describe('ekrany panelu biura (UX-R3-01)', () => {
  it('rozpoznaje ekrany biura i ich podstrony', () => {
    expect(isOfficeOnlyPath('/kalendarz')).toBe(true)
    expect(isOfficeOnlyPath('/biuro/aml')).toBe(true)
    expect(isOfficeOnlyPath('/ai-center/pytania?x=1')).toBe(true)
    expect(isOfficeOnlyPath('/companies/zus/')).toBe(true)
  })
  it('nie zamyka ekranów firmy', () => {
    for (const p of ['/', '/client', '/companies', '/invoices', '/kalendarz-google', '/biuro-x', '/client/checklist'])
      expect(isOfficeOnlyPath(p)).toBe(false)
  })
  it('panel biura ma konto księgowe, superadmin i księgowa w firmie', () => {
    expect(hasOfficePanel({ role: 'accountant' })).toBe(true)
    expect(hasOfficePanel({ role: 'super_admin' })).toBe(true)
    expect(hasOfficePanel({ role: 'client', accountant_company_ids: ['f1'] })).toBe(true)
    expect(hasOfficePanel({ role: 'client', company_accountant: true })).toBe(true)
    expect(hasOfficePanel({ role: 'client', accountant_company_ids: [] })).toBe(false)
    expect(hasOfficePanel(null)).toBe(false)
  })
})
