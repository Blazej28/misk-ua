import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeClient, store } from './bezpieczenstwo/fakedb'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
const doc = (vat: number) => ({ vat, revenue: vat * 5, cost: 0, label: 'FV', source: 'faktura' })
let items: Record<string, ReturnType<typeof doc>> = {}
vi.mock('@/lib/closing/state', async orig => ({
  ...(await orig<typeof import('@/lib/closing/state')>()),
  computeMonthState: async () => ({ items: { ...items }, totals: {}, rule: { label: 'CIT', rate: 0.09 } }),
}))

import { checkClosedMonths } from '@/lib/closing/check'

const changes = () => (store.month_closing_changes ?? []).map(r => String(r.item_key)).sort()

describe('zmiany po zamknięciu miesiąca przy równoległych sprawdzeniach', () => {
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k]
    items = { 'app:1': doc(230) }
    store.companies = [{ id: 'c', name: 'Zefir' }]
    store.month_closings = [
      { id: 'z', company_id: 'c', month: '2026-11', status: 'closed', items: {}, updated_at: '2026-12-01T10:00:00Z' },
    ]
  })

  it('dwa zapisy dokumentów naraz: zmiana i powiadomienie tylko raz', async () => {
    await Promise.all([1, 2, 3].map(() => checkClosedMonths({ companyId: 'c' })))
    expect(changes()).toEqual(['app:1'])
    expect(store.client_notifications).toHaveLength(1)
  })

  it('kolejny dokument dopisuje tylko siebie', async () => {
    await checkClosedMonths({ companyId: 'c' })
    items = { ...items, 'app:2': doc(46) }
    await checkClosedMonths({ companyId: 'c' })
    expect(changes()).toEqual(['app:1', 'app:2'])
  })
})
