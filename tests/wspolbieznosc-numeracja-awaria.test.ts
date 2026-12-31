import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// awaria bazy przy zapisie wystawienia faktury (po pobraniu numeru z licznika).
// Numer pobrany z licznika, a faktura nie zapisana jako wystawiona: ponowne „Wystaw” bierze następny numer → dziura
// w numeracji (art. 106e ust. 1 pkt 2 VAT – kolejny numer w ramach serii).

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/invoicing/print-snapshot', () => ({ snapshotInvoicePrint: vi.fn(async () => undefined) }))
vi.mock('@/lib/invoicing/ksef-numbering', () => ({
  lastInSequence: vi.fn(async () => null),
  usedSeqFloor: vi.fn(async () => 0),
}))
vi.mock('@/lib/invoicing/number-series', () => ({
  numberingContext: vi.fn(async () => ({
    main: { pattern: '{NR}/{MM}/{RRRR}', reset: 'monthly' },
    correction: 'KOR/{NR}/{MM}/{RRRR}',
    series: [{ pattern: '{NR}/{MM}/{RRRR}', reset: 'monthly', main: true, detected: null }],
  })),
  resolveSeries: vi.fn(() => ({ pattern: '{NR}/{MM}/{RRRR}', reset: 'monthly', key: 'VAT' })),
}))
vi.mock('@/lib/events/outbox', () => ({ emitEvent: vi.fn(async () => ({ ok: true, errors: [] })) }))

import { issueInvoice } from '@/lib/invoicing/invoice-service'

beforeEach(() => {
  db = new ChaosDb()
  db.unique('sales_invoices', ['company_id', 'number'], r => r.status !== 'cancelled')
  db.defineRpc('next_invoice_number', (a, d) => {
    const rows = d.rows('invoice_counters')
    let c = rows.find(r => r.company_id === a.p_company_id && r.series === a.p_series && r.period === a.p_period)
    if (!c) {
      c = { company_id: a.p_company_id, series: a.p_series, period: a.p_period, last_number: 0 }
      rows.push(c)
    }
    c.last_number = Number(c.last_number) + 1
    return c.last_number
  })
  db.rows('companies').push({ id: 'F', name: 'Zefir test', nip: '5260250996' })
  for (const id of ['I1', 'I2'])
    db.rows('sales_invoices').push({
      id,
      company_id: 'F',
      status: 'draft',
      kind: 'VAT',
      issue_date: '2026-12-10',
      number: null,
      net_total: 100,
      gross_total: 123,
    })
  for (const id of ['I1', 'I2'])
    db.rows('sales_invoice_items').push({ id: `P-${id}`, invoice_id: id, is_before: false, net: 100, gross: 123 })
})

describe('numeracja faktur przy awarii bazy', () => {
  it('awaria zapisu wystawienia → ponowne „Wystaw” dostaje ten sam numer (bez dziury)', async () => {
    let failed = false
    db.failWhen(o => {
      const p = o.payload as Record<string, unknown> | null
      if (!failed && o.table === 'sales_invoices' && o.op === 'update' && p?.status === 'issued') {
        failed = true
        return true
      }
      return false
    })
    const first = await issueInvoice('I1', 'U')
    expect('error' in first).toBe(true)
    const again = await issueInvoice('I1', 'U')
    expect(again).toEqual({ number: '1/12/2026' })
    const next = await issueInvoice('I2', 'U')
    expect(next).toEqual({ number: '2/12/2026' })
  })

  it('bez awarii: kolejne faktury 1, 2 (bez zmian)', async () => {
    expect(await issueInvoice('I1', 'U')).toEqual({ number: '1/12/2026' })
    expect(await issueInvoice('I2', 'U')).toEqual({ number: '2/12/2026' })
  })
})
