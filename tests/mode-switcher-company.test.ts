import { describe, expect, it } from 'vitest'
import { canUseAccountantModeIn, companiesForViewMode, isSwitchingViewMode, markViewModeSwitch } from '@/lib/view-mode'

const owner = { role: 'client', company_accountant: true, accountant_company_ids: ['dop', 'fach'] }

describe('przełącznik trybu tylko przy firmie, w której osoba jest księgową', () => {
  it('właściciel bez roli księgowej w wybranej firmie nie widzi Trybu księgowej', () => {
    expect(canUseAccountantModeIn(owner, 'zefir')).toBe(false)
    expect(canUseAccountantModeIn(owner, 'dop')).toBe(true)
    expect(canUseAccountantModeIn(owner, null)).toBe(false)
  })
  it('bez kontekstu firmy albo ze starą sesją wystarczy rola księgowej gdziekolwiek', () => {
    expect(canUseAccountantModeIn(owner, undefined)).toBe(true)
    expect(canUseAccountantModeIn({ role: 'client', company_accountant: true }, 'zefir')).toBe(true)
  })
  it('konto księgowe i superadmin – zawsze; zwykły klient – nigdy', () => {
    expect(canUseAccountantModeIn({ role: 'accountant' }, 'x')).toBe(true)
    expect(canUseAccountantModeIn({ role: 'super_admin' }, 'x')).toBe(true)
    expect(canUseAccountantModeIn({ role: 'client', company_accountant: false }, 'x')).toBe(false)
  })
})

describe('lista firm w Trybie księgowej', () => {
  const all = [{ id: 'zefir' }, { id: 'dop' }, { id: 'fach' }, { id: 'vtask' }]
  it('tylko firmy księgowej', () => {
    expect(companiesForViewMode(all, 'accountant', owner).map(c => c.id)).toEqual(['dop', 'fach'])
  })
  it('Tryb użytkownika, superadmin i konto bez przypisań – pełna lista', () => {
    expect(companiesForViewMode(all, 'client', owner)).toHaveLength(4)
    expect(
      companiesForViewMode(all, 'accountant', { role: 'super_admin', accountant_company_ids: ['dop'] }),
    ).toHaveLength(4)
    expect(companiesForViewMode(all, 'accountant', { role: 'accountant', accountant_company_ids: [] })).toHaveLength(4)
  })
})

describe('świeże przełączenie trybu', () => {
  it('Panel klienta nie cofa właśnie wybranego Trybu księgowej', () => {
    markViewModeSwitch('accountant')
    expect(isSwitchingViewMode('accountant')).toBe(true)
    expect(isSwitchingViewMode('client')).toBe(false)
  })
})
