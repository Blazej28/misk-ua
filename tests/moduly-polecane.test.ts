import { describe, expect, it } from 'vitest'
import { MAX_RECOMMENDED, recommendModules } from '@/lib/modules/recommend'

const keys = (main: string | null, codes: string[] = []) => recommendModules(main, codes).map(r => r.key)

describe('moduły polecane według PKD', () => {
  it('główny kod decyduje o początku listy', () => {
    expect(keys('49.41.Z').slice(0, 2)).toEqual(expect.arrayContaining(['fuel_cards', 'vehicles']))
    expect(keys('43.33.Z')).toEqual(expect.arrayContaining(['site_workers', 'projects', 'offers']))
    expect(keys('77.32.Z')[0]).toBe('equipment_rental')
    expect(keys('68.20.Z')[0]).toBe('rentals')
  })

  it('pozostałe kody dokładają moduły po głównym, a powód wskazuje właściwy kod', () => {
    const r = recommendModules('68.20.Z', ['68.20.Z', '77.32.Z'])
    expect(r[0]).toEqual({ key: 'rentals', code: '68.20.Z' })
    expect(r.find(x => x.key === 'equipment_rental')?.code).toBe('77.32.Z')
    expect(r.findIndex(x => x.key === 'equipment_rental')).toBeGreaterThan(0)
  })

  it('długa lista branży zostawia miejsce na moduł z dodatkowego kodu', () => {
    expect(keys('43.33.Z', ['43.33.Z', '68.20.Z'])).toContain('rentals')
  })

  it('lista jest krótka, bez powtórzeń, a bez PKD pusta', () => {
    const r = keys('45.20.Z', ['47.91.Z', '49.41.Z', '56.10.A', '62.01.Z', '41.20.Z', '95.31.Z'])
    expect(r.length).toBe(MAX_RECOMMENDED)
    expect(new Set(r).size).toBe(r.length)
    expect(keys(null)).toEqual([])
    expect(keys('', [''])).toEqual([])
  })

  it('bez głównego kodu liczy się pierwszy znany', () => {
    expect(keys(null, ['68.20.Z'])[0]).toBe('rentals')
  })
})
