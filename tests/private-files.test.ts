import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Pliki klientów w prywatnym Blob: zapis access 'private', odczyt tylko przez /api/files z kontrolą dostępu
const registered: Record<string, unknown>[] = []
const putCalls: { path: string; opts: Record<string, unknown> }[] = []
let memberships: { user_id: string; company_id: string; role: string }[] = []
let waRows: { company_id: string | null; user_phone?: string }[] = []
let me: { id: string; role: string; email: string; name: string } | null = null

vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: () => {},
}))
vi.mock('@vercel/blob', () => ({
  put: async (path: string, _b: unknown, opts: Record<string, unknown>) => {
    putCalls.push({ path, opts })
    return { pathname: path, url: `https://store.private.blob.vercel-storage.com/${path}` }
  },
  get: async (pathname: string) => ({
    statusCode: 200,
    stream: new Blob(['plik:' + pathname]).stream(),
    headers: new Headers(),
    blob: { contentType: 'application/pdf', size: 5 + pathname.length },
  }),
}))
vi.mock('@/lib/session', () => ({ getSessionUser: async () => me }))
vi.mock('@/lib/whatsapp/visibility', () => ({
  ownWhatsAppPhones: async () => ['+48111222333'],
  canSeeOthersWhatsApp: async (_u: string, sa: boolean) => sa,
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      for (const op of ['select', 'eq', 'in', 'is', 'or', 'limit']) {
        q[op] = (...args: unknown[]) => {
          if (op === 'eq') f[args[0] as string] = args[1]
          return q
        }
      }
      q.upsert = (row: Record<string, unknown>) => {
        registered.push({ table, ...row })
        return q
      }
      q.then = (res: (v: unknown) => void) => {
        if (table === 'company_users') {
          res({
            data: memberships.filter(
              m => (!f.user_id || m.user_id === f.user_id) && (!f.company_id || m.company_id === f.company_id),
            ),
            error: null,
          })
        } else if (table === 'whatsapp_messages') res({ data: waRows, error: null })
        else res({ data: [], error: null })
      }
      return q
    },
  }),
}))

beforeEach(() => {
  putCalls.length = 0
  registered.length = 0
  waRows = []
  memberships = [
    { user_id: 'own', company_id: 'company-A', role: 'company_owner' },
    { user_id: 'view', company_id: 'company-A', role: 'viewer' },
  ]
})

const call = async (path: string) => {
  const { GET } = await import('@/app/api/files/[...path]/route')
  return GET(new NextRequest(new URL('/api/files/' + path, 'https://x')), {
    params: Promise.resolve({ path: path.split('/') }),
  })
}

describe('putPrivateFile', () => {
  it('zapisuje prywatnie i zwraca adres aplikacji, nie adres Blob', async () => {
    const { putPrivateFile } = await import('@/lib/storage/private-blob')
    const r = await putPrivateFile('documents/company-A/2026/11/1-f.pdf', new Blob(['x']), 'application/pdf')
    expect(putCalls[0].opts.access).toBe('private')
    expect(r.url).toBe('/api/files/documents/company-A/2026/11/1-f.pdf')
  })
  it('plik firmy trafia do rejestru zajętego miejsca z rozmiarem, plik WhatsApp bez firmy nie', async () => {
    const { putPrivateFile } = await import('@/lib/storage/private-blob')
    const path = 'documents/company-A/budowy/2026/12/1.jpg'
    await putPrivateFile(path, Buffer.from('12345'), 'image/jpeg')
    await putPrivateFile('whatsapp/1.jpg', Buffer.from('12345'), 'image/jpeg')
    expect(registered).toEqual([
      { table: 'company_files', path, company_id: 'company-A', bytes: 5, mime_type: 'image/jpeg' },
    ])
  })
  it('odrzuca ścieżki z ".." i spoza documents/ i whatsapp/', async () => {
    const { putPrivateFile, isSafeBlobPath } = await import('@/lib/storage/private-blob')
    expect(isSafeBlobPath('documents/company-A/../company-B/x.pdf')).toBe(false)
    expect(isSafeBlobPath('secret/x')).toBe(false)
    expect(isSafeBlobPath('whatsapp/a/b')).toBe(false)
    await expect(putPrivateFile('../x', new Blob(['x']), 'text/plain')).rejects.toThrow()
  })
})

describe('GET /api/files', () => {
  it('bez sesji → 401', async () => {
    me = null
    expect((await call('documents/company-A/2026/11/1-f.pdf')).status).toBe(401)
  })
  it('członek firmy pobiera dokument swojej firmy, także rola tylko do podglądu', async () => {
    me = { id: 'view', role: 'viewer', email: 'v', name: 'v' }
    const res = await call('documents/company-A/2026/11/1-f.pdf')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toContain('private')
  })
  it('dokument cudzej firmy → 403', async () => {
    me = { id: 'own', role: 'company_owner', email: 'o', name: 'o' }
    expect((await call('documents/company-B/2026/11/1-f.pdf')).status).toBe(403)
  })
  it('plik WhatsApp: dostęp wg firmy wiadomości', async () => {
    me = { id: 'own', role: 'company_owner', email: 'o', name: 'o' }
    waRows = [{ company_id: 'company-A', user_phone: '+48111222333' }]
    expect((await call('whatsapp/whatsapp-MM1-0-1.jpg')).status).toBe(200)
    // cudza rozmowa w tej samej firmie: tylko superadmin
    waRows = [{ company_id: 'company-A', user_phone: '+48999888777' }]
    expect((await call('whatsapp/whatsapp-MM1-0-1.jpg')).status).toBe(403)
    waRows = [{ company_id: 'company-B', user_phone: '+48111222333' }]
    expect((await call('whatsapp/whatsapp-MM1-0-1.jpg')).status).toBe(403)
    waRows = []
    expect((await call('whatsapp/whatsapp-MM1-0-1.jpg')).status).toBe(404)
  })
  it('plik WhatsApp bez przypisanej firmy: tylko superadministrator', async () => {
    waRows = [{ company_id: null, user_phone: '+48111222333' }]
    me = { id: 'own', role: 'company_owner', email: 'o', name: 'o' }
    expect((await call('whatsapp/x.jpg')).status).toBe(403)
    me = { id: 'sa', role: 'super_admin', email: 's', name: 's' }
    expect((await call('whatsapp/x.jpg')).status).toBe(200)
  })
  it('ścieżka z ".." → 404', async () => {
    me = { id: 'own', role: 'company_owner', email: 'o', name: 'o' }
    expect((await call('documents/company-A/../company-B/x.pdf')).status).toBe(404)
  })
})
