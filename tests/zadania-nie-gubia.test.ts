/**
 * Audyt 360, etap 2: zadania w tle nie gubią pracy po cichu (PERF-11 dostarczenie faktury, PERF-12 faktury cykliczne,
 * PERF-13 powiadomienia o przesyłkach, PERF-14 awaria sklepów). Prawdziwy kod, atrapa bazy, dane syntetyczne.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
const h = vi.hoisted(() => ({
  demo: new Set<string>(),
  syncAll: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/company-verify/server', () => ({ companyUnverified: async () => false }))
vi.mock('@/lib/demo/guard', async o => ({
  ...(await o<object>()),
  demoCompanySet: async (ids: string[]) => new Set(ids.filter(i => h.demo.has(i))),
}))
vi.mock('@/lib/ecommerce/server', () => ({ syncAll: h.syncAll }))

import { EVENT_HANDLERS } from '@/lib/events/handlers'
import { deliverRecentInvoices } from '@/lib/invoicing/misk-delivery'
import { runRecurringInvoices } from '@/lib/invoicing/recurring'
import { GET as syncShops } from '@/app/api/cron/ecommerce-sync/route'

const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()

beforeEach(() => {
  db = new ChaosDb()
  h.demo.clear()
  h.syncAll.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('dostarczenie faktury do nabywcy w MiSK (PERF-11)', () => {
  beforeEach(() => {
    db.unique('ksef_imported_invoices', ['company_id', 'ksef_number'])
    db.rows('companies').push(
      { id: 'A', name: 'Sprzedawca', nip: '5260250274', is_demo: false, deleted_at: null },
      { id: 'B', name: 'Nabywca', nip: '5252248481', is_demo: false, deleted_at: null },
    )
    db.rows('sales_invoices').push({
      id: 'f1',
      company_id: 'A',
      kind: 'VAT',
      status: 'issued',
      number: 'FV/1',
      issue_date: '2026-12-30',
      buyer_id_type: 'NIP',
      buyer_nip: '5252248481',
      gross_total: 123,
      net_total: 100,
      vat_total: 23,
      currency: 'PLN',
      updated_at: ago(0),
    })
  })
  const step = () => EVENT_HANDLERS['invoice.issued'].misk_delivery({ invoiceId: 'f1' })
  const purchases = () => db.rows('ksef_imported_invoices')

  it.each(['sales_invoices', 'companies', 'misk_invoice_deliveries', 'ksef_imported_invoices'])(
    'błąd bazy (%s) → krok niewykonany; ponowienie dostarcza raz',
    async table => {
      let broken = true
      db.failWhen(o => broken && o.table === table)
      await expect(step()).rejects.toThrow()
      expect(purchases()).toHaveLength(0)
      broken = false
      await step()
      await step()
      expect(purchases()).toHaveLength(1)
      expect(purchases()[0]).toMatchObject({ company_id: 'B', misk_sales_invoice_id: 'f1' })
    },
  )

  it('nabywca spoza MiSK → krok zrobiony, bez ponawiania', async () => {
    db.rows('sales_invoices')[0].buyer_nip = '7712928529'
    await expect(step()).resolves.toBeUndefined()
  })

  it('zapasowy przebieg: nieczytelna lista to błąd zadania, nie „0 faktur”', async () => {
    db.failWhen(o => o.table === 'sales_invoices')
    expect((await deliverRecentInvoices(Date.now() + 5000)).error).toBeTruthy()
  })
})

describe('faktury cykliczne (PERF-12)', () => {
  const schedule = (id: string, company_id: string, next_run = '2026-12-01') => ({
    id,
    company_id,
    active: true,
    next_run,
    template_invoice_id: `T-${id}`,
    generated_count: 0,
  })

  it('wyjątek przy pierwszym harmonogramie → drugi i tak jest obsłużony, a pierwszy ma zapisany powód', async () => {
    db.rows('recurring_invoices').push(schedule('R1', 'A'), schedule('R2', 'B', '2026-12-02'))
    const real = db.from.bind(db)
    let thrown = false
    db.from = ((t: string) => {
      if (t !== 'recurring_invoices' && !thrown) {
        thrown = true
        throw new Error('wyjątek w harmonogramie')
      }
      return real(t)
    }) as typeof db.from
    const r = await runRecurringInvoices(Date.now() + 20_000, '2026-12-30')
    expect(r.schedules).toBe(2)
    expect(r.errors).toBeGreaterThanOrEqual(1)
    expect(db.rows('recurring_invoices')[0].last_error).toBeTruthy()
  })

  it('200 zaległych harmonogramów demo nie zasłania zdrowego', async () => {
    h.demo.add('DEMO')
    for (let i = 0; i < 200; i++) db.rows('recurring_invoices').push(schedule(`D${i}`, 'DEMO', '2026-01-01'))
    db.rows('recurring_invoices').push(schedule('OK', 'B'))
    expect((await runRecurringInvoices(Date.now() + 20_000, '2026-12-30')).schedules).toBe(1)
  })
})

describe('synchronizacja sklepów (PERF-14)', () => {
  const run = async () => {
    process.env.CRON_SECRET = 'syntetyczny-sekret-crona'
    return syncShops(
      new NextRequest('https://x.test/api/cron/ecommerce-sync', {
        headers: { authorization: 'Bearer syntetyczny-sekret-crona' },
      }),
    )
  }
  it('nieczytelna lista połączeń → 500 i zapisany błąd przebiegu', async () => {
    h.syncAll.mockRejectedValue(new Error('baza padła'))
    expect((await run()).status).toBe(500)
    expect(db.rows('cron_heartbeats').at(-1)).toMatchObject({ last_status: 'error' })
  })
  it('wszystkie sklepy naraz → błąd zadania; jeden z wielu → nie', async () => {
    h.syncAll.mockResolvedValue([
      { id: '1', ok: false, error: 'x' },
      { id: '2', ok: false, error: 'x' },
    ])
    expect((await run()).status).toBe(500)
    h.syncAll.mockResolvedValue([
      { id: '1', ok: false, error: 'x' },
      { id: '2', ok: true },
    ])
    expect((await run()).status).toBe(200)
  })
})
