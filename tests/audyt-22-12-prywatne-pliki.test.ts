/**
 * Audyt 360° z 22.12.2026, S01 (R11–R13, R24–R25): pliki konta prywatnego (personal/<osoba>/…) w /api/files.
 * Zakres daje rekord pliku w bazie, a nie sama ścieżka: dokumenty podatkowe – właściciel i księgowa z aktywnym dostępem,
 * paragony, wydatki i wyciągi – tylko właściciel. „Widok jako” superadmina nie otwiera żadnego z nich.
 */
import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { encodePreview } from '@/lib/auth/preview-as'
import { previewBlocksPrivate } from '@/lib/security/preview-private'

const OWNER = 'owner-1'
const PIT = `personal/${OWNER}/pit.pdf`
const EXPENSE = `personal/${OWNER}/wydatek.pdf`
const RECEIPT = `personal/${OWNER}/paragon.jpg`
const STATEMENT = `personal/${OWNER}/wyciag.pdf`
const ORPHAN = `personal/${OWNER}/bez-rekordu.pdf`

type Me = { id: string; role: string; email: string; name: string; previewBy?: { id: string } }
let me: Me | null = null
let grantStatus = 'active'
let demoUsers: string[] = []
let failTable: string | null = null
let big = false
const opened: string[] = []

const TABLES: Record<string, Record<string, unknown>[]> = {
  personal_tax_documents: [{ id: 'd1', user_id: OWNER, file_path: PIT }],
  personal_expenses: [{ id: 'e1', user_id: OWNER, file_path: EXPENSE }],
  personal_bank_statements: [{ id: 's1', user_id: OWNER, file_path: STATEMENT }],
  personal_receipts: [{ id: 'r1', user_id: OWNER, files: [{ path: RECEIPT, name: 'a.jpg', mime: 'image/jpeg' }] }],
}

vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: () => {},
}))
vi.mock('@vercel/blob', () => ({
  get: async (pathname: string) => {
    opened.push(pathname)
    return {
      statusCode: 200,
      stream: new Blob(['x']).stream(),
      headers: new Headers(),
      blob: { contentType: pathname.endsWith('.jpg') ? 'image/jpeg' : 'application/pdf', size: 1 },
    }
  },
  head: async () => ({ contentType: big ? 'image/jpeg' : 'application/pdf', size: big ? 5_000_000 : 1 }),
  put: async () => ({}),
}))
vi.mock('@/lib/session', () => ({ getSessionUser: async () => me }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const f: Record<string, unknown> = {}
      const rows = () => {
        if (table === 'users') return [{ is_demo: demoUsers.includes(String(f.id)) }]
        if (table === 'personal_access_grants')
          return f.owner_user_id === OWNER && f.status === grantStatus && f.advisor_email === 'ksiegowa@x.pl'
            ? [{ id: 'g1' }]
            : []
        return (TABLES[table] ?? []).filter(
          r =>
            r.user_id === f.user_id &&
            (f.file_path === undefined || r.file_path === f.file_path) &&
            (f.files === undefined ||
              (JSON.parse(String(f.files)) as { path: string }[]).every(w =>
                (r.files as { path: string }[]).some(x => x.path === w.path),
              )),
        )
      }
      const q: Record<string, unknown> = {}
      for (const op of ['select', 'limit']) q[op] = () => q
      for (const op of ['eq', 'ilike', 'contains'])
        q[op] = (k: string, v: unknown) => {
          f[k] = v
          return q
        }
      const res = () =>
        table === failTable ? { data: null, error: { message: 'timeout' } } : { data: rows(), error: null }
      q.maybeSingle = async () => ({ data: res().data?.[0] ?? null, error: res().error })
      q.then = (ok: (v: unknown) => void) => ok(res())
      return q
    },
  }),
}))

const owner: Me = { id: OWNER, role: 'client', email: 'o@x.pl', name: 'O' }
const advisor: Me = { id: 'adv-1', role: 'accountant', email: 'ksiegowa@x.pl', name: 'K' }

beforeEach(() => {
  me = owner
  grantStatus = 'active'
  demoUsers = []
  failTable = null
  big = false
  opened.length = 0
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

const call = async (path: string, query = '', headers: Record<string, string> = {}) => {
  const { GET } = await import('@/app/api/files/[...path]/route')
  return GET(new NextRequest(new URL(`/api/files/${path}${query}`, 'https://x'), { headers }), {
    params: Promise.resolve({ path: path.split('/') }),
  })
}

describe('S01: prywatne pliki', () => {
  it.skipIf(IS_UA)('R11: właściciel otwiera wszystkie swoje pliki, bez zapisu w pamięci podręcznej', async () => {
    for (const p of [PIT, EXPENSE, RECEIPT, STATEMENT]) {
      const res = await call(p)
      expect(res.status, p).toBe(200)
      expect(res.headers.get('cache-control'), p).toBe('private, no-store')
    }
  })

  it.skipIf(IS_UA)('strona podglądu dużego zdjęcia też jest no-store', async () => {
    big = true
    const res = await call(RECEIPT, '', { 'sec-fetch-dest': 'document' })
    expect(res.headers.get('content-type')).toContain('text/html')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })

  it.skipIf(IS_UA)('R12: „Widok jako” nie otwiera pliku prywatnego', async () => {
    me = { ...owner, previewBy: { id: 'sa-1' } }
    for (const p of [PIT, EXPENSE, RECEIPT]) expect((await call(p)).status, p).toBe(404)
    expect(opened).toEqual([])
  })

  it.skipIf(IS_UA)('R13: księgowa z dostępem otwiera tylko dokumenty podatkowe', async () => {
    me = advisor
    expect((await call(PIT)).status).toBe(200)
    for (const p of [EXPENSE, RECEIPT, STATEMENT]) expect((await call(p)).status, p).toBe(404)
    expect(opened).toEqual([PIT])
  })

  it.skipIf(IS_UA)('cofnięty dostęp, konto demo z tym samym adresem, superadmin i obca osoba → 404', async () => {
    me = advisor
    grantStatus = 'revoked'
    // aktywnego dostępu nie ma (filtr status = active nie znajduje wiersza)
    expect((await call(PIT)).status).toBe(404)
    grantStatus = 'active'
    demoUsers = [advisor.id]
    expect((await call(PIT)).status).toBe(404)
    demoUsers = []
    me = { id: 'sa-1', role: 'super_admin', email: 's@x.pl', name: 'S' }
    expect((await call(PIT)).status).toBe(404)
    me = { id: 'obcy', role: 'client', email: 'obcy@x.pl', name: 'X' }
    expect((await call(RECEIPT)).status).toBe(404)
    expect(opened).toEqual([])
  })

  it.skipIf(IS_UA)('plik bez rekordu w bazie → 404 także dla właściciela; awaria bazy → 500, nie dostęp', async () => {
    expect((await call(ORPHAN)).status).toBe(404)
    failTable = 'personal_receipts'
    expect((await call(RECEIPT)).status).toBe(500)
  })

  // Reaudyt R4 (22.12.2026): bez pewności, że plik nie jest „tylko dla właściciela”, nikt nie dostaje zakresu podatkowego
  it
    .skipIf(IS_UA)
    .each(['personal_expenses', 'personal_bank_statements', 'personal_receipts', 'personal_tax_documents'])(
    'awaria sprawdzenia %s → dokument podatkowy zablokowany (500), plik nieotwarty',
    async table => {
      failTable = table
      me = advisor
      expect((await call(PIT)).status).toBe(500)
      me = owner
      expect((await call(PIT)).status).toBe(500)
      expect(opened).toEqual([])
    },
  )

  it.skipIf(IS_UA)(
    'plik zapisany jako podatkowy i jako wydatek: księgowa go nie otworzy, także przy awarii sprawdzenia wydatków',
    async () => {
      TABLES.personal_expenses.push({ id: 'e2', user_id: OWNER, file_path: PIT })
      try {
        me = advisor
        expect((await call(PIT)).status).toBe(404)
        failTable = 'personal_expenses'
        expect((await call(PIT)).status).toBe(500)
        expect(opened).toEqual([])
        failTable = null
        me = owner
        expect((await call(PIT)).status).toBe(200)
      } finally {
        TABLES.personal_expenses.pop()
      }
    },
  )

  it('R24, R25: proxy blokuje w „Widoku jako” listę danych i pobranie pliku, pliki firmy zostają', () => {
    process.env.SESSION_SECRET = 'audyt-s01-test-secret-0123456789abcdef'
    const sa = { uid: 'sa-1', role: 'super_admin' }
    const cookie = encodePreview({ companyId: 'C', userId: OWNER, by: sa.uid })
    expect(previewBlocksPrivate('GET', '/api/konto-prywatne/paragony', sa, cookie)).toBe(true)
    expect(previewBlocksPrivate('GET', `/api/files/${RECEIPT}`, sa, cookie)).toBe(true)
    expect(previewBlocksPrivate('GET', `/api/files/%70ersonal/${OWNER}/a.jpg`, sa, cookie)).toBe(true)
    expect(previewBlocksPrivate('GET', '/api/files/documents/C/a.pdf', sa, cookie)).toBe(false)
  })
})
