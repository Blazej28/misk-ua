import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * Trasy API i narzędzia MiSKi: dane innej firmy – testy zachowania dopisane po teście mutacyjnym
 *. Przeżywały usunięcie: guardCompany w GET/DELETE faktury, filtra firmy przy
 * zwalnianiu numeru faktury, ownsRecord przy usuwaniu dokumentu przez Pracownika, uprawnienia „hr” w karcie
 * pracownika, filtra firmy w historii MiSKi i w narzędziach MiSKi (szukanie i wysyłka faktur) oraz blokady
 * „Widok jako” przy potwierdzaniu zapisu MiSKi.
 *
 * Baza w pamięci: każda tabela to lista wierszy; filtry eq/neq/in/is działają naprawdę, update/delete zmieniają
 * tylko pasujące wiersze, więc test widzi, czy zapytanie dotknęło cudzej firmy.
 */

type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}
type SessionUser = {
  id: string
  role: string
  email: string
  name: string
  previewBy?: { id: string; name: string; email: string }
}
let sessionUser: SessionUser | null = null

vi.mock('@/lib/session', () => ({ getSession: async () => null, getSessionUser: async () => sessionUser }))
vi.mock('@/lib/auth/superadmin-audit', async original => ({
  ...(await original<typeof import('@/lib/auth/superadmin-audit')>()),
  noteSuperAdminCompanyAccess: async () => undefined,
}))
vi.mock('@/lib/modules/server', () => ({ moduleDisabledMessage: async () => null }))
vi.mock('@/lib/closing/check', () => ({ checkCompanyIfClosed: async () => undefined }))
vi.mock('@/lib/invoicing/misk-delivery', () => ({ withdrawSalesInvoiceQuietly: async () => undefined }))
vi.mock('@/lib/storage/retention', () => ({
  deleteStoredFiles: async () => undefined,
  queueStoredFiles: async () => ({ queued: true, run: async () => ({ ok: true }), keep: async () => undefined }),
}))
vi.mock('@/lib/security/storage-path', () => ({ storagePathInUse: async () => false }))
vi.mock('next/server', async orig => ({ ...(await orig<typeof import('next/server')>()), after: () => undefined }))

function fakeClient() {
  return {
    from: (t: string) => {
      const f: ((r: Row) => boolean)[] = []
      let op: { kind: 'select' | 'update' | 'delete'; patch?: Row; head?: boolean } = { kind: 'select' }
      const table = () => (db[t] ??= [])
      const hits = () => table().filter(r => f.every(x => x(r)))
      const run = () => {
        const rows = hits()
        if (op.kind === 'update') rows.forEach(r => Object.assign(r, op.patch))
        if (op.kind === 'delete') db[t] = table().filter(r => !rows.includes(r))
        return { data: op.head ? null : rows, count: rows.length, error: null }
      }
      const q: Record<string, unknown> = {
        select: (_c?: string, o?: { head?: boolean }) => {
          if (o?.head) op = { ...op, head: true }
          return q
        },
        update: (patch: Row) => ((op = { kind: 'update', patch }), q),
        delete: () => ((op = { kind: 'delete' }), q),
        eq: (k: string, v: unknown) => (f.push(r => r[k] === v), q),
        neq: (k: string, v: unknown) => (f.push(r => r[k] !== v), q),
        in: (k: string, v: unknown[]) => (f.push(r => v.includes(r[k])), q),
        is: (k: string, v: unknown) => (
          k === 'companies.deleted_at' && v === null ? f.push(r => !r.deleted) : f.push(r => r[k] === v),
          q
        ),
        gte: (k: string, v: string) => (f.push(r => String(r[k]) >= v), q),
        lte: (k: string, v: string) => (f.push(r => String(r[k]) <= v), q),
        gt: () => q,
        lt: () => q,
        like: () => q,
        or: () => q,
        not: () => q,
        range: () => q,
        ilike: () => q,
        contains: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: run().data?.[0] ?? null, error: null }),
        single: async () => ({ data: run().data?.[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
      }
      return q
    },
  }
}
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))

import * as bankTxRoute from '@/app/api/invoicing/bank/transactions/route'
import * as invoiceRoute from '@/app/api/invoicing/invoices/[id]/route'
import * as documentRoute from '@/app/api/documents/[id]/route'
import * as employeeRoute from '@/app/api/hr/employees/[id]/route'
import * as historyRoute from '@/app/api/si-msk/history/route'
import * as confirmRoute from '@/app/api/si-msk/potwierdz/route'
import { assistantDataTools } from '@/lib/si-msk/assistant-data-tools'
import type { SupabaseClient } from '@supabase/supabase-js'

const as = (id: string, role = 'client') => (sessionUser = { id, role, email: `${id}@t`, name: id })
const member = (user_id: string, company_id: string, role: string, permissions: string[] | null = null) => ({
  user_id,
  company_id,
  role,
  permissions,
})
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const req = (url: string, init?: ConstructorParameters<typeof NextRequest>[1]) =>
  new NextRequest(new URL(url, 'https://app.test'), init)

const INV_A = '00000000-0000-4000-8000-00000000000a'
const INV_B = '00000000-0000-4000-8000-00000000000b'
const PW = '00000000-0000-4000-8000-0000000000f1'

beforeEach(() => {
  sessionUser = null
  for (const k of Object.keys(db)) delete db[k]
  db.company_users = [
    member('ownerA', 'A', 'company_owner'),
    member('ownerB', 'B', 'company_owner'),
    member('accA', 'A', 'accountant', ['documents', 'invoices']),
    member('pracA', 'A', 'employee'),
    member('pracA2', 'A', 'employee'),
  ]
  db.sales_invoices = [
    {
      id: INV_A,
      company_id: 'A',
      kind: 'VAT',
      status: 'issued',
      ksef_status: 'rejected',
      number: 'FV 7/12/2026',
      number_seq: 7,
      number_period: '2026-12',
      number_series: 'VAT',
      buyer_name: 'Nabywca firmy A',
      buyer_email: 'a@nabywca.pl',
      gross_total: 123,
      issue_date: '2026-12-10',
      payment_status: 'unpaid',
    },
    {
      id: INV_B,
      company_id: 'B',
      kind: 'VAT',
      status: 'issued',
      number: 'FV 3/12/2026',
      buyer_name: 'Tajny nabywca firmy B',
      buyer_email: 'b@nabywca.pl',
      gross_total: 999,
      issue_date: '2026-12-11',
      payment_status: 'unpaid',
    },
  ]
  db.invoice_counters = [
    { company_id: 'A', series: 'VAT', period: '2026-12', last_number: 7 },
    { company_id: 'B', series: 'VAT', period: '2026-12', last_number: 7 },
  ]
})

describe('faktura sprzedaży z innej firmy', () => {
  it('GET: właściciel firmy B nie odczyta faktury firmy A (403, bez danych nabywcy)', async () => {
    as('ownerB')
    const res = await invoiceRoute.GET(req(`/api/invoicing/invoices/${INV_A}`), ctx(INV_A))
    expect(res.status).toBe(403)
    expect(await res.text()).not.toContain('Nabywca firmy A')
  })

  it('DELETE: właściciel firmy B nie usunie faktury firmy A', async () => {
    as('ownerB')
    const res = await invoiceRoute.DELETE(req(`/api/invoicing/invoices/${INV_A}`, { method: 'DELETE' }), ctx(INV_A))
    expect(res.status).toBe(403)
    expect(db.sales_invoices.map(r => r.id)).toContain(INV_A)
  })

  it('DELETE ostatniej faktury w serii zwalnia numer tylko w liczniku tej firmy', async () => {
    as('ownerA')
    const res = await invoiceRoute.DELETE(req(`/api/invoicing/invoices/${INV_A}`, { method: 'DELETE' }), ctx(INV_A))
    expect(res.status).toBe(200)
    expect(db.sales_invoices.map(r => r.id)).not.toContain(INV_A)
    const last = (c: string) => db.invoice_counters.find(r => r.company_id === c)?.last_number
    expect(last('A')).toBe(6)
    expect(last('B')).toBe(7)
  })
})

describe('operacje bankowe', () => {
  it('lista zaksięgowanych operacji firmy B nie zawiera operacji firmy A', async () => {
    db.bank_transactions = [
      { id: 'tx-a', company_id: 'A', status: 'matched', amount: 500, matched_amount: 500, title: 'Przelew firmy A' },
      { id: 'tx-b', company_id: 'B', status: 'matched', amount: 70, matched_amount: 70, title: 'Przelew firmy B' },
    ]
    as('ownerB')
    const res = await bankTxRoute.GET(req('/api/invoicing/bank/transactions?company_id=B&status=matched'))
    expect(res.status).toBe(200)
    const ids = ((await res.json()) as { transactions: { id: string }[] }).transactions.map(t => t.id)
    expect(ids).toEqual(['tx-b'])
  })
})

describe('dokument dodany przez inną osobę (rola Pracownik)', () => {
  it('Pracownik nie usunie dokumentu kolegi (404, dokument zostaje); swój usunie', async () => {
    db.documents = [
      { id: 'd-kolega', company_id: 'A', uploaded_by: 'pracA2', file_name: 'x.pdf' },
      { id: 'd-swoj', company_id: 'A', uploaded_by: 'pracA', file_name: 'y.pdf' },
    ]
    as('pracA')
    const r1 = await documentRoute.DELETE(req('/api/documents/d-kolega', { method: 'DELETE' }), ctx('d-kolega'))
    expect(r1.status).toBe(404)
    expect(db.documents.map(r => r.id)).toContain('d-kolega')
    const r2 = await documentRoute.DELETE(req('/api/documents/d-swoj', { method: 'DELETE' }), ctx('d-swoj'))
    expect(r2.status).toBe(200)
    expect(db.documents.map(r => r.id)).toEqual(['d-kolega'])
  })
})

describe('karta pracownika (kadry)', () => {
  it('Księgowa bez uprawnienia „Kadry” nie odczyta danych pracownika; właściciel tak', async () => {
    db.employees = [{ id: 'e1', company_id: 'A', first_name: 'Jan', pesel: '44051401458' }]
    as('accA')
    const r1 = await employeeRoute.GET(req('/api/hr/employees/e1'), ctx('e1'))
    expect(r1.status).toBe(403)
    expect(await r1.text()).not.toContain('44051401458')
    as('ownerA')
    const r2 = await employeeRoute.GET(req('/api/hr/employees/e1'), ctx('e1'))
    expect(r2.status).toBe(200)
  })
})

describe('MiSKa: historia rozmowy i narzędzia danych', () => {
  it('historia jest osobna dla każdej firmy tej samej osoby', async () => {
    const at = new Date().toISOString()
    db.company_users.push(member('ownerA', 'B', 'company_owner'))
    db.miska_chat_history = [
      { user_id: 'ownerA', company_id: 'B', messages: [{ role: 'user', content: 'pytanie o firmę B', at }] },
    ]
    as('ownerA')
    const res = await historyRoute.GET(req('/api/si-msk/history?companyId=A'))
    expect(res.status).toBe(200)
    expect(JSON.stringify(await res.json())).not.toContain('firmę B')
  })

  const tools = (companyId: string) =>
    assistantDataTools({
      supabase: fakeClient() as unknown as SupabaseClient,
      companyId,
      actions: [],
      missing: [],
      sales: true,
      contractors: false,
      canEdit: true,
    }) as unknown as Record<string, { execute: (a: Record<string, unknown>) => Promise<unknown> }>

  it('szukaj_faktury_sprzedazy zwraca tylko faktury tej firmy', async () => {
    const out = String(await tools('A').szukaj_faktury_sprzedazy.execute({ fraza: '', od: '2026-01-01', do: null }))
    expect(out).toContain('FV 7/12/2026')
    expect(out).not.toContain('Tajny nabywca firmy B')
  })

  it('wysyłka i „zapłacona” nie przyjmą id faktury innej firmy', async () => {
    const t = tools('A')
    const send = (await t.wyslij_fakture_mailem.execute({ id: INV_B, rodzaj: 'invoice', do: null })) as { ok: boolean }
    expect(send.ok).toBe(false)
    const paid = (await t.oznacz_zaplacona.execute({ id: INV_B, zaplacona: true })) as { ok: boolean }
    expect(paid.ok).toBe(false)
  })
})

describe('MiSKa: potwierdzenie zapisu w „Widok jako”', () => {
  it('superadmin oglądający konto właściciela nie zatwierdzi ani nie anuluje jego zapisu', async () => {
    db.miska_pending_writes = [
      { id: PW, company_id: 'A', user_id: 'ownerA', channel: 'app', status: 'pending', tool: 'x', args: {} },
    ]
    sessionUser = {
      id: 'ownerA',
      role: 'client',
      email: 'ownerA@t',
      name: 'ownerA',
      previewBy: { id: 'root', name: 'root', email: 'root@t' },
    }
    const body = (yes: boolean) =>
      req('/api/si-msk/potwierdz', {
        method: 'POST',
        body: JSON.stringify({ id: PW, yes }),
        headers: { 'content-type': 'application/json' },
      })
    expect((await confirmRoute.POST(body(false))).status).toBe(403)
    expect((await confirmRoute.POST(body(true))).status).toBe(403)
    expect(db.miska_pending_writes[0].status).toBe('pending')
  })
})
