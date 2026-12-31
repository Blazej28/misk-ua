import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// KSeF przyjął fakturę (jest numer referencyjny), a zapis tego w bazie
// się nie udał (chwilowa awaria). Faktura zostaje „w trakcie wysyłki” bez numeru referencyjnego; „Sprawdź status”
// mówi „wyślij ponownie” i druga wysyłka przekazuje tę samą fakturę do KSeF drugi raz. Bez sieci: KSeF to atrapa.

let db: ChaosDb
const posts: string[] = []
// Awaria przy wysłaniu faktury: 'timeout' = błąd axios bez odpowiedzi HTTP, 'http400' = odpowiedź 400 z KSeF
let invoicePostFailure: null | 'timeout' | 'http400' = null
// Kod statusu faktury zwracany przez KSeF przy „Sprawdź status” (200 = przyjęta, 440 = duplikat)
let statusCode = 200
// Certyfikat samopodpisany tylko do testu (atrapa klucza MF; klucz prywatny nie istnieje)
const CERT =
  'MIIDJzCCAg+gAwIBAgIUVgI4rciBRTZ01pMnTsKWQcwuK44wDQYJKoZIhvcNAQELBQAwIjEgMB4GA1UEAwwXc3RyZXNzLXRlc3Qta3NlZi1hdHJhcGEwIBcNMjYxMjE2MDIwNDE3WhgPMjEyNjExMjIwMjA0MTdaMCIxIDAeBgNVBAMMF3N0cmVzcy10ZXN0LWtzZWYtYXRyYXBhMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA2LMPBUcnWqP7elBGQPXQiShBAwO0haSz748hB37z6pFchpOUDw6MLbIgOiNc5g1PuhmstTAh7Ey9oO7XULKOq2Sgd/fWZK/OKQFE35OBenDrIZzR+uFuo00vApUd7tK5SqJ1n4pgdShMfhMj7q/GizM+7S22u/hr+pe9Ldxhy+UZRmW3yjXdsQNfIXh8CYE2+XPAq7PRMvsEi9dHGlvwcGCJEX4ZX+sltv/1EyCkukJTGFjTPMld8opEx/v0IQRCBorMnxAQNERN0FO8rmHNXBvBrnYBeQjFq1cbpSRXxbVtx4r+nzYukYrYQ6V7ZRLAa7idZZFyU9qXzNQ0gW6xEwIDAQABo1MwUTAdBgNVHQ4EFgQUOLN92os6NKxquq+QH2B90WMANY4wHwYDVR0jBBgwFoAUOLN92os6NKxquq+QH2B90WMANY4wDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAQEAETaNaLukzMxlXIIDAWsg6/Rb0BVuMGYr8UbioEyGbkBD/mKJDLAnBtgJRjxlw42UMEe4dd/LIwegGdYGzjeKrvuA4j6m7rO+YCwZcZPZbjLxYN0FcDHxTUwMrNsfSZhtCOAIFSEubftMUm/nTmb/6POaVxeFYFXOEIY0weWVSpPZU2L8B/wxjUr9s8cw0rjF3P2RCpozJpQNkbHZJxt6C9NwCIkOU070dJrC5E846qb92sD3WHoWN/3ts/WF/7/ro8myiwJAITVz0Fyk4yf0TEqNbF2cPOfPjwRxUYy4xIQwlza/OD8vK2IQzMCUH6AUXhcHJcM1xJZIc+wLeI/Ukg=='

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/demo/guard', () => ({
  DEMO_BLOCKED_MESSAGE: 'demo',
  isDemoCompany: vi.fn(async () => false),
  isDemoRequest: vi.fn(async () => false),
}))
vi.mock('@/lib/approvals/server', () => ({ saleKsefGate: vi.fn(async () => null) }))
vi.mock('@/lib/invoicing/invoice-xml', () => ({
  getInvoiceXml: vi.fn(async () => ({ xml: '<Faktura/>', hash: 'h' })),
}))
vi.mock('@/lib/ksef/credentials', () => ({ sendCredentials: vi.fn(async () => [{ storedId: 's1' }]) }))
vi.mock('@/lib/ksef/sync-company', () => ({ getToken: vi.fn(async () => 'TOKEN') }))
vi.mock('@/lib/ksef/ksef-client', () => ({
  fromStored: (c: unknown) => c,
  createKsefClient: () => ({ authenticateWith: async () => ({ canSendInvoices: true, accessToken: 'TOKEN' }) }),
}))
vi.mock('@/lib/utils', async orig => ({
  ...(await orig<typeof import('@/lib/utils')>()),
  sleep: async () => undefined,
}))
vi.mock('@/lib/ksef/http', () => ({
  ksefHttp: {
    get: vi.fn(async (url: string) => {
      if (url.includes('public-key-certificates'))
        return {
          data: [
            {
              certificate: CERT,
              validFrom: '2020-01-01T00:00:00Z',
              validTo: '2099-01-01T00:00:00Z',
              usage: ['SymmetricKeyEncryption'],
            },
          ],
        }
      // status faktury w KSeF: przyjęta
      if (statusCode === 440) return { data: { status: { code: 440, description: 'Duplikat faktury' } } }
      return { data: { ksefNumber: '5260250995-20261210-ABC', status: { code: 200, description: 'OK' } } }
    }),
    post: vi.fn(async (url: string) => {
      posts.push(url)
      if (url.endsWith('/sessions/online')) return { data: { referenceNumber: `S-${posts.length}` } }
      if (url.endsWith('/invoices') && invoicePostFailure === 'timeout')
        throw Object.assign(new Error('timeout of 30000ms exceeded'), { isAxiosError: true, code: 'ECONNABORTED' })
      if (url.endsWith('/invoices') && invoicePostFailure === 'http400')
        throw Object.assign(new Error('Request failed with status code 400'), {
          isAxiosError: true,
          response: { status: 400, data: { exception: { exceptionDetailList: [{ exceptionCode: 21405 }] } } },
        })
      if (url.endsWith('/invoices')) return { data: { referenceNumber: `INV-${posts.length}` } }
      return { data: {} }
    }),
  },
}))

import { KSEF_SESSION_MAX_MS, refreshKsefStatus, sendInvoicesToKsef } from '@/lib/ksef/send-invoices'

beforeEach(() => {
  db = new ChaosDb()
  // .or('ksef_status.is.null,ksef_status.not.in.(…)') = „nie w (…)” (null też przechodzi) – atrapa zna tylko .not
  const from = db.from.bind(db)
  db.from = (t: string) => {
    const q = from(t)
    const or = q.or.bind(q)
    q.or = (expr: string) => {
      const m = /^(\w+)\.is\.null,\1\.not\.in\.(\(.*\))$/.exec(expr)
      return m ? q.not(m[1], 'in', m[2]) : or(expr)
    }
    return q
  }
  posts.length = 0
  invoicePostFailure = null
  statusCode = 200
  db.rows('companies').push({ id: 'F', nip: '5260250995' })
  db.rows('sales_invoices').push({
    id: 'I1',
    company_id: 'F',
    number: '1/12/2026',
    status: 'issued',
    kind: 'VAT',
    ksef_status: 'not_sent',
  })
})

const invoicePosts = () => posts.filter(u => u.endsWith('/invoices')).length

describe('wysyłka do KSeF przy awarii bazy', () => {
  it('awaria zapisu „przekazana do KSeF” → ponowna wysyłka nie przekazuje faktury drugi raz', async () => {
    // Awaria bazy zaczyna się po przekazaniu faktury do KSeF i trwa do końca tej wysyłki (kilkanaście sekund)
    let outage = false
    db.failWhen(o => {
      const p = o.payload as Record<string, unknown> | null
      if (o.table === 'sales_invoices' && o.op === 'update' && p?.ksef_invoice_ref) outage = true
      return outage && o.table === 'sales_invoices' && o.op === 'update'
    })
    await sendInvoicesToKsef('F', ['I1'], { actorUserId: 'U' })
    expect(invoicePosts()).toBe(1)
    outage = false
    // użytkownik: „Sprawdź status”, a potem „Wyślij do KSeF” zgodnie z komunikatem
    await refreshKsefStatus('I1')
    await sendInvoicesToKsef('F', ['I1'], { actorUserId: 'U' })
    expect(invoicePosts()).toBe(1)
  })

  it('błąd zajęcia faktur (status „sending”) → nic nie idzie do KSeF (audyt nocny 17.12, B-08)', async () => {
    db.failWhen(o => {
      const p = o.payload as Record<string, unknown> | null
      return o.table === 'sales_invoices' && o.op === 'update' && p?.ksef_status === 'sending'
    })
    const r = await sendInvoicesToKsef('F', ['I1'], { actorUserId: 'U' })
    expect(r[0]).toMatchObject({ id: 'I1', status: 'error' })
    expect(posts.length).toBe(0)
  })

  it('bez awarii: jedna wysyłka, faktura przyjęta z numerem KSeF', async () => {
    const r = await sendInvoicesToKsef('F', ['I1'], { actorUserId: 'U' })
    expect(r[0]).toMatchObject({ status: 'accepted' })
    expect(db.rows('sales_invoices')[0].ksef_number).toBe('5260250995-20261210-ABC')
    expect(invoicePosts()).toBe(1)
  })

  it('brak odpowiedzi KSeF przy wysłaniu faktury (limit czasu) → zostaje „sending”, bez ponownej wysyłki (B-08)', async () => {
    invoicePostFailure = 'timeout'
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = await sendInvoicesToKsef('F', ['I1'], { actorUserId: 'U' })
    warn.mockRestore()
    expect(r[0]).toMatchObject({ id: 'I1', status: 'processing' })
    expect(r[0].message).toMatch(/Nie wysyłaj jej ponownie/)
    expect(db.rows('sales_invoices')[0]).toMatchObject({ ksef_status: 'sending', ksef_session_ref: 'S-1' })
    expect(db.rows('sales_invoices')[0].ksef_invoice_ref ?? null).toBeNull()
    expect(invoicePosts()).toBe(1)
    // „Wyślij do KSeF” jeszcze raz – odrzucone; „Sprawdź status” uzgadnia wynik z KSeF (sesja otwarta → nadal w trakcie)
    invoicePostFailure = null
    const again = await sendInvoicesToKsef('F', ['I1'], { actorUserId: 'U' })
    expect(again[0].status).toBe('error')
    expect(invoicePosts()).toBe(1)
    expect((await refreshKsefStatus('I1')).status).toBe('sending')
  })

  it('odpowiedź 4xx z KSeF przy wysłaniu faktury → „error” (można poprawić i wysłać ponownie)', async () => {
    invoicePostFailure = 'http400'
    const r = await sendInvoicesToKsef('F', ['I1'], { actorUserId: 'U' })
    expect(r[0]).toMatchObject({ id: 'I1', status: 'error' })
    expect(db.rows('sales_invoices')[0].ksef_status).toBe('error')
  })

  // Faktura „w trakcie” z sesją, bez numeru referencyjnego (stan po awarii zapisu wyniku)
  const unknownSend = (sentAt: string) =>
    Object.assign(db.rows('sales_invoices')[0], {
      ksef_status: 'sending',
      ksef_session_ref: 'S-1',
      ksef_invoice_ref: null,
      ksef_sent_at: sentAt,
    })

  it('wynik nieznany, faktura jest w pobranych z KSeF → przyjęta z numerem KSeF, bez wysyłki', async () => {
    unknownSend(new Date().toISOString())
    db.rows('ksef_imported_invoices').push({
      company_id: 'F',
      invoice_number: '1/12/2026',
      seller_nip: '526-025-09-95',
      ksef_number: '5260250995-20261216-XYZ',
      acquisition_date: '2026-12-16T09:00:00Z',
    })
    const r = await refreshKsefStatus('I1')
    expect(r.status).toBe('accepted')
    expect(db.rows('sales_invoices')[0]).toMatchObject({
      ksef_status: 'accepted',
      ksef_number: '5260250995-20261216-XYZ',
    })
    expect(invoicePosts()).toBe(0)
  })

  it('wynik nieznany, sesja jeszcze otwarta → zostaje zablokowana (ponowna wysyłka odrzucona)', async () => {
    unknownSend(new Date().toISOString())
    const r = await refreshKsefStatus('I1')
    expect(r.status).toBe('sending')
    expect(r.message).toMatch(/Nie wysyłaj jej ponownie/)
    const s = await sendInvoicesToKsef('F', ['I1'], { actorUserId: 'U' })
    expect(s[0].status).toBe('error')
    expect(invoicePosts()).toBe(0)
  })

  it('wynik nieznany, sesja wygasła i brak faktury w KSeF → można wysłać ponownie, z ostrzeżeniem o kodzie 440', async () => {
    unknownSend(new Date(Date.now() - KSEF_SESSION_MAX_MS - 60_000).toISOString())
    const r = await refreshKsefStatus('I1')
    expect(r.status).toBe('error')
    expect(r.message).toMatch(/440/)
    await sendInvoicesToKsef('F', ['I1'], { actorUserId: 'U' })
    expect(invoicePosts()).toBe(1)
  })

  // Audyt architektury 20.12.2026 A-06: zajęcie bez sesji (trwa logowanie do KSeF)
  const claimedOnly = (sentAt: string) =>
    Object.assign(db.rows('sales_invoices')[0], {
      ksef_status: 'sending',
      ksef_session_ref: null,
      ksef_invoice_ref: null,
      ksef_sent_at: sentAt,
    })

  it('„Sprawdź status” w trakcie logowania do KSeF nie zamienia świeżej wysyłki w błąd (A-06)', async () => {
    claimedOnly(new Date().toISOString())
    const r = await refreshKsefStatus('I1')
    expect(r.status).toBe('sending')
    expect(db.rows('sales_invoices')[0].ksef_status).toBe('sending')
  })

  it('zajęcie starsze niż 10 min bez sesji → przerwana wysyłka, można wysłać ponownie', async () => {
    claimedOnly(new Date(Date.now() - 11 * 60_000).toISOString())
    const r = await refreshKsefStatus('I1')
    expect(r.status).toBe('error')
    expect(db.rows('sales_invoices')[0].ksef_status).toBe('error')
  })

  it('kod 440 (duplikat), a faktura jest w pobranych z KSeF → przyjęta, nie „odrzucona” (A-06)', async () => {
    Object.assign(db.rows('sales_invoices')[0], {
      ksef_status: 'processing',
      ksef_session_ref: 'S-2',
      ksef_invoice_ref: 'INV-2',
      ksef_sent_at: new Date().toISOString(),
    })
    db.rows('ksef_imported_invoices').push({
      company_id: 'F',
      invoice_number: '1/12/2026',
      seller_nip: '5260250995',
      ksef_number: '5260250995-20261216-DUP',
      acquisition_date: '2026-12-16T09:00:00Z',
    })
    statusCode = 440
    const r = await refreshKsefStatus('I1')
    expect(r.status).toBe('accepted')
    expect(db.rows('sales_invoices')[0]).toMatchObject({
      ksef_status: 'accepted',
      ksef_number: '5260250995-20261216-DUP',
    })
  })

  it('kod 440 bez faktury w pobranych → zablokowana „w trakcie” z opisem duplikatu (nie wraca do edycji, S1-N02)', async () => {
    Object.assign(db.rows('sales_invoices')[0], {
      ksef_status: 'processing',
      ksef_session_ref: 'S-2',
      ksef_invoice_ref: 'INV-2',
    })
    statusCode = 440
    const r = await refreshKsefStatus('I1')
    expect(r.status).not.toBe('rejected')
    expect(db.rows('sales_invoices')[0].ksef_status).toBe('sending')
    expect(String(db.rows('sales_invoices')[0].ksef_error)).toMatch(/Duplikat/)
  })

  it('anulowana faktura nie jest zajmowana do wysyłki', async () => {
    // Faktura anulowana między odczytem a zajęciem: warunek status = issued w samym UPDATE
    const from = db.from.bind(db)
    let reads = 0
    db.from = (t: string) => {
      const q = from(t)
      if (t === 'sales_invoices' && reads++ === 1) db.rows('sales_invoices')[0].status = 'cancelled'
      return q
    }
    const r = await sendInvoicesToKsef('F', ['I1'], { actorUserId: 'U' })
    expect(r[0].status).toBe('error')
    expect(invoicePosts()).toBe(0)
  })
})
