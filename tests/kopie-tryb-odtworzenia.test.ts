import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Tryb odtworzenia z kopii (projekt sejfu w prywatnym repo misk-sejf: docs/projekt-sejfu.md, rozdz. 8): środowisko z kopii niczego nie wysyła.
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({ from: () => ({ upsert: async () => ({}) }) }),
}))
vi.mock('@/lib/security/cron-auth', () => ({ cronAuthorized: () => true }))
vi.mock('@/lib/demo/outbound', () => ({ demoOutboundBlocked: async () => false }))

import {
  assertNoRecoveryWrite,
  isKsefWrite,
  isRecoveryMode,
  RECOVERY_BLOCKED_MESSAGE,
} from '@/lib/kopie/tryb-odtworzenia'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('tryb odtworzenia z kopii', () => {
  it('jest wyłączony bez zmiennej i włączany wartością 1/true/tak', () => {
    vi.stubEnv('MISK_TRYB_ODTWORZENIA', '')
    expect(isRecoveryMode()).toBe(false)
    for (const v of ['1', 'true', 'TAK']) {
      vi.stubEnv('MISK_TRYB_ODTWORZENIA', v)
      expect(isRecoveryMode()).toBe(true)
    }
    vi.stubEnv('MISK_TRYB_ODTWORZENIA', '0')
    expect(isRecoveryMode()).toBe(false)
  })

  it('cron nie uruchamia zadania i odpowiada 503', async () => {
    vi.stubEnv('MISK_TRYB_ODTWORZENIA', '1')
    const { withCronRun } = await import('@/lib/cron/run')
    const handler = vi.fn(async () => new Response('{}'))
    const res = await withCronRun('test', handler)({ nextUrl: new URL('https://x/api/cron/test') } as never)
    expect(res.status).toBe(503)
    expect(handler).not.toHaveBeenCalled()
  })

  it('SMS nie wychodzi (bez połączenia z bramką)', async () => {
    vi.stubEnv('MISK_TRYB_ODTWORZENIA', '1')
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const { smsapiDeliver } = await import('@/lib/comm/sms')
    const r = await smsapiDeliver({ token: 't', digits: '48500000000', body: 'test' })
    expect(r).toEqual({ ok: false, error: RECOVERY_BLOCKED_MESSAGE })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('e-mail nie wychodzi (bez połączenia z Resend)', async () => {
    vi.stubEnv('MISK_TRYB_ODTWORZENIA', '1')
    vi.stubEnv('RESEND_API_KEY', 're_test')
    vi.stubEnv('EMAIL_FROM', 'MiSK <test@example.test>')
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const { sendEmail, sendEmailBatch } = await import('@/lib/email/send')
    expect(await sendEmail({ to: 'a@example.test', subject: 's', html: 'h' } as never)).toEqual({
      error: RECOVERY_BLOCKED_MESSAGE,
    })
    expect(await sendEmailBatch([{ to: 'a@example.test', subject: 's', html: 'h' } as never])).toEqual({
      sent: 0,
      errors: [RECOVERY_BLOCKED_MESSAGE],
    })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('WhatsApp (Meta) nie wychodzi', async () => {
    vi.stubEnv('MISK_TRYB_ODTWORZENIA', '1')
    vi.stubEnv('META_WA_PHONE_NUMBER_ID', '123')
    vi.stubEnv('META_WA_ACCESS_TOKEN', 'x')
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const { metaSendText } = await import('@/lib/whatsapp/meta')
    expect(await metaSendText('48500000000', 'hej')).toEqual({ ok: false, error: RECOVERY_BLOCKED_MESSAGE })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('zmiany u dostawców są przerwane, odczyty działają', async () => {
    vi.stubEnv('MISK_TRYB_ODTWORZENIA', '1')
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE'])
      expect(() => assertNoRecoveryWrite(m)).toThrow(RECOVERY_BLOCKED_MESSAGE)
    expect(() => assertNoRecoveryWrite()).not.toThrow()
    vi.stubEnv('MISK_TRYB_ODTWORZENIA', '')
    expect(() => assertNoRecoveryWrite('POST')).not.toThrow()
  })

  it('KSeF: wysyłka, tokeny i uprawnienia to zmiany; logowanie i zapytania nie', () => {
    const b = 'https://api.ksef.mf.gov.pl/v2'
    for (const [m, u] of [
      ['post', '/sessions/online'],
      ['post', '/sessions/online/X/invoices'],
      ['post', '/tokens/rev2'],
      ['delete', '/tokens/X'],
      ['delete', '/permissions/common/grants/1'],
    ])
      expect(isKsefWrite(m, b + u), u).toBe(true)
    for (const [m, u] of [
      ['post', '/auth/challenge'],
      ['post', '/auth/token/redeem'],
      ['post', '/invoices/query/metadata?pageSize=10'],
      ['post', '/permissions/query/persons/grants'],
      ['get', '/sessions/X/invoices/Y'],
      ['get', '/tokens/rev2'],
    ])
      expect(isKsefWrite(m, b + u), u).toBe(false)
  })

  it('każdy klient HTTP dostawcy ma blokadę zapisu', () => {
    for (const f of ['lib/mail/graph.ts', 'lib/enable-banking/client.ts', 'lib/gcal/google.ts'])
      expect(readFileSync(f, 'utf8'), f).toContain('assertNoRecoveryWrite(')
    expect(readFileSync('lib/ksef/http.ts', 'utf8')).toContain('isKsefWrite(')
  })
})
