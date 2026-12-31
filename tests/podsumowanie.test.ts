import { describe, expect, it } from 'vitest'
import { summaryMessage, summarySections, type SummaryInput } from '@/lib/podsumowanie/core'

const base: SummaryInput = {
  companyName: 'Alfa',
  month: '2026-11',
  monthLabel: 'listopad 2026',
  totals: { revenue: 10000, costs: 4000, income: 6000, vat_to_pay: 1380, income_tax: 720, income_tax_label: 'PIT' },
  obligations: [
    { tax_type: 'ZUS', amount: 1800, paid_amount: 0, due_date: '2026-12-20', account_number: '12 3456', paid: false },
    { tax_type: 'VAT', amount: 1380, paid_amount: 380, due_date: '2026-12-25', account_number: null, paid: false },
    { tax_type: 'PIT', amount: 720, paid_amount: 0, due_date: '2026-12-20', account_number: null, paid: true },
  ],
  missing: [{ description: 'Faktura za telefon', amount: 99.9 }],
  closed: false,
}

describe('podsumowanie miesiąca dla klienta', () => {
  it('liczy do zapłaty bez zapłaconych i z częściową wpłatą', () => {
    const s = summarySections(base)
    expect(s.toPay.map(t => t.label)).toEqual(['ZUS', 'VAT'])
    expect(s.total).toBe(2800)
    expect(s.paid.map(p => p.label)).toEqual(['Zaliczka na podatek dochodowy (PIT)'])
    expect(s.toPay[0].note).toContain('termin 20.12.2026')
    expect(s.toPay[0].note).toContain('rachunek 12 3456')
  })

  it('wiadomość: temat, braki, link do druku i uwaga o niezamkniętym miesiącu', () => {
    const m = summaryMessage(base, 'https://x/p')
    expect(m.subject).toBe('Podsumowanie miesiąca: listopad 2026')
    expect(m.body).toContain('Faktura za telefon')
    expect(m.body).toContain('https://x/p')
    expect(m.body).toContain('nie jest jeszcze zamknięty')
  })

  it('wszystko zapłacone', () => {
    const m = summaryMessage(
      { ...base, closed: true, missing: [], obligations: base.obligations.map(o => ({ ...o, paid: true })) },
      'u',
    )
    expect(m.body).toContain('Wszystkie podatki i składki za ten miesiąc są zapłacone')
    expect(m.body).not.toContain('nie jest jeszcze zamknięty')
  })
})

describe('raport właściciela w skrócie (ownerReport)', () => {
  it('4 liczby: wynik, do zapłaty, pieniądze, należności', async () => {
    const { ownerReport } = await import('@/lib/podsumowanie/core')
    const r = ownerReport({
      ...base,
      cash: { total: 50000, at: '2026-12-16' },
      receivables: { total: 12000, count: 3, overdueTotal: 0, overdueCount: 0 },
    })
    expect(r.numbers.map(n => n.key)).toEqual(['result', 'taxes', 'cash', 'receivables'])
    expect(r.numbers[1].note).toBe('najbliższy termin 20.12.2026')
    expect(r.numbers[2].note).toBe('stan na 16.12.2026')
    expect(r.numbers[3].note).toBe('nic po terminie')
    // jest brak dokumentu, nic pilniejszego → rada o brakach
    expect(r.advice).toContain('Dośli 1 brakujący dokument')
  })
  it('rada: najpierw za mało pieniędzy na podatki, potem zaległości klientów', async () => {
    const { ownerReport } = await import('@/lib/podsumowanie/core')
    const low = ownerReport({
      ...base,
      cash: { total: 1000, at: null },
      receivables: { total: 5000, count: 2, overdueTotal: 5000, overdueCount: 2 },
    })
    expect(low.advice).toContain('Na rachunkach jest')
    expect(low.numbers.find(n => n.key === 'cash')?.tone).toBe('warn')
    const overdue = ownerReport({
      ...base,
      cash: null,
      receivables: { total: 5000, count: 2, overdueTotal: 5000, overdueCount: 2 },
    })
    expect(overdue.numbers.map(n => n.key)).toEqual(['result', 'taxes', 'receivables'])
    expect(overdue.advice).toContain('2 faktury po terminie')
  })
  it('wszystko w porządku i wiadomość z blokiem „W skrócie”', async () => {
    const { ownerReport } = await import('@/lib/podsumowanie/core')
    const ok = {
      ...base,
      missing: [],
      obligations: base.obligations.map(o => ({ ...o, paid: true })),
      receivables: { total: 0, count: 0, overdueTotal: 0, overdueCount: 0 },
    }
    expect(ownerReport(ok).advice).toContain('Wszystko w porządku')
    const m = summaryMessage(ok, 'u')
    expect(m.body).toContain('W skrócie:')
    expect(m.body).toContain('Rada: Wszystko w porządku')
    expect(m.body).not.toContain('Pieniądze na rachunkach')
  })
})
