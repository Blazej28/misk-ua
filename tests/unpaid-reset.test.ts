import { beforeEach, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isDay, resetPlan, resetUnpaid } from '@/lib/invoicing/unpaid-reset'
import { unpaidResetTool } from '@/lib/si-msk/unpaid-reset-tool'
import { needsConfirmation, resultText } from '@/lib/si-msk/pending-writes-core'
import { appWriteTools } from '@/lib/si-msk/write-tools'

type Row = Record<string, unknown> & { id: string }
let rows: Row[]

/** Atrapa tabeli faktur: filtry, których używa kod, liczone naprawdę. */
const db = {
  from: () => {
    const tests: ((r: Row) => boolean)[] = []
    let patch: Record<string, unknown> | null = null
    let range: [number, number] = [0, 999]
    const q = {
      select: () => q,
      order: () => q,
      or: () => q,
      update: (p: Record<string, unknown>) => ((patch = p), q),
      eq: (k: string, v: unknown) => (tests.push(r => r[k] === v), q),
      neq: (k: string, v: unknown) => (tests.push(r => r[k] !== v), q),
      lt: (k: string, v: string) => (tests.push(r => String(r[k]) < v), q),
      not: (k: string, _op: string, v: string) => (
        tests.push(r => !v.slice(1, -1).split(',').includes(String(r[k]))),
        q
      ),
      range: (a: number, b: number) => ((range = [a, b]), q),
      then: (ok: (v: unknown) => unknown) => {
        const hit = rows.filter(r => tests.every(t => t(r)))
        if (patch) for (const r of hit) Object.assign(r, patch)
        return Promise.resolve({ data: hit.slice(range[0], range[1] + 1).map(r => ({ ...r })), error: null }).then(ok)
      },
    }
    return q
  },
} as unknown as SupabaseClient

const row = (id: string, o: Record<string, unknown> = {}): Row => ({
  id,
  company_id: 'c1',
  subject_type: 'Subject2',
  review_status: 'new',
  issue_date: '2026-11-01',
  due_date: '2026-11-15',
  gross_amount: 100,
  gross_pln: 100,
  paid_amount: null,
  payment_status: 'unpaid',
  ...o,
})
const status = () => Object.fromEntries(rows.map(r => [r.id, r.payment_status]))
const DAY = '2026-12-30'

beforeEach(() => {
  rows = [
    row('stara'),
    row('czesciowa', { payment_status: 'partial', paid_amount: 40 }),
    row('euro', { gross_amount: 10, gross_pln: 43 }),
    row('termin-pozniej', { due_date: '2027-01-10' }),
    row('z-dzisiaj', { issue_date: DAY }),
    row('zaplacona', { payment_status: 'paid', paid_at: '2026-11-10' }),
    row('ukryta', { review_status: 'hidden' }),
    row('sprzedaz', { subject_type: 'Subject1' }),
    row('inna-firma', { company_id: 'c2' }),
  ]
})

describe('„Zacznij od nowa” z zaległymi płatnościami', () => {
  it('plan: liczba i suma „zostało do zapłaty” w PLN', async () => {
    const p = await resetPlan(db, 'c1', DAY)
    expect(p).toMatchObject({ count: 3, total: 203, upcomingCount: 1, upcomingTotal: 100 })
  })

  it('oznacza zaległe, a resztę zostawia', async () => {
    expect(await resetUnpaid(db, 'c1', DAY, true)).toEqual({ done: 3, failed: 0, total: 203 })
    expect(status()).toEqual({
      stara: 'paid',
      czesciowa: 'paid',
      euro: 'paid',
      'termin-pozniej': 'unpaid',
      'z-dzisiaj': 'unpaid',
      zaplacona: 'paid',
      ukryta: 'unpaid',
      sprzedaz: 'unpaid',
      'inna-firma': 'unpaid',
    })
    expect(rows.find(r => r.id === 'czesciowa')!.paid_amount).toBe(100)
    expect(rows.find(r => r.id === 'zaplacona')!.paid_at).toBe('2026-11-10')
  })

  it('na życzenie także te przed terminem', async () => {
    expect((await resetUnpaid(db, 'c1', DAY, false)).done).toBe(4)
  })

  it('sprawdza dzień', () => {
    expect(isDay('2026-12-30')).toBe(true)
    for (const v of ['2026-13-45', '2026-02-30', '30.12.2026', '', null]) expect(isDay(v)).toBe(false)
  })
})

describe('MiSKa: „wyzeruj mi zaległe płatności”', () => {
  it('pyta z liczbą i kwotą, niczego nie zmienia, a po „Zapisz” zmienia tylko faktury z pytania', async () => {
    const t = unpaidResetTool({ supabase: db, companyId: 'c1' })
    expect(needsConfirmation('wyzeruj_zalegle', {})).toBe(true)
    const p = await t.prepare({ przed_dniem: DAY })
    if (!p || !('question' in p)) throw new Error('brak pytania')
    expect(p.question).toContain('3, разом 203,00 грн')
    expect(p.question).toContain('(1)')
    expect(status().stara).toBe('unpaid')
    rows.push(row('nowa'))
    const r = resultText('wyzeruj_zalegle', await t.runTarget({}, JSON.parse(JSON.stringify(p.target))))
    expect(r.ok).toBe(true)
    expect(r.text).toContain('3')
    expect(status()).toMatchObject({ stara: 'paid', nowa: 'unpaid', 'termin-pozniej': 'unpaid' })
  })

  it('narzędzie tylko z uprawnieniem do dokumentów i nie w „Widoku jako”', () => {
    const has = (permissions: string[], preview = false) =>
      'wyzeruj_zalegle' in
      appWriteTools({
        supabase: db,
        companyId: 'c1',
        access: { userId: 'u', role: 'company_owner', permissions, isSuperAdmin: false, preview },
        sections: ['costs'],
        actions: [],
      })
    expect(has(['documents'])).toBe(true)
    expect(has(['invoices'])).toBe(false)
    expect(has(['documents'], true)).toBe(false)
  })
})
