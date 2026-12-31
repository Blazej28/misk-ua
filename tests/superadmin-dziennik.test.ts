import { IS_UA } from '@/lib/country'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { encodePreview } from '@/lib/auth/preview-as'
import { activeCompanyCookieName, superadminActionRow, writeSuperadminAction } from '@/lib/auth/superadmin-action-log'
import { actionLabel, mergeJournal } from '@/lib/nimda/superadmin-journal'

beforeAll(() => {
  process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret'
})

const sa = { uid: 'root', role: 'super_admin' }
const cookies = (m: Record<string, string>) => (name: string) => m[name]

describe('Dziennik superadmina: co trafia do zapisu', () => {
  it('zmiana superadmina → wiersz z firmą z ciasteczka i bez query', () => {
    const r = superadminActionRow({
      method: 'patch',
      pathname: '/api/invoices/sales/abc',
      session: sa,
      cookie: cookies({ [activeCompanyCookieName('root')]: 'comp_1' }),
      correlationId: 'abcd-123',
    })
    expect(r).toEqual({
      actor_id: 'root',
      preview_user_id: null,
      company_id: 'comp_1',
      method: 'PATCH',
      path: '/api/invoices/sales/abc',
      correlation_id: 'abcd-123',
    })
  })

  it('odczyt, zwykłe konto, wylogowanie i strony (nie /api) → bez wpisu', () => {
    const base = { session: sa, cookie: cookies({}) }
    expect(superadminActionRow({ ...base, method: 'GET', pathname: '/api/invoices' })).toBeNull()
    expect(superadminActionRow({ ...base, method: 'HEAD', pathname: '/api/invoices' })).toBeNull()
    expect(superadminActionRow({ ...base, method: 'POST', pathname: '/api/auth/logout' })).toBeNull()
    expect(superadminActionRow({ ...base, method: 'POST', pathname: '/api/auth/heartbeat' })).toBeNull()
    expect(superadminActionRow({ ...base, method: 'POST', pathname: '/nimda' })).toBeNull()
    expect(
      superadminActionRow({
        ...base,
        session: { uid: 'u1', role: 'company_owner' },
        method: 'POST',
        pathname: '/api/x',
      }),
    ).toBeNull()
    expect(superadminActionRow({ ...base, session: null, method: 'POST', pathname: '/api/x' })).toBeNull()
  })

  it('„Widok jako”: zapis z oglądaną osobą i jej wybraną firmą', () => {
    const r = superadminActionRow({
      method: 'POST',
      pathname: '/api/invoices/sales',
      session: sa,
      previewCookie: encodePreview({ companyId: 'c1', userId: 'u2', by: 'root' }),
      cookie: cookies({ [activeCompanyCookieName('u2')]: 'c9', [activeCompanyCookieName('root')]: 'c1' }),
    })
    expect(r?.preview_user_id).toBe('u2')
    expect(r?.company_id).toBe('c9')
  })

  it('cudze ciasteczko podglądu (inny superadmin) nie przypisuje osoby; złe wartości odrzucone', () => {
    const r = superadminActionRow({
      method: 'DELETE',
      pathname: '/api/x',
      session: sa,
      previewCookie: encodePreview({ companyId: 'c1', userId: 'u2', by: 'other' }),
      cookie: cookies({ [activeCompanyCookieName('root')]: "x'; drop" }),
      correlationId: 'zły id z spacjami',
    })
    expect(r?.preview_user_id).toBeNull()
    expect(r?.company_id).toBeNull()
    expect(r?.correlation_id).toBeNull()
  })

  it('zapis idzie do tabeli superadmin_action_log; błąd sieci i odpowiedź ≠ 2xx = false (bez wyjątku)', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://db.test'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'
    const f = vi.fn(async () => new Response(null, { status: 201 }))
    const row = superadminActionRow({ method: 'POST', pathname: '/api/x', session: sa, cookie: cookies({}) })!
    expect(await writeSuperadminAction(row, f as unknown as typeof fetch)).toBe(true)
    expect(f).toHaveBeenCalledOnce()
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://db.test/rest/v1/superadmin_action_log')
    expect(JSON.parse(String(init.body)).path).toBe('/api/x')
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(
      writeSuperadminAction(row, (async () => {
        throw new Error('offline')
      }) as unknown as typeof fetch),
    ).resolves.toBe(false)
    for (const status of [404, 500, 401]) {
      expect(
        await writeSuperadminAction(row, (async () => new Response(null, { status })) as unknown as typeof fetch),
      ).toBe(false)
    }
    err.mockRestore()
  })

  it('proxy zapisuje zmiany superadmina (zabezpieczenie przed usunięciem wywołania)', () => {
    const src = readFileSync('proxy.ts', 'utf8')
    expect(src).toMatch(/superadminActionRow\(/)
    expect(src).toMatch(/writeSuperadminAction\(/)
  })

  it.skipIf(IS_UA)('migracja: tabela tylko do dopisywania, bez dostępu anon/authenticated', () => {
    const sql = readFileSync('scripts/428-dziennik-superadmina.sql', 'utf8')
    expect(sql).toMatch(/BEFORE UPDATE OR DELETE ON public\.superadmin_action_log/)
    expect(sql).toMatch(/BEFORE TRUNCATE ON public\.superadmin_action_log/)
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/)
    expect(sql).toMatch(/REVOKE ALL ON public\.superadmin_action_log FROM anon, authenticated/)
  })
})

describe('Dziennik superadmina: oś czasu', () => {
  it('łączy wejścia i zmiany, najnowsze najpierw, z nazwami', () => {
    const out = mergeJournal(
      [
        {
          created_at: '2026-12-17T10:00:00Z',
          actor_id: 'root',
          actor_name: 'BD',
          company_id: 'c1',
          company_name: 'Firma 1',
          details: { source: 'company_switcher', reason: 'bug', note: 'zgł. 12' },
        },
      ],
      [
        {
          created_at: '2026-12-17T11:00:00Z',
          actor_id: 'root',
          preview_user_id: 'u2',
          company_id: 'c1',
          method: 'DELETE',
          path: '/api/documents/9',
        },
      ],
      {
        users: new Map([
          ['root', 'BD'],
          ['u2', 'Jan'],
        ]),
        companies: new Map([['c1', 'Firma 1']]),
      },
    )
    expect(out.map(e => e.kind)).toEqual(['zmiana', 'wejscie'])
    expect(out[0]).toMatchObject({
      actorName: 'BD',
      companyName: 'Firma 1',
      previewUserName: 'Jan',
      what: 'Usunięcie: documents/9',
    })
    expect(out[1].what).toBe('Usunięcie awarii lub błędu: zgł. 12')
  })

  it('etykiety metod', () => {
    expect(actionLabel('POST', '/api/a')).toBe('Dodanie / wykonanie: a')
    expect(actionLabel('PATCH', '/api/a')).toBe('Zmiana: a')
  })
})

describe('„Widok jako” wymaga powodu', () => {
  it('trasa odrzuca włączenie bez powodu i zapisuje powód w dzienniku firm', () => {
    const src = readFileSync('app/api/nimda/podglad/route.ts', 'utf8')
    expect(src).toMatch(/SUPPORT_ACCESS_CHOICES\.includes\(body\?\.reason\)/)
    expect(src).toMatch(/if \(!reason\) return jsonError\(400/)
    expect(src).toMatch(/source: 'preview_as',\s*\n\s*reason,/)
  })
})

describe('Dziennik firmy pokazuje powód „Widoku jako”', () => {
  it('wpis z powodem i notatką', async () => {
    const { supportAccessLabel } = await import('@/lib/support-access')
    expect(
      supportAccessLabel({
        source: 'preview_as',
        editable: true,
        previewed_user_name: 'Jan',
        reason: 'support_request',
        note: '#12',
      }),
    ).toBe(
      'Widok „jako użytkownik”: Jan (widzi to samo co ta osoba, może wprowadzać zmiany) – Pomoc na zgłoszenie klienta lub księgowej: #12',
    )
    expect(supportAccessLabel({ source: 'preview_as', editable: true })).toBe(
      'Widok „jako użytkownik” (widzi to samo co ta osoba, może wprowadzać zmiany)',
    )
  })
})
