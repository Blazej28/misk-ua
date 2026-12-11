import { describe, expect, it } from 'vitest'
import { COUNTRY_CHECK, normalizeId } from '@/lib/si-msk/contractor-check-country'
import { edrpouCheckDigit } from '@/lib/country/ua/ids'

describe('MiSKa: rejestry UA', () => {
  it('ЄДРПОУ z cyfrą kontrolną', () => {
    const code = `1234567${edrpouCheckDigit('1234567')}`
    expect(normalizeId(code)).toBe(code)
    expect(normalizeId('Фірма')).toBeNull()
  })
  it('bez automatycznych rejestrów – tylko linki', async () => {
    expect(await COUNTRY_CHECK.registry('12345678')).toEqual([])
    expect(COUNTRY_CHECK.manual(null).every(f => f.level === 'manual' && f.url.startsWith('https://'))).toBe(true)
  })
})
