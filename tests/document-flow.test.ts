import { describe, expect, it } from 'vitest'
import {
  canSetFlowStatus,
  countByStatus,
  docFlowStatus,
  flowSourceOf,
  isFlowReviewer,
  ksefFlowStatus,
  ksefReviewFor,
} from '@/lib/documents/flow'

describe('przepływ dokumentów klient → księgowa', () => {
  it('status faktury z KSeF: księgowanie wygrywa, potem przegląd', () => {
    expect(ksefFlowStatus({ review_status: 'new', booking_type: 'none' })).toBe('received')
    expect(ksefFlowStatus({ review_status: 'new', booking_type: 'none', photo_review_status: 'pending' })).toBe(
      'to_verify',
    )
    expect(ksefFlowStatus({ review_status: 'accepted', booking_type: 'none' })).toBe('approved')
    expect(ksefFlowStatus({ review_status: 'accepted', booking_type: 'cost' })).toBe('booked')
    expect(ksefFlowStatus({ review_status: 'to_clarify', booking_type: 'none' })).toBe('to_clarify')
    expect(ksefFlowStatus({ review_status: 'rejected', booking_type: 'cost' })).toBe('rejected')
    expect(ksefFlowStatus({ review_status: 'accepted', booking_type: 'none', booked_at: '2026-12-07T10:00:00Z' })).toBe(
      'booked',
    )
  })

  it('dokument z panelu / WhatsApp: stare statusy i ostrzeżenie AI', () => {
    expect(docFlowStatus({ status: 'received' })).toBe('received')
    expect(docFlowStatus({ status: 'received', verification_status: 'to_verify' })).toBe('to_verify')
    expect(docFlowStatus({ status: 'ai_processing' })).toBe('received')
    expect(docFlowStatus({ status: 'needs_approval' })).toBe('to_verify')
    expect(docFlowStatus({ status: 'approved', verification_status: 'to_verify' })).toBe('approved')
    expect(docFlowStatus({ status: null })).toBe('received')
  })

  it('dokument powiązany z fakturą z KSeF ma jej status (synchronizacja), odrzucenie zostaje', () => {
    const ksef = { review_status: 'accepted', booking_type: 'cost' }
    expect(docFlowStatus({ status: 'received', ksef_invoice_id: 'k1' }, ksef)).toBe('booked')
    expect(docFlowStatus({ status: 'rejected', ksef_invoice_id: 'k1' }, ksef)).toBe('rejected')
    // brak danych faktury (np. stara baza) → status z dokumentu
    expect(docFlowStatus({ status: 'to_clarify', ksef_invoice_id: 'k1' }, null)).toBe('to_clarify')
  })

  it('zapis do faktury z KSeF', () => {
    expect(ksefReviewFor('approved')).toBe('accepted')
    expect(ksefReviewFor('to_clarify')).toBe('to_clarify')
    expect(ksefReviewFor('received')).toBe('new')
    expect(ksefReviewFor('booked')).toBeNull()
  })

  it('kto może zmienić status', () => {
    expect(isFlowReviewer('accountant', false)).toBe(true)
    expect(isFlowReviewer('accountant_admin', false)).toBe(true)
    expect(isFlowReviewer('company_owner', false)).toBe(false)
    expect(isFlowReviewer(null, true)).toBe(true)
    // księgowa
    expect(canSetFlowStatus({ reviewer: true, current: 'received', next: 'approved', kind: 'document' }).ok).toBe(true)
    expect(canSetFlowStatus({ reviewer: true, current: 'approved', next: 'booked', kind: 'ksef' })).toEqual({
      ok: false,
      reason: 'booked_in_books',
    })
    expect(canSetFlowStatus({ reviewer: true, current: 'booked', next: 'approved', kind: 'ksef' })).toEqual({
      ok: false,
      reason: 'booked_in_books',
    })
    // SK / UA: bez księgowania na karcie faktury – księgowa ustawia „Zaksięgowany” ręcznie
    expect(
      canSetFlowStatus({ reviewer: true, current: 'approved', next: 'booked', kind: 'ksef', manualKsefBooking: true })
        .ok,
    ).toBe(true)
    expect(
      canSetFlowStatus({ reviewer: false, current: 'approved', next: 'booked', kind: 'ksef', manualKsefBooking: true })
        .ok,
    ).toBe(false)
    // klient: tylko odpowiedź na pytanie i odrzucenie własnego dokumentu
    expect(canSetFlowStatus({ reviewer: false, current: 'to_clarify', next: 'to_verify', kind: 'document' }).ok).toBe(
      true,
    )
    expect(canSetFlowStatus({ reviewer: false, current: 'received', next: 'approved', kind: 'document' })).toEqual({
      ok: false,
      reason: 'only_accountant',
    })
    expect(canSetFlowStatus({ reviewer: false, current: 'received', next: 'rejected', kind: 'document' }).ok).toBe(true)
    expect(canSetFlowStatus({ reviewer: false, current: 'received', next: 'rejected', kind: 'ksef' }).ok).toBe(false)
    expect(canSetFlowStatus({ reviewer: true, current: 'approved', next: 'approved', kind: 'document' })).toEqual({
      ok: false,
      reason: 'same',
    })
  })

  it('źródła i liczniki', () => {
    expect(flowSourceOf(null)).toBe('upload')
    expect(flowSourceOf('whatsapp')).toBe('whatsapp')
    expect(flowSourceOf('email')).toBe('email')
    expect(flowSourceOf('api')).toBe('other')
    const c = countByStatus([{ status: 'received' }, { status: 'to_clarify' }, { status: 'booked' }])
    expect(c.open).toBe(2)
    expect(c.all).toBe(3)
    expect(c.booked).toBe(1)
  })
})
