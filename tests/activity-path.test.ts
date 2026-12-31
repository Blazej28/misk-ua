import { describe, expect, it } from 'vitest'
import { normalizeActionLabel, normalizeActivityPath, normalizeTabLabel } from '@/lib/activity/path'

describe('statystyki aktywności: ścieżki i zakładki', () => {
  it('zamienia identyfikatory na :id', () => {
    expect(normalizeActivityPath('/invoices/sales/3f2b1c4d-1111-2222-3333-444455556666/edit')).toBe(
      '/invoices/sales/:id/edit',
    )
    expect(normalizeActivityPath('/hr/payroll/12')).toBe('/hr/payroll/:id')
    expect(normalizeActivityPath('/companies/comp_1700000000?tab=x')).toBe('/companies/:id')
    expect(normalizeActivityPath('/')).toBe('/')
    expect(normalizeActivityPath('/hr/employees/new')).toBe('/hr/employees/new')
    expect(normalizeActivityPath('javascript:alert(1)')).toBeNull()
  })
  it('obcina liczniki z nazw zakładek', () => {
    expect(normalizeTabLabel('  Faktury   12 ')).toBe('Faktury')
    expect(normalizeTabLabel('Do zatwierdzenia (3)')).toBe('Do zatwierdzenia')
    expect(normalizeTabLabel('PIT-11')).toBe('PIT-11')
    expect(normalizeTabLabel(null)).toBe('')
  })
  it('napisy przycisków bez danych', () => {
    expect(normalizeActionLabel(' Dodaj fakturę ')).toBe('Dodaj fakturę')
    expect(normalizeActionLabel('Eksport JPK_V7')).toBe('Eksport JPK_V7')
    expect(normalizeActionLabel('Zapłać 1 234,56 zł')).toBe('')
    expect(normalizeActionLabel('FV 2026/11/003')).toBe('')
    expect(normalizeActionLabel('jan@firma.pl')).toBe('')
    expect(normalizeActionLabel('×')).toBe('')
    expect(normalizeActionLabel('Zakładka › Podzakładka')).toBe('Zakładka › Podzakładka')
  })
})
