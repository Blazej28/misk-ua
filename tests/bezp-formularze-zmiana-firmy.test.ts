/**
 * Audyt 29.12.2026 SEC-03 i SEC-04: po zmianie firmy w górnym pasku kwoty (Rozliczenie miesiąca) i dane osobowe
 * (PIT roczne) poprzedniego klienta zostawały w formularzu, a zapis szedł już do nowej firmy.
 * Zachowanie w przeglądarce sprawdza e2e/zmiana-firmy-formularze.spec.ts; tu pilnujemy, że zabezpieczenie nie zniknie.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(`app/(dashboard)/${p}/page.tsx`, 'utf8')

describe('formularze firmowe nie przenoszą danych między firmami', () => {
  it.each([
    ['rozliczenie', '<SettlementView key={activeCompany?.id'],
    ['pit-roczne', '<AnnualPitView key={activeCompany?.id'],
  ])('%s: widok ma key = firma, spóźniona odpowiedź jest pomijana', (page, keyed) => {
    const src = read(page)
    expect(src).toContain(keyed)
    expect(src).toContain('if (seq !== loadSeq.current) return')
  })

  it('rozliczenie: dane innego miesiąca nie są pokazywane ani zapisywane', () => {
    expect(read('rozliczenie')).toContain('const data = loaded?.month === month ? loaded : null')
  })

  it('pit-roczne: zmiana firmy pyta o niezapisane zeznanie', () => {
    expect(read('pit-roczne')).toContain('watchUnsaved(')
  })
})
