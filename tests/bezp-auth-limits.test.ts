import { beforeEach, describe, expect, it, vi } from 'vitest'

// 07 (dobowy limit kodów e-mail, limit zmiany hasła wspólny dla instancji)
// i (masowy eksport zostawia wpis w Historii dostępów)
const inserted: { table: string; row: Record<string, unknown> }[] = []
let codesLastDay = 0
let rateLimited = false

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      let since = ''
      const q = {
        select: () => q,
        eq: () => q,
        gte: (_k: string, v: string) => ((since = v), q),
        maybeSingle: async () => ({ data: { id: 'u1', name: 'Jan', email: 'j@t', password_hash: 'x' }, error: null }),
        insert: async (row: Record<string, unknown>) => (inserted.push({ table, row }), { error: null }),
        then: (res: (v: unknown) => void) => {
          // licznik kodów: w ostatniej godzinie 0, w dobie codesLastDay
          const olderThanHour = since && Date.now() - Date.parse(since) > 2 * 60 * 60 * 1000
          res({ count: olderThanHour ? codesLastDay : 0, error: null })
        },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/email/send', () => ({
  emailConfigured: () => true,
  sendEmail: async () => ({ id: 'm1' }),
  textToHtml: (t: string) => t,
}))
vi.mock('@/lib/security/ip-rate-limit', () => ({ keyRateLimited: async () => rateLimited }))
vi.mock('@/lib/session', () => ({
  getRealSessionUser: async () => ({ id: 'u1', name: 'Jan', email: 'j@t' }),
  getSession: async () => null,
}))
vi.mock('@/lib/auth/weak-password', () => ({ isWeakPassword: () => false, isBreachedPassword: async () => false }))

import { requestEmailCode } from '@/lib/auth/email-code'
import { POST as changePassword } from '@/app/api/auth/change-password/route'
import { logDataExport } from '@/lib/access-history'

beforeEach(() => {
  inserted.length = 0
  codesLastDay = 0
  rateLimited = false
})

describe('limity prób logowania i kodów', () => {
  it('16. kod w dobie dla jednego adresu → 429', async () => {
    codesLastDay = 15
    const r = await requestEmailCode('reset', 'ofiara@example.com', '1.2.3.4')
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.status).toBe(429)
    codesLastDay = 14
    expect((await requestEmailCode('reset', 'ofiara@example.com', '1.2.3.4')).ok).toBe(true)
  })
  it('zmiana hasła: limit prób z bazy (wspólny dla instancji) → 429 przed sprawdzeniem hasła', async () => {
    rateLimited = true
    const res = await changePassword(
      new Request('http://x/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: 'Stare-haslo-1', newPassword: 'NoweHaslo-123' }),
      }) as never,
    )
    expect(res.status).toBe(429)
  })
})

describe('historia eksportów danych', () => {
  it('eksport zapisuje „Eksport danych” w historii dostępów firmy (kto, co, ile)', async () => {
    await logDataExport('c1', { id: 'u1', name: 'Jan', email: 'j@t' }, 'KPiR (CSV), rok 2026', 120)
    const e = inserted.find(i => i.table === 'company_access_events')
    expect(e?.row).toMatchObject({
      company_id: 'c1',
      action: 'exported',
      actor_id: 'u1',
      target_user_id: 'u1',
      details: { scope: 'KPiR (CSV), rok 2026', count: 120 },
    })
  })
  it('superadmin w „Widoku jako” zapisany jako obsługa MiSK', async () => {
    await logDataExport('c1', { id: 'u1', name: 'Jan', previewBy: { id: 'root', name: 'Admin' } }, 'Archiwum ksiąg')
    expect(inserted[0].row).toMatchObject({ actor_id: 'root', details: { source: 'superadmin' } })
  })
})
