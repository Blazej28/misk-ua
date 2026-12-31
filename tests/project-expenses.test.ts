import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/lib/modules/server', () => ({ retentionEnabled: async () => false }))

import { expenseFields, expenseTotals, projectFields } from '@/lib/invoicing/projects'

describe('wydatki projektów poza księgami', () => {
  it('czyta kwotę z przecinkiem i spacjami, formę płatności i datę', () => {
    expect(
      expenseFields({
        title: 'Zakup nieruchomości',
        amount: '400 000,00',
        payment_method: 'cash',
        expense_date: '2026-12-03',
      }),
    ).toEqual({
      title: 'Zakup nieruchomości',
      amount: 400000,
      expense_date: '2026-12-03',
      contractor: null,
      payment_method: 'cash',
      notes: null,
    })
  })
  it('odrzuca wydatek bez opisu albo kwoty', () => {
    expect(expenseFields({ title: '', amount: '10' })).toBeNull()
    expect(expenseFields({ title: 'x', amount: '' })).toBeNull()
    expect(expenseFields({ title: 'x', amount: '-5' })).toBeNull()
  })
  it('nieznana forma płatności = brak', () => {
    expect(expenseFields({ title: 'x', amount: 1, payment_method: 'bitcoin' })?.payment_method).toBeNull()
  })
  it('sumuje wydatki', () => {
    expect(expenseTotals([{ amount: 400000 }, { amount: 3980 }, { amount: 5000 }])).toEqual({ count: 3, total: 408980 })
  })
  it('flaga poza księgami tylko przy true', () => {
    expect(projectFields({ name: 'Gwarków 8', off_books: true }).off_books).toBe(true)
    expect(projectFields({ name: 'X' }).off_books).toBe(false)
  })
})
