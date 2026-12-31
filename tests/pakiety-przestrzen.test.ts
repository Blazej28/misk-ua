import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** „Przygotuj faktury”: dopłata za przestrzeń ponad limit pakietu – komu doliczamy i na jakiej fakturze. */
const GB = 1024 ** 3
type Row = Record<string, unknown>
let tables: Record<string, Row[]>
let bytes: Record<string, number>
let sent: Record<string, { conversation: number; notification: number; marketing: number }>
let asked: Record<string, number>
let files: Record<string, { docs: number; photos: number }>
let saved: { row: Row; items: Row[] }[]

vi.mock('@/lib/billing/seller', () => ({ billingCompany: async () => ({ id: 'wystawca' }) }))
vi.mock('@/lib/office-commission/server', () => ({
  officeClientIds: async () => new Set<string>(),
  officeCompanyIds: async () => new Set<string>(),
  verifiedOfficeIds: async () => new Map([['biuro', 'verified']]),
}))
vi.mock('@/lib/referral-program/server', () => ({
  referralDeductionsFor: async () => null,
}))
vi.mock('@/lib/invoicing/invoice-service', () => ({
  buildInvoice: (i: { buyer_name: string; items: Row[] }) => ({ row: { buyer_name: i.buyer_name }, items: i.items }),
}))
vi.mock('@/lib/billing/usage', () => ({
  periodOf: (month: string) => ({ month }),
  storageBytes: async (id: string) => bytes[id] ?? 0,
  countFiles: async (id: string) => files[id] ?? { docs: 0, photos: 0 },
  countQuestions: async (id: string) => asked[id] ?? 0,
  countOutgoing: async (id: string) => sent[id] ?? { conversation: 0, notification: 0, marketing: 0 },
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    rpc: async (_name: string, a: { p_invoice: Row; p_items: Row[]; p_marker: Row }) => {
      saved.push({ row: a.p_invoice, items: a.p_items })
      ;(tables.misk_package_invoices ??= []).push(a.p_marker)
      return { data: `f${saved.length}`, error: null }
    },
    from: (table: string) => {
      const q: Row = {}
      let one = false
      for (const op of ['select', 'eq', 'neq', 'is', 'in', 'order', 'limit', 'range', 'delete', 'not']) q[op] = () => q
      q.maybeSingle = q.single = () => ((one = true), q)
      q.then = (res: (v: unknown) => void) => {
        const rows = tables[table] ?? []
        res({ data: one ? (rows[0] ?? null) : rows, error: null })
      }
      return q
    },
  }),
}))

const firma = (id: string, created = '2026-01-01') => ({ id, name: id, is_demo: false, created_at: created })
const pakiet = (company_id: string, more: Row = {}) => ({
  company_id,
  package_code: 'firma',
  price_override: null,
  discount_pct: 0,
  billing_period: 'month',
  since: '2026-06-01',
  ...more,
})
const run = async (month = '2027-03') => {
  const { preparePackageInvoices } = await import('@/lib/service-panel/packages')
  const r = await preparePackageInvoices(month, 'op')
  if ('error' in r) throw new Error(r.error)
  return r
}
const CENY = {
  enabled: true,
  from_month: '2027-02',
  pack_gb: 10,
  pack_price: 7,
  wa_price: 0.1,
  wa_marketing_price: 0.3,
  question_price: 1.98,
  doc_price: 0.18,
  photo_price: 0.01,
}
const faktury = () => Object.fromEntries(saved.map(f => [f.row.buyer_name, f.items]))

beforeEach(() => {
  saved = []
  bytes = {}
  sent = {}
  asked = {}
  files = {}
  tables = {
    misk_packages: [
      {
        code: 'start',
        name: 'Start',
        price_net: 0,
        yearly_months: 10,
        included_gb: 1,
        included_wa: 10,
        included_questions: 5,
        included_docs: 20,
        included_photos: 50,
      },
      {
        code: 'firma',
        name: 'Firma',
        price_net: 129,
        yearly_months: 10,
        included_gb: 10,
        included_wa: 100,
        included_questions: 15,
        included_docs: 200,
        included_photos: 300,
      },
    ],
    system_settings: [{ value: JSON.stringify(CENY) }],
  }
})

describe('dopłata za przestrzeń w „Przygotuj faktury”', () => {
  it.skipIf(IS_UA)('druga pozycja na fakturze za pakiet, kwota miesiąca zapisana razem z dopłatą', async () => {
    tables.companies = [firma('A')]
    tables.misk_company_packages = [pakiet('A')]
    bytes = { A: 25 * GB }
    const r = await run()
    expect(faktury().A).toMatchObject([
      { quantity: 1, unit_price: 129 },
      { quantity: 2, unit_price: 7, unit: '10 GB', vat_rate: '23' },
    ])
    expect(r.created).toEqual([{ company: 'A', amount: 143 }])
    expect(tables.misk_package_invoices).toMatchObject([{ company_id: 'A', amount_net: 143 }])
  })
  it('w limicie zostaje sama opłata za pakiet', async () => {
    tables.companies = [firma('A')]
    tables.misk_company_packages = [pakiet('A')]
    bytes = { A: 9 * GB }
    await run()
    expect(faktury().A).toHaveLength(1)
  })
  it('sama dopłata: płatność roczna w środku roku i firma bez pakietu (limit Start)', async () => {
    tables.companies = [firma('roczna'), firma('bez-pakietu')]
    tables.misk_company_packages = [pakiet('roczna', { billing_period: 'year' })]
    bytes = { roczna: 11 * GB, 'bez-pakietu': 2 * GB }
    await run()
    expect(faktury().roczna).toMatchObject([{ quantity: 1, unit_price: 7 }])
    expect(faktury()['bez-pakietu']).toMatchObject([{ quantity: 1, unit_price: 7 }])
  })
  it('WhatsApp i pytania: osobne pozycje ponad limit pakietu, wyższy pakiet = wyższy limit', async () => {
    tables.companies = [firma('bez-pakietu'), firma('z-pakietem')]
    tables.misk_company_packages = [pakiet('z-pakietem')]
    const wyslane = { conversation: 25, notification: 4, marketing: 2 }
    sent = { 'bez-pakietu': wyslane, 'z-pakietem': wyslane }
    asked = { 'bez-pakietu': 12, 'z-pakietem': 12 }
    const r = await run()
    expect(faktury()).toEqual({
      'bez-pakietu': [
        expect.objectContaining({ quantity: 19, unit_price: 0.1 }),
        expect.objectContaining({ quantity: 2, unit_price: 0.3 }),
        expect.objectContaining({ quantity: 7, unit_price: 1.98 }),
      ],
      'z-pakietem': [
        expect.objectContaining({ unit_price: 129 }),
        expect.objectContaining({ quantity: 2, unit_price: 0.3 }),
      ],
    })
    expect(r.created).toContainEqual({ company: 'bez-pakietu', amount: 16.36 })
  })
  it('dokumenty i zdjęcia ponad limit pakietu', async () => {
    tables.companies = [firma('budowa')]
    tables.misk_company_packages = [pakiet('budowa')]
    files = { budowa: { docs: 210, photos: 500 } }
    const r = await run()
    expect(faktury().budowa).toMatchObject([
      { unit_price: 129 },
      { quantity: 10, unit_price: 0.18 },
      { quantity: 200, unit_price: 0.01 },
    ])
    expect(r.created).toEqual([{ company: 'budowa', amount: 132.8 }])
  })
  it('bez dopłaty: okres próbny, biuro, firma z GB w fakturze cyklicznej', async () => {
    tables.companies = [firma('nowa', '2027-02-25'), firma('biuro'), firma('klient'), firma('cykliczna')]
    tables.company_users = [
      { user_id: 'k', company_id: 'biuro', role: 'company_owner' },
      { user_id: 'k', company_id: 'klient', role: 'accountant' },
    ]
    tables.recurring_invoices = [
      { usage_company_id: 'cykliczna', usage_items: ['storage_gb', 'whatsapp_out', 'ai_tokens', 'cost_invoices'] },
    ]
    bytes = { nowa: 90 * GB, biuro: 90 * GB, cykliczna: 90 * GB }
    const duzo = { conversation: 500, notification: 50, marketing: 5 }
    sent = { nowa: duzo, biuro: duzo, cykliczna: duzo }
    asked = { nowa: 500, biuro: 500, cykliczna: 500 }
    const pliki = { docs: 9000, photos: 9000 }
    files = { nowa: pliki, biuro: pliki, cykliczna: pliki }
    await run()
    expect(faktury()).toEqual({})
  })
  it('przed pierwszym miesiącem i po wyłączeniu nic nie dolicza', async () => {
    tables.companies = [firma('A'), firma('B')]
    tables.misk_company_packages = [pakiet('A')]
    bytes = { A: 90 * GB, B: 90 * GB }
    await run('2027-01')
    expect(faktury()).toEqual({ A: [expect.objectContaining({ unit_price: 129 })] })
    saved = []
    tables.misk_package_invoices = []
    tables.system_settings = [{ value: JSON.stringify({ ...CENY, enabled: false }) }]
    await run('2027-03')
    expect(faktury()).toEqual({ A: [expect.objectContaining({ unit_price: 129 })] })
  })
})
