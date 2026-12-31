/**
 * skutki limitu max-rows (Supabase oddaje najwyżej 1000 wierszy) przy dużej firmie.
 *
 * lista faktur sprzedaży z KSeF („Niezapłacone”) pomijała kopie własnych faktur na podstawie listy
 *   wszystkich faktur firmy z `.limit(20000)` – przy ponad 1000 fakturach lista była ucięta, a kopie z KSeF
 *   (bez statusu płatności) wracały jako niezapłacone. Pomiar na danych syntetycznych (prawdziwy handler):
 *   firma z 2,7 tys. faktur – 187 zdublowanych pozycji.
 *
 * Atrapa bazy oddaje najwyżej 1000 wierszy jak Supabase; oczekiwania liczone niezależnie z danych testu.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { MaxRowsDb } from './helpers/max-rows-supabase'

let db = new MaxRowsDb()
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/ksef/exchange-rates', () => ({
  ensureKsefExchangeRatesQuietly: async () => undefined,
  ensureKsefExchangeRates: async () => undefined,
}))
vi.mock('@/lib/invoicing/api-guard', async orig => ({
  ...((await orig()) as object),
  guardCompany: async () => ({
    user: { id: 'u1' },
    access: { role: 'company_owner', permissions: [], ownOnly: false },
  }),
}))

const CO = 'co-duza'
const pad = (n: number) => String(n).padStart(5, '0')
const day = (i: number) => `2026-${String(1 + (i % 11)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`

beforeEach(() => {
  db = new MaxRowsDb()
})

describe('max-rows przy dużej firmie: lista faktur z KSeF', () => {
  it('lista „Niezapłacone” z KSeF: kopie zapłaconych faktur z aplikacji nie wracają jako niezapłacone', async () => {
    // 2500 faktur wystawionych w aplikacji, wszystkie zapłacone i wysłane do KSeF; każda ma kopię pobraną z KSeF
    // (sprzedaż Subject1, bez statusu płatności = unpaid). Inna firma z takimi samymi numerami – nie może przeszkadzać.
    for (let i = 0; i < 2500; i++) {
      const ksef = `1234567890-${day(i).replace(/-/g, '')}-${pad(i)}`
      db.rows('sales_invoices').push({
        id: `si-${pad(i)}`,
        company_id: CO,
        kind: 'VAT',
        status: 'issued',
        number: `FV/${i + 1}/2026`,
        issue_date: day(i),
        created_at: `${day(i)}T10:00:00Z`,
        payment_status: 'paid',
        ksef_status: 'accepted',
        ksef_number: ksef,
        gross_total: 123,
      })
      db.rows('ksef_imported_invoices').push({
        id: `k-${pad(i)}`,
        company_id: CO,
        subject_type: 'Subject1',
        review_status: 'accepted',
        ksef_number: ksef,
        invoice_number: `FV/${i + 1}/2026`,
        issue_date: day(i),
        payment_status: 'unpaid',
        gross_amount: 123,
      })
    }
    const { GET } = await import('@/app/api/invoicing/invoices/route')
    const res = await GET(
      new NextRequest(`http://localhost/api/invoicing/invoices?company_id=${CO}&include_ksef=1&payment=unpaid`),
    )
    expect(res.status).toBe(200)
    const { invoices } = (await res.json()) as { invoices: { source: string; ksef_number: string | null }[] }
    // Wszystkie faktury są zapłacone w aplikacji: na liście niezapłaconych nie ma nic
    expect(invoices.filter(r => r.source === 'ksef')).toEqual([])
    expect(invoices).toEqual([])
  })

  it('lista z KSeF: faktura spoza aplikacji (inny numer KSeF) nadal jest na liście', async () => {
    for (let i = 0; i < 1500; i++)
      db.rows('sales_invoices').push({
        id: `si-${pad(i)}`,
        company_id: CO,
        kind: 'VAT',
        status: 'issued',
        number: `FV/${i + 1}/2026`,
        issue_date: '2026-01-05',
        created_at: '2026-01-05T10:00:00Z',
        payment_status: 'paid',
        ksef_number: `APP-${pad(i)}`,
      })
    db.rows('ksef_imported_invoices').push({
      id: 'k-obca',
      company_id: CO,
      subject_type: 'Subject1',
      review_status: 'accepted',
      ksef_number: 'INNY-PROGRAM-1',
      invoice_number: 'A/1/2026',
      issue_date: '2026-11-30',
      payment_status: 'unpaid',
      gross_amount: 50,
    })
    const { GET } = await import('@/app/api/invoicing/invoices/route')
    const res = await GET(
      new NextRequest(`http://localhost/api/invoicing/invoices?company_id=${CO}&include_ksef=1&payment=unpaid`),
    )
    const { invoices } = (await res.json()) as { invoices: { source: string; ksef_number: string | null }[] }
    expect(invoices.map(r => r.ksef_number)).toEqual(['INNY-PROGRAM-1'])
  })
})

/** 5000 wydatków z banku, wszystkie nierozliczone; co dziesiąty to przelew do ZUS. Od najnowszego (i=0). */
function bankRows(n: number) {
  for (let i = 0; i < n; i++)
    db.rows('bank_transactions').push({
      id: `tx-${pad(i)}`,
      company_id: CO,
      booking_date: new Date(Date.UTC(2026, 11, 1) - i * 3_600_000 * 4).toISOString().slice(0, 10),
      amount: -10,
      matched_amount: 0,
      currency: 'PLN',
      status: 'new',
      title: i % 10 ? `zakup ${i}` : 'Składki ZUS 11/2026',
      counterparty_name: i % 10 ? 'Sklep' : 'ZUS',
      transfer_kind: null,
    })
}

async function bankList(query: string) {
  const { GET } = await import('@/app/api/invoicing/bank/transactions/route')
  const res = await GET(new NextRequest(`http://localhost/api/invoicing/bank/transactions?company_id=${CO}&${query}`))
  expect(res.status).toBe(200)
  return (await res.json()) as { transactions: { id: string }[]; total: number; uncovered: number }
}

describe('max-rows: 5000 operacji bankowych', () => {
  beforeEach(() => bankRows(5000))

  it('lista pokazuje 300 najnowszych i mówi, że wszystkich jest 5000', async () => {
    const r = await bankList('status=all')
    expect(r.transactions).toHaveLength(300)
    expect(r.total).toBe(5000)
  })

  it('„Wczytaj starsze” dochodzi do ostatniej operacji, bez powtórek', async () => {
    const r = await bankList('status=all&limit=5300')
    expect(new Set(r.transactions.map(t => t.id)).size).toBe(5000)
    expect(r.total).toBe(5000)
  })

  it('„ZUS i podatki” liczy wszystkie przelewy, nie tylko te z 300 najnowszych', async () => {
    const r = await bankList('status=tax')
    expect(r.total).toBe(500)
    expect(r.transactions).toHaveLength(300)
  })

  it('„Bez pokrycia”: liczba na liście zgadza się z licznikiem zakładki', async () => {
    const r = await bankList('status=uncovered')
    expect(r.total).toBe(r.uncovered)
    expect(r.total).toBeGreaterThan(300)
  })
})

describe('max-rows: lista faktur sprzedaży', () => {
  const list = async (query: string) => {
    const { GET } = await import('@/app/api/invoicing/invoices/route')
    const res = await GET(new NextRequest(`http://localhost/api/invoicing/invoices?company_id=${CO}&${query}`))
    expect(res.status).toBe(200)
    return (await res.json()) as { invoices: { id: string }[]; more: boolean }
  }
  beforeEach(() => {
    for (let i = 0; i < 3000; i++)
      db.rows('sales_invoices').push({
        id: `si-${pad(i)}`,
        company_id: CO,
        kind: 'VAT',
        status: 'issued',
        number: `FV/${i + 1}/2026`,
        issue_date: day(i),
        created_at: `${day(i)}T10:00:00Z`,
        payment_status: 'unpaid',
        gross_total: 100,
      })
  })

  it('pokazuje 1000 najnowszych i mówi, że są starsze; po „Wczytaj starsze” komplet', async () => {
    const first = await list('include_ksef=1')
    expect(first.invoices).toHaveLength(1000)
    expect(first.more).toBe(true)
    const all = await list('include_ksef=1&limit=3000')
    expect(new Set(all.invoices.map(i => i.id)).size).toBe(3000)
    expect(all.more).toBe(false)
  })

  it('„Niezapłacone” (kafelek z sumą) zawsze dostaje wszystkie', async () => {
    const r = await list('include_ksef=1&payment=unpaid')
    expect(r.invoices).toHaveLength(3000)
    expect(r.more).toBe(false)
  })
})

describe('allRows', () => {
  it('oddaje wszystkie strony, a błąd dalszej strony to błąd, nie niepełna lista', async () => {
    const { allRows } = await import('@/lib/supabase/fetch-all')
    for (let i = 0; i < 2300; i++) db.rows('t').push({ id: pad(i) })
    const ok = await allRows(db.from('t').select('*') as never)
    expect(ok.data).toHaveLength(2300)
    let page = 0
    const broken = {
      order: () => broken,
      range: async () =>
        page++ ? { data: null, error: { message: 'przerwane' } } : { data: Array(1000).fill({}), error: null },
    }
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const bad = await allRows(broken as never)
    log.mockRestore()
    expect(bad).toMatchObject({ data: null, error: { message: 'przerwane' } })
  })
})

describe('allRows na prawdziwym kliencie Supabase', () => {
  it('to samo zapytanie wysłane drugi raz ma kolejny zakres, a filtry i kolejność zostają', async () => {
    const { createClient } = await import('@supabase/supabase-js')
    const { allRows } = await import('@/lib/supabase/fetch-all')
    const urls: URL[] = []
    const client = createClient('https://baza.test', 'klucz', {
      global: {
        fetch: async (u: RequestInfo | URL) => {
          const url = new URL(String(u))
          urls.push(url)
          const offset = Number(url.searchParams.get('offset') ?? 0)
          return Response.json(Array.from({ length: offset ? 5 : 1000 }, (_, i) => ({ id: offset + i })))
        },
      },
    })
    const { data } = await allRows(
      client.from('faktury').select('id').eq('company_id', 'a').order('issue_date', { ascending: false }),
    )
    expect(new Set(data?.map(r => r.id)).size).toBe(1005)
    expect(urls.map(u => [u.searchParams.get('offset'), u.searchParams.get('limit')])).toEqual([
      ['0', '1000'],
      ['1000', '1000'],
    ])
    for (const u of urls) {
      expect(u.searchParams.getAll('company_id')).toEqual(['eq.a'])
      expect(u.searchParams.get('order')).toBe('issue_date.desc,id.asc')
    }
  })
})

describe('max-rows: magazyn i WhatsApp', () => {
  it('liczba towarów w działach magazynu liczy wszystkie towary', async () => {
    for (let i = 0; i < 2600; i++)
      db.rows('warehouse_items').push({ id: `w-${pad(i)}`, company_id: CO, category: i % 2 ? 'Opony' : 'Felgi' })
    const { loadWarehouseCategories } = await import('@/lib/warehouse/categories')
    const { counts } = await loadWarehouseCategories(CO)
    expect(counts).toEqual({ Opony: 1300, Felgi: 1300 })
  })

  it('rozmowy WhatsApp: najnowsze wiadomości są na liście, starsze po „Wczytaj starsze”', async () => {
    vi.doMock('@/lib/auth/company-access', async orig => ({
      ...((await orig()) as object),
      requireCompanyAccess: async () => ({ access: { user: { id: 'u1' }, isSuperAdmin: true } }),
    }))
    vi.doMock('@/lib/whatsapp/visibility', () => ({
      canSeeOthersWhatsApp: async () => true,
      ownWhatsAppPhones: async () => [],
    }))
    for (let i = 0; i < 1500; i++)
      db.rows('whatsapp_messages').push({
        id: `m-${pad(i)}`,
        company_id: CO,
        created_at: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
        raw_payload: i === 1499 ? { voice: true, duze: 'x' } : { duze: 'x' },
      })
    const { GET } = await import('@/app/api/whatsapp/messages/route')
    const load = async (q = '') =>
      (await (await GET(new NextRequest(`http://localhost/api/whatsapp/messages?companyId=${CO}${q}`))).json()) as {
        messages: { id: string; raw_payload: unknown }[]
        more: boolean
      }
    const first = await load()
    expect([first.messages[0].id, first.messages.at(-1)?.id, first.more]).toEqual(['m-00500', 'm-01499', true])
    expect(first.messages.at(-1)?.raw_payload).toEqual({ voice: true })
    expect(first.messages[0].raw_payload).toBeNull()
    const all = await load('&limit=2000')
    expect([all.messages.length, all.more]).toEqual([1500, false])
  })
})

describe('max-rows: zapytania bez wpisanego limitu (audyt 360° A04)', () => {
  it('rowsIn: lista ponad 200 identyfikatorów i ponad 1000 wierszy w porcji wraca w całości, bez powtórek', async () => {
    const { rowsIn } = await import('@/lib/supabase/fetch-all')
    for (let i = 0; i < 4500; i++) db.rows('platnosci').push({ id: pad(i), faktura: `f${i % 450}` })
    const ids = Array.from({ length: 450 }, (_, i) => `f${i}`)
    const { data, error } = await rowsIn([...ids, ...ids], part =>
      (db.from('platnosci') as never as { select: () => { in: (c: string, v: string[]) => never } })
        .select()
        .in('faktura', part),
    )
    expect(error).toBeNull()
    expect(new Set((data as { id: string }[]).map(r => r.id)).size).toBe(4500)
    expect(data).toHaveLength(4500)
  })

  it('rowsIn: błąd jednej porcji to błąd całości, nie niepełna lista', async () => {
    const { rowsIn } = await import('@/lib/supabase/fetch-all')
    const page = (part: number[]) => {
      const q = {
        order: () => q,
        range: () =>
          Promise.resolve(part.includes(300) ? { data: null, error: { message: 'x' } } : { data: [1], error: null }),
      }
      return q as never
    }
    const r = await rowsIn(
      Array.from({ length: 400 }, (_, i) => i),
      page,
    )
    expect(r).toEqual({ data: null, error: expect.objectContaining({ message: 'x' }) })
  })

  it('wycena walut na koniec roku: 1500 zapłaconych faktur w euro nie wraca jako niezapłacone', async () => {
    for (let i = 0; i < 1500; i++) {
      db.rows('sales_invoices').push({
        id: `si-${pad(i)}`,
        company_id: CO,
        status: 'issued',
        kind: 'VAT',
        number: `E/${i}`,
        issue_date: '2026-05-10',
        currency: 'EUR',
        exchange_rate: 4,
        net_total: 100,
        vat_total: 0,
        gross_total: 100,
      })
      for (const part of [40, 60])
        db.rows('sales_invoice_payments').push({
          id: `p-${pad(i)}-${part}`,
          invoice_id: `si-${pad(i)}`,
          amount: part,
          payment_date: '2026-06-01',
        })
    }
    const { loadFxValuation } = await import('@/lib/gl/fx-valuation-server')
    const r = await loadFxValuation(CO, 2026)
    expect(r.rows).toEqual([])
  })

  it('koszty i sprzedaż projektu liczą wszystkie faktury', async () => {
    for (let i = 0; i < 2300; i++) {
      db.rows('sales_invoices').push({
        id: `si-${pad(i)}`,
        project_id: 'P1',
        status: 'issued',
        kind: 'VAT',
        issue_date: day(i),
        gross_total: 1,
        net_total: 1,
      })
      db.rows('ksef_imported_invoices').push({
        id: `k-${pad(i)}`,
        project_id: 'P1',
        subject_type: 'Subject2',
        issue_date: day(i),
        net_amount: 2,
        gross_amount: 2,
      })
    }
    const { projectInvoices, projectCosts } = await import('@/lib/invoicing/projects')
    expect(await projectInvoices(['P1'])).toHaveLength(2300)
    expect(await projectCosts(['P1'])).toHaveLength(2300)
  })

  it('godziny pracowników budowy w okresie: suma ze wszystkich wpisów', async () => {
    for (let i = 0; i < 2100; i++)
      db.rows('site_work_entries').push({
        id: pad(i),
        company_id: CO,
        worker_id: 'w1',
        kind: 'hours',
        status: 'approved',
        hours: 1,
        work_date: '2026-11-05',
      })
    const { acceptedHours } = await import('@/lib/site-workers/service')
    const r = await acceptedHours(CO, '2026-11-01', '2026-11-30')
    expect(r.reduce((n: number, w: { hours: number }) => n + w.hours, 0)).toBe(2100)
  })
})
