import { describe, expect, it } from 'vitest'
import { buildServiceDraft, draftNet, periodLabel } from '@/lib/office/office-service-draft-core'

describe('faktura biura za usługi księgowe – pozycje za miesiąc', () => {
  const period = periodLabel('2026-11')
  it('cennik klienta: stałe pozycje + godziny do wyceny', () => {
    const items = buildServiceDraft({
      items: [{ name: 'X {okres}', quantity: 1, unit: 'u', unit_price: 400, vat_rate: '23' }],
      monthlyFee: 999,
      measured: { documents: 42, extra_time: 1.5, meetings: 0 },
      period,
      defaultVat: '23',
    })
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ name: `X ${period}`, quantity: '1', unit_price: '400.00', origin: 'price_list' })
    expect(items[1]).toMatchObject({ quantity: '1.5', unit_price: '', origin: 'extra_time' })
    expect(draftNet(items)).toBe(400)
  })

  it('bez cennika: opłata miesięczna, a bez niej liczba dokumentów z ceną do wpisania', () => {
    expect(
      buildServiceDraft({
        items: null,
        monthlyFee: 500,
        measured: { documents: 10, extra_time: 0, meetings: 0 },
        period,
        defaultVat: '23',
      })[0],
    ).toMatchObject({ quantity: '1', unit_price: '500.00', origin: 'fee' })
    expect(
      buildServiceDraft({
        items: null,
        monthlyFee: null,
        measured: { documents: 23, extra_time: 0, meetings: 1 },
        period,
        defaultVat: '23',
      }).map(i => [i.quantity, i.unit_price, i.origin]),
    ).toEqual([
      ['23', '', 'documents'],
      ['1', '', 'meetings'],
    ])
  })
})
