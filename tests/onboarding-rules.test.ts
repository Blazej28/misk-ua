import { describe, expect, it } from 'vitest'
import {
  applyChoice,
  detectIndustry,
  industryFromPkd,
  industryShortcuts,
  onboardingModuleKeys,
  proposeModules,
  ruleProposal,
} from '@/lib/onboarding/rules'

const on = (list: { key: string; on: boolean }[]) => list.filter(m => m.on).map(m => m.key)

describe('onboarding: branża', () => {
  it('PKD → branża', () => {
    expect(industryFromPkd('43.33.Z')).toBe('budownictwo')
    expect(industryFromPkd('4791Z')).toBe('handel')
    expect(industryFromPkd('49.41.Z')).toBe('transport')
    expect(industryFromPkd('62.01.Z')).toBe('it')
    expect(industryFromPkd('56.10.A')).toBe('gastronomia')
    expect(industryFromPkd('69.20.Z')).toBe('uslugi')
    expect(industryFromPkd(null)).toBeNull()
  })

  it('opis działalności wygrywa z PKD', () => {
    // PKD handlowe, ale firma faktycznie robi remonty
    expect(detectIndustry('Робимо ремонт квартир і оздоблювальні роботи', '47.91.Z')).toBe('budownictwo')
    expect(detectIndustry('', '47.91.Z')).toBe('handel')
    expect(detectIndustry('coś innego', null, ['62.01.Z'])).toBe('it')
  })
})

describe('onboarding: moduły', () => {
  it('budownictwo: projekty, WZ, podwykonawcy; legalizacja tylko gdy opis mówi o cudzoziemcach', () => {
    const m = proposeModules('budownictwo', 'ремонт')
    expect(on(m)).toEqual(expect.arrayContaining(['projects', 'site_workers', 'wz']))
    expect(on(m)).not.toContain('legalization')
    expect(on(proposeModules('budownictwo', 'наймаю працівників'))).toContain('hr')
  })

  it('sygnały z opisu dokładają moduły spoza branży', () => {
    const m = proposeModules('it', 'Маємо два автомобілі в лізинг і щомісячна абонентська плата')
    expect(on(m)).toContain('vehicles')
    expect(on(m)).toContain('recurring')
  })

  it('tylko klucze, które istnieją w programie', () => {
    const keys = proposeModules('handel', 'інтернет-магазин').map(m => m.key)
    expect(keys).toEqual(onboardingModuleKeys())
  })

  it('applyChoice zmienia tylko moduły onboardingu', () => {
    const out = applyChoice(['si_msk', 'cash_register', 'site_workers'], {
      cash_register: true,
      warehouse: false,
      si_msk: true,
    })
    expect(out).toContain('si_msk') // spoza onboardingu – bez zmian
    expect(out).toContain('warehouse')
    expect(out).toContain('site_workers')
    expect(out).not.toContain('cash_register')
  })

  it('skróty bez wyłączonych modułów, zawsze 4', () => {
    const modules = proposeModules('budownictwo', '').map(m => (m.key === 'wz' ? { ...m, on: false } : m))
    const s = industryShortcuts('budownictwo', modules)
    expect(s).toHaveLength(4)
    expect(s.map(x => x?.href)).not.toContain('/invoices/wz')
  })

  it('propozycja z reguł (bez AI)', () => {
    const p = ruleProposal('Міжнародні перевезення, 5 вантажівок у лізингу, водії – наймані працівники', '49.41')
    expect(p.analysis.industry).toBe('transport')
    expect(p.analysis.hasLeasing).toBe(true)
    expect(p.analysis.hasCar).toBe(true)
    expect(on(p.modules)).toEqual(expect.arrayContaining(['vehicles', 'hr']))
    expect(p.analysis.source).toBe('rules')
  })
})
