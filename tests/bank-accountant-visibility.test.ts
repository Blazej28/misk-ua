import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import {
  accountantSeesAccount,
  accountantSeesByDefault,
  filterTxQuery,
  visibilityFor,
} from '@/lib/bank/accountant-visibility'

const JDG_KPIR = { legal_form: 'jdg', tax_form: 'liniowy' }
const JDG_RYCZALT = { legal_form: 'jdg', tax_form: 'ryczalt' }
const SPOLKA = { legal_form: 'spolka_zoo', tax_form: 'cit_19' }
const accounts = [
  { id: 'a1', accountant_access: null },
  { id: 'a2', accountant_access: true },
  { id: 'a3', accountant_access: false },
]

describe('rachunki widoczne dla księgowej', () => {
  it('domyślnie: JDG i firma bez formy – nie, pełna księgowość – tak', () => {
    expect(accountantSeesByDefault(JDG_KPIR)).toBe(false)
    expect(accountantSeesByDefault(JDG_RYCZALT)).toBe(false)
    expect(accountantSeesByDefault({})).toBe(false)
    expect(accountantSeesByDefault(SPOLKA)).toBe(true)
  })
  it('wybór właściciela wygrywa z ustawieniem domyślnym', () => {
    expect(accountantSeesAccount(true, false)).toBe(true)
    expect(accountantSeesAccount(false, true)).toBe(false)
    expect(accountantSeesAccount(null, true)).toBe(true)
    expect(accountantSeesAccount(undefined, false)).toBe(false)
  })
  it('księgowa w JDG widzi tylko udostępniony rachunek, bez operacji bez rachunku', () => {
    const v = visibilityFor('accountant', JDG_KPIR, accounts)
    expect(v.restricted).toBe(true)
    expect(v.visibleIds).toEqual(['a2'])
    expect(v.hiddenIds).toEqual(['a1', 'a3'])
    expect(v.sees(null)).toBe(false)
  })
  it('księgowa w spółce widzi wszystko poza ukrytym rachunkiem', () => {
    const v = visibilityFor('accountant_admin', SPOLKA, accounts)
    expect(v.visibleIds).toEqual(['a1', 'a2'])
    expect(v.sees('a3')).toBe(false)
    expect(v.sees(null)).toBe(true)
  })
  it('właściciel, administrator i inne role widzą wszystkie rachunki', () => {
    for (const role of ['company_owner', 'company_admin', 'invoicer', null]) {
      const v = visibilityFor(role, JDG_KPIR, accounts)
      expect(v.restricted).toBe(false)
      expect(v.sees('a3')).toBe(true)
    }
  })
  it('filtr zapytania o operacje', () => {
    const calls: unknown[][] = []
    const q = {
      in: (...a: unknown[]) => (calls.push(['in', ...a]), q),
      or: (...a: unknown[]) => (calls.push(['or', ...a]), q),
    }
    filterTxQuery(q, visibilityFor('company_owner', JDG_KPIR, accounts))
    expect(calls).toEqual([])
    filterTxQuery(q, visibilityFor('accountant', JDG_KPIR, accounts))
    expect(calls.pop()).toEqual(['in', 'bank_account_id', ['a2']])
    filterTxQuery(q, visibilityFor('accountant', SPOLKA, accounts))
    expect(calls.pop()).toEqual(['or', 'bank_account_id.is.null,bank_account_id.not.in.(a3)'])
    filterTxQuery(q, visibilityFor('accountant', JDG_KPIR, [{ id: 'x', accountant_access: null }]))
    expect(calls.pop()).toEqual(['in', 'bank_account_id', ['00000000-0000-0000-0000-000000000000']])
  })
})
