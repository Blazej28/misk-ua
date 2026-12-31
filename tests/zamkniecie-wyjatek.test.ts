import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// UX-07 (macierz regresji R4): awaria bazy nie wygląda jak pusta baza, a miesiąc z brakami zamyka się tylko z powodem

let db: ChaosDb
const closeMonth = vi.fn(async (..._a: unknown[]) => ({ state: { totals: {} } }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/bank/accountant-visibility', () => ({
  bankVisibility: async () => ({ sees: () => true }),
  filterTxQuery: (q: unknown) => q,
}))
vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: async () => ({ access: { role: 'accountant', user: { id: 'u1' } } }),
}))
vi.mock('@/lib/tax/access', () => ({ isAccountantFor: () => true }))
vi.mock('@/lib/closing/check', () => ({
  closeMonth: (...a: unknown[]) => closeMonth(...a),
  reopenMonth: vi.fn(),
  checkClosedMonths: vi.fn(),
}))

import { closingStepFacts, closingStepsFor } from '@/lib/closing/steps-server'
import { POST } from '@/app/api/closing/route'

const C = '00000000-0000-4000-8000-0000000000c1'
const close = (extra: object = {}) =>
  POST({ json: async () => ({ company_id: C, month: '2026-11', action: 'close', ...extra }) } as never)

beforeEach(() => {
  db = new ChaosDb()
  db.tables.companies = [{ id: C, vat_payer: true, legal_form: 'JDG', tax_form: 'liniowy' }]
  closeMonth.mockClear()
})

describe('kroki zamknięcia przy awarii bazy', () => {
  it('pusta baza daje zera, awaria zapytań daje „nie wiadomo”', async () => {
    const empty = await closingStepFacts(C, '2026-11', null)
    expect([empty.openMissing, empty.unbooked, empty.photosPending]).toEqual([0, 0, 0])

    db.failWhen(o => o.op === 'select')
    const { facts, steps } = await closingStepsFor(C, '2026-11', null)
    expect([facts.openMissing, facts.unbooked, facts.photosPending, facts.closed]).toEqual([null, null, null, null])
    expect(steps.filter(s => s.state === 'done')).toEqual([])
  })
})

describe('„Zamknij miesiąc” przez API', () => {
  it('z niesprawdzonym zdjęciem odpowiada 409 z listą i niczego nie zamyka', async () => {
    db.tables.ksef_imported_invoices = [
      { id: 'f1', company_id: C, booking_type: 'cost', issue_date: '2026-11-10', photo_review_status: 'pending' },
    ]
    const r = await close()
    expect(r.status).toBe(409)
    const j = await r.json()
    expect(j.needs_reason).toBe(true)
    expect(j.blockers.map((b: { key: string }) => b.key)).toContain('docs')
    expect((await close({ exception_reason: 'bo tak' })).status).toBe(409)
    expect(closeMonth).not.toHaveBeenCalled()

    const ok = await close({ exception_reason: 'Klient dośle paragon w styczniu' })
    expect(ok.status).toBe(200)
    expect(closeMonth.mock.calls[0][3]).toMatchObject({ reason: 'Klient dośle paragon w styczniu' })
  })

  it('awaria bazy też nie pozwala zamknąć miesiąca po cichu', async () => {
    db.failWhen(o => o.table === 'ksef_imported_invoices')
    expect((await close()).status).toBe(409)
    expect(closeMonth).not.toHaveBeenCalled()
  })
})
