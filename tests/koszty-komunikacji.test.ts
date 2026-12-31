import { describe, expect, it } from 'vitest'
import { buildCommunicationCosts, costKind, type UsageRow } from '@/lib/billing/communication-costs-core'
import { costUsd, pricedModel } from '@/lib/si-msk/pricing'

// Raport „Koszty komunikacji”: kto ile wysłał i ile to kosztuje
const row = (r: Partial<UsageRow>): UsageRow => ({
  company_id: 'A',
  person: 'u1',
  person_name: 'Anna',
  kind: 'wa_text',
  model: null,
  quantity: 1,
  usd: 0,
  tokens_in: 0,
  tokens_out: 0,
  cache_read: 0,
  cache_write: 0,
  amount: 0,
  currency: null,
  ...r,
})
const build = (rows: UsageRow[], previous: UsageRow[] = []) =>
  buildCommunicationCosts({
    month: '2026-12',
    rows,
    previous,
    usdPln: 4,
    fx: { PLN: 1, EUR: 4.3 },
    companyNames: new Map([['A', 'Alfa']]),
  })

describe('koszty komunikacji', () => {
  it('rodzaje z bazy trafiają do właściwych pozycji raportu', () => {
    expect(costKind('ai:photos')).toBe('photos')
    expect(costKind('ai:invoices')).toBe('documents')
    expect(costKind('ai:app_voice')).toBe('voice')
    expect(costKind('ai:kompendium-przepisow')).toBe('platform')
    expect(costKind('ai:offers')).toBe('other')
    expect(costKind('client_sms')).toBe('clients')
  })

  it('osoba: co wysłała, ile dostała i pełny koszt; suma osób = suma firm = suma rodzajów', () => {
    const r = build([
      row({ quantity: 5 }),
      row({ kind: 'wa_photo', quantity: 3 }),
      row({ kind: 'ai:photos', quantity: 3, usd: 0.003 }),
      row({ kind: 'wa_reply', quantity: 10 }),
      row({ kind: 'ask_app', quantity: 2, usd: 0.34 }),
      row({ kind: 'client_sms', quantity: 4, amount: 0.4, currency: 'PLN', person: null }),
    ])
    const anna = r.people.find(p => p.key === 'u1')!
    expect(anna.sent).toBe(10)
    expect(anna.companies).toEqual(['Alfa'])
    expect(anna.cells.photos).toEqual({ count: 3, sent: 3, pln: 0.012 })
    expect(anna.pln).toBeCloseTo(0.012 + 10 * 0.0122 * 4 + 1.36, 6)
    expect(r.total_pln).toBeCloseTo(anna.pln + 0.4, 6)
    expect(r.companies[0].pln).toBeCloseTo(r.total_pln, 6)
    // 10 odpowiedzi mieści się w bezpłatnej puli Meta
    expect(r.real_pln).toBeCloseTo(0.012 + 1.36 + 0.4, 6)
  })

  it('bezpłatna pula Meta to najwyżej 1000 odpowiedzi w miesiącu', () => {
    const r = build([row({ kind: 'wa_reply', quantity: 1500 })])
    expect(r.replies).toMatchObject({ sent: 1500, free: 1000 })
    expect(r.real_pln).toBeCloseTo(500 * 0.0122 * 4, 6)
  })

  it('starsze użycia bez zapisanego kosztu wycenia z tokenów; model bez ceny zgłasza', () => {
    const r = build([row({ kind: 'ai:documents', model: 'anthropic/claude-haiku-5.5', usd: 0.001, tokens_in: 1e6 })])
    expect(r.total_pln).toBeCloseTo((0.001 + 0.1) * 4, 6)
    expect(r.unpriced).toBe(false)
    expect(build([row({ kind: 'ai:documents', model: 'x', tokens_in: 5 })]).unpriced).toBe(true)
  })

  it('głosówki liczymy po cenie wejścia audio', () => {
    const m = 'google/gemini-2.5-flash'
    expect(costUsd(pricedModel(m, 'whatsapp_voice'), 1e6, 0)).toBe(1)
    expect(costUsd(pricedModel(m, 'wa_voice'), 1e6, 0)).toBe(1)
    expect(costUsd(pricedModel(m, 'kompendium-przepisow'), 1e6, 0)).toBe(0.3)
  })

  it('nieznany numer jest skrócony', () => {
    expect(build([row({ person: 'tel:48600100200', person_name: null })]).people[0].name).toBe(
      'numer spoza MiSK •••200',
    )
  })
})
