import { describe, expect, it } from 'vitest'
import { latestBySource, sendWarning, type DocReview } from '@/lib/reviews/core'
import { reviewTasks } from '@/lib/moj-dzien/core'

const rv = (over: Partial<DocReview>): DocReview => ({
  id: 'r1',
  company_id: 'c1',
  source: 'jpk_v7',
  source_id: 'f1',
  label: 'JPK_V7M 11.2026',
  requested_by: 'anna',
  reviewer_id: 'ewa',
  status: 'requested',
  request_note: null,
  note: null,
  created_at: '2026-12-16T08:00:00Z',
  decided_at: null,
  ...over,
})

describe('Druga para oczu', () => {
  it('latestBySource pomija odwołane i bierze najnowszą', () => {
    const m = latestBySource([
      rv({ id: 'a', status: 'changes', created_at: '2026-12-15T08:00:00Z' }),
      rv({ id: 'b', status: 'approved', created_at: '2026-12-16T08:00:00Z' }),
      rv({ id: 'c', status: 'cancelled', created_at: '2026-12-16T09:00:00Z' }),
    ])
    expect(m.get('f1')?.id).toBe('b')
  })

  it('sendWarning ostrzega tylko przy prośbie i „Do poprawy”', () => {
    expect(sendWarning(undefined)).toBeNull()
    expect(sendWarning(rv({ status: 'approved' }))).toBeNull()
    expect(sendWarning(rv({}))).toMatch(/czeka/)
    expect(sendWarning(rv({ status: 'changes', note: 'zła stawka' }))).toMatch(/zła stawka/)
  })

  it('Mój dzień: prośba u sprawdzającej, „Do poprawy” u proszącej, tylko najnowsza', () => {
    const names = new Map([['c1', 'Firma A']])
    const nameOf = (id: string) => ({ anna: 'Anna', ewa: 'Ewa' })[id] ?? null
    const req = [rv({})]
    expect(reviewTasks(req, ['ewa'], names, nameOf).map(t => t.title)).toEqual([
      'Sprawdź przed wysyłką: JPK_V7M 11.2026',
    ])
    expect(reviewTasks(req, ['anna'], names, nameOf)).toEqual([])

    const changed = [rv({ status: 'changes', note: 'popraw' })]
    const t = reviewTasks(changed, ['anna'], names, nameOf)
    expect(t[0].title).toBe('Do poprawy: JPK_V7M 11.2026')
    expect(t[0].detail).toContain('popraw')

    // ponowna prośba po poprawkach – stare „Do poprawy” znika
    const again = [
      rv({ id: 'old', status: 'changes', created_at: '2026-12-15T08:00:00Z' }),
      rv({ id: 'new', created_at: '2026-12-16T10:00:00Z' }),
    ]
    expect(reviewTasks(again, ['anna'], names, nameOf)).toEqual([])
    expect(reviewTasks(again, ['ewa'], names, nameOf)).toHaveLength(1)
  })
})
