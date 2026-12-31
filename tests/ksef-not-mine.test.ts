import { describe, expect, it } from 'vitest'
import {
  abuseJustification,
  canReportNotMine,
  confirmUpdate,
  reportUpdate,
  sellerLetter,
  shouldAskOwn,
  withdrawUpdate,
} from '@/lib/ksef/not-mine-core'
import { otherPaidDate } from '@/lib/invoicing/paid-on-spot-core'
import { groupForBulkBooking, type UnbookedInvoice } from '@/lib/ksef/office-unbooked-core'

const NOW = '2026-12-23T10:00:00.000Z'
const opts = {
  reason: 'private' as const,
  note: 'bilet',
  userId: 'u1',
  userName: 'Osoba Próbna',
  byAccountant: false,
  bankPaid: false,
  now: NOW,
}
const inv = { review_status: 'accepted', booking_type: 'none', refund_status: 'to_refund', refund_to: 'u:u1' }
const letterInv = {
  invoice_number: 'FV 1/12/2026',
  ksef_number: 'K-1',
  issue_date: '2026-12-01',
  seller_name: 'Kolej Próbna',
  seller_nip: '1234563218',
  gross_amount: 123,
  currency: 'PLN',
}

describe('zgłoszenie „To nie moja faktura”', () => {
  it('niezaksięgowana: od razu odrzucona, bez zwrotu dla pracownika, czeka na księgową', () => {
    expect(reportUpdate(inv, opts)).toMatchObject({
      review_status: 'rejected',
      refund_status: null,
      not_mine_reason: 'private',
      not_mine_confirmed_at: null,
    })
  })
  it('zaksięgowana albo zapłacona z konta firmy: nie znika z kosztów bez księgowej', () => {
    expect(reportUpdate({ ...inv, booking_type: 'cost' }, opts).review_status).toBe('to_clarify')
    expect(reportUpdate(inv, { ...opts, bankPaid: true }).review_status).toBe('to_clarify')
    expect(
      reportUpdate({ ...inv, booking_type: 'cost' }, { ...opts, byAccountant: true }).not_mine_confirmed_at,
    ).toBeNull()
  })
  it('zgłoszenie księgowej jest od razu potwierdzone', () => {
    expect(reportUpdate(inv, { ...opts, byAccountant: true }).not_mine_confirmed_at).toBe(NOW)
  })
  it('potwierdzenie zdejmuje księgowanie', () => {
    expect(confirmUpdate({ userId: 'k', userName: 'K', now: NOW })).toMatchObject({
      review_status: 'rejected',
      booking_type: 'none',
      booking_date: null,
    })
  })
  it('„To jednak nasza faktura” przywraca stan sprzed zgłoszenia, także po poprawce powodu', () => {
    const first = { ...inv, ...reportUpdate(inv, opts) }
    const second = { ...first, ...reportUpdate(first, { ...opts, reason: 'fraud' }) }
    expect(withdrawUpdate(second, NOW)).toMatchObject({
      review_status: 'accepted',
      refund_status: 'to_refund',
      refund_to: 'u:u1',
      not_mine_at: null,
      own_check: 'ours',
    })
    expect(withdrawUpdate({ not_mine_prev: { review_status: 'rejected' } }, NOW).review_status).toBe('new')
  })
  it('tylko zakup z KSeF', () => {
    expect(canReportNotMine({ subject_type: 'Subject2', origin: 'ksef' })).toBe(true)
    expect(canReportNotMine({ subject_type: 'Subject2', origin: 'photo' })).toBe(false)
    expect(canReportNotMine({ subject_type: 'Subject1', origin: 'ksef' })).toBe(false)
  })
})

describe('pisma', () => {
  it('prywatny zakup: korekta do zera i dokument na osobę', () => {
    const l = sellerLetter(letterInv, { name: 'Firma Próbna', nip: '5260250274' }, 'private')
    expect(l.subject).toBe('Рахунок FV 1/12/2026 – прохання про коригування до нуля')
    expect(l.body).toContain('Дата виставлення: 01.12.2026')
    expect(l.body).toContain('коригування до нуля')
    expect(l.body).toContain('код 5260250274')
  })
  it('uzasadnienie nadużycia zawiera sprzedawcę i opis', () => {
    expect(abuseJustification(letterInv, 'Dziwny link.')).toMatch(/Kolej Próbna \(код 1234563218\).*Dziwny link\.$/)
  })
})

describe('„Czy to zakup firmy?”', () => {
  const base = {
    subject_type: 'Subject2',
    origin: 'ksef',
    booking_type: 'none',
    review_status: 'new',
    issue_date: '2026-12-10',
  }
  const none = { found: false, covers: true }
  const today = '2026-12-23'
  it('pyta, gdy wyciąg obejmuje dzień, a płatności nie ma', () => {
    expect(shouldAskOwn(base, none, today)).toBe(true)
  })
  it('nie pyta: płatność jest, brak wyciągu, decyzja zapadła, stara albo zaksięgowana', () => {
    expect(shouldAskOwn(base, { found: true, covers: true }, today)).toBe(false)
    expect(shouldAskOwn(base, { found: false, covers: false }, today)).toBe(false)
    expect(shouldAskOwn({ ...base, own_check: 'ours' }, none, today)).toBe(false)
    expect(shouldAskOwn({ ...base, not_mine_at: NOW }, none, today)).toBe(false)
    expect(shouldAskOwn({ ...base, private_status: 'owed' }, none, today)).toBe(false)
    expect(shouldAskOwn({ ...base, issue_date: '2026-09-01' }, none, today)).toBe(false)
    expect(shouldAskOwn({ ...base, booking_type: 'cost' }, none, today)).toBe(false)
  })
  it('zapłata przelewem albo online z XML', () => {
    const paid = '<Zaplacono>1</Zaplacono><DataZaplaty>2026-12-09</DataZaplaty>'
    expect(otherPaidDate(paid + '<FormaPlatnosci>6</FormaPlatnosci>')).toBe('2026-12-09')
    expect(otherPaidDate(paid + '<OpisPlatnosci>PayU</OpisPlatnosci>')).toBe('2026-12-09')
    expect(otherPaidDate(paid + '<FormaPlatnosci>2</FormaPlatnosci>')).toBeNull()
    expect(otherPaidDate(paid + '<FormaPlatnosci>5</FormaPlatnosci>')).toBeNull()
    expect(otherPaidDate('<FormaPlatnosci>6</FormaPlatnosci>', '2026-12-09')).toBeNull()
  })
  it('masowe księgowanie pomija faktury czekające na odpowiedź', () => {
    const i = { id: 'a', company_id: 'c', company_name: 'C', pelna: false, hint: 'other_expenses' } as UnbookedInvoice
    expect(groupForBulkBooking([i, { ...i, id: 'b', own_check: 'ask' }])).toMatchObject({ bookable: 1, skipped: 1 })
  })
})
