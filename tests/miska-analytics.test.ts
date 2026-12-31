import { describe, expect, it } from 'vitest'
import {
  intentUsage,
  miskaDashboardStats,
  miskaFrequentQuestions,
  miskaPhraseStats,
  needsReview,
  personLabel,
  toResponseToImprove,
  type IntentHit,
  type MiskaRow,
} from '@/lib/si-msk/analytics'

const row = (p: Partial<MiskaRow>): MiskaRow => ({
  id: p.id ?? Math.random().toString(36).slice(2),
  company_id: 'c1',
  user_id: 'u1',
  role: 'owner',
  question: 'Ile mam VAT do zapłaty?',
  answer: 'Masz 100 zł',
  flagged: false,
  flag_reason: null,
  flag_detail: null,
  rating: null,
  comment: null,
  reviewed_at: null,
  created_at: '2026-11-20T10:00:00Z',
  companies: { name: 'Firma A' },
  users: { name: 'Jan', email: 'jan@example.com' },
  ...p,
})

describe('MiSKa analytics', () => {
  const rows = [
    row({ id: 'a', rating: -1, comment: 'zła kwota' }),
    row({ id: 'b', question: 'ile mam vat do zapłaty', user_id: 'u2', users: { name: 'Ola', email: null }, rating: 1 }),
    row({ id: 'c', question: 'Kiedy ZUS?', company_id: 'c2', flagged: true, flag_reason: 'unknown' }),
    row({
      id: 'd',
      question: 'Coś',
      answer: null,
      flagged: true,
      flag_reason: 'error',
      reviewed_at: '2026-11-21T00:00:00Z',
    }),
  ]
  const intents = new Map<string, IntentHit>([
    ['a', { intentKey: 'vat_amount_query', confidence: 80 }],
    ['b', { intentKey: 'vat_amount_query', confidence: 60 }],
    ['c', { intentKey: 'unknown_intent', confidence: 0 }],
    ['d', { intentKey: 'unknown_intent', confidence: 0 }],
  ])

  it('liczy statystyki z prawdziwych rozmów', () => {
    const s = miskaDashboardStats(rows, intents)
    expect(s.totalMessages).toBe(4)
    expect(s.aiResponses).toBe(3)
    expect(s.wrongCount).toBe(1)
    expect(s.goodCount).toBe(1)
    expect(s.commentedCount).toBe(1)
    expect(s.openIssues).toBe(2)
    expect(s.uniqueUsers).toBe(2)
    expect(s.uniqueCompanies).toBe(2)
    expect(s.referredCount).toBe(1)
    expect(s.topIntent).toBe('vat_amount_query')
    expect(s.unknownIntentCount).toBe(2)
    expect(s.aiSuccessRate).toBe(25)
    expect(s.avgConfidence).toBe(35)
  })

  it('puste dane dają zera, nie przykładowe liczby', () => {
    const s = miskaDashboardStats([], new Map())
    expect(s.totalMessages).toBe(0)
    expect(s.aiSuccessRate).toBe(0)
  })

  it('grupuje te same pytania i pokazuje, kto pytał', () => {
    const q = miskaFrequentQuestions(rows, intents, 10)
    expect(q[0].count).toBe(2)
    expect(q[0].wrongCount).toBe(1)
    expect(q[0].askers).toEqual(['Jan', 'Ola'])
    expect(q[0].relatedIntent).toBe('vat_amount_query')
  })

  it('do poprawy: łapka w dół, komentarz lub flaga, dopóki niesprawdzone', () => {
    expect(rows.filter(needsReview).map(r => r.id)).toEqual(['a', 'c'])
    const r = toResponseToImprove(rows[0], intents.get('a'))
    expect(r.userComment).toBe('zła kwota')
    expect(r.accountantFeedback).toBe('Oznaczona jako błędna')
    expect(r.userName).toBe('Jan')
  })

  it('oznacza superadmina tylko w panelu', () => {
    expect(personLabel({ role: 'super_admin', users: { name: null, email: 'x@y.pl' } })).toBe('x@y.pl (superadmin)')
  })

  it('frazy i użycie intencji', () => {
    const p = miskaPhraseStats(rows, intents, 5, new Date('2026-11-25T00:00:00Z'))
    expect(p[0].phrase).toBe('vat')
    expect(p[0].count).toBe(2)
    expect(p[0].user_count).toBe(2)
    const u = intentUsage(rows, intents)
    expect(u.vat_amount_query.usage_count).toBe(2)
    expect(u.vat_amount_query.wrong_classification_count).toBe(1)
  })
})
