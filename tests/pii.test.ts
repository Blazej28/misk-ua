import { describe, it, expect } from 'vitest'
import { isValidPesel, maskPesel } from '@/lib/security/pii'

describe('maskPesel', () => {
  it('rozpoznaje poprawny PESEL', () => {
    expect(isValidPesel('44051401359')).toBe(true)
    expect(isValidPesel('44051401358')).toBe(false)
  })
  it('maskuje PESEL w tytule przelewu', () => {
    expect(maskPesel('Wynagrodzenie Jan Kowalski PESEL 44051401359 za 10/2026')).toBe(
      'Wynagrodzenie Jan Kowalski PESEL [PESEL] za 10/2026',
    )
  })
  it('nie rusza numeru konta, NIP ani 11 cyfr z błędną sumą', () => {
    const t = 'Konto 61109010140000071219812874, NIP 5260250274, nr 44051401358'
    expect(maskPesel(t)).toBe(t)
  })
  it('nie rusza 11 cyfr wewnątrz dłuższego ciągu', () => {
    expect(maskPesel('PL4405140135912')).toBe('PL4405140135912')
  })
})
