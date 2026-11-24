import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { parseCeidgPkd, parseKrsPkd } from '@/lib/registry/pkd'

describe('PKD z rejestrów', () => {
  it('CEIDG: lista kodów i główny', () => {
    const codes = parseCeidgPkd({ pkdGlowny: '4333Z', pkd: ['4333Z', '4334Z', { kod: '4339Z', nazwa: 'Wykonywanie pozostałych robót budowlanych wykończeniowych' }] })
    expect(codes.map(c => c.code)).toEqual(['43.33.Z', '43.34.Z', '43.39.Z'])
    expect(codes.find(c => c.main)?.code).toBe('43.33.Z')
    expect(codes[2].name).toContain('wykończeniowych')
  })
  it('KRS: przeważająca i pozostała działalność', () => {
    const codes = parseKrsPkd({
      odpis: { dane: { dzial3: { przedmiotDzialalnosci: {
        przedmiotPrzewazajacejDzialalnosci: [{ opis: 'ROBOTY BUDOWLANE ZWIĄZANE ZE WZNOSZENIEM BUDYNKÓW', kodDzial: '41', kodKlasa: '20', kodPodklasa: 'Z' }],
        przedmiotPozostalejDzialalnosci: [{ opis: 'TYNKOWANIE', kodDzial: '43', kodKlasa: '31', kodPodklasa: 'Z' }],
      } } } },
    })
    expect(codes).toEqual([
      { code: '41.20.Z', name: 'ROBOTY BUDOWLANE ZWIĄZANE ZE WZNOSZENIEM BUDYNKÓW', main: true, source: 'KRS' },
      { code: '43.31.Z', name: 'TYNKOWANIE', main: false, source: 'KRS' },
    ])
  })
  it('KRS: brak działu 3', () => {
    expect(parseKrsPkd({})).toEqual([])
  })
})
