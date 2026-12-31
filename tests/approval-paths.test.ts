import { describe, it, expect } from 'vitest'
import {
  canActOnStep,
  cleanSteps,
  matchPath,
  nextState,
  approvalShortLabel,
  type ApprovalPath,
} from '@/lib/approvals/core'

const base = (o: Partial<ApprovalPath>): ApprovalPath => ({
  id: 'p',
  company_id: 'c',
  kind: 'purchase',
  name: 'x',
  min_amount: null,
  max_amount: null,
  category_id: null,
  steps: [{ name: 'Etap 1', approver_ids: ['u1'] }],
  active: true,
  created_at: '2026-12-01',
  ...o,
})

describe('ścieżki akceptacji', () => {
  it('wybiera ścieżkę z wyższym progiem kwoty', () => {
    const all = base({ id: 'all' })
    const big = base({
      id: 'big',
      min_amount: 5000,
      steps: [
        { name: 'A', approver_ids: ['u1'] },
        { name: 'B', approver_ids: ['u2'] },
      ],
    })
    expect(matchPath([all, big], { gross: 6000 })?.id).toBe('big')
    expect(matchPath([all, big], { gross: 100 })?.id).toBe('all')
  })
  it('ścieżka z kategorią ma pierwszeństwo, a nieaktywna jest pomijana', () => {
    const cat = base({ id: 'cat', category_id: 'k1' })
    const off = base({ id: 'off', active: false, min_amount: 1 })
    expect(matchPath([base({ id: 'all' }), cat, off], { gross: 10, category_id: 'k1' })?.id).toBe('cat')
    expect(matchPath([cat, off], { gross: 10, category_id: 'k2' })).toBeNull()
  })
  it('przechodzi przez etapy do akceptacji końcowej', () => {
    const p = base({
      steps: [
        { name: 'A', approver_ids: ['u1'] },
        { name: 'B', approver_ids: ['u2'] },
      ],
    })
    expect(nextState(p, 0, 'approve')).toEqual({ status: 'pending', step: 1 })
    expect(nextState(p, 1, 'approve')).toEqual({ status: 'approved', step: 1 })
    expect(nextState(p, 0, 'reject')).toEqual({ status: 'rejected', step: 0 })
  })
  it('decyduje akceptujący etapu albo administrator', () => {
    const p = base({
      steps: [
        { name: 'A', approver_ids: ['u1'] },
        { name: 'B', approver_ids: ['u2'] },
      ],
    })
    expect(canActOnStep(p, 1, 'u2', false)).toBe(true)
    expect(canActOnStep(p, 1, 'u1', false)).toBe(false)
    expect(canActOnStep(p, 1, 'u1', true)).toBe(true)
  })
  it('czyści etapy z formularza', () => {
    expect(
      cleanSteps([
        { name: ' ', approver_ids: ['a', 'a'] },
        { name: 'X', approver_ids: [] },
      ]),
    ).toEqual([{ name: 'Etap 1', approver_ids: ['a'] }])
  })
  it('opis na liście', () => {
    expect(approvalShortLabel('pending', 0, 2)).toBe('Akceptacja 1/2')
    expect(approvalShortLabel('pending', 0, 1)).toBe('Do akceptacji')
    expect(approvalShortLabel(null, null, null)).toBeNull()
  })
})
