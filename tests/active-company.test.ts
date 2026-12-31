import { describe, it, expect } from 'vitest'
import { pickActiveCompany } from '@/lib/active-company'

const firmy = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

describe('pickActiveCompany', () => {
  it('wraca do zapamiętanej firmy po odświeżeniu', () => {
    expect(pickActiveCompany(firmy, 'b')?.id).toBe('b')
  })
  it('bierze pierwszą firmę, gdy nic nie zapamiętano', () => {
    expect(pickActiveCompany(firmy, null)?.id).toBe('a')
  })
  it('bierze pierwszą firmę, gdy nie ma już dostępu do zapamiętanej', () => {
    expect(pickActiveCompany(firmy, 'usunieta')?.id).toBe('a')
  })
  it('zwraca null bez firm', () => {
    expect(pickActiveCompany([], 'a')).toBeNull()
  })
})

describe('readActiveCompanyId / writeActiveCompanyId', () => {
  it('pamięta wybór w ciasteczku, gdy localStorage jest pełny', async () => {
    const { readActiveCompanyId, writeActiveCompanyId } = await import('@/lib/active-company')
    let cookies = ''
    const g = globalThis as Record<string, unknown>
    g.document = {
      get cookie() {
        return cookies
      },
      set cookie(v: string) {
        cookies = (cookies ? cookies + '; ' : '') + v.split(';')[0]
      },
    }
    g.location = { protocol: 'https:' }
    g.localStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }
    writeActiveCompanyId('u1', 'firma-b')
    expect(readActiveCompanyId('u1')).toBe('firma-b')
    expect(readActiveCompanyId('u2')).toBeNull()
    delete g.document
    delete g.location
    delete g.localStorage
  })
})
