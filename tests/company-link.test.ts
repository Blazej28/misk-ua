import { describe, expect, it } from 'vitest'
import { takeCompanyFromUrl, withCompany } from '@/lib/company-link'

describe('withCompany', () => {
  it('dopisuje firmę do ścieżki', () => {
    expect(withCompany('/messages', 'c1')).toBe('/messages?firma=c1')
  })
  it('zachowuje inne parametry i kotwicę', () => {
    expect(withCompany('/messages?rozmowa=t1#x', 'c1')).toBe('/messages?rozmowa=t1&firma=c1#x')
    expect(withCompany('https://mojasuperksiegowa.pl/hr/documents?doc=5', 'c1')).toBe(
      'https://mojasuperksiegowa.pl/hr/documents?doc=5&firma=c1',
    )
  })
  it('bez firmy zostawia adres', () => {
    expect(withCompany('/si-msk', null)).toBe('/si-msk')
  })
  it('podmienia istniejącą firmę', () => {
    expect(withCompany('/x?firma=a', 'b')).toBe('/x?firma=b')
  })
})

describe('takeCompanyFromUrl', () => {
  it('odczytuje firmę i zwraca adres bez niej', () => {
    expect(takeCompanyFromUrl('https://a.pl/messages?rozmowa=t1&firma=c1')).toEqual({
      companyId: 'c1',
      cleanUrl: '/messages?rozmowa=t1',
    })
  })
  it('bez parametru nic nie zmienia', () => {
    expect(takeCompanyFromUrl('https://a.pl/messages').companyId).toBeNull()
  })
})
