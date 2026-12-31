/** Przerwa w pobieraniu z KSeF dłuższa niż 7 dni nie może zostawić dziury w zakupach. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { createServiceRoleClient } from '@/lib/supabase/server'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
const DAY = 86400000
const now = Date.now()
const ago = (d: number) => new Date(now - d * DAY).toISOString()
const NIP = '5260250995'
const calls: { subject: string; from: string }[] = []
const inKsef = [15, 2].map(d => ({
  ksefNumber: `K-${d}`,
  invoiceNumber: `FV/${d}`,
  permanentStorageDate: ago(d),
  acquisitionDate: ago(d),
  issueDate: ago(d).slice(0, 10),
  invoicingDate: ago(d),
  seller: { nip: '1111111111', name: 'Dostawca' },
  buyer: { identifier: { type: 'Nip', value: NIP }, name: 'My' },
  netAmount: 100,
  vatAmount: 23,
  grossAmount: 123,
  currency: 'PLN',
  invoiceType: 'Vat',
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/ksef/http', () => ({
  ksefHttp: {
    post: vi.fn(async (_u: string, b: { subjectType: string; dateRange: { from: string; to: string } }) => {
      calls.push({ subject: b.subjectType, from: b.dateRange.from })
      const inRange = (i: { permanentStorageDate: string }) =>
        i.permanentStorageDate >= b.dateRange.from && i.permanentStorageDate <= b.dateRange.to
      return {
        data: {
          invoices: b.subjectType === 'Subject2' ? inKsef.filter(inRange) : [],
          hasMore: false,
          isTruncated: false,
        },
      }
    }),
    get: vi.fn(async () => ({ data: {} })),
  },
}))

import { coveredUntil, syncCompanyInvoices } from '@/lib/ksef/sync-company'

type Supa = ReturnType<typeof createServiceRoleClient>
const sync = (mode?: 'recent') =>
  syncCompanyInvoices(db as unknown as Supa, 'F', { trigger: mode ? 'manual' : 'cron', mode })
const numbers = () => db.rows('ksef_imported_invoices').map(x => x.ksef_number)
const run = (from: number, to: number, status = 'ok') => ({
  company_id: 'F',
  status,
  date_from: ago(from),
  date_to: ago(to),
})

beforeEach(() => {
  db = new ChaosDb()
  calls.length = 0
  db.rows('companies').push({ id: 'F', nip: NIP, name: 'Test', invoicing_mode: null })
  db.rows('ksef_integrations').push({
    id: 'I',
    company_id: 'F',
    nip: NIP,
    access_token: 'T',
    refresh_token: 'R',
    token_valid_until: new Date(now + DAY).toISOString(),
  })
  db.rows('ksef_sync_runs').push(
    { id: 'h', ...run(0, 21), date_from: '2026-02-01T00:00:00Z' },
    { id: 'r', ...run(27, 20) },
  )
  for (const m of ['warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {})
})

describe('przerwa w pobieraniu z KSeF', () => {
  it('automat po 20 dniach przerwy bierze też faktury z przerwy', async () => {
    db.rows('ksef_sync_runs').push({ id: 'e', ...run(9, 2, 'error') })
    await sync()
    expect(numbers()).toEqual(expect.arrayContaining(['K-15', 'K-2']))
  })

  it('następne pobranie wraca do zwykłych 7 dni', async () => {
    await sync()
    calls.length = 0
    await sync()
    const from = Date.parse(calls.find(c => c.subject === 'Subject2')!.from)
    expect((now - from) / DAY).toBeLessThan(8)
  })

  it('stara luka (automat wziął kiedyś tylko ostatnie dni) domyka się przy „Pobierz ostatnie”', async () => {
    db.rows('ksef_sync_runs').push({ id: 'x', ...run(8, 1) })
    db.rows('ksef_imported_invoices').push({
      id: 'X',
      company_id: 'F',
      ksef_number: 'K-2',
      subject_type: 'Subject2',
      permanent_storage_date: ago(2),
      issue_date: ago(2).slice(0, 10),
    })
    await sync('recent')
    expect(numbers()).toContain('K-15')
  })
})

describe('coveredUntil', () => {
  it('ciągłe pobrania → koniec ostatniego; luka → początek luki', () => {
    expect(coveredUntil([run(10, 3), run(20, 9)], null)?.toISOString()).toBe(ago(3))
    expect(coveredUntil([run(5, 0), run(20, 12)], null)?.toISOString()).toBe(ago(12))
    expect(coveredUntil([run(5, 0, 'partial')], null)).toBeNull()
  })
  it('przed datą startu z kreatora nie szukamy luk', () => {
    expect(coveredUntil([run(5, 0), run(20, 12)], new Date(now - 5 * DAY))?.toISOString()).toBe(ago(0))
  })
})
