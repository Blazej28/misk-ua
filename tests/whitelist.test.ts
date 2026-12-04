import { describe, expect, it } from 'vitest'
import { canCheck } from '@/lib/bank/whitelist'

describe('biała lista – walidacja', () => {
  it('wymaga poprawnego NIP i 26 cyfr rachunku', () => {
    expect(canCheck('5260250274', '12 1010 1010 0000 0000 0000 0000')).toBe(true)
    expect(canCheck('5260250275', '12101010100000000000000000')).toBe(false)
    expect(canCheck('5260250274', '1210101010')).toBe(false)
    expect(canCheck(null, '12101010100000000000000000')).toBe(false)
  })
})
