/**
 * Audyt architektury 20.12.2026 A-01: przebieg faktur cyklicznych przerwany po utworzeniu faktury, a przed
 * przesunięciem terminu, nie może na stałe zatrzymać harmonogramu. Atrapa bazy (bez sieci).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
const issued: string[] = []
const ksefSent: string[] = []

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/demo/guard', () => ({ demoCompanySet: vi.fn(async () => new Set()) }))
vi.mock('@/lib/modules/server', () => ({ companiesWithModuleDisabled: vi.fn(async () => new Set()) }))
vi.mock('@/lib/email/send', () => ({ emailConfigured: () => false }))
vi.mock('@/lib/ksef/send-invoices', () => ({
  sendInvoicesToKsef: vi.fn(async (_c: string, ids: string[]) => {
    ksefSent.push(...ids)
    return [{ id: ids[0], status: 'accepted' }]
  }),
}))
vi.mock('@/lib/referral-program/server', () => ({
  referralDeductionsFor: vi.fn(async () => null),
  recordInvoiceLines: vi.fn(async () => undefined),
}))
vi.mock('@/lib/invoicing/payment-terms-server', () => ({ paymentRuleForBuyer: vi.fn(async () => null) }))
vi.mock('@/lib/invoicing/invoice-service', () => ({
  buildInvoice: (input: Record<string, unknown>) => ({
    row: { company_id: input.company_id, currency: 'UAH' },
    items: [],
  }),
  saveItems: vi.fn(async () => null),
  issueInvoice: vi.fn(async (id: string) => {
    issued.push(id)
    const row = db.rows('sales_invoices').find(r => r.id === id)!
    Object.assign(row, { status: 'issued', number: `FV/${issued.length}` })
    return { number: row.number }
  }),
}))

import { generateFromSchedule, runRecurringInvoices } from '@/lib/invoicing/recurring'

const schedule = () => db.rows('recurring_invoices')[0]

beforeEach(() => {
  db = new ChaosDb()
  issued.length = 0
  ksefSent.length = 0
  db.unique('sales_invoices', ['recurring_id', 'recurring_run_date'], r => r.status !== 'cancelled')
  db.rows('sales_invoices').push({ id: 'TPL', company_id: 'F', currency: 'UAH', status: 'issued' })
  db.rows('recurring_invoices').push({
    id: 'R',
    company_id: 'F',
    template_invoice_id: 'TPL',
    active: true,
    next_run: '2026-12-01',
    frequency: 'monthly',
    interval_count: 1,
    sale_date_mode: 'issue',
    auto_issue: true,
    auto_ksef: true,
    auto_email: false,
    generated_count: 3,
  })
})

describe('faktury cykliczne – przerwany przebieg', () => {
  it('faktura na termin już jest (szkic po przerwanym przebiegu) → wystawia ją, wysyła do KSeF i przesuwa termin', async () => {
    db.rows('sales_invoices').push({
      id: 'OLD',
      company_id: 'F',
      status: 'draft',
      recurring_id: 'R',
      recurring_run_date: '2026-12-01',
      ksef_status: 'not_sent',
      created_at: new Date(Date.now() - 3600_000).toISOString(),
    })
    const r = await generateFromSchedule({ ...schedule() } as never)
    expect(r.invoiceId).toBe('OLD')
    expect(issued).toEqual(['OLD'])
    expect(ksefSent).toEqual(['OLD'])
    expect(schedule().next_run).toBe('2027-01-01')
    expect(schedule().generated_count).toBe(4)
    expect(String(schedule().last_error)).toMatch(/Dokończono/)
    expect(db.rows('sales_invoices').filter(x => x.recurring_id === 'R')).toHaveLength(1)
  })

  it('faktura wystawiona i wysłana przed przerwą → tylko przesunięcie terminu, bez ponownej wysyłki', async () => {
    db.rows('sales_invoices').push({
      id: 'OLD',
      company_id: 'F',
      status: 'issued',
      number: 'FV/9',
      recurring_id: 'R',
      recurring_run_date: '2026-12-01',
      ksef_status: 'accepted',
      created_at: new Date(Date.now() - 3600_000).toISOString(),
    })
    const r = await generateFromSchedule({ ...schedule() } as never)
    expect(r).toMatchObject({ invoiceId: 'OLD', number: 'FV/9' })
    expect(issued).toEqual([])
    expect(ksefSent).toEqual([])
    expect(schedule().next_run).toBe('2027-01-01')
  })

  it('świeża faktura na termin (równoległy przebieg) → nic nie dubluje i nie przesuwa terminu', async () => {
    db.rows('sales_invoices').push({
      id: 'NEW',
      company_id: 'F',
      status: 'draft',
      recurring_id: 'R',
      recurring_run_date: '2026-12-01',
      created_at: new Date().toISOString(),
    })
    const r = await generateFromSchedule({ ...schedule() } as never)
    expect(r.invoiceId).toBeUndefined()
    expect(issued).toEqual([])
    expect(schedule().next_run).toBe('2026-12-01')
  })

  it('dwa przebiegi kończące ten sam termin przesuwają harmonogram tylko raz', async () => {
    const stale = { ...schedule() }
    await generateFromSchedule(stale as never)
    expect(schedule().next_run).toBe('2027-01-01')
    // drugi przebieg z nieaktualnym odczytem harmonogramu: faktura świeża → stop, termin bez zmian
    await generateFromSchedule(stale as never)
    expect(schedule().next_run).toBe('2027-01-01')
    expect(db.rows('sales_invoices').filter(x => x.recurring_id === 'R')).toHaveLength(1)
  })

  it('błąd odczytu harmonogramów to błąd crona, a nie „0 harmonogramów” (A-10)', async () => {
    db.failWhen(o => o.table === 'recurring_invoices' && o.op === 'select')
    await expect(runRecurringInvoices(Date.now() + 10_000, '2026-12-20')).rejects.toThrow(/harmonogram/)
  })
})
