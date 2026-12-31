import { describe, expect, it } from 'vitest'
import { isPublicApi } from '@/lib/auth/api-access'
import { moduleForPath } from '@/lib/modules'
import { calcInvoice } from '@/lib/invoicing/calc'
import { sourceIds } from '@/lib/modules/invoice-source'
import { proposeUpcoming } from '@/lib/onboarding/upcoming'
import {
  approvalAmount,
  approvalState,
  firmVat,
  orderNumber,
  orderTotals,
  publicLinkExpired,
} from '@/lib/service-orders/core'

const part = { kind: 'part' as const, qty: 2, unit_price: 123, vat_rate: '23' }
const labor = { kind: 'labor' as const, qty: 1.5, unit_price: 200, vat_rate: '23' }

describe('zlecenia serwisowe', () => {
  it('suma w cenach brutto i netto, osobno dla stawek', () => {
    expect(orderTotals([part, labor], 'gross')).toEqual({ parts: 246, labor: 300, net: 443.9, vat: 102.1, gross: 546 })
    expect(orderTotals([part, { ...labor, vat_rate: 'zw' }], 'net')).toEqual({
      parts: 246,
      labor: 300,
      net: 546,
      vat: 56.58,
      gross: 602.58,
    })
    expect(orderTotals([], 'gross').gross).toBe(0)
  })
  it('zgoda klienta dotyczy kwoty: wyższy koszt wymaga nowej zgody', () => {
    expect(approvalAmount({ estimate: null, price_mode: 'net' }, [{ ...part, qty: 1, unit_price: 100 }])).toBe(123)
    expect(approvalAmount({ estimate: 500, price_mode: 'gross' }, [part])).toBe(500)
    const yes = { approval: 'accepted' as const, approval_amount: 300 }
    expect(approvalState(yes, 300)).toBe('accepted')
    expect(approvalState(yes, 250)).toBe('accepted')
    expect(approvalState(yes, 300.01)).toBe('outdated')
    expect(approvalState({ approval: null, approval_amount: null }, 1)).toBe('none')
  })
  it('link klienta wygasa 90 dni po wydaniu', () => {
    expect(publicLinkExpired(null, '2030-01-01')).toBe(false)
    expect(publicLinkExpired('2026-01-01', '2026-04-01')).toBe(false)
    expect(publicLinkExpired('2026-01-01', '2026-04-02')).toBe(true)
  })
  it('moduł, numer i publiczny adres', () => {
    expect(orderNumber(3, 2026)).toBe('ZS/3/2026')
    expect(moduleForPath('/zlecenia/abc')).toBe('service_orders')
    expect(proposeUpcoming('warsztat samochodowy, naprawy aut', []).map(u => u.key)).not.toContain('service_orders')
    const url = '/api/public/zlecenia/' + 'a'.repeat(32)
    expect(isPublicApi('POST', url)).toBe(true)
    expect(isPublicApi('DELETE', url)).toBe(false)
    expect(isPublicApi('GET', '/api/public/zlecenia/abc')).toBe(false)
  })
  it('identyfikatory do faktury: bez śmieci i powtórzeń', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    expect(sourceIds(`${id},x,${id}`)).toEqual([id])
  })
  it('firma zwolniona z VAT dostaje na nowych pozycjach „Без ПДВ”', () => {
    expect(firmVat(false)).toBe('bez')
    expect(firmVat(false, '8')).toBe('bez')
    expect(firmVat(true, '8')).toBe('8')
    expect(firmVat(undefined)).toBe('20')
  })
  it('suma zlecenia to co do grosza suma faktury', () => {
    // 28,9 × 314,55 = 9090,495: zapis binarny dawał 9090,49, a faktura 9090,50
    const lines = [
      { kind: 'part' as const, qty: 28.9, unit_price: 314.55, vat_rate: '5' },
      { kind: 'part' as const, qty: 2.81, unit_price: 250.77, vat_rate: '8' },
    ]
    for (const mode of ['net', 'gross'] as const) {
      const invoice = calcInvoice(
        lines.map(l => ({ quantity: l.qty, unit_price: l.unit_price, vat_rate: l.vat_rate })),
        mode,
      )
      expect(orderTotals(lines, mode)).toMatchObject({ net: invoice.net_total, gross: invoice.gross_total })
    }
  })
})
