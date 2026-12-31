import { describe, expect, it } from 'vitest'
import { checkKsefSkipReason, ksefSkipNeedsReason } from '@/lib/ksef/skip-reason'

// od 1.01.2027 „Nie wysyłaj do KSeF” tylko z powodem
describe('powód pominięcia KSeF', () => {
  it('faktura z 2027 bez powodu → błąd', () => {
    expect(ksefSkipNeedsReason('2027-01-01')).toBe(true)
    expect(checkKsefSkipReason('2027-01-04', '').error).toMatch(/podaj powód/)
    expect(checkKsefSkipReason('2027-01-04', '  ab ').error).not.toBeNull()
    expect(checkKsefSkipReason('2027-01-04', undefined).error).not.toBeNull()
  })

  it('faktura z 2027 z powodem → zapisany oczyszczony powód', () => {
    expect(checkKsefSkipReason('2027-02-10', '  faktura   archiwalna z innego programu ')).toEqual({
      reason: 'faktura archiwalna z innego programu',
      error: null,
    })
    expect(checkKsefSkipReason('2027-02-10', 'x'.repeat(900)).reason).toHaveLength(500)
  })

  it('faktura z 2026 – powód opcjonalny', () => {
    expect(ksefSkipNeedsReason('2026-12-31')).toBe(false)
    expect(checkKsefSkipReason('2026-12-31', '')).toEqual({ reason: null, error: null })
    expect(checkKsefSkipReason(null, undefined)).toEqual({ reason: null, error: null })
  })

  it('faktura dla konsumenta z 2027 (art. 106ga ust. 2 pkt 4) – powód opcjonalny', () => {
    expect(ksefSkipNeedsReason('2027-01-04', true)).toBe(false)
    expect(checkKsefSkipReason('2027-01-04', '', true)).toEqual({ reason: null, error: null })
  })
})
