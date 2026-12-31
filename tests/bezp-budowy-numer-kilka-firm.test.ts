import { describe, it, expect, vi, beforeEach } from 'vitest'
import { store, fakeClient } from './bezpieczenstwo/fakedb'

// numer pracownika na budowie może dopisać każda firma (bez zgody właściciela numeru). Gdy numer jest
// w kilku firmach, wiadomość z WhatsAppa (godziny, zdjęcia, rachunki) nie może trafić do firmy wybranej kolejnością
// wierszy w bazie – firma musi wynikać z wiadomości (nazwa firmy albo budowa tylko jednej z firm), inaczej pytamy.
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))

const PHONE = '+48600100200'
beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  store.companies = [
    { id: 'A', name: 'Budex Kowalski', nip: '1', disabled_modules: null, deleted_at: null },
    { id: 'B', name: 'Obca Spółka', nip: '2', disabled_modules: null, deleted_at: null },
  ]
  store.projects = [
    { id: 'pA', name: 'Zielone Wzgórze', company_id: 'A', status: 'active' },
    { id: 'pA2', name: 'Hala Magnolia', company_id: 'A', status: 'active' },
    { id: 'pB', name: 'Zielone Wzgórze', company_id: 'B', status: 'active' },
  ]
  store.site_work_entries = []
  store.site_worker_assignments = []
})

async function route(order: ('A' | 'B')[], text: string) {
  store.site_workers = order.map(c => ({ id: `w${c}`, company_id: c, name: 'Jan', phone: PHONE, active: true }))
  const { prepareSiteWorker } = await import('@/lib/whatsapp/site-worker')
  return prepareSiteWorker({ phone: PHONE, text, media: [], isUser: false })
}

describe('numer pracownika w dwóch firmach', () => {
  it('budowa o tej samej nazwie w obu firmach: nie zależy od kolejności wierszy i nic nie trafia do firmy B', async () => {
    store.site_worker_assignments = [{ worker_id: 'wA', project_id: 'pA', date_to: null }]
    for (const order of [
      ['A', 'B'],
      ['B', 'A'],
    ] as ('A' | 'B')[][]) {
      const r = await route(order, 'Zielone Wzgórze 8h wylewka')
      expect(r).not.toBeNull()
      expect(r!.company).toBeNull()
      const res = await r!.run(null)
      expect(res.reply).toMatch(/кількох компаніях/)
      expect(store.site_work_entries ?? []).toHaveLength(0)
    }
  })

  it('nazwa firmy w wiadomości rozstrzyga', async () => {
    const r = await route(['B', 'A'], 'Budex Zielone Wzgórze 8h')
    expect(r!.company?.id).toBe('A')
  })

  it('budowa tylko jednej z firm rozstrzyga (jak dotąd)', async () => {
    const r = await route(['B', 'A'], 'Magnolia 8h')
    expect(r!.company?.id).toBe('A')
  })

  it('godziny bez budowy przy dwóch firmach: nic nie zapisujemy, pytamy o firmę', async () => {
    store.site_work_entries = [{ id: 'e1', worker_id: 'wB', company_id: 'B', created_at: '2026-12-15T10:00:00Z' }]
    const r = await route(['A', 'B'], '8h')
    expect(r!.company).toBeNull()
  })

  it('jedna firma: bez zmian (wpis bez budowy zapisuje się w tej firmie)', async () => {
    const r = await route(['A'], '8h')
    expect(r!.company?.id).toBe('A')
  })

  it('historia przy dwóch firmach (tylko odczyt własnych wpisów) działa jak dotąd', async () => {
    const r = await route(['A', 'B'], 'historia tydzień')
    expect(r!.company).not.toBeNull()
  })
})
