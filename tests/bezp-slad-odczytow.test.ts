import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeClient, store } from './bezpieczenstwo/fakedb'

/** Audyt P7-03 / P5-04: odczyt danych firm z list zbiorczych i plików zostawia wpis w „Dostępach firmy”. */
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
import { noteSuperAdminReads } from '@/lib/auth/superadmin-audit'
import { supportAccessLabel } from '@/lib/support-access'

const events = () => store.company_admin_events ?? []
beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  store.companies = ['A', 'B', 'OWN', 'DEMO'].map(id => ({ id, name: id, nip: '1', is_demo: id === 'DEMO' }))
})

describe('ślad odczytów superadmina', () => {
  it('jeden wpis na firmę i rodzaj; własna firma i demo bez wpisu', async () => {
    const sa = { id: 'sa1', role: 'super_admin', name: 'Obsługa' }
    store.company_users = [{ company_id: 'OWN', user_id: 'sa1', role: 'company_owner' }]
    await noteSuperAdminReads(sa, ['A', 'A', 'B', null, 'OWN', 'DEMO'], 'miska')
    await noteSuperAdminReads(sa, ['A', 'B'], 'miska')
    expect(events().map(e => e.company_id)).toEqual(['A', 'B'])
    await noteSuperAdminReads(sa, ['A'], 'file')
    expect(events()).toHaveLength(3)
    expect(supportAccessLabel(events()[2].details as never)).toBe('Otwarcie pliku firmy')
  })
  it('księgowa i zwykła osoba nie zostawiają wpisu obsługi', async () => {
    await noteSuperAdminReads({ id: 'k', role: 'accountant' }, ['A'], 'whatsapp')
    expect(events()).toHaveLength(0)
  })
})
