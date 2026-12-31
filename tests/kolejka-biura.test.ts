import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  failing: new Set<string>(),
  scope: ['a', 'b', 'c', 'd', 'e'] as string[],
}))

/** Mała baza w pamięci: tylko filtry, których używają listy biura i rachunki umów. */
function query(table: string) {
  const tests: ((r: Row) => boolean)[] = []
  let one = false
  let range: [number, number] | null = null
  const q: Record<string, unknown> = {
    then: (ok: (v: unknown) => unknown) => {
      if (h.failing.has(table)) return Promise.resolve({ data: null, error: { message: 'awaria', code: 'X' } }).then(ok)
      const rows = (h.tables[table] ?? []).filter(r => tests.every(t => t(r)))
      const data = one ? (rows[0] ?? null) : range ? rows.slice(range[0], range[1] + 1) : rows
      return Promise.resolve({ data, error: null, count: rows.length }).then(ok)
    },
  }
  const add = (t: (r: Row) => boolean) => (tests.push(t), q)
  Object.assign(q, {
    eq: (c: string, v: unknown) => add(r => r[c] === v),
    neq: (c: string, v: unknown) => add(r => r[c] !== v),
    in: (c: string, v: unknown[]) => add(r => v.includes(r[c])),
    is: (c: string, v: unknown) => add(r => (r[c] ?? null) === v),
    not: (c: string, op: string, v: unknown) => (op === 'is' ? add(r => (r[c] ?? null) !== v) : q),
    lte: (c: string, v: string) => add(r => r[c] != null && String(r[c]) <= v),
    or: () => q,
    select: () => q,
    order: () => q,
    limit: () => q,
    range: (a: number, b: number) => ((range = [a, b]), q),
    maybeSingle: () => ((one = true), q),
  })
  return q
}
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({ from: query, rpc: async () => ({ data: [], error: null }) }),
}))
vi.mock('@/lib/auth/company-access', () => ({
  requireAccountantPanel: async () => ({ user: { id: 'u1' }, scope: h.scope }),
  narrowPanelScope: async (_u: string, scope: string[]) => scope,
}))
vi.mock('@/lib/zus/registration-data', () => ({ pendingRegistrations: async () => new Map() }))

import { NextRequest } from 'next/server'
import { GET as overview } from '@/app/api/accountant/overview/route'
import { GET as queue } from '@/app/api/office/queue/route'
import { billsForContract } from '@/lib/contracts/server'
import { splitBills } from '@/lib/contracts/bills-core'
import { taxesDue } from '@/lib/office/queue-core'

const list = async (kind: string) => {
  const r = await queue(new NextRequest(`http://x/api/office/queue?kind=${kind}`))
  return { status: r.status, body: await r.json() }
}

describe('kafelki „wszystkie firmy” i listy pod nimi (UX-05)', () => {
  beforeEach(() => {
    h.failing.clear()
    // Macierz R4: pięć firm, nowe faktury 2 + 3 + 2 + 2 + 0
    const perCompany: [string, number][] = [
      ['a', 2],
      ['b', 3],
      ['c', 2],
      ['d', 2],
      ['e', 0],
    ]
    h.tables = {
      companies: perCompany.map(([id]) => ({ id, name: `Firma ${id}`, nip: null, deleted_at: null, is_demo: false })),
      ksef_imported_invoices: perCompany.flatMap(([id, n]) =>
        Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, company_id: id, review_status: 'new' })),
      ),
    }
  })

  it('kafelek i lista pokazują tę samą liczbę faktur wszystkich klientów', async () => {
    const o = await (await overview()).json()
    expect(o.totals.ksef_new).toBe(9)
    expect(o.companies.map((c: Row) => c.ksef_new)).toEqual([2, 3, 2, 2, 0])
    const l = await list('ksef')
    expect(l.body.count).toBe(9)
    expect(new Set(l.body.rows.map((r: Row) => r.company_id)).size).toBe(4)
    expect((await list('zamkniecie')).body.count).toBe(o.totals.to_close)
  })

  it('awaria źródła KSeF: brak liczby zamiast 0, reszta kafelków działa, lista zgłasza błąd', async () => {
    h.failing.add('ksef_imported_invoices')
    const o = await (await overview()).json()
    expect(o.totals.ksef_new).toBeNull()
    expect(o.companies[0].ksef_new).toBeNull()
    expect(o.totals.open_changes).toBe(0)
    expect((await list('ksef')).status).toBeGreaterThanOrEqual(500)
  })

  it('nieznana lista = 400', async () => {
    expect((await list('inne')).status).toBe(400)
  })

  it('podatki: po terminie i w 5 dni roboczych, zapłacone pominięte', () => {
    const row = (id: string, due_date: string, paid_amount = 0) => ({
      id,
      company_id: 'a',
      month: '2026-11',
      tax_type: 'VAT',
      amount: 100,
      paid_amount,
      due_date,
    })
    const r = taxesDue(
      [row('stary', '2026-10-26'), row('swieta', '2026-12-25'), row('zaplacony', '2026-12-10', 100)],
      '2026-12-26',
    )
    expect(r.map(x => [x.id, x.due_date, x.overdue])).toEqual([
      ['stary', '2026-10-26', true],
      ['swieta', '2026-12-25', true],
    ])
  })
})

describe('rachunki przy umowie (CON-02)', () => {
  const A = 'umowa-a'
  const B = 'umowa-b'
  beforeEach(() => {
    h.failing.clear()
    const bill = (id: string, company_id: string, gross_amount: number) => ({
      id,
      company_id,
      gross_amount,
      subject_type: 'Subject2',
      seller_nip: '5270000000',
      review_status: 'accepted',
    })
    const contract = (id: string, company_id: string) => ({ id, company_id, counterparty_nip: '5270000000' })
    h.tables = {
      company_contracts: [contract(A, 'f'), contract(B, 'f'), contract('obca', 'g')],
      ksef_imported_invoices: [bill('100', 'f', 100), bill('200', 'f', 200), bill('300', 'f', 300), bill('9', 'g', 9)],
      documents: [
        { company_id: 'f', ksef_invoice_id: '100', company_contract_id: A },
        { company_id: 'f', ksef_invoice_id: '200', company_contract_id: B },
      ],
    }
  })
  it('dwie umowy z jednym NIP: każda ma tylko swój rachunek, nieprzypisane osobno', async () => {
    const a = await billsForContract('f', A)
    expect(a?.bills.map(b => b.id)).toEqual(['100'])
    expect(a?.unassigned.map(b => b.id)).toEqual(['300'])
    expect((await billsForContract('f', B))?.bills.map(b => b.id)).toEqual(['200'])
  })
  it('umowa innej firmy: brak wyniku; awaria: błąd, nie pusta lista', async () => {
    expect(await billsForContract('f', 'obca')).toBeNull()
    h.failing.add('ksef_imported_invoices')
    await expect(billsForContract('f', A)).rejects.toBeTruthy()
  })
  it('rachunek przypięty do dwóch umów jest przy obu', () => {
    const both = [
      { invoice_id: '1', contract_id: A },
      { invoice_id: '1', contract_id: B },
    ]
    expect(splitBills([{ id: '1' }], both, A)).toEqual({ bills: [{ id: '1' }], unassigned: [] })
  })
})
