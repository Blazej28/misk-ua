import { describe, expect, it } from 'vitest'
import { buildDecisions, evidenceOf } from '@/lib/client/decisions'
import { uncheckedSources, type TodayInput } from '@/lib/client/today'
import type { DayTask } from '@/lib/moj-dzien/core'
import { filterQuery, filterQueue, ownerOf, pageOf, parseFilter } from '@/lib/moj-dzien/queue'

const today = '2026-12-22'
const input: TodayInput = {
  missingDocs: 2,
  ksefQuestions: 1,
  taxDueDates: ['2026-12-21'],
  purchasesOverdue: 9,
  receivablesOverdue: null,
}

describe('Dziś firmy: sprawy do decyzji', () => {
  it('pilne najpierw, z terminem, kwotą, dowodem i działaniem; liczby jak w „Do zrobienia dziś”', () => {
    const d = buildDecisions(
      input,
      { taxes: { due: '2026-12-21', amount: 100, evidence: 'VAT za listopad 2026' }, purchases: { amount: 11070 } },
      today,
    )
    expect(d.map(x => x.key)).toEqual(['taxes', 'purchases', 'docs', 'ksef'])
    expect(d[0]).toMatchObject({ urgent: true, amount: 100, due: '2026-12-21', action: 'Zobacz i zapłać' })
    expect(d[1].text).toContain('9 прострочених рахунків')
    expect(d[1].href).toContain('po_terminie=1')
  })
  it('źródło z błędem jest nazwane, a nie pominięte', () => {
    expect(uncheckedSources(input)).toEqual(['борги клієнтів'])
  })
  it('dowód podaje pierwszy dokument i ile jest dalszych', () => {
    expect(evidenceOf(['FV/1', 'Alfa'], 3)).toBe('FV/1, Alfa i jeszcze 2')
    expect(evidenceOf(['FV/1', null], 1)).toBe('FV/1')
    expect(evidenceOf([null, undefined], 4)).toBeUndefined()
  })
})

const task = (n: number, x: Partial<DayTask> = {}): DayTask => ({
  key: `t${n}`,
  kind: 'ksef',
  company_id: `c${n}`,
  company_name: `Klient ${n}`,
  title: 'x',
  href: '/ksef',
  ...x,
})

describe('Dziś biura: kolejka', () => {
  const owners = { c1: { id: 'ania', name: 'Ania' } }
  const tasks = [
    task(1, { kind: 'unpaid', due: '2026-12-21' }),
    task(2, { kind: 'deadline', due: today }),
    task(3, { kind: 'deadline', due: '2026-12-29' }),
    task(4),
    task(5, { kind: 'manual', company_id: null, assignee_id: 'ola', assignee_name: 'Ola', due: '2027-02-01' }),
  ]
  const run = (q: string) => filterQueue(tasks, parseFilter(new URLSearchParams(q)), { today, owners }).map(t => t.key)

  it('filtruje po firmie, osobie, terminie, stanie i rodzaju', () => {
    expect(run('')).toHaveLength(5)
    expect(run('firma=c2')).toEqual(['t2'])
    expect(run('osoba=ania')).toEqual(['t1'])
    expect(run('osoba=ola')).toEqual(['t5'])
    expect(run('osoba=brak')).toEqual(['t2', 't3', 't4'])
    expect(run('termin=pilne')).toEqual(['t1', 't2'])
    expect(run('termin=tydzien')).toEqual(['t3'])
    expect(run('termin=bez-terminu')).toEqual(['t4'])
    expect(run('stan=klient')).toEqual(['t1'])
    expect(run('typ=deadline&termin=pilne')).toEqual(['t2'])
  })
  it('filtr przeżywa zapis w adresie, a zły parametr nie zeruje listy', () => {
    const q = 'firma=c1&osoba=ania&termin=pilne&stan=klient&typ=unpaid&strona=2'
    expect(filterQuery(parseFilter(new URLSearchParams(q)))).toBe(q)
    expect(run('termin=zmyslony&typ=nic&strona=-4')).toHaveLength(5)
  })
  it('osoba z zadania ma pierwszeństwo przed opiekunem klienta', () => {
    expect(ownerOf(task(1, { assignee_id: 'ola', assignee_name: 'Ola' }), owners)?.id).toBe('ola')
  })
  it.each([5, 20, 100, 500])('%i spraw: strony pokazują każdą sprawę raz, licznik jest pełny', n => {
    const rows = Array.from({ length: n }, (_, i) => i)
    const first = pageOf(rows, 1)
    const all = Array.from({ length: first.pages }, (_, i) => pageOf(rows, i + 1).items).flat()
    expect(all).toEqual(rows)
    expect(first.total).toBe(n)
    expect(pageOf(rows, 999).page).toBe(first.pages)
  })
})
