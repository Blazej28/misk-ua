import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeDb } from './helpers/fake-supabase'

// Audyt T1-01 i T2-02: po trwałym usunięciu firmy albo konta nie zostają żadne ich pliki.
const blob = vi.hoisted(() => ({ files: [] as string[] }))
vi.mock('@vercel/blob', () => ({
  put: vi.fn(),
  get: vi.fn(),
  head: vi.fn(),
  copy: vi.fn(),
  list: async ({ prefix }: { prefix: string }) => ({
    blobs: blob.files.filter(f => f.startsWith(prefix)).map(pathname => ({ pathname })),
    hasMore: false,
  }),
  del: async (paths: string | string[]) => {
    const gone = new Set([paths].flat())
    blob.files = blob.files.filter(f => !gone.has(f))
  },
}))
const h = vi.hoisted(() => ({ db: null as unknown as FakeDb }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => h.db }))

import { queueCompanyFilesDeletion } from '@/lib/storage/delete-queue'
import { purgeUserFiles } from '@/lib/storage/retention'
import { deleteUser } from '@/lib/supabase-data'

beforeEach(() => {
  h.db = new FakeDb()
  blob.files = []
})

describe('trwałe usunięcie firmy', () => {
  it('kasuje też magazyn Supabase i załączniki WhatsApp, a pliki innych firm zostają', async () => {
    blob.files = ['documents/firma-1/a.pdf', 'whatsapp/f1.jpg', 'whatsapp/f2.jpg']
    h.db.tables.companies = [{ id: 'firma-1' }, { id: 'firma-2' }]
    h.db.tables.whatsapp_messages = [
      { id: 'w1', company_id: 'firma-1', stored_file_url: '/api/files/whatsapp/f1.jpg' },
      { id: 'w2', company_id: 'firma-2', stored_file_url: '/api/files/whatsapp/f2.jpg' },
    ]
    h.db.tables.customer_shared_files = [{ id: 's', path: 'firma-1/app/wspolny.pdf' }]
    const all = [
      { key: '1', bucket: 'invoice-attachments', path: 'hr/firma-1/p/umowa.pdf' },
      { key: '2', bucket: 'voice-messages', path: 'firma-1/2026-12/n.ogg' },
      { key: '3', bucket: 'invoice-attachments', path: 'firma-1/app/wspolny.pdf' },
    ]
    h.db.functions.misk_deleted_company_storage = a => all.filter(f => f.key > String(a.p_after))

    const files = await queueCompanyFilesDeletion('firma-1')
    expect(files.queued).toBe(true)
    // to robi misk_purge_company
    h.db.tables.companies = [{ id: 'firma-2' }]
    h.db.tables.whatsapp_messages = h.db.tables.whatsapp_messages.filter(r => r.company_id !== 'firma-1')
    expect((await files.run()).ok).toBe(true)
    expect(blob.files).toEqual(['whatsapp/f2.jpg'])
    expect(h.db.removed).toEqual(['invoice-attachments/hr/firma-1/p/umowa.pdf', 'voice-messages/firma-1/2026-12/n.ogg'])
  })
  it('błąd odczytu rozmów = zlecenia nie ma, więc trasa odmawia usunięcia', async () => {
    h.db.failures['whatsapp_messages.select'] = 'timeout'
    expect((await queueCompanyFilesDeletion('firma-1')).queued).toBe(false)
  })
})

describe('usunięcie konta', () => {
  const seed = (phoneOfOther: string | null) => {
    blob.files = ['personal/u1/pit11.pdf', 'personal/u2/pit11.pdf', 'whatsapp/bez.jpg', 'whatsapp/firmowy.jpg']
    h.db.tables.users = [
      { id: 'u1', phone: '+48600100200' },
      { id: 'u2', phone: phoneOfOther },
    ]
    h.db.tables.whatsapp_messages = [
      { id: 'w1', company_id: null, user_phone: '+48600100200', stored_file_url: '/api/files/whatsapp/bez.jpg' },
      { id: 'w2', company_id: 'C', user_phone: '+48600100200', stored_file_url: '/api/files/whatsapp/firmowy.jpg' },
    ]
  }
  it('kasuje prywatne pliki i rozmowy bez firmy; pliki firmy i innych osób zostają', async () => {
    seed(null)
    expect(await deleteUser('u1')).toEqual({ success: true })
    expect(blob.files).toEqual(['personal/u2/pit11.pdf', 'whatsapp/firmowy.jpg'])
    expect(h.db.tables.whatsapp_messages.map(r => r.id)).toEqual(['w2'])
  })
  it('numer telefonu używany też na innym koncie: rozmowy zostają', async () => {
    seed('+48600100200')
    await deleteUser('u1')
    expect(blob.files).toContain('whatsapp/bez.jpg')
  })
  it('konto nadal istnieje: pliki zostają', async () => {
    seed(null)
    expect(await purgeUserFiles('u1')).toEqual({ deleted: 0 })
    expect(blob.files).toHaveLength(4)
  })
})
