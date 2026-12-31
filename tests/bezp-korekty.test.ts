import { beforeEach, describe, expect, it, vi } from 'vitest'

// N1 (stan „przed” korekty z bazy, nie z żądania) i (korekta in minus w JPK_V7
// w okresie wystawienia korekty). Atrapa bazy, dane syntetyczne.

type Row = Record<string, unknown>
const DATA: Record<string, Row[]> = {}

function builder(table: string) {
  const eq: [string, unknown][] = []
  const neq: [string, unknown][] = []
  let single = false
  let limit = Infinity
  const rows = () => {
    const src =
      table === 'ksef_imported_invoices'
        ? (DATA[`${table}:${String(eq.find(([k]) => k === 'subject_type')?.[1])}`] ?? [])
        : (DATA[table] ?? [])
    return src
      .filter(r => eq.every(([k, v]) => k === 'subject_type' || r[k] === v))
      .filter(r => neq.every(([k, v]) => r[k] !== v))
      .slice(0, limit)
  }
  const chain: Record<string, unknown> = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === 'then')
          return (res: (v: unknown) => void) => {
            const r = rows()
            res({ data: single ? (r[0] ?? null) : r, error: null })
          }
        return (...args: unknown[]) => {
          if (prop === 'eq') eq.push([String(args[0]), args[1]])
          if (prop === 'neq') neq.push([String(args[0]), args[1]])
          if (prop === 'limit') limit = Number(args[0])
          if (prop === 'maybeSingle' || prop === 'single') single = true
          return chain
        }
      },
    },
  )
  return chain
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: (t: string) => builder(t) }) }))
vi.mock('@/lib/auth/company-access', () => ({ requireCompanyAccess: async () => ({ error: 'brak' }) }))
vi.mock('@/lib/ksef/exchange-rates', () => ({ ensureKsefExchangeRatesQuietly: async () => {} }))
vi.mock('@/lib/cash-register/server', () => ({ loadCashReports: async () => ({ reports: [] }) }))
vi.mock('@/lib/supabase/fetch-all', () => ({
  chunks: <T>(l: T[], n = 200) => {
    const out: T[][] = []
    for (let i = 0; i < l.length; i += n) out.push(l.slice(i, i + n))
    return out
  },
  fetchAll: async (fn: (a: number, b: number) => unknown) => ((await fn(0, 999)) as { data: unknown }).data,
}))

import { buildVatRegister } from '@/lib/jpk/vat-register'
import { prepareInvoiceInput } from '@/lib/invoicing/classification-server'
import { buildInvoice, type InvoiceInput } from '@/lib/invoicing/invoice-service'

beforeEach(() => {
  for (const k of Object.keys(DATA)) delete DATA[k]
})

const kor = (over: Row) => ({
  id: 'kor-1',
  company_id: 'co-test',
  status: 'issued',
  kind: 'KOR',
  number: 'KOR/1/12/2026',
  issue_date: '2026-12-10',
  sale_date: '2026-11-15',
  currency: 'UAH',
  exchange_rate: null,
  buyer_id_type: 'NIP',
  buyer_nip: '5260250274',
  buyer_name: 'Nabywca Syntetyczny',
  ksef_number: 'K1',
  ksef_status: 'accepted',
  ...over,
})

describe('korekta sprzedaży w JPK_V7 – okres ujęcia', () => {
  it('korekta in minus z 2026-12-10 do sprzedaży z 2026-11-15 jest w ewidencji grudnia, nie listopada', async () => {
    DATA.sales_invoices = [kor({ vat_breakdown: [{ rate: '23', net: -1000, vat: -230, gross: -1230 }] })]
    const dec = await buildVatRegister('co-test', 2026, 12, 'sale')
    const nov = await buildVatRegister('co-test', 2026, 11, 'sale')
    expect(dec.salesTotals.K_19).toBe(-1000)
    expect(dec.salesTotals.K_20).toBe(-230)
    expect(nov.salesTotals.K_20 ?? 0).toBe(0)
  })

  it('korekta in plus zostaje w okresie faktury pierwotnej, z uwagą dla księgowej', async () => {
    DATA.sales_invoices = [kor({ vat_breakdown: [{ rate: '23', net: 100, vat: 23, gross: 123 }] })]
    const nov = await buildVatRegister('co-test', 2026, 11, 'sale')
    const dec = await buildVatRegister('co-test', 2026, 12, 'sale')
    expect(nov.salesTotals.K_20).toBe(23)
    expect(nov.sales[0].warnings.join(' ')).toMatch(/in plus/)
    expect(dec.salesTotals.K_20 ?? 0).toBe(0)
  })

  it('zwykła faktura dalej według daty sprzedaży', async () => {
    DATA.sales_invoices = [
      kor({ kind: 'VAT', number: 'FV/1', vat_breakdown: [{ rate: '23', net: 100, vat: 23, gross: 123 }] }),
    ]
    const nov = await buildVatRegister('co-test', 2026, 11, 'sale')
    expect(nov.salesTotals.K_20).toBe(23)
  })
})

describe('korekta – stan „przed” z faktury korygowanej (serwer)', () => {
  const item = (invoice_id: string, quantity: number, is_before = false, unit_price = 100) => ({
    invoice_id,
    is_before,
    position: 1,
    product_id: null,
    name: 'Usługa',
    pkwiu: null,
    gtu: null,
    unit: 'szt.',
    quantity,
    unit_price,
    discount_pct: 0,
    vat_rate: '23',
  })
  const input = (before: number, after: number): InvoiceInput =>
    ({
      company_id: 'co-1',
      kind: 'KOR',
      issue_date: '2026-12-10',
      sale_date: '2026-11-15',
      corrected_invoice_id: 'orig-1',
      correction_reason: 'Zwrot towaru',
      buyer_id_type: 'NIP',
      buyer_nip: '5260250274',
      buyer_name: 'Nabywca',
      items: [
        { name: 'Usługa', quantity: after, unit_price: 100, vat_rate: '23', is_before: false },
        // „przed” podane w żądaniu niezgodnie z fakturą pierwotną (w bazie: 2 szt.)
        { name: 'Usługa', quantity: before, unit_price: 100, vat_rate: '23', is_before: true },
      ],
    }) as InvoiceInput

  it('pozycje „przed” z żądania są zastąpione pozycjami faktury pierwotnej', async () => {
    DATA.sales_invoices = [{ id: 'orig-1', company_id: 'co-1', currency: 'UAH', status: 'issued' }]
    DATA.sales_invoice_items = [item('orig-1', 2)]
    const { input: out } = await prepareInvoiceInput(input(100, 1), { userId: 'u1' })
    const before = (out.items ?? []).filter(i => i.is_before)
    expect(before).toHaveLength(1)
    expect(Number(before[0].quantity)).toBe(2)
    const built = buildInvoice(out, false)
    if ('errors' in built) throw new Error(built.errors.join())
    // 1 szt. po − 2 szt. przed = −100 netto
    expect(Number(built.row.net_total)).toBe(-100)
    expect(Number(built.row.vat_total)).toBe(-23)
  })

  it('kolejna korekta: stan „przed” = stan po ostatniej wystawionej korekcie', async () => {
    DATA.sales_invoices = [
      { id: 'orig-1', company_id: 'co-1', currency: 'UAH', status: 'issued' },
      { id: 'kor-a', company_id: 'co-1', corrected_invoice_id: 'orig-1', status: 'issued', kind: 'KOR' },
    ]
    DATA.sales_invoice_items = [item('orig-1', 2), item('kor-a', 2, true), item('kor-a', 1, false)]
    const { input: out } = await prepareInvoiceInput(input(2, 0), { userId: 'u1' })
    const built = buildInvoice(out, false)
    if ('errors' in built) throw new Error(built.errors.join())
    // po pierwszej korekcie zostało 1 szt.; druga do zera = −100, nie −200
    expect(Number(built.row.net_total)).toBe(-100)
  })
})
