import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeOpts, store, fakeClient } from './bezpieczenstwo/fakedb'

// Zdjęcia i paragony od pracownika przypisanego do JEDNEGO projektu trafiają do skrzynki tego projektu same
// (project_auto), status „nowy” – nic się nie księguje, decyduje właściciel. Godziny nadal wymagają nazwy budowy.
// Osoba z kontem: tylko gdy w tej firmie ma rolę „Pracownik” (właściciel ze zdjęciem idzie zwykłą drogą dokumentów).
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient() }))
vi.mock('@/lib/storage/private-blob', () => ({
  putPrivateFile: async (path: string) => ({ pathname: path, url: `https://blob.test/${path}` }),
}))
vi.mock('@/lib/documents/analyze', () => ({ analyzeDocument: async () => null }))

const PHONE = '+48600100200'
const photo = { bytes: new Uint8Array([1, 2, 3]), contentType: 'image/jpeg', fileName: 'a.jpg', storedUrl: '' }

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  fakeOpts.autoId = true
  store.companies = [{ id: 'A', name: 'Budex', nip: '1', disabled_modules: null, deleted_at: null }]
  store.projects = [
    { id: 'p1', name: 'Zielone 8', company_id: 'A', status: 'active' },
    { id: 'p2', name: 'Hala Magnolia', company_id: 'A', status: 'active' },
  ]
  store.site_workers = [{ id: 'w1', company_id: 'A', name: 'Jan', phone: PHONE, active: true }]
  store.site_worker_assignments = [{ worker_id: 'w1', project_id: 'p1', date_to: null }]
  store.site_work_entries = []
})

async function send(text: string, media = [photo], extra: { isUser?: boolean; employeeCompanyIds?: string[] } = {}) {
  const { prepareSiteWorker } = await import('@/lib/whatsapp/site-worker')
  return prepareSiteWorker({ phone: PHONE, text, media, isUser: extra.isUser ?? false, ...extra })
}

describe('zdjęcia pracowników trafiają do projektu', () => {
  it('zdjęcie bez podpisu → jedyny przypisany projekt, status nowy, bez dokumentu do księgowania', async () => {
    const r = await send('')
    const res = await r!.run(null)
    // Zapisane, nic do zrobienia: żadnej (płatnej) odpowiedzi
    expect(res.reply).toBe('')
    expect(await res.background!()).toBeNull()
    expect(store.site_work_entries).toEqual([
      expect.objectContaining({ project_id: 'p1', project_auto: true, company_id: 'A' }),
    ])
    expect(store.site_work_entries[0].status ?? 'new').toBe('new')
    expect(store.documents ?? []).toEqual([])
  })

  it('pracownik na dwóch projektach: bez zgadywania (wpis bez budowy i pytanie)', async () => {
    store.site_worker_assignments.push({ worker_id: 'w1', project_id: 'p2', date_to: null })
    const res = await (await send(''))!.run(null)
    expect(await res.background!()).toMatch(/на якому об’єкті/)
    expect(store.site_work_entries[0]).toMatchObject({ project_id: null, project_auto: false })
  })

  it('zdjęcie i notatka z nazwą budowy: zapis bez odpowiedzi; przepięcie samą nazwą też', async () => {
    const res = await (await send('Magnolia postęp'))!.run(null)
    expect(await res.background!()).toBeNull()
    expect(store.site_work_entries[0]).toMatchObject({ project_id: 'p2', kind: 'progress' })
    const note = await (await send('Magnolia dowieźli cegły', []))!.run(null)
    expect(note).toMatchObject({ intent: 'site_note', reply: '' })
    store.site_work_entries.push({
      id: 'x',
      worker_id: 'w1',
      company_id: 'A',
      project_id: null,
      status: 'new',
      created_at: new Date().toISOString(),
    })
    expect(await (await send('Zielone', []))!.run(null)).toMatchObject({ intent: 'site_assign', reply: '' })
  })

  it('godziny bez nazwy budowy nadal nie idą same do projektu', async () => {
    await (await send('8h', []))!.run(null)
    expect(store.site_work_entries[0]).toMatchObject({ kind: 'hours', project_id: null })
  })

  it('konto z rolą Pracownik: zdjęcie idzie do projektu; właściciel (bez tej roli) – zwykłą drogą', async () => {
    expect(await send('', [photo], { isUser: true, employeeCompanyIds: ['A'] })).not.toBeNull()
    expect(await send('', [photo], { isUser: true, employeeCompanyIds: [] })).toBeNull()
  })
})
