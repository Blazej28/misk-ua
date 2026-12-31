import { describe, expect, it } from 'vitest'
import { addDays, dueLabel, obligationTasks, sortTasks, type DayTask, type ObligationRow } from '@/lib/moj-dzien/core'

const today = '2026-12-16'
const names = new Map([
  ['a', 'Alfa'],
  ['b', 'Beta'],
])
const ob = (o: Partial<ObligationRow>): ObligationRow => ({
  company_id: 'a',
  tax_type: 'VAT',
  amount: 100,
  paid_amount: 0,
  due_date: '2026-12-17',
  status: 'pending',
  sent_at: null,
  client_paid_at: null,
  month: '2026-11',
  ...o,
})

describe('Mój dzień', () => {
  it('niewysłane kwoty z terminem do 5 dni roboczych → jedno zadanie na firmę', () => {
    const t = obligationTasks(
      [ob({}), ob({ tax_type: 'ZUS', due_date: '2026-12-16' }), ob({ due_date: '2026-12-25' })],
      names,
      today,
    )
    expect(t).toHaveLength(1)
    expect(t[0].title).toBe('Wyślij klientowi kwoty do zapłaty: VAT, ZUS')
    expect(t[0].due).toBe('2026-12-16')
  })

  it('wysłane i niezapłacone → „Klient jeszcze nie zapłacił”; zapłacone i opłata biura pomijane', () => {
    const t = obligationTasks(
      [
        ob({ sent_at: '2026-12-10T10:00:00Z' }),
        ob({ company_id: 'b', status: 'paid' }),
        ob({ company_id: 'b', client_paid_at: '2026-12-12T10:00:00Z' }),
        ob({ company_id: 'b', tax_type: 'FEE' }),
      ],
      names,
      today,
    )
    expect(t.map(x => x.kind)).toEqual(['unpaid'])
  })

  it('kolejność: po terminie i dziś najpierw', () => {
    const mk = (key: string, due?: string): DayTask => ({
      key,
      kind: 'manual',
      company_id: null,
      company_name: null,
      title: key,
      href: null,
      due,
    })
    expect(
      sortTasks([mk('bez'), mk('jutro', '2026-12-17'), mk('wczoraj', '2026-12-15')], today).map(t => t.key),
    ).toEqual(['wczoraj', 'jutro', 'bez'])
  })

  it('etykiety terminu', () => {
    expect(dueLabel('2026-12-15', today)).toBe('po terminie')
    expect(dueLabel(today, today)).toBe('dziś')
    expect(dueLabel(addDays(today, 1), today)).toBe('jutro')
    expect(dueLabel('2026-12-20', today)).toBe('20.12')
  })
})

describe('zastępstwo na urlop', () => {
  it('zastępuję tylko w trakcie zastępstwa i bez odwołanych', async () => {
    const { coveringFor } = await import('@/lib/moj-dzien/core')
    const subs = [
      { id: '1', from_user_id: 'anna', to_user_id: 'me', date_from: '2026-12-10', date_to: '2026-12-16' },
      { id: '2', from_user_id: 'ewa', to_user_id: 'me', date_from: '2026-12-17', date_to: '2026-12-20' },
      {
        id: '3',
        from_user_id: 'ola',
        to_user_id: 'me',
        date_from: '2026-12-01',
        date_to: '2026-12-31',
        cancelled_at: 'x',
      },
      { id: '4', from_user_id: 'me', to_user_id: 'anna', date_from: '2026-12-01', date_to: '2026-12-31' },
    ]
    expect(coveringFor(subs, 'me', '2026-12-16')).toEqual(['anna'])
    expect(coveringFor(subs, 'me', '2026-12-17')).toEqual(['ewa'])
  })
})
