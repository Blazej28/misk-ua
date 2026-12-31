import { describe, expect, it } from 'vitest'
import { purchasesDueCsv } from '@/components/client/purchases-due-tile'

describe('zestawienie faktur do zapłaty (CSV)', () => {
  it('ma nagłówek, netto przed brutto, wiersze z przecinkiem dziesiętnym i wiersz RAZEM', () => {
    const csv = purchasesDueCsv({
      total: 1234.5,
      totalNet: 1003.66,
      overdueTotal: 1000,
      overdueTotalNet: 813.01,
      invoices: [
        {
          id: '1',
          number: 'FV 1/2026',
          seller: 'Firma; "A"',
          issue_date: '2026-01-02',
          due_date: '2026-01-10',
          currency: 'PLN',
          gross: 1000,
          remaining: 1000,
          remaining_pln: 1000,
          remaining_net: 813.01,
          remaining_net_pln: 813.01,
          status: 'unpaid',
          overdue: true,
        },
        {
          id: '2',
          number: null,
          seller: null,
          issue_date: null,
          due_date: null,
          currency: 'EUR',
          gross: 100,
          remaining: 50,
          remaining_pln: 234.5,
          remaining_net: 40.65,
          remaining_net_pln: 190.65,
          status: 'partial',
          overdue: false,
        },
      ],
    })
    expect(csv.startsWith('﻿')).toBe(true)
    const lines = csv.slice(1).split('\r\n')
    expect(lines).toHaveLength(4)
    expect(lines[0]).toContain('Dostawca;Numer faktury')
    expect(lines[1]).toContain('"Firma; ""A"""')
    expect(lines[1]).toContain('813,01;1000,00;PLN;813,01;186,99;1000,00;po terminie')
    expect(lines[2]).toContain('40,65;50,00;EUR;190,65;43,85;234,50;częściowo zapłacona')
    expect(lines[3]).toBe('RAZEM;;;;;;;;1003,66;230,84;1234,50;w tym po terminie: netto 813,01, brutto 1000,00')
  })
})
