/**
 * Audyt 29.12.2026 PERF-03: przypomnienie o płatności wychodziło tylko w dokładnym dniu progu. Gdy codzienne zadanie
 * nie zdążyło (limit czasu) albo jedna firma zgłosiła błąd, przypomnienia pozostałych firm przepadały bez śladu.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
const { sent, brokenCompany } = vi.hoisted(() => ({ sent: [] as string[], brokenCompany: { id: '' } }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/email/send', async orig => ({ ...((await orig()) as object), emailConfigured: () => true }))
vi.mock('@/lib/demo/guard', async orig => ({ ...((await orig()) as object), demoCompanySet: async () => new Set() }))
vi.mock('@/lib/invoicing/invoice-email', async orig => ({
  ...((await orig()) as object),
  companyTemplates: async (id: string) => {
    if (id === brokenCompany.id) throw new Error('błąd szablonu')
    return { reminder: { subject: 's', body: 'b' }, copyToSelf: false, sellerEmail: null, replyTo: null }
  },
  ensureShareToken: async () => 'token',
  templateVars: async () => ({}),
  sendInvoiceMessage: async ({ invoice }: { invoice: { id: string } }) => {
    sent.push(invoice.id)
    const row = db.rows('sales_invoices').find(r => r.id === invoice.id)!
    row.last_reminder_at = `${today}T06:00:00Z`
    return { ok: true }
  },
}))

import { reminderStep, runPaymentReminders } from '@/lib/invoicing/reminders'

let today = ''
const run = (day: string) => {
  today = day
  return runPaymentReminders(Date.now() + 5_000, day)
}
const addCompany = (id: string) => {
  db.rows('invoice_settings').push({
    company_id: id,
    reminders_enabled: true,
    reminder_before_days: 3,
    reminder_after_days: [1, 7],
  })
  db.rows('sales_invoices').push({
    id: `f-${id}`,
    company_id: id,
    status: 'issued',
    kind: 'VAT',
    payment_status: 'unpaid',
    reminders_disabled: false,
    buyer_email: 'nabywca@example.test',
    due_date: '2026-11-10',
    gross_total: 123,
    last_reminder_at: null,
  })
}

beforeEach(() => {
  db = new ChaosDb()
  sent.length = 0
  brokenCompany.id = ''
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('próg przypomnienia', () => {
  it.each([
    [-4, null],
    [-3, -3],
    [0, -3],
    [1, 1],
    [4, 1],
    [5, null],
    [7, 7],
    [10, 7],
    [11, null],
  ])('%i dni od terminu → %s', (d, step) => expect(reminderStep(d, 3, [1, 7])).toBe(step))

  it('przypomnienie przed terminem nie wychodzi po terminie', () => expect(reminderStep(1, 1, [7])).toBeNull())
})

describe('codzienny przebieg', () => {
  it('dzień progu pominięty: przypomnienie wychodzi następnego dnia, dokładnie raz', async () => {
    addCompany('a')
    await run('2026-11-12') // próg +1 minął 11.11
    await run('2026-11-12')
    await run('2026-11-13')
    await run('2026-11-14')
    expect(sent).toEqual(['f-a'])
  })

  it('przypomnienie wysłane ręcznie o 00:30 liczy się tego samego dnia w Polsce', async () => {
    addCompany('a')
    db.rows('sales_invoices')[0].last_reminder_at = '2026-11-10T23:30:00Z' // 11.11, 00:30 w Polsce
    await run('2026-11-11')
    expect(sent).toEqual([])
  })

  it('każdy próg daje jedno przypomnienie', async () => {
    addCompany('a')
    for (let d = 5; d <= 30; d++) await run(`2026-11-${String(d).padStart(2, '0')}`)
    expect(sent).toHaveLength(3)
  })

  it('błąd jednej firmy nie zatrzymuje pozostałych', async () => {
    addCompany('a')
    addCompany('b')
    brokenCompany.id = 'a'
    const r = await run('2026-11-11')
    expect(sent).toEqual(['f-b'])
    expect(r).toMatchObject({ companies: 2, sent: 1, failed: 1 })
  })
})
