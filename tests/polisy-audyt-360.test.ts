import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// Audyt 360 z 22.12.2026, sekcja 05 „Polisy ubezpieczeniowe”: I01 (R14), I02 (R15–R16), I03 (R1–R5, R28).

type Row = Record<string, unknown>
const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  writes: [] as { table: string; op: string; values: Record<string, unknown>; filters: [string, unknown][] }[],
  or: [] as string[],
  guards: [] as Record<string, unknown>[],
  moduleOff: false,
}))

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from(table: string) {
      const filters: [string, unknown][] = []
      let op = 'select'
      let values: Row = {}
      const rows = () => (h.tables[table] ?? []).filter(r => filters.every(([k, v]) => r[k] === v))
      const run = () => {
        if (op === 'select') return rows()
        h.writes.push({ table, op, values, filters: [...filters] })
        const hit = op === 'insert' ? [values] : rows()
        if (op === 'update') hit.forEach(r => Object.assign(r, values))
        return hit
      }
      const q: Record<string, unknown> = {
        eq: (k: string, v: unknown) => (filters.push([k, v]), q),
        or: (s: string) => (h.or.push(s), q),
        insert: (v: Row) => ((op = 'insert'), (values = v), q),
        update: (v: Row) => ((op = 'update'), (values = v), q),
        maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
        single: async () => ({ data: run()[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
          Promise.resolve({ data: run(), error: null }).then(ok, bad),
      }
      for (const m of ['select', 'order', 'ilike', 'in', 'limit', 'range', 'gte', 'lte', 'neq', 'is', 'not'])
        q[m] = () => q
      return q
    },
  }),
}))
vi.mock('@/lib/modules/server', () => ({
  companiesWithModuleDisabled: async (ids: string[]) => new Set(h.moduleOff ? ids : []),
}))
vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: async (_id: string, opts: Row) => (h.guards.push(opts), { access: { user: { id: 'u1' } } }),
  requireRowCompanyAccess: async (_t: string, _id: string, opts: Row) => (
    h.guards.push(opts),
    { access: { user: { id: 'u1' } }, companyId: 'c1' }
  ),
}))

import { GET, PATCH } from '@/app/api/insurance-policies/route'
import { POST as addVehicle } from '@/app/api/vehicles/route'
import { cleanPolicyInput } from '@/lib/insurance/policy-input'
import { isIsoDate } from '@/lib/inspections/core'

const policy = (p: Row = {}): Row => ({
  id: 'p1',
  company_id: 'c1',
  policy_number: 'OC/1',
  policy_type: 'oc_auto',
  insurer_name: 'PZU',
  insured_object: 'Pojazd Toyota Yaris, nr rej. WX 12345',
  start_date: '2026-02-01',
  end_date: '2027-01-31',
  status: 'active',
  vehicle_id: null,
  ...p,
})
const get = (qs = '') => GET(new NextRequest(`http://x/api/insurance-policies?company_id=c1${qs}`))
const patch = (body: Row) =>
  PATCH(new NextRequest('http://x/api/insurance-policies', { method: 'PATCH', body: JSON.stringify(body) }))

beforeEach(() => {
  h.tables = { insurance_policies: [policy()], vehicles: [{ id: 'v1', company_id: 'c1', registration: 'WX 12345' }] }
  h.writes = []
  h.or = []
  h.guards = []
  h.moduleOff = false
  vi.useRealTimers()
})

describe('I01: odczyt polis nie zapisuje', () => {
  it('R14: GET pokazuje proponowane auto, ale nie zmienia bazy', async () => {
    const d = await (await get()).json()
    expect(d.policies[0].vehicle_id).toBe('v1')
    expect(h.writes).toEqual([])
    expect(h.tables.insurance_policies[0].vehicle_id).toBeNull()
  })

  const add = () =>
    addVehicle(
      new NextRequest('http://x/api/vehicles', {
        method: 'POST',
        body: JSON.stringify({ company_id: 'c1', registration: 'WX 12345' }),
      }),
    )
  it('dodanie auta (komenda z prawem zapisu) zapisuje przypisanie polisy', async () => {
    expect((await add()).status).toBe(200)
    expect(h.guards[0]).toMatchObject({ write: true })
    expect(h.writes.filter(w => w.table === 'insurance_policies')).toMatchObject([{ values: { vehicle_id: 'v1' } }])
  })
  it('wyłączony moduł Polisy: dodanie auta nie rusza polis', async () => {
    h.moduleOff = true
    await add()
    expect(h.writes.filter(w => w.table === 'insurance_policies')).toEqual([])
  })
})

describe('I02: filtr miesiąca', () => {
  const filter = (from: string, next: string) =>
    `and(end_date.gte.${from},end_date.lt.${next}),and(next_payment_date.gte.${from},next_payment_date.lt.${next})`
  it.each([
    ['2027-02', '2027-02-01', '2027-03-01'],
    ['2028-02', '2028-02-01', '2028-03-01'],
    ['2026-12', '2026-12-01', '2027-01-01'],
  ])('R15–R16: %s ma cały przedział dla każdej daty', async (month, from, next) => {
    await get(`&month=${month}`)
    expect(h.or).toEqual([filter(from, next)])
  })
  it.each(['2027-13', '2027-00', '2027-2', 'abc', '2027-02,id.gt.0'])('zły miesiąc %s → 400', async month => {
    expect((await get(`&month=${encodeURIComponent(month)}`)).status).toBe(400)
    expect(h.or).toEqual([])
  })
})

describe('I03: daty, kwoty i status', () => {
  const form = {
    policy_number: 'OC/1',
    policy_type: 'oc_auto',
    insurer_name: 'PZU',
    start_date: '2026-02-01',
    end_date: '2027-01-31',
    premium_amount: '1 234,50',
    payment_later: true,
  }
  it('R1: 2027-02-30 nie jest datą', () => {
    expect(isIsoDate('2027-02-30')).toBe(false)
    expect(isIsoDate('2027-02-29')).toBe(false)
    expect(isIsoDate('2028-02-29')).toBe(true)
  })
  it('R2: polisa z nieistniejącą datą odrzucona z komunikatem', () => {
    expect(cleanPolicyInput({ ...form, end_date: '2027-02-30' }).error).toContain('data końca')
    expect(cleanPolicyInput({ ...form, start_date: '2026-02-30' }).error).toContain('data początku')
    expect(cleanPolicyInput({ next_payment_date: '2027-04-31' }, true).error).toContain('płatności')
  })
  it('R3: ujemna składka odrzucona', () => {
    expect(cleanPolicyInput({ ...form, premium_amount: -1 }).error).toContain('ujemna')
    expect(cleanPolicyInput({ next_payment_amount: '-0,50' }, true).error).toContain('ujemna')
  })
  it.each(['abc', '12abc', '1.234,56', true, {}, 1e9])('R4: błędna kwota %s to błąd, a nie zero', v => {
    expect(cleanPolicyInput({ ...form, premium_amount: v }).error).toContain('Składka')
  })
  it('R5: prawidłowa polisa przechodzi, pusta składka to 0', () => {
    const r = cleanPolicyInput(form)
    expect(r.error).toBeUndefined()
    expect(r.fields.premium_amount).toBe(1234.5)
    expect(cleanPolicyInput({ ...form, premium_amount: '' }).fields.premium_amount).toBe(0)
  })

  it.each([
    ['2027-01-31T12:00:00Z', 'expiring_soon'],
    ['2027-01-31T21:59:00Z', 'expiring_soon'], // 23:59 w Kijowie
    ['2027-01-31T22:01:00Z', 'expired'], // 1.02, 00:01 w Kijowie
    ['2027-01-01T12:00:00Z', 'expiring_soon'],
    ['2026-12-31T12:00:00Z', 'active'],
  ])('R28: polisa do 31.01.2027, teraz %s → %s', async (now, status) => {
    vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] })
    expect((await (await get()).json()).policies[0].status).toBe(status)
  })

  it('PATCH sprawdza kolejność dat razem z zapisanym rekordem', async () => {
    const r = await patch({ id: 'p1', end_date: '2026-01-15' })
    expect(r.status).toBe(400)
    expect((await r.json()).error).toContain('wcześniejsza')
    expect((await patch({ id: 'p1', start_date: '2027-02-01' })).status).toBe(400)
    expect(h.writes).toEqual([])
    expect((await patch({ id: 'p1', end_date: '2027-02-15' })).status).toBe(200)
  })
})
