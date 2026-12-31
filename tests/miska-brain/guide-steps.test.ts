import { describe, expect, it } from 'vitest'
import { cleanGuidePlan, currentStep, toggleStep, GUIDE_LIMITS } from '@/lib/si-msk/guide-steps-core'

const allow = (h: string) => (h.startsWith('/invoices') ? h : null)

describe('Prowadzenie krok po kroku', () => {
  it('czyści plan: ekran tylko z menu osoby, krok bez ekranu zostaje', () => {
    const p = cleanGuidePlan(
      {
        cel: 'Faktura korygująca',
        kroki: [
          { tekst: 'Otwórz Sprzedaż', sciezka: '/invoices' },
          { tekst: 'Kliknij „Koryguj”', sciezka: '/nimda' },
          { tekst: '  Zapisz\nkorektę  ' },
        ],
      },
      allow,
    )
    expect(p?.steps).toEqual([
      { text: 'Otwórz Sprzedaż', href: '/invoices' },
      { text: 'Kliknij „Koryguj”', href: null },
      { text: 'Zapisz korektę', href: null },
    ])
  })
  it('za mało kroków albo bez celu = brak karty; najwyżej 8 kroków', () => {
    expect(cleanGuidePlan({ cel: 'X', kroki: [{ tekst: 'jeden' }] }, allow)).toBeNull()
    expect(cleanGuidePlan({ cel: '', kroki: [{ tekst: 'a' }, { tekst: 'b' }] }, allow)).toBeNull()
    const many = Array.from({ length: 12 }, (_, i) => ({ tekst: `krok ${i}` }))
    expect(cleanGuidePlan({ cel: 'X', kroki: many }, allow)?.steps).toHaveLength(GUIDE_LIMITS.maxSteps)
  })
  it('bieżący krok i odhaczanie', () => {
    const p = cleanGuidePlan({ cel: 'X', kroki: [{ tekst: 'a' }, { tekst: 'b' }, { tekst: 'c' }] }, allow)!
    expect(currentStep(p, [])).toBe(0)
    expect(currentStep(p, [0, 2])).toBe(1)
    expect(currentStep(p, [0, 1, 2])).toBe(-1)
    expect(toggleStep([2, 0], 1)).toEqual([0, 1, 2])
    expect(toggleStep([0, 1], 1)).toEqual([0])
  })
})
