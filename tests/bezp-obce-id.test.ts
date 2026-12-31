import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { store, log, fakeClient } from './bezpieczenstwo/fakedb'

// identyfikator rekordu innej firmy podany w żądaniu nie może trafić
// do rekordu tej firmy (ani być użyty do odczytu cudzych danych).
let me: Record<string, unknown> | null = null
vi.mock('@/lib/session', () => ({
  getSessionUser: async () => me,
  getRealSessionUser: async () => me,
  getSession: async () => (me ? { uid: me.id } : null),
  getRequestUser: async () => me,
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
vi.mock('@/lib/modules/server', () => ({ moduleDisabledMessage: async () => null }))
vi.mock('next/server', async orig => ({ ...(await orig<typeof import('next/server')>()), after: () => undefined }))

const json = (url: string, method: string, body: unknown) =>
  new NextRequest(new URL(url, 'https://x'), { method, body: JSON.stringify(body) })

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const PROD_A = U(1)
const PROD_B = U(2)
const INV_A = U(3)
const INV_B = U(4)
const PU = U(5)
const TOOL = U(6)

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  log.length = 0
  me = { id: 'uA', role: 'client', email: 'a@a.pl', name: 'A' }
  store.users = [me, { id: 'uB', role: 'client', email: 'b@b.pl', name: 'Osoba B', phone: '+48500000002' }]
  store.companies = [
    { id: 'A', name: 'A', deleted_at: null },
    { id: 'B', name: 'B', deleted_at: null },
  ]
  store.company_users = [
    { id: 'c1', company_id: 'A', user_id: 'uA', role: 'company_owner', permissions: null },
    { id: 'c2', company_id: 'B', user_id: 'uB', role: 'company_owner', permissions: null },
  ]
  store.invoice_products = [
    { id: PROD_A, company_id: 'A', kind: 'product' },
    { id: PROD_B, company_id: 'B', kind: 'service' },
  ]
  store.ksef_imported_invoices = [
    { id: INV_A, company_id: 'A' },
    { id: INV_B, company_id: 'B' },
  ]
})

describe('klasyfikacja transakcji czyta cennik tylko firmy faktury', () => {
  it('zapytanie do invoice_products ma filtr company_id firmy faktury', async () => {
    store.sales_invoices = [
      { id: 'inv1', company_id: 'A', status: 'draft', kind: 'VAT', buyer_country: 'DE', currency: 'EUR' },
    ]
    store.sales_invoice_items = [{ id: 'it1', invoice_id: 'inv1', product_id: PROD_B, vat_rate: 'np', name: 'x' }]
    const { GET } = await import('@/app/api/invoicing/invoices/[id]/classification/route')
    const res = await GET(new NextRequest(new URL('https://x/api/invoicing/invoices/inv1/classification')), {
      params: Promise.resolve({ id: 'inv1' }),
    })
    expect(res.status).toBe(200)
    const calls = log.filter(l => l.table === 'invoice_products')
    expect(calls.length).toBeGreaterThan(0)
    expect(calls.some(l => l.op === 'eq' && l.args[0] === 'company_id' && l.args[1] === 'A')).toBe(true)
  })
})

describe('/ D2: karta wyrobu', () => {
  it('POST z produktem i fakturą innej firmy zapisuje puste powiązania', async () => {
    const { POST } = await import('@/app/api/produkcja/karty/route')
    const res = await POST(
      json('/api/produkcja/karty', 'POST', {
        company_id: 'A',
        serial_number: 'SN1',
        product_name: 'Brama',
        product_id: PROD_B,
        materials: [{ name: 'stal', purchase_invoice_id: INV_B }],
      }),
    )
    expect(res.status).toBe(200)
    expect(store.product_units[0].product_id).toBeNull()
    expect(store.product_unit_materials[0].purchase_invoice_id).toBeNull()
  })

  it('PATCH z obcymi id – puste; z własnymi – zapisane', async () => {
    store.product_units = [{ id: PU, company_id: 'A', serial_number: 'SN1', product_name: 'Brama' }]
    const { PATCH } = await import('@/app/api/produkcja/karty/[id]/route')
    const p = { params: Promise.resolve({ id: PU }) }
    await PATCH(
      json('/api/produkcja/karty/x', 'PATCH', {
        product_id: PROD_B,
        materials: [{ name: 'stal', purchase_invoice_id: INV_B }],
      }),
      p,
    )
    expect(store.product_units[0].product_id).toBeNull()
    expect(store.product_unit_materials[0].purchase_invoice_id).toBeNull()
    await PATCH(
      json('/api/produkcja/karty/x', 'PATCH', {
        product_id: PROD_A,
        materials: [{ name: 'stal', purchase_invoice_id: INV_A }],
      }),
      p,
    )
    expect(store.product_units[0].product_id).toBe(PROD_A)
    expect(store.product_unit_materials[0].purchase_invoice_id).toBe(INV_A)
  })
})

describe('zestaw materiałów w cenniku', () => {
  it('zestaw innej firmy → 400 bez nowej pozycji; własny → zapis', async () => {
    store.costing_kits = [
      { id: U(20), company_id: 'A', name: 'Zestaw A' },
      { id: U(21), company_id: 'B', name: 'Zestaw B' },
    ]
    const before = store.invoice_products.length
    const { POST } = await import('@/app/api/invoicing/products/route')
    const bad = await POST(json('/api/invoicing/products', 'POST', { company_id: 'A', name: 'x', kit_id: U(21) }))
    expect(bad.status).toBe(400)
    expect(store.invoice_products).toHaveLength(before)
    const ok = await POST(json('/api/invoicing/products', 'POST', { company_id: 'A', name: 'y', kit_id: U(20) }))
    expect(ok.status).toBe(200)
    expect(store.invoice_products.at(-1)?.kit_id).toBe(U(20))
  })
})

describe('stopka maila osoby spoza firmy', () => {
  it('loadEmailSignature nie tworzy ani nie zwraca stopki osoby z innej firmy', async () => {
    store.email_signatures = []
    const { loadEmailSignature, ensureDefaultSignatures } = await import('@/lib/email/signature-server')
    expect(await loadEmailSignature('A', 'uB')).toBeNull()
    await ensureDefaultSignatures('A', ['uB'])
    expect(store.email_signatures).toHaveLength(0)
    await ensureDefaultSignatures('A', ['uA'])
    expect(store.email_signatures.map(r => r.user_id)).toEqual(['uA'])
  })
})

describe('dziennik budowy', () => {
  it('etap budżetu z innego projektu → puste pole; z tego projektu → zapis', async () => {
    store.project_budget_lines = [
      { id: U(30), project_id: 'P_A', company_id: 'A' },
      { id: U(31), project_id: 'P_B', company_id: 'B' },
    ]
    const { insertDiary } = await import('@/lib/construction/server')
    const base = { company_id: 'A', project_id: 'P_A', entry_date: '2026-12-10', kind: 'note' as const, text: 'x' }
    await insertDiary({ ...base, files: [], source: 'panel', budget_line_id: U(31) })
    expect(store.project_diary_entries[0].budget_line_id).toBeNull()
    await insertDiary({ ...base, files: [], source: 'panel', budget_line_id: U(30) })
    expect(store.project_diary_entries[1].budget_line_id).toBe(U(30))
  })
})

describe('środek trwały', () => {
  it('faktura innej firmy → 404 bez zapisu', async () => {
    store.company_users[0].role = 'accountant'
    store.fixed_assets = []
    const { POST } = await import('@/app/api/srodki-trwale/route')
    const asset = {
      name: 'Koparka',
      kind: 'st',
      commissioning_date: '2026-12-01',
      initial_value: 100000,
      method: 'linear',
      rate: 20,
    }
    const bad = await POST(
      json('/api/srodki-trwale', 'POST', {
        company_id: 'A',
        action: 'save',
        asset: { ...asset, ksef_invoice_id: INV_B },
      }),
    )
    expect(bad.status).toBe(404)
    expect(store.fixed_assets).toHaveLength(0)
    const ok = await POST(
      json('/api/srodki-trwale', 'POST', {
        company_id: 'A',
        action: 'save',
        asset: { ...asset, ksef_invoice_id: INV_A },
      }),
    )
    expect(ok.status).toBe(200)
    expect(store.fixed_assets[0].ksef_invoice_id).toBe(INV_A)
  })
})

describe('/ D6: Wizyty', () => {
  beforeEach(() => {
    store.booking_services = [
      { id: U(40), company_id: 'A', name: 'Mycie' },
      { id: U(41), company_id: 'B', name: 'Obca' },
    ]
    store.booking_resources = [
      { id: U(42), company_id: 'A', name: 'Stanowisko A' },
      { id: U(43), company_id: 'B', name: 'Stanowisko B' },
    ]
    store.booking_appointments = [{ id: U(44), company_id: 'B' }]
  })

  it('propozycja terminów przekładająca wizytę innej firmy → błąd, bez zapisu', async () => {
    const { createOffer } = await import('@/lib/bookings/server')
    const r = await createOffer('A', { customer_phone: '+48500100200', reschedule_of: U(44) }, null)
    expect('error' in r).toBe(true)
    expect(store.booking_offers ?? []).toHaveLength(0)
  })

  it('lista oczekujących: obce usługa i stanowisko → puste; własne → zapis', async () => {
    const { saveWaitlist } = await import('@/lib/bookings/server')
    await saveWaitlist('A', {
      customer_name: 'Jan',
      customer_phone: '+48500100200',
      service_id: U(41),
      resource_id: U(43),
    })
    expect(store.booking_waitlist[0].service_id).toBeNull()
    expect(store.booking_waitlist[0].resource_id).toBeNull()
    await saveWaitlist('A', {
      customer_name: 'Ewa',
      customer_phone: '+48500100201',
      service_id: U(40),
      resource_id: U(42),
    })
    expect(store.booking_waitlist[1].service_id).toBe(U(40))
    expect(store.booking_waitlist[1].resource_id).toBe(U(42))
  })
})
