/**
 * Audyt 360 SEC-16: lista płac zaksięgowana, cofnięta, przeliczona i księgowana ponownie nie może zostać w księgach ze
 * starymi kwotami. Prawdziwe trasy, atrapa bazy, dane syntetyczne.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/gl/db', () => ({ glClient: () => db }))
vi.mock('@/lib/modules/server', () => ({ getCompanyScopeOn: async () => ({ pelna: true }) }))
vi.mock('@/lib/tax-forms', async o => ({ ...(await o<object>()), accountingScope: () => ({ pelna: true }) }))
vi.mock('@/lib/auth/company-access', () => ({
  jsonError: (status: number, error: string) => Response.json({ error }, { status }),
  requireCompanyAccess: async () => ({ access: { user: { id: 'U' }, permissions: [], isSuperAdmin: true } }),
}))

import { POST } from '@/app/api/ksiegowosc/listy-plac/route'

const book = async () => {
  const res = await POST(
    new NextRequest('https://x.test/api/ksiegowosc/listy-plac', {
      method: 'POST',
      body: JSON.stringify({ companyId: 'F', listId: 'L' }),
    }),
  )
  return { status: res.status, body: (await res.json()) as { error?: string; change?: string } }
}
const entries = () => db.rows('gl_entries')
/** Saldo stron w księgach: suma obrotów konta po danej stronie (storno czerwone ma kwoty ujemne). */
const turnover = (account: string, side: string) =>
  db
    .rows('gl_lines')
    .filter(l => l.account_number === account && l.side === side)
    .reduce((s, l) => s + Number(l.amount), 0)
/** Kadrowa cofa zatwierdzenie i przelicza listę. */
const recalc = (gross: number) => {
  db.rows('payroll_lists')[0].status = 'calculated'
  Object.assign(db.rows('payroll_entries')[0], { gross_salary: gross, zus_employer: gross / 5 })
}
const post = () => entries().forEach((e, i) => Object.assign(e, { status: 'posted', entry_no: i + 1 }))

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-30T10:00:00Z'), toFake: ['Date'] })
  db = new ChaosDb()
  db.unique('gl_entries', ['company_id', 'source_key'], r => r.source_key != null)
  db.unique('gl_entries', ['reversal_of'], r => r.reversal_of != null)
  db.rows('companies').push({ id: 'F' })
  db.rows('payroll_lists').push({
    id: 'L',
    company_id: 'F',
    name: 'LP 11/2026',
    status: 'approved_by_accountant',
    pay_period_start: '2026-11-01',
    pay_period_end: '2026-11-30',
  })
  db.rows('payroll_entries').push({
    id: 'E',
    company_id: 'F',
    payroll_list_id: 'L',
    employee_id: 'P',
    status: 'approved',
    gross_salary: 5000,
    zus_employee: 685.5,
    health_insurance: 388.3,
    pit_tax: 300,
    zus_ppk: 0,
    zus_employer: 1000,
  })
})
afterEach(() => vi.useRealTimers())

describe('ponowne księgowanie listy płac', () => {
  it('pierwszy raz: jeden dowód PLA z kluczem listy', async () => {
    expect(await book()).toMatchObject({ status: 200, body: { change: 'new' } })
    expect(entries()).toMatchObject([{ source_key: 'pay:L', status: 'buffer', booking_date: '2026-11-30' }])
    expect(turnover('404', 'Wn')).toBe(5000)
  })

  it('te same kwoty → dowód zostaje, nic nie przybywa', async () => {
    await book()
    recalc(5000)
    expect((await book()).body.change).toBe('same')
    expect(entries()).toHaveLength(1)
    expect(db.rows('payroll_lists')[0].status).toBe('booked')
  })

  it('dowód w buforze i nowe kwoty → zastąpiony, klucz bez zmian', async () => {
    await book()
    recalc(6000)
    expect((await book()).body.change).toBe('replaced')
    expect(entries()).toMatchObject([{ source_key: 'pay:L' }])
    const id = entries()[0].id
    const lines = db.rows('gl_lines').filter(l => l.entry_id === id)
    expect(lines.find(l => l.account_number === '404')?.amount).toBe(6000)
  })

  it('dowód zaksięgowany i nowe kwoty → storno i nowy dowód; suma w księgach = nowa lista', async () => {
    await book()
    post()
    recalc(6000)
    expect((await book()).body.change).toBe('reversed')
    expect(entries().map(e => [e.source_key, e.reversal_of ?? null, e.status])).toEqual([
      ['pay:L', null, 'posted'],
      [null, entries()[0].id, 'buffer'],
      ['pay:L:2', null, 'buffer'],
    ])
    expect(turnover('404', 'Wn')).toBe(6000)
    expect(turnover('405', 'Wn')).toBe(1200)
    expect(turnover('231', 'Ma')).toBe(6000)

    // kolejna poprawka odnosi się do ostatniego dowodu, nie do pierwszego
    post()
    recalc(5500)
    expect((await book()).body.change).toBe('reversed')
    expect(entries().at(-1)).toMatchObject({ source_key: 'pay:L:3' })
    expect(turnover('404', 'Wn')).toBe(5500)
  })

  it('dowód ręcznie wystornowany → nowy dowód, bez drugiego storna', async () => {
    await book()
    post()
    entries().push({ id: 'ST', company_id: 'F', reversal_of: entries()[0].id, status: 'buffer', source_key: null })
    recalc(5000)
    expect((await book()).body.change).toBe('new')
    expect(entries().filter(e => e.reversal_of)).toHaveLength(1)
    expect(entries().at(-1)).toMatchObject({ source_key: 'pay:L:2' })
  })

  it('dowód z „Generuj propozycje” (bez potrąceń): te same kwoty zostają, zmiana zachowuje jego układ', async () => {
    entries().push({
      id: 'A',
      company_id: 'F',
      source_key: 'pay:L',
      status: 'posted',
      booking_date: '2026-11-30',
      doc_number: 'LP',
      entry_no: 1,
    })
    for (const [account_number, side, amount] of [
      ['501', 'Wn', 5000],
      ['231', 'Ma', 5000],
      ['405', 'Wn', 1000],
      ['229', 'Ma', 1000],
    ])
      db.rows('gl_lines').push({ company_id: 'F', entry_id: 'A', account_number, side, amount })
    expect((await book()).body.change).toBe('same')
    recalc(6000)
    expect((await book()).body.change).toBe('reversed')
    expect(turnover('231', 'Ma')).toBe(6000)
    expect(turnover('231', 'Wn')).toBe(0)
  })

  it('miesiąc listy zamknięty: poprawka z dzisiejszą datą, a pierwszy dowód – odmowa', async () => {
    await book()
    post()
    db.rows('gl_periods').push({ company_id: 'F', period: '2026-11', status: 'closed' })
    recalc(6000)
    expect((await book()).body.change).toBe('reversed')
    expect(
      entries()
        .slice(1)
        .map(e => e.booking_date),
    ).toEqual(['2026-12-30', '2026-12-30'])

    db.tables.gl_entries = []
    db.tables.gl_lines = []
    recalc(6000)
    expect(await book()).toMatchObject({ status: 400, body: { error: expect.stringContaining('zamknięty') } })
    expect(entries()).toHaveLength(0)
  })

  it('nowy dowód się nie zapisał → storno też znika, lista nie jest „zaksięgowana”', async () => {
    await book()
    post()
    recalc(6000)
    let n = 0
    db.failWhen(o => o.table === 'gl_entries' && o.op === 'insert' && ++n === 2)
    expect((await book()).status).toBeGreaterThanOrEqual(400)
    expect(entries()).toHaveLength(1)
    expect(db.rows('payroll_lists')[0].status).toBe('calculated')
  })
})
