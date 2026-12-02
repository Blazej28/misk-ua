import { describe, expect, it } from 'vitest'
import { archiveStats, isArchived, isOurCompany, priceDiff, tenderOutcome, toCsv } from '@/lib/tenders/archive'

describe('archiwum przetargów', () => {
  it('rozpoznaje naszą firmę po nazwie bez formy prawnej i po NIP', () => {
    expect(isOurCompany('WM-TECH Sp. z o.o.', { name: 'WM-Tech spółka z ograniczoną odpowiedzialnością' })).toBe(true)
    expect(isOurCompany('Firma X, NIP 123-456-78-90', { name: 'Inna', nip: '1234567890' })).toBe(true)
    expect(isOurCompany('Star Budowa Inwestycje Sp. z o.o.', { name: 'Budimex S.A.' })).toBe(false)
  })
  it('wynik: ręczny ma pierwszeństwo, potem unieważnienie i zwycięzca', () => {
    const c = { name: 'Budimex S.A.' }
    expect(tenderOutcome('won', { result_status: null, result_winner: null }, c)).toEqual({ outcome: 'won', auto: false })
    expect(tenderOutcome(null, { result_status: 'Unieważnione', result_winner: 'X' }, c).outcome).toBe('cancelled')
    expect(tenderOutcome(null, { result_status: 'Umowa zawarta', result_winner: 'BUDIMEX SA' }, c).outcome).toBe('won')
    expect(tenderOutcome(null, { result_status: 'Umowa zawarta', result_winner: 'Inna sp. z o.o.' }, c).outcome).toBe('lost')
    expect(tenderOutcome(null, { result_status: null, result_winner: null }, c).outcome).toBe('pending')
  })
  it('do archiwum po terminie, wyniku albo ręcznym wyniku', () => {
    const now = Date.parse('2026-12-02T12:00:00Z')
    const t = { deadline_at: '2026-12-10T10:00:00Z', result_winner: null, result_status: null }
    expect(isArchived(t, null, now)).toBe(false)
    expect(isArchived({ ...t, deadline_at: '2026-12-01T10:00:00Z' }, null, now)).toBe(true)
    expect(isArchived(t, 'lost', now)).toBe(true)
    expect(isArchived({ ...t, result_winner: 'X' }, null, now)).toBe(true)
  })
  it('statystyki i różnica cen', () => {
    expect(priceDiff(110, 100)).toBe(10)
    const s = archiveStats([
      { outcome: 'won', our_price: 100, winner_price: 100 },
      { outcome: 'lost', our_price: 120, winner_price: 100 },
      { outcome: 'lost', our_price: 90, winner_price: 100 },
      { outcome: 'pending', our_price: 50, winner_price: null },
    ])
    expect(s).toMatchObject({ total: 4, won: 1, lost: 2, pending: 1, win_rate: 33.3, our_total: 360, won_total: 100, avg_diff_lost: 5 })
  })
  it('CSV dla polskiego Excela', () => {
    expect(toCsv(['a', 'b'], [['x;y', 1.5]])).toBe('﻿a;b\r\n"x;y";1,5')
  })
})
