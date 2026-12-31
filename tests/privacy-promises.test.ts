import { describe, expect, it } from 'vitest'
import { parseOptOut } from '@/lib/activity/opt-out'
import { ANNEX1_DRAFT_PREFIX, clearAnnex1Drafts } from '@/lib/hr/legalization/annex1-drafts'

function fakeStorage(entries: Record<string, string>): Storage {
  const m = new Map(Object.entries(entries))
  return {
    get length() {
      return m.size
    },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: k => void m.delete(k),
    clear: () => m.clear(),
  }
}

describe('obietnice z polityki prywatności', () => {
  it('wylogowanie kasuje wszystkie poprawki Załącznika nr 1 i nic więcej', () => {
    const s = fakeStorage({ [`${ANNEX1_DRAFT_PREFIX}1`]: '{}', theme: 'dark', [`${ANNEX1_DRAFT_PREFIX}2`]: '{}' })
    clearAnnex1Drafts(s)
    expect(s.length).toBe(1)
    expect(s.getItem('theme')).toBe('dark')
  })

  it('lista sprzeciwów: poprawna, pusta i uszkodzona', () => {
    expect(parseOptOut('["a","b",3]')).toEqual(new Set(['a', 'b']))
    expect(parseOptOut(null).size).toBe(0)
    expect(parseOptOut('{zepsute').size).toBe(0)
  })
})
