import { describe, expect, it } from 'vitest'
import { applyLearned, decisionKeys, emailIn, learnedFor } from '@/lib/documents/doc-decisions'

const d = (keys: string[], action: string, at: string, target: string | null = null) => ({
  keys,
  action,
  target_id: target,
  created_at: at,
})

describe('doc-decisions', () => {
  it('klucze od najdokładniejszego', () => {
    expect(emailIn('Biuro WARTA <Polisy@Warta.pl>')).toBe('polisy@warta.pl')
    expect(
      decisionKeys({
        kind: 'policy',
        confident: true,
        texts: ['Polisa', 'WARTA <polisy@warta.pl>'],
        counterparty: 'TUiR Warta S.A.',
      }),
    ).toEqual(['sender:polisy@warta.pl|policy', 'party:tuir warta s a|policy', 'kind:policy'])
    expect(decisionKeys({ kind: 'other', confident: false })).toEqual([])
  })
  it('dwie zgodne decyzje = reguła, z celem', () => {
    const k = ['sender:a@b.pl|protocol', 'kind:protocol']
    const ds = [
      d(['sender:a@b.pl|protocol'], 'project', '2026-12-01', 'p1'),
      d(['sender:a@b.pl|protocol'], 'project', '2026-12-02', 'p1'),
    ]
    expect(learnedFor(k, ds)).toEqual({ action: 'project', targetId: 'p1', key: 'sender:a@b.pl|protocol' })
  })
  it('niezgodne decyzje = brak reguły; jedna decyzja = szukaj ogólniej', () => {
    const k = ['sender:a@b.pl|protocol', 'kind:protocol']
    expect(learnedFor(k, [d(k, 'project', '2026-12-01'), d(k, 'invoice', '2026-12-02')])).toBeNull()
    expect(learnedFor(k, [d(k, 'invoice', '2026-12-01'), d(['kind:protocol'], 'invoice', '2026-12-02', 'x')])).toEqual({
      action: 'invoice',
      targetId: null,
      key: 'kind:protocol',
    })
  })
  it('wyuczona akcja na początek', () => {
    const r = applyLearned({ top: ['protocol', 'invoice', 'sign'], rest: ['project', 'save'] }, ['project', 'project'])
    expect(r.top).toEqual(['project', 'protocol', 'invoice'])
    expect(r.rest).toEqual(['sign', 'save'])
    expect(applyLearned({ top: ['a' as never], rest: [] }, ['project', 'invoice']).learned).toBeNull()
  })
})
