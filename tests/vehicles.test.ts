import { describe, expect, it } from 'vitest'
import {
  consumption,
  findRegistrationInText,
  formatRegistration,
  inspectionState,
  looksLikeFuelMessage,
  matchVehicle,
  normalizeRegistration,
  oilStatus,
} from '@/lib/vehicles/core'

const ev = (id: string, odometer: number, liters: number, full = true) => ({
  id,
  kind: 'fuel' as const,
  status: 'done' as const,
  event_date: '2026-11-01',
  odometer,
  liters,
  full_tank: full,
})

describe('rejestracja', () => {
  it('normalizuje i formatuje', () => {
    expect(normalizeRegistration('wx-123 45')).toBe('WX12345')
    expect(formatRegistration('wx12345')).toBe('WX 12345')
    expect(formatRegistration('PO1AB23')).toBe('PO 1AB23')
  })
  it('znajduje auto w tekście, dłuższy numer wygrywa', () => {
    const vs = [{ registration: 'WX1234' }, { registration: 'WX 12345' }]
    expect(findRegistrationInText('Pojazd: Toyota, nr rej. WX12345', vs)?.registration).toBe('WX 12345')
    expect(findRegistrationInText('OC firmy', vs)).toBeNull()
  })
})

describe('spalanie do pełna', () => {
  it('liczy odcinki między pełnymi tankowaniami', () => {
    const r = consumption([ev('a', 10000, 40), ev('b', 10500, 35), ev('c', 10800, 10, false), ev('d', 11000, 20)])
    expect(r.points.map(p => p.per100)).toEqual([7, 6])
    expect(r.distance).toBe(1000)
    expect(r.average).toBe(6.5)
  })
  it('bez drugiego pełnego tankowania nie ma wyniku', () => {
    expect(consumption([ev('a', 10000, 40)]).average).toBeNull()
  })
  it('pomija szkice i tankowania bez przebiegu', () => {
    const r = consumption([ev('a', 10000, 40), { ...ev('x', 10200, 30), status: 'draft' as const }, ev('b', 10500, 35)])
    expect(r.average).toBe(7)
  })
})

describe('olej i przegląd', () => {
  const v = {
    last_oil_change_km: 100000,
    last_oil_change_date: '2026-01-10',
    oil_interval_km: 15000,
    oil_interval_months: 12,
  }
  it('ok, wkrótce, po terminie', () => {
    expect(oilStatus(v, 105000, '2026-06-01').state).toBe('ok')
    expect(oilStatus(v, 114200, '2026-06-01').state).toBe('soon')
    expect(oilStatus(v, 115100, '2026-06-01').state).toBe('overdue')
    expect(oilStatus(v, 101000, '2027-01-11').state).toBe('overdue')
    expect(oilStatus({ ...v, last_oil_change_km: null, last_oil_change_date: null }, 1, '2026-01-01').state).toBe(
      'unknown',
    )
  })
  it('przegląd', () => {
    expect(inspectionState('2026-12-01', '2026-11-23').state).toBe('soon')
    expect(inspectionState('2026-11-01', '2026-11-23').state).toBe('overdue')
    expect(inspectionState(null, '2026-11-23').state).toBe('unknown')
  })
})

describe('dopasowanie auta', () => {
  const vs = [
    { id: '1', registration: 'WX 11111', lastOdometer: 50000 },
    { id: '2', registration: 'WX 22222', lastOdometer: 120000 },
  ]
  it('po rejestracji, po przebiegu, niejednoznacznie', () => {
    expect(matchVehicle(vs, { registration: 'wx22222' }).vehicle?.id).toBe('2')
    expect(matchVehicle(vs, { odometer: 120400 }).how).toBe('odometer')
    expect(matchVehicle(vs, { odometer: 90000 }).vehicle).toBeNull()
    expect(matchVehicle([vs[0]], {}).how).toBe('only')
  })
})

it('rozpoznaje wiadomość o tankowaniu', () => {
  expect(looksLikeFuelMessage('Tankowanie WX 12345')).toBe(true)
  expect(looksLikeFuelMessage('faktura za materiały')).toBe(false)
})

import { vehicleCosts } from '@/lib/vehicles/costs'

describe('koszty auta', () => {
  it('nie liczy dwa razy faktury powiązanej z tankowaniem', () => {
    const r = vehicleCosts(
      {
        events: [
          {
            id: 'e1',
            kind: 'fuel',
            status: 'done',
            event_date: '2026-11-02',
            amount: 300,
            currency: 'UAH',
            station: 'Orlen',
            notes: null,
            document_id: null,
            ksef_invoice_id: 'k1',
          },
        ],
        ksef: [
          {
            id: 'k1',
            issue_date: '2026-11-02',
            seller_name: 'ORLEN S.A.',
            invoice_number: 'F1',
            gross_amount: 300,
            currency: 'UAH',
          },
          {
            id: 'k2',
            issue_date: '2026-11-05',
            seller_name: 'Wulkanizacja Kowalski',
            invoice_number: 'F2',
            gross_amount: 400,
            currency: 'UAH',
          },
        ],
        documents: [],
        policies: [
          { id: 'p1', start_date: '2026-03-01', policy_number: 'OC1', insurer_name: 'PZU', premium_amount: 1200 },
        ],
      },
      { from: '2026-01-01', to: '2026-12-31' },
    )
    expect(r.totals).toEqual({ fuel: 300, service: 0, tires: 400, insurance: 1200, leasing: 0, other: 0 })
    expect(r.total).toBe(1900)
  })
})
