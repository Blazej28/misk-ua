import { describe, expect, it } from 'vitest'
import { bookPrintName, periodLabel } from '@/lib/kpir/print-name'

describe('nazwa wydruku ewidencji', () => {
  it('miesiąc, zakres i rok', () => {
    expect(periodLabel(2026, 1, 1)).toBe('styczeń 26')
    expect(periodLabel(2026, 1, 10)).toBe('styczeń-październik 26')
    expect(periodLabel(2026, 1, 12)).toBe('rok 2026')
  })
  it('jak w przykładzie księgowej', () => {
    expect(bookPrintName('ewidencja', 'DOPIESZCZANIE WNĘTRZ BŁAŻEJ DĄBROWSKI', 2026, 1, 1)).toBe('Ewidencja przychodów DOPIESZCZANIE WNĘTRZ BŁAŻEJ DĄBROWSKI styczeń 26')
  })
  it('usuwa znaki niedozwolone w nazwie pliku', () => {
    expect(bookPrintName('kpir', 'A/B "Firma": sp. z o.o.', 2026, 3, 3)).toBe('KPiR A B Firma sp. z o.o. marzec 26')
  })
})
