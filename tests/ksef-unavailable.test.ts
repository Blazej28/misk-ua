import { describe, expect, it } from 'vitest'
import { isKsefUnavailable } from '@/lib/ksef/metadata'

describe('isKsefUnavailable', () => {
  it('przekroczony czas i zerwane połączenie = KSeF nie odpowiada', () => {
    expect(isKsefUnavailable({ code: 'ECONNABORTED', message: 'timeout of 25000ms exceeded' })).toBe(true)
    expect(isKsefUnavailable({ message: 'timeout of 25000ms exceeded' })).toBe(true)
    expect(isKsefUnavailable({ code: 'ECONNRESET', message: 'socket hang up' })).toBe(true)
    expect(isKsefUnavailable({ response: { status: 503 } })).toBe(true)
  })
  it('błędy zapytania i uprawnień to nie przerwa KSeF', () => {
    expect(isKsefUnavailable({ response: { status: 400 } })).toBe(false)
    expect(isKsefUnavailable({ response: { status: 401 } })).toBe(false)
    expect(isKsefUnavailable(new Error('Brak uprawnień'))).toBe(false)
  })
})
