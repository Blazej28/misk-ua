import { describe, expect, it } from 'vitest'
import { accountantRoleOf, resolveOfficeCompany } from '@/lib/office/office-company-core'

const m = (company_id: string, role: string) => ({ company_id, role })

describe('firma biura', () => {
  it('wybrana firma Właściciela jest biurem, inne firmy Właściciela zostają klientami', () => {
    const ms = [m('biuro', 'company_owner'), m('klient', 'company_owner'), m('klient2', 'accountant')]
    expect(resolveOfficeCompany(ms, 'biuro')).toBe('biuro')
  })
  it('nie można wskazać firmy, w której osoba nie jest Właścicielem', () => {
    expect(resolveOfficeCompany([m('klient', 'accountant')], 'klient')).toBeNull()
  })
  it('bez wyboru: jedyna firma Właściciela księgowej jest biurem', () => {
    expect(resolveOfficeCompany([m('biuro', 'company_owner'), m('k', 'accountant')], null)).toBe('biuro')
  })
  it('bez wyboru i kilku firm Właściciela: żadna nie znika z klientów', () => {
    expect(
      resolveOfficeCompany([m('a', 'company_owner'), m('b', 'company_owner'), m('k', 'accountant')], null),
    ).toBeNull()
  })
  it('rola księgowej z firm, nie z konta', () => {
    expect(accountantRoleOf([m('a', 'company_owner'), m('b', 'accountant')])).toBe('accountant')
    expect(accountantRoleOf([m('b', 'accountant'), m('c', 'accountant_admin')])).toBe('accountant_admin')
    expect(accountantRoleOf([m('a', 'company_owner')])).toBeNull()
  })
})
