import { describe, it, expect } from 'vitest'
import { historyCsv, purchaseEvents, salesEvents } from '@/lib/audit/history'

const name = (id: unknown) => (id === 'u1' ? 'Anna' : id === 'u2' ? 'Ola' : '')

describe('Historia do kontroli', () => {
  it('zdarzenia zakupu z KSeF', () => {
    const ev = purchaseEvents(
      {
        subject_type: 'Subject2',
        invoice_number: 'FV/1',
        ksef_number: 'K1',
        issue_date: '2026-11-03',
        seller_name: 'Hurtownia',
        gross_amount: 123,
        imported_at: '2026-11-04T06:00:00Z',
        review_status: 'accepted',
        reviewed_at: '2026-11-05T10:00:00Z',
        reviewed_by: 'u1',
        booking_type: 'cost',
        booked_at: '2026-11-06T10:00:00Z',
        booked_by: 'u2',
        booking_date: '2026-11-03',
        payment_status: 'paid',
        paid_at: '2026-11-10',
      },
      name,
    )
    expect(ev.map(e => e.action)).toEqual([
      'Pobrana z KSeF',
      'Status: Zaakceptowana',
      'Zaksięgowana jako koszt w 11.2026',
      'Zapłacona',
    ])
    expect(ev[1].who).toBe('Anna')
    expect(ev[2].who).toBe('Ola')
  })
  it('zdarzenia sprzedaży i CSV', () => {
    const ev = salesEvents(
      {
        number: 'FS/2',
        issue_date: '2026-11-02',
        buyer_name: 'Klient; S.A.',
        gross_total: 50,
        status: 'issued',
        created_at: '2026-11-02T08:00:00Z',
        created_by: 'u1',
        issued_by: 'u1',
        ksef_accepted_at: '2026-11-02T08:05:00Z',
      },
      name,
    )
    expect(ev.map(e => e.action)).toEqual(['Utworzona w aplikacji', 'Wystawiona', 'Przyjęta w KSeF'])
    const csv = historyCsv(ev)
    expect(csv.startsWith('﻿Data zdarzenia;Zdarzenie;Kto')).toBe(true)
    expect(csv).toContain('"Klient; S.A."')
    expect(csv).toContain('50,00')
  })
})
