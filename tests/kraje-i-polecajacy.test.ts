import { describe, expect, it } from 'vitest'
import { commissionsByLevel, downlineCounts } from '@/lib/referral-program/core'
import {
  countryTotals,
  parseCountryStats,
  statsAuthorized,
  versionUrl,
  type CountryRow,
} from '@/lib/country-stats/core'
import { isPublicApi } from '@/lib/auth/api-access'

const ref = (o: Partial<Parameters<typeof downlineCounts>[0][number]>) => ({
  referrer_code_id: null,
  level2_code_id: null,
  level3_code_id: null,
  referred_company_id: null,
  referred_user_id: null,
  status: 'active',
  ...o,
})

describe('Program polecający: ile kto ma pod sobą', () => {
  it('liczy poziomy 1–3, firmy i różne osoby; zablokowane pomija', () => {
    const m = downlineCounts([
      ref({ referrer_code_id: 'A', referred_company_id: 'c1', referred_user_id: 'u1' }),
      ref({ referrer_code_id: 'A', referred_company_id: 'c2', referred_user_id: 'u1' }),
      ref({ referrer_code_id: 'B', level2_code_id: 'A', referred_company_id: 'c3', referred_user_id: 'u2' }),
      ref({ referrer_code_id: 'C', level2_code_id: 'B', level3_code_id: 'A', referred_company_id: 'c4' }),
      ref({ referrer_code_id: 'A', referred_company_id: 'c5', status: 'blocked' }),
    ])
    expect(m.get('A')).toEqual({ l1: 2, l1Companies: 2, l1People: 1, l2: 1, l3: 1, total: 4 })
    expect(m.get('B')).toEqual({ l1: 1, l1Companies: 1, l1People: 1, l2: 1, l3: 0, total: 2 })
    expect(m.get('C')?.total).toBe(1)
  })

  it('prowizje z podziałem na poziomy, bez cofniętych', () => {
    const m = commissionsByLevel([
      { beneficiary_code_id: 'A', level: 1, amount: '10.10', status: 'accrued' },
      { beneficiary_code_id: 'A', level: 2, amount: 3.5, status: 'accrued' },
      { beneficiary_code_id: 'A', level: 1, amount: 99, status: 'reversed' },
      { beneficiary_code_id: null, level: 1, amount: 5, status: 'accrued' },
    ])
    expect(m.get('A')).toEqual({ l1: 10.1, l2: 3.5, l3: 0 })
    expect(m.size).toBe(1)
  })
})

describe('Kraje: liczby z innych wersji', () => {
  const secret = 'x'.repeat(40)

  it('trasa z liczbami odpowiada tylko z poprawnym sekretem', () => {
    expect(statsAuthorized(`Bearer ${secret}`, secret)).toBe(true)
    expect(statsAuthorized('Bearer zly', secret)).toBe(false)
    expect(statsAuthorized(null, secret)).toBe(false)
    expect(statsAuthorized('Bearer ', undefined)).toBe(false)
    // za krótki sekret = wyłączone
    expect(statsAuthorized('Bearer abc', 'abc')).toBe(false)
  })

  it('trasa jest publiczna w proxy tylko dla GET', () => {
    expect(isPublicApi('GET', '/api/public/misk-stats')).toBe(true)
    expect(isPublicApi('POST', '/api/public/misk-stats')).toBe(false)
  })

  it('adres wersji: domyślny albo własny https', () => {
    expect(versionUrl('SK', {})).toBe('https://sk.misk.work')
    expect(versionUrl('SK', { MISK_STATS_URL_SK: 'https://misk-sk.vercel.app/' })).toBe('https://misk-sk.vercel.app')
    expect(versionUrl('SK', { MISK_STATS_URL_SK: 'http://evil.example' })).toBe('https://sk.misk.work')
  })

  it('z odpowiedzi przechodzą tylko liczby', () => {
    const ok = parseCountryStats({
      country: 'sk',
      companies: 12,
      companiesNew30: 2,
      users: 30,
      usersNew30: 5,
      activeUsers30: 9,
      referrals: 3,
      referrers: 1,
      commissions: 12.345,
      currency: 'EUR',
      generatedAt: '2026-12-21T10:00:00Z',
      emails: ['a@b.c'],
    })
    expect(ok).toMatchObject({ country: 'SK', companies: 12, commissions: 12.35, currency: 'EUR' })
    expect(ok && 'emails' in ok).toBe(false)
    expect(parseCountryStats({ companies: -1 })).toBeNull()
    expect(parseCountryStats('x')).toBeNull()
  })

  it('suma tylko z wersji, które odpowiedziały', () => {
    const stats = parseCountryStats({
      companies: 2,
      companiesNew30: 1,
      users: 3,
      usersNew30: 1,
      activeUsers30: 2,
      referrals: 1,
      referrers: 1,
    })!
    const rows: CountryRow[] = [
      { code: 'PL', name: 'Polska', url: '', status: 'ok', stats, local: true },
      { code: 'SK', name: 'Słowacja', url: '', status: 'ok', stats, local: false },
      { code: 'UA', name: 'Ukraina', url: '', status: 'error', message: 'x' },
    ]
    expect(countryTotals(rows)).toMatchObject({ companies: 4, users: 6, answered: 2 })
  })
})
