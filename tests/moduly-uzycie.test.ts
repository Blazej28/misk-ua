import { describe, expect, it } from 'vitest'
import { buildModuleUsage, moduleForAiSource, suggestModulePrice, usageKeyForPath } from '@/lib/modules/usage-core'

describe('Użycie modułów: przypisanie ekranów i funkcji AI', () => {
  it('ekran modułu → moduł, reszta → rdzeń', () => {
    expect(usageKeyForPath('/invoices/warehouse')).toBe('warehouse')
    // SK: moduł przetargów (tylko PL) – ekran ofert
    expect(usageKeyForPath('/invoices/offers/przetargi/1')).toBe('offers')
    expect(usageKeyForPath('/invoices')).toBe('core')
  })
  it('funkcja AI → moduł po przedrostku', () => {
    expect(moduleForAiSource('hr-contracts')).toBe('hr')
    expect(moduleForAiSource('hr_payroll_pdf')).toBe('hr')
    expect(moduleForAiSource('offers')).toBe('offers')
    expect(moduleForAiSource('whatsapp_voice')).toBe('whatsapp')
    expect(moduleForAiSource('documents')).toBe('core')
    expect(moduleForAiSource('hrabia')).toBe('core')
  })
})

describe('Użycie modułów: sumy, koszt i propozycja ceny', () => {
  const companies = [
    { id: 'a', is_demo: false, disabled_modules: [] },
    { id: 'b', is_demo: false, disabled_modules: ['warehouse'] },
    { id: 'demo', is_demo: true, disabled_modules: [] },
  ]
  const res = buildModuleUsage({
    companies,
    activity: [
      { user_id: 'u1', company_id: 'a', path: '/invoices/warehouse', tab: '', visits: 3, seconds: 1800 },
      { user_id: 'u1', company_id: 'a', path: '/invoices/warehouse', tab: 'ruchy', visits: 2, seconds: 0 },
      { user_id: 'u2', company_id: 'b', path: '/invoices', tab: '', visits: 5, seconds: 1800 },
      { user_id: 'u9', company_id: 'demo', path: '/invoices/warehouse', tab: '', visits: 9, seconds: 9000 },
    ],
    ai: [
      { company_id: 'a', source: null, tokens: 1000, pln: 2 },
      { company_id: 'a', source: 'hr-contracts', tokens: 500, pln: 1 },
      { company_id: 'demo', source: 'hr-contracts', tokens: 500, pln: 100 },
    ],
    pool_pln: 100,
  })
  const row = (k: string) => res.rows.find(r => r.key === k)!

  it('pomija firmy demo i liczy włączenia', () => {
    expect(res.companies).toBe(2)
    expect(row('warehouse').enabled_companies).toBe(1)
    expect(row('core').enabled_companies).toBe(2)
  })
  it('wejścia tylko na panel, czas i udział', () => {
    expect(row('warehouse').visits).toBe(3)
    expect(row('warehouse').hours).toBe(0.5)
    expect(row('warehouse').time_share).toBe(0.5)
    expect(row('warehouse').active_companies).toBe(1)
  })
  it('AI: MiSKa do si_msk, funkcja kadr do hr; koszty wspólne wg czasu', () => {
    expect(row('si_msk').ai_pln).toBe(2)
    expect(row('hr').ai_pln).toBe(1)
    expect(row('warehouse').shared_pln).toBe(50)
    expect(row('warehouse').cost_per_company).toBe(50)
    expect(row('hr').cost_per_company).toBeNull()
  })
  it('propozycja ceny: narzut, pełne 5 zł, minimum; rdzeń i brak użycia → null', () => {
    expect(suggestModulePrice({ key: 'warehouse', cost_per_company: 12.3 }, { markup: 3, minPrice: 10 })).toBe(40)
    expect(suggestModulePrice({ key: 'warehouse', cost_per_company: 0.1 }, { markup: 3, minPrice: 10 })).toBe(10)
    expect(suggestModulePrice({ key: 'core', cost_per_company: 5 }, { markup: 3, minPrice: 10 })).toBeNull()
    expect(suggestModulePrice({ key: 'hr', cost_per_company: null }, { markup: 3, minPrice: 10 })).toBeNull()
  })
})
