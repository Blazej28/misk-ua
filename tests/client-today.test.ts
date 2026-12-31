import { describe, expect, it } from 'vitest'
import { buildTodayItems, splitTaxDue, uncheckedSources } from '@/lib/client/today'

const none = { missingDocs: 0, ksefQuestions: 0, taxDueDates: [], purchasesOverdue: 0, receivablesOverdue: 0 }

describe('Panel klienta → „Do zrobienia dziś”', () => {
  it('nic nie czeka → pusta lista', () => {
    expect(buildTodayItems(none, '2026-12-18')).toEqual([])
  })

  it('podatek po terminie jest pilny i na górze, nawet gdy są prośby księgowej', () => {
    const items = buildTodayItems({ ...none, missingDocs: 3, taxDueDates: ['2026-12-15', '2026-12-20'] }, '2026-12-18')
    expect(items.map(i => i.key)).toEqual(['taxes', 'taxes-soon', 'docs'])
    expect(items[0]).toMatchObject({ urgent: true, text: '1 платіж податку або внеску прострочено' })
    expect(items[2].text).toBe('Бухгалтер просить 3 документи')
  })

  it('podatek w ciągu 7 dni – niepilny, dalszy termin pomijany', () => {
    const items = buildTodayItems(
      { ...none, taxDueDates: ['2026-12-20', '2026-12-25', '2027-01-20', null] },
      '2026-12-18',
    )
    expect(items).toEqual([
      expect.objectContaining({
        key: 'taxes-soon',
        urgent: false,
        text: '2 платежі податку або внеску протягом 7 днів',
      }),
    ])
    expect(buildTodayItems({ ...none, taxDueDates: ['2027-01-20'] }, '2026-12-18')).toEqual([])
  })

  it('odmiana i linki', () => {
    const items = buildTodayItems(
      { ...none, purchasesOverdue: 5, ksefQuestions: 1, receivablesOverdue: 22, missingDocs: 12 },
      '2026-12-18',
    )
    const byKey = Object.fromEntries(items.map(i => [i.key, i]))
    expect(byKey.purchases.text).toBe('5 прострочених рахунків постачальників')
    expect(byKey.purchases.href).toBe('/invoices?tab=purchases&po_terminie=1&m=all')
    expect(byKey.ksef.text).toBe('1 запитання про рахунки')
    expect(byKey.receivables.text).toBe('22 прострочені рахунки клієнтів – нагадайте про оплату')
    expect(byKey.docs.text).toBe('Бухгалтер просить 12 документів')
    expect(items[0].key).toBe('purchases')
  })

  it('UX-02: 1 zaległy VAT i 2 nadchodzące → obie liczby, każda z linkiem do swojej grupy', () => {
    const due = ['2026-12-15', '2026-12-20', '2026-12-22', '2027-01-20', null]
    const items = buildTodayItems({ ...none, taxDueDates: due }, '2026-12-18')
    expect(items.map(i => [i.text, i.href])).toEqual([
      ['1 платіж податку або внеску прострочено', '/client/potrzebujemy#po-terminie'],
      ['2 платежі податку або внеску протягом 7 днів', '/client/potrzebujemy#wkrotce'],
    ])
    const g = splitTaxDue(
      due.map(due_date => ({ due_date })),
      '2026-12-18',
    )
    expect([g.late.length, g.soon.length, g.later.length]).toEqual([1, 2, 2])
  })

  it('UX-02: awaria źródła nie jest zerem, brak uprawnienia nie jest awarią', () => {
    const input = { ...none, missingDocs: null, taxDueDates: null, purchasesOverdue: undefined }
    expect(buildTodayItems(input, '2026-12-18')).toEqual([])
    expect(uncheckedSources(input)).toEqual(['податки і внески', 'запити бухгалтера'])
    expect(uncheckedSources(none)).toEqual([])
  })
})
