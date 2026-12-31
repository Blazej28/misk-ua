import { describe, expect, it } from 'vitest'
import {
  addMonths,
  cardStatus,
  counterpartyKey,
  detectCashFlags,
  nextReviewDate,
  retentionUntil,
  riskScore,
  sigiifStage,
  type AmlCashMove,
  type CardLike,
} from '@/lib/aml/core'

const rules = { threshold: 43_000, paymentLimit: 15_000, linkedDays: 30 }
const mv = (o: Partial<AmlCashMove>): AmlCashMove => ({
  key: 'k',
  date: '2026-11-01',
  amount: 1000,
  source: 'sale',
  label: 'FV',
  counterparty: 'Klient',
  ...o,
})
const card = (o: Partial<CardLike> = {}): CardLike => ({
  identified_at: '2026-01-10',
  registry_checked_at: '2026-01-10',
  pep_checked_at: '2026-01-10',
  sanctions_checked_at: '2026-01-10',
  risk_level: 'standard',
  risk_override: null,
  next_review_at: '2028-01-10',
  relationship_end: null,
  ...o,
})

it('wniosek o dostęp do SIGIIF: okna z art. 9 (Dz.U. 2026 poz. 1801)', () => {
  expect(['2026-12-31', '2027-02-16', '2027-03-02', '2027-03-03', '2027-05-31', '2027-06-01'].map(sigiifStage)).toEqual(
    ['before', 'registered', 'registered', 'others', 'others', null],
  )
})

describe('AML – ocena ryzyka', () => {
  it('PEP, sankcje albo niejasny beneficjent = wysokie', () => {
    expect(riskScore({ answers: { pep: true } }).level).toBe('high')
    expect(riskScore({ answers: {}, sanctionsFound: true }).level).toBe('high')
    expect(riskScore({ answers: {}, anyPep: true }).level).toBe('high')
  })
  it('punkty: 0 niskie, 1–2 średnie, 3+ wysokie; znany klient obniża', () => {
    expect(riskScore({ answers: {} }).level).toBe('low')
    expect(riskScore({ answers: { cash_business: true } }).level).toBe('standard')
    expect(riskScore({ answers: { cash_business: true, known_transparent: true } }).level).toBe('low')
    expect(riskScore({ answers: { cash_business: true, unusual_behaviour: true } }).level).toBe('high')
  })
  it('przegląd co 12/24/36 miesięcy, koniec miesiąca bez przepełnienia', () => {
    expect(nextReviewDate('2026-01-31', 'high')).toBe('2027-01-31')
    expect(nextReviewDate('2026-03-15', 'low')).toBe('2029-03-15')
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(retentionUntil('2026-06-30')).toBe('2031-06-30')
  })
  it('status karty', () => {
    expect(cardStatus(null, '2026-12-13')).toBe('missing')
    expect(cardStatus(card({ pep_checked_at: null }), '2026-12-13', 'company', 1)).toBe('incomplete')
    expect(cardStatus(card(), '2026-12-13', 'company', 0)).toBe('incomplete')
    expect(cardStatus(card(), '2026-12-13', 'person', 0)).toBe('ok')
    expect(cardStatus(card({ next_review_at: '2026-12-20' }), '2026-12-13', 'company', 1)).toBe('due_soon')
    expect(cardStatus(card({ next_review_at: '2026-12-01' }), '2026-12-13', 'company', 1)).toBe('overdue')
    expect(cardStatus(card({ relationship_end: '2026-10-01' }), '2026-12-13', 'company', 1)).toBe('ended')
  })
})

describe('AML – transakcje gotówkowe', () => {
  it('pojedyncza od progu i ponad limit płatności między firmami', () => {
    const flags = detectCashFlags(
      [
        mv({ key: 'a', amount: 50_000 }),
        mv({ key: 'b', amount: -20_000, source: 'purchase', counterparty: 'Hurtownia' }),
        mv({ key: 'c', amount: 20_000, source: 'bank' }),
      ],
      rules,
    )
    expect(flags.map(f => `${f.kind}:${f.key}`).sort()).toEqual(['cash_limit:lim:b', 'cash_threshold:th:a'])
  })
  it('powiązane: ten sam kontrahent i kierunek w 30 dni, razem od progu', () => {
    const flags = detectCashFlags(
      [
        mv({ key: 'a', date: '2026-11-01', amount: 15_000, counterparty: 'ABC Sp. z o.o.' }),
        mv({ key: 'b', date: '2026-11-10', amount: 15_000, counterparty: 'ABC sp. z o. o.' }),
        mv({ key: 'c', date: '2026-11-20', amount: 15_000, counterparty: 'abc' }),
        mv({ key: 'd', date: '2026-11-21', amount: -14_000, counterparty: 'ABC' }),
        mv({ key: 'e', date: '2027-02-01', amount: 14_000, counterparty: 'ABC' }),
      ],
      rules,
    )
    const linked = flags.filter(f => f.kind === 'cash_linked')
    expect(linked).toHaveLength(1)
    expect(linked[0].amount).toBe(45_000)
    expect(linked[0].moves.map(m => m.key)).toEqual(['a', 'b', 'c'])
  })
  it('wpłaty do wpłatomatu (bank) nie łączą się w powiązane', () => {
    const flags = detectCashFlags(
      [
        mv({ key: 'a', amount: 30_000, source: 'bank', counterparty: 'WPŁATA GOTÓWKI' }),
        mv({ key: 'b', date: '2026-11-02', amount: 30_000, source: 'bank', counterparty: 'WPŁATA GOTÓWKI' }),
      ],
      rules,
    )
    expect(flags).toEqual([])
  })
  it('forma prawna nie rozdziela kontrahenta', () => {
    expect(counterpartyKey('ABC Sp. z o.o.')).toBe(counterpartyKey('abc'))
    expect(counterpartyKey('Lesk s.r.o.')).toBe('lesk')
    expect(counterpartyKey('ТОВ «Світанок»')).toBe('світанок')
  })
})
