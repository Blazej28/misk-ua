import { describe, expect, it } from 'vitest'
import { personDays, projectPath, suggestShares, treeOrder } from '@/lib/projects/parts-core'

const all = [
  { id: 'n', name: 'Nocleg Łódź', parent_id: 't' },
  { id: 'g', name: 'Inny projekt', parent_id: null },
  { id: 't', name: 'Agencja', parent_id: null },
  { id: 'b', name: 'Budowa Radom', parent_id: 't' },
  { id: 'x', name: 'Bez nadrzędnego', parent_id: 'nie-ma' },
]

describe('części projektu', () => {
  it('nazwa z projektem nadrzędnym i kolejność listy', () => {
    expect(projectPath(all[3], all)).toBe('Agencja → Budowa Radom')
    expect(projectPath(all[4], all)).toBe('Bez nadrzędnego')
    expect(treeOrder(all).map(r => [r.row.id, r.isPart, r.parts.length])).toEqual([
      ['g', false, 0],
      ['t', false, 2],
      ['b', true, 0],
      ['n', true, 0],
      ['x', false, 0],
    ])
  })
  it('osobodni tylko z wybranego miesiąca', () => {
    expect(personDays([{ start: '2026-01-01', end: null }], '2026-02')).toBe(28)
    expect(
      personDays(
        [
          { start: '2026-02-27', end: '2026-03-05' },
          { start: '2026-03-01', end: '2026-03-10' },
        ],
        '2026-02',
      ),
    ).toBe(2)
  })
  it('podział po równo i według ludzi co do grosza', () => {
    const parts = [
      { id: 'a', periods: [{ start: '2026-02-01', end: null }] },
      { id: 'b', periods: [{ start: '2026-02-01', end: '2026-02-14' }] },
      { id: 'c', periods: [] },
    ]
    const equal = suggestShares(100, parts, 'equal', '2026-02')
    expect(Object.values(equal).reduce((s, v) => s + v, 0)).toBeCloseTo(100, 2)
    expect(suggestShares(300, parts, 'people', '2026-02')).toEqual({ a: 200, b: 100, c: 0 })
  })
})
