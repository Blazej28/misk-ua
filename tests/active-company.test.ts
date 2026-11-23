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
