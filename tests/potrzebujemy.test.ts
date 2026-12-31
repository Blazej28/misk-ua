import { describe, expect, it } from 'vitest'
import { needsProgress } from '@/lib/potrzebujemy/core'
import { missingMessage, type MissingItem } from '@/lib/braki/core'

describe('Czego od Ciebie potrzebujemy – postęp', () => {
  it('liczy procent z załatwionych w tej wizycie i odmienia „sprawa”', () => {
    expect(needsProgress(0, 0)).toEqual({ percent: 100, label: 'Wszystko załatwione' })
    expect(needsProgress(3, 1)).toEqual({ percent: 25, label: 'Do załatwienia: 3 sprawy' })
    expect(needsProgress(1, 0).label).toBe('Do załatwienia: 1 sprawa')
    expect(needsProgress(5, 0).label).toBe('Do załatwienia: 5 spraw')
    expect(needsProgress(12, 0).label).toBe('Do załatwienia: 12 spraw')
    expect(needsProgress(22, 0).label).toBe('Do załatwienia: 22 sprawy')
    expect(needsProgress(0, 4)).toEqual({ percent: 100, label: 'Wszystko załatwione' })
  })
  it('wiadomość z listą braków prowadzi na jedną stronę', () => {
    const i = {
      kind: 'cost_invoice',
      description: 'Orlen',
      amount: 100,
      op_date: null,
      counterparty: null,
    } as MissingItem
    expect(missingMessage([i], 'listopad 2026').body).toMatch(/\/client\/potrzebujemy/)
  })
})
