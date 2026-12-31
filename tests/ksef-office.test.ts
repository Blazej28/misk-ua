import { describe, expect, it } from 'vitest'
import { combineKsefOfficeFeatures, parseKsefOfficeFeatures } from '@/lib/ksef/office-features'
import { ksefLinkStatus, type KsefCredInput } from '@/lib/ksef/office-status-core'
import { groupForBulkBooking, type UnbookedInvoice } from '@/lib/ksef/office-unbooked-core'
import { ksefQuestionMessage } from '@/lib/ksef/client-question-core'

const TODAY = '2026-12-17'
const tok = (o: Partial<KsefCredInput> = {}): KsefCredInput => ({
  kind: 'company_token',
  can_read: true,
  can_write: true,
  valid_until: '2027-11-30',
  ...o,
})

describe('parseKsefOfficeFeatures', () => {
  it('brak ustawienia albo zły JSON = wszystko włączone', () => {
    const all = { status: true, askClient: true, unbooked: true }
    expect(parseKsefOfficeFeatures(null)).toEqual(all)
    expect(parseKsefOfficeFeatures('nie-json')).toEqual(all)
    expect(parseKsefOfficeFeatures('[]')).toEqual(all)
  })
  it('wyłącza tylko wskazane funkcje', () => {
    expect(parseKsefOfficeFeatures('{"askClient":false}')).toEqual({ status: true, askClient: false, unbooked: true })
    expect(parseKsefOfficeFeatures({ status: false, unbooked: false })).toEqual({
      status: false,
      askClient: true,
      unbooked: false,
    })
  })
})

describe('combineKsefOfficeFeatures', () => {
  it('funkcja działa tylko, gdy włączył ją i superadmin, i księgowa', () => {
    const on = { status: true, askClient: true, unbooked: true }
    expect(combineKsefOfficeFeatures(on, { ...on, askClient: false })).toEqual({ ...on, askClient: false })
    expect(combineKsefOfficeFeatures({ ...on, unbooked: false }, on)).toEqual({ ...on, unbooked: false })
  })
})

describe('ksefLinkStatus', () => {
  it('bez poświadczeń: brak połączenia', () => {
    expect(ksefLinkStatus([], null, TODAY).state).toBe('none')
    expect(ksefLinkStatus([tok({ can_read: false })], null, TODAY).state).toBe('none')
  })
  it('działający token', () => {
    const s = ksefLinkStatus([tok()], { status: 'ok', started_at: '2026-12-17T05:00:00Z' } as never, TODAY)
    expect(s.state).toBe('ok')
    expect(s.via).toBe('company_token')
    expect(s.canWrite).toBe(true)
  })
  it('wygasa w ciągu 14 dni', () => {
    const s = ksefLinkStatus([tok({ valid_until: '2026-12-27' })], null, TODAY)
    expect(s.state).toBe('expiring')
    expect(s.days).toBe(10)
    expect(s.label).toBe('Token wygasa za 10 dni')
  })
  it('wygasły token', () => {
    const s = ksefLinkStatus([tok({ valid_until: '2026-12-10' })], null, TODAY)
    expect(s.state).toBe('expired')
    expect(s.canWrite).toBe(false)
  })
  it('wybiera poświadczenie z najdłuższą ważnością', () => {
    const s = ksefLinkStatus(
      [tok({ valid_until: '2026-12-10' }), tok({ kind: 'accountant_cert', valid_until: '2028-01-01' })],
      null,
      TODAY,
    )
    expect(s.state).toBe('ok')
    expect(s.via).toBe('accountant_cert')
  })
  it('błąd ostatniego pobierania', () => {
    const s = ksefLinkStatus(
      [tok()],
      { status: 'error', started_at: '2026-12-17T05:00:00Z', message: 'x' } as never,
      TODAY,
    )
    expect(s.state).toBe('error')
    expect(s.lastRunMessage).toBe('x')
  })
})

const inv = (o: Partial<UnbookedInvoice>): UnbookedInvoice => ({
  id: 'i',
  company_id: 'a',
  company_name: 'A',
  pelna: false,
  ksef_number: null,
  invoice_number: '1',
  issue_date: '2026-12-01',
  seller_nip: '1',
  seller_name: 'S',
  gross_amount: 100,
  currency: 'PLN',
  review_status: 'new',
  hint: 'goods',
  hint_count: 1,
  ...o,
})

describe('groupForBulkBooking', () => {
  it('dzieli na paczki firma + kategoria i pomija faktury bez podpowiedzi i z pełnej księgowości', () => {
    const r = groupForBulkBooking([
      inv({ id: '1' }),
      inv({ id: '2' }),
      inv({ id: '3', hint: 'other' }),
      inv({ id: '4', company_id: 'b', company_name: 'B' }),
      inv({ id: '5', hint: null }),
      inv({ id: '6', pelna: true }),
    ])
    expect(r.bookable).toBe(4)
    expect(r.skipped).toBe(2)
    expect(r.groups).toHaveLength(3)
    expect(r.groups.find(g => g.company_id === 'a' && g.kpir_category === 'goods')?.ids).toEqual(['1', '2'])
  })
})

describe('ksefQuestionMessage', () => {
  it('temat z numerem i sprzedawcą, treść z kwotą i pytaniem', () => {
    const m = ksefQuestionMessage(
      {
        invoice_number: 'FV/1/12',
        seller_name: 'Orlen',
        seller_nip: '7740001454',
        gross_amount: 1234.5,
        currency: 'PLN',
        issue_date: '2026-12-05',
      },
      'Co to?',
    )
    expect(m.subject).toBe('Pytanie o fakturę z KSeF FV/1/12 (Orlen)')
    expect(m.body).toContain('05.12.2026')
    expect(m.body).toContain('Pytanie: Co to?')
    expect(m.body).toContain('To nasz zakup')
  })
})
