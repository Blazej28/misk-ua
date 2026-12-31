import { describe, expect, it } from 'vitest'
import { alertDue, currentStep, whenText } from '@/lib/compliance/alerts'

const none = new Set<string>()

describe('progi przypomnień o terminach obowiązków', () => {
  it('ponad 30 dni do terminu – nic', () => {
    expect(currentStep('2027-01-31', '2026-12-14')).toBeNull()
  })
  it('30, 14, 7, 3, 1 i 0 dni', () => {
    expect(currentStep('2027-01-13', '2026-12-14')?.key).toBe('d30')
    expect(currentStep('2026-12-28', '2026-12-14')?.key).toBe('d14')
    expect(currentStep('2026-12-21', '2026-12-14')?.key).toBe('d7')
    expect(currentStep('2026-12-17', '2026-12-14')?.key).toBe('d3')
    expect(currentStep('2026-12-15', '2026-12-14')?.key).toBe('d1')
    expect(currentStep('2026-12-14', '2026-12-14')?.key).toBe('d0')
  })
  it('między progami obowiązuje najbliższy wyższy (5 dni → próg 7, 20 dni → próg 30)', () => {
    expect(currentStep('2026-12-19', '2026-12-14')?.key).toBe('d7')
    expect(currentStep('2027-01-03', '2026-12-14')?.key).toBe('d30')
  })
  it('pilne od 3 dni przed terminem, bez eskalacji przed terminem', () => {
    expect(currentStep('2026-12-21', '2026-12-14')).toMatchObject({ urgent: false, escalate: false })
    expect(currentStep('2026-12-17', '2026-12-14')).toMatchObject({ urgent: true, escalate: false })
  })
  it('po terminie 1, 3, 7, potem co 7 dni, z eskalacją do księgowej', () => {
    expect(currentStep('2026-12-13', '2026-12-14')).toMatchObject({ key: 'o1', overdue: true, escalate: true })
    expect(currentStep('2026-12-12', '2026-12-14')?.key).toBe('o1')
    expect(currentStep('2026-12-11', '2026-12-14')?.key).toBe('o3')
    expect(currentStep('2026-12-07', '2026-12-14')?.key).toBe('o7')
    expect(currentStep('2026-12-01', '2026-12-14')?.key).toBe('o7')
    expect(currentStep('2026-11-30', '2026-12-14')?.key).toBe('o14')
    expect(currentStep('2026-11-23', '2026-12-14')?.key).toBe('o21')
  })
  it('jeden próg raz: wysłany nie wraca, zamknięty obowiązek nie przypomina', () => {
    const ob = { due_date: '2026-12-17', status: 'todo' }
    expect(alertDue(ob, '2026-12-14', none)?.key).toBe('d3')
    expect(alertDue(ob, '2026-12-14', new Set(['d3']))).toBeNull()
    expect(alertDue(ob, '2026-12-16', new Set(['d3']))?.key).toBe('d1')
    for (const status of ['reported', 'proof', 'confirmed', 'not_applicable'])
      expect(alertDue({ ...ob, status }, '2026-12-14', none)).toBeNull()
    expect(alertDue({ due_date: null, status: 'todo' }, '2026-12-14', none)).toBeNull()
  })
  it('tekst', () => {
    expect(whenText(0)).toBe('termin mija dziś')
    expect(whenText(1)).toBe('termin mija jutro')
    expect(whenText(5)).toBe('zostało 5 dni')
    expect(whenText(-1)).toBe('1 dzień po terminie')
    expect(whenText(-4)).toBe('4 dni po terminie')
  })
})
