import { describe, expect, it } from 'vitest'
import { groupOfficeInvoices, nipKey } from '@/lib/office/office-invoicing'

const inv = (o: Partial<Parameters<typeof groupOfficeInvoices>[1][number]>) => ({
  id: 'i',
  number: 'FV/1',
  status: 'issued',
  issue_date: '2026-11-01',
  due_date: '2026-11-15',
  buyer_nip: null,
  buyer_name: null,
  gross_total: 100,
  paid_amount: 0,
  payment_status: 'unpaid',
  currency: 'UAH',
  ...o,
})

describe('Fakturowanie biura', () => {
  it('łączy faktury biura z klientem po NIP (bez kresek i prefiksu)', () => {
    expect(nipKey('PL 123-456-32-18')).toBe('1234563218')
    const rows = groupOfficeInvoices(
      [
        { id: 'k1', name: 'Klient', nip: '1234563218' },
        { id: 'k2', name: 'Inny', nip: null },
      ],
      [
        inv({ id: 'a', buyer_nip: '123-456-32-18' }),
        inv({ id: 'b', buyer_nip: '1234563218', payment_status: 'paid', paid_amount: 100 }),
        inv({ id: 'c', buyer_nip: '999' }),
      ],
      [
        {
          id: 's',
          buyer_company_id: 'k1',
          name: 'Obsługa',
          frequency: 'monthly',
          next_run: '2027-01-01',
          active: true,
          auto_issue: false,
          generated_count: 2,
        },
      ],
      '2026-01-01',
      '2026-12-07',
    )
    const k1 = rows.find(r => r.id === 'k1')!
    expect(k1.invoices.map(i => i.id)).toEqual(['a', 'b'])
    expect(k1.year_count).toBe(2)
    expect(k1.unpaid).toBe(100)
    expect(k1.overdue).toBe(100)
    expect(k1.schedules).toHaveLength(1)
    expect(rows.find(r => r.id === 'k2')!.invoices).toEqual([])
  })
  it('szkic nie liczy się do zapłaty ani do faktur roku', () => {
    const [r] = groupOfficeInvoices(
      [{ id: 'k', name: 'K', nip: '1' }],
      [inv({ buyer_nip: '1', status: 'draft' })],
      [],
      '2026-01-01',
      '2026-12-07',
    )
    expect(r.unpaid).toBe(0)
    expect(r.year_count).toBe(0)
  })
})
