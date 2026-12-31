import { describe, expect, it } from 'vitest'
import {
  alertFacts,
  alertText,
  askClientText,
  counterpartyKey,
  detectAlerts,
  newInvoiceHref,
  shiftMonth,
  type CzuwanieDoc,
} from '@/lib/czuwanie/core'

const sale = (nip: string, name: string, date: string, gross = 1000): CzuwanieDoc => ({
  kind: 'sale',
  nip,
  name,
  date,
  gross,
})
const cost = (nip: string, name: string, date: string, gross = 100): CzuwanieDoc => ({
  kind: 'cost',
  nip,
  name,
  date,
  gross,
})
const many = (n: number, f: (i: number) => CzuwanieDoc) => Array.from({ length: n }, (_, i) => f(i))

describe('MiSKa proponuje', () => {
  it('liczy miesiące i klucze kontrahentów', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-11', 2)).toBe('2027-01')
    expect(counterpartyKey('525-000-00-01', 'X')).toBe('nip:5250000001')
    expect(counterpartyKey(null, 'ABC Sp. z o.o.')).toBe('nazwa:abc')
  })

  it('zgłasza brak faktury dla stałego odbiorcy, a stałego dostawcy (koszty) nie pilnuje', () => {
    const docs = [
      ...['2026-07', '2026-08', '2026-09', '2026-10'].map(m => sale('1111111111', 'Budmax', `${m}-28`)),
      ...['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map(m => sale('2222222222', 'Stały OK', `${m}-10`)),
      ...['2026-08', '2026-09', '2026-10'].map(m => cost('3333333333', 'Orange Polska', `${m}-05`, 120)),
      // jednorazowy odbiorca – bez alertu
      sale('4444444444', 'Jednorazowy', '2026-09-01'),
    ]
    const alerts = detectAlerts(docs, '2026-11', '2026-12-16')
    expect(alerts.map(a => [a.kind, a.name, a.type])).toEqual([['sale', 'Budmax', 'missing']])
    expect(alertText(alerts[0])).toBe('Budmax: brak faktury, zwykle ok. 1\u00a0000\u00a0грн, ok. 28. dnia miesiąca')
  })

  it('zgłasza wyraźny spadek liczby faktur (14 → 2)', () => {
    const docs = [
      ...['2026-08', '2026-09', '2026-10'].flatMap(m =>
        many(14, i => sale('1111111111', 'Budmax', `${m}-${String(i + 1).padStart(2, '0')}`)),
      ),
      sale('1111111111', 'Budmax', '2026-11-03'),
      sale('1111111111', 'Budmax', '2026-11-04'),
    ]
    const [a] = detectAlerts(docs, '2026-11', '2026-12-16')
    expect(a.type).toBe('drop')
    expect(alertText(a)).toBe('Budmax: 2 z ok. 14 faktur, mniej o ok. 12\u00a0000\u00a0грн')
  })

  it('w trwającym miesiącu czeka do zwykłego dnia + 5 dni i nie zgłasza spadku', () => {
    const docs = ['2026-09', '2026-10', '2026-11'].map(m => sale('3333333333', 'Kowalski', `${m}-05`))
    expect(detectAlerts(docs, '2026-12', '2026-12-10')).toEqual([])
    expect(detectAlerts(docs, '2026-12', '2026-12-11')).toHaveLength(1)
    // faktury kosztowe nigdy nie dają alertu
    const costs = ['2026-09', '2026-10', '2026-11'].map(m => cost('3333333333', 'Orange', `${m}-05`))
    expect(detectAlerts(costs, '2026-12', '2026-12-28')).toEqual([])
  })

  it('pomija współpracę zakończoną dawno i wyciszone alerty', () => {
    const old = ['2026-06', '2026-07', '2026-08'].map(m => sale('1111111111', 'Stary', `${m}-10`))
    expect(detectAlerts(old, '2026-11', '2026-12-16')).toEqual([])
    const docs = ['2026-08', '2026-09', '2026-10'].map(m => sale('1111111111', 'Budmax', `${m}-10`))
    expect(detectAlerts(docs, '2026-11', '2026-12-16', new Set(['sale|nip:1111111111']))).toEqual([])
  })

  it('pasek miesięcy, brakująca kwota i kopia ostatniej faktury', () => {
    const docs = ['2026-08', '2026-09', '2026-10'].map((m, i) => ({
      ...sale('1111111111', 'Budmax', `${m}-10`),
      ref: i < 2 ? { id: `f${i}`, source: 'app' as const } : undefined,
    }))
    const [a] = detectAlerts(docs, '2026-11', '2026-12-16')
    expect(a.history.map(h => h.count)).toEqual([0, 1, 1, 1, 0])
    expect(a.missingGross).toBe(1000)
    expect(newInvoiceHref(a)).toBe('/invoices/new?kopia=f1')
    expect(newInvoiceHref({ ...a, last: { id: 'k', source: 'ksef' } })).toBe('/invoices/new?kopia=k&zrodlo=ksef')
    expect(newInvoiceHref({ ...a, last: null })).toBe('/invoices/new?nabywca=1111111111')
    expect(alertFacts({ ...a, usualGross: 0 })).toBe('ok. 10. dnia miesiąca')
    expect(alertFacts({ ...a, usualCount: 3 })).toBe('zwykle 3 faktury, ok. 1\u00a0000\u00a0грн, ok. 10. dnia miesiąca')
  })

  it('pytanie do klienta wymienia alerty', () => {
    const docs = ['2026-08', '2026-09', '2026-10'].map(m => sale('1111111111', 'Budmax', `${m}-10`))
    const q = askClientText(detectAlerts(docs, '2026-11', '2026-12-16'), 'listopad 2026')
    expect(q.subject).toBe('Czy coś się zmieniło? Faktury za listopad 2026')
    expect(q.body).toContain('• Budmax: brak faktury, zwykle ok.')
  })
})
