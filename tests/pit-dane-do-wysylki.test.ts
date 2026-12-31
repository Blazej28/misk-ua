import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AnnualFilingCard, fromFilingForm, toFilingForm } from '@/components/pit/annual-filing-card'

// Karta „Dane do wysyłki do urzędu” w Rocznych PIT
const advances = [0, 0, 1200.4, 0, 0, 800, 0, 0, 0, 0, 0, 0]
const f = toFilingForm({ firstName: 'Jan', advancesDue: advances, advancesPaid: advances, quarterly: true })
const html = (form: 'PIT-28' | 'PIT-36L' | 'PIT-36', declaredPaid: number, joint = false) =>
  renderToStaticMarkup(
    createElement(AnnualFilingCard, {
      form,
      value: f,
      onChange: () => {},
      onPaid: () => {},
      declaredPaid,
      hasOpp: false,
      joint,
      spouseIncome: 0,
      onSpouseIncome: () => {},
    }),
  )

describe('dane do wysyłki zeznania', () => {
  it('zapis i odczyt zachowują zaliczki w pełnych złotych', () => {
    const saved = fromFilingForm(f)
    expect(saved.advancesPaid).toEqual([0, 0, 1200, 0, 0, 800, 0, 0, 0, 0, 0, 0])
    expect(fromFilingForm(toFilingForm(saved))).toEqual(saved)
  })
  it('adres przy PIT-28, nie przy PIT-36L, kwartalnie cztery okresy, ostrzeżenie o różnicy wpłat', () => {
    expect(html('PIT-28', 2000)).toContain('Adres zamieszkania podatnika')
    expect(html('PIT-36L', 2000)).not.toContain('Adres zamieszkania podatnika')
    expect(html('PIT-28', 2000).match(/ kw\./g)).toHaveLength(4)
    expect(html('PIT-28', 2000)).not.toContain('różnią się')
    expect(html('PIT-28', 1500)).toContain('różnią się')
  })
  it('PIT-36: adres zawsze, dane małżonka tylko przy wspólnym rozliczeniu', () => {
    expect(html('PIT-36', 2000)).toContain('Adres zamieszkania podatnika')
    expect(html('PIT-36', 2000)).not.toContain('PESEL małżonka')
    expect(html('PIT-36', 2000, true)).toContain('PESEL małżonka')
    const spouse = { firstName: 'Anna', lastName: 'Nowak', pesel: '1', revenue: 60_000.5, costs: 0, kind: 'zlecenie' }
    const saved = fromFilingForm({ ...f, spouse: { ...spouse, revenue: '60 000,50', costs: '', kind: 'zlecenie' } })
    expect(saved.spouse).toEqual(spouse)
    expect(fromFilingForm(toFilingForm(saved))).toEqual(saved)
  })
})
