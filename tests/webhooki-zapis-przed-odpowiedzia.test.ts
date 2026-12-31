/**
 * Audyt 360 PERF-10: mail z fakturą i wiadomość WhatsApp są zapisane, zanim dostawca dostanie 200. Prawdziwe trasy
 * i obsługa, atrapa bazy, dane syntetyczne, bez sieci.
 */
import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
/** Praca po odpowiedzi: uruchamiana ręcznie, żeby dało się zasymulować ubitą funkcję. */
const bg: (() => unknown)[] = []
const flush = async () => {
  for (const f of bg.splice(0)) await f()
}
vi.mock('next/server', async o => ({ ...(await o<object>()), after: (f: () => unknown) => void bg.push(f) }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
const h = vi.hoisted(() => ({
  probing: vi.fn(async () => null),
  route: vi.fn(async (_m: { id: string }) => true),
}))
vi.mock('@/lib/email/inbound-guard', async o => ({ ...(await o<object>()), checkAddressProbing: h.probing }))
vi.mock('@/lib/client-comm/inbound', () => ({
  routeMetaToCompany: h.route,
  applyProviderStatus: async () => undefined,
}))

import { POST as mail } from '@/app/api/email/inbound/route'
import { POST as meta } from '@/app/api/whatsapp/meta-webhook/route'
import { resumeEmailEvents } from '@/lib/email/inbound-events'
import { resumeStuckWhatsApp } from '@/lib/whatsapp/meta-process'

const KEY = Buffer.from('syntetyczny-klucz-webhooka').toString('base64')
const postMail = (id = 'M1', to = 'firma@dokumenty.mojasuperksiegowa.pl') => {
  const body = JSON.stringify({
    type: 'email.received',
    data: { email_id: id, from: 'Dostawca <faktury@dostawca.test>', to: [to], subject: 'Faktura', attachments: [] },
  })
  const ts = String(Math.floor(Date.now() / 1000))
  const sig = createHmac('sha256', Buffer.from(KEY, 'base64')).update(`evt.${ts}.${body}`).digest('base64')
  return mail(
    new NextRequest('https://x.test/api/email/inbound', {
      method: 'POST',
      body,
      headers: { 'svix-id': 'evt', 'svix-timestamp': ts, 'svix-signature': `v1,${sig}` },
    }),
  )
}
const events = () => db.rows('email_inbound_events')
const inbox = () => db.rows('email_inbound_log')
/** Zdarzenie sprzed 20 minut: obsługa na pewno już nie trwa. */
const age = (table: string) =>
  db.rows(table).forEach(r => {
    r.updated_at = new Date(Date.now() - 20 * 60_000).toISOString()
    r.created_at = r.updated_at
  })

beforeEach(() => {
  db = new ChaosDb()
  // Trasa co jakiś czas (losowo, 2%) sprząta zajęcia starsze niż 7 dni: świeże muszą mieć dzisiejszą datę
  db.clock = Date.now()
  vi.spyOn(Math, 'random').mockReturnValue(0)
  db.unique('email_inbound_events', ['email_id'])
  db.unique('email_inbound_log', ['provider_id'])
  db.unique('whatsapp_webhook_claims', ['message_id'])
  db.rows('companies').push({ id: 'F1', name: 'Firma', invoice_inbox_token: 'firma', deleted_at: null })
  bg.length = 0
  h.probing.mockClear()
  h.route.mockReset().mockResolvedValue(true)
  vi.stubEnv('RESEND_INBOUND_WEBHOOK_SECRET', `whsec_${KEY}`)
  vi.stubEnv('RESEND_API_KEY', 'x')
  vi.stubEnv('META_WA_APP_SECRET', 'meta-test')
  vi.stubEnv('META_WA_PHONE_NUMBER_ID', '1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ text: 'W załączeniu faktura.', headers: {}, attachments: [] })),
  )
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.mocked(Math.random).mockRestore()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('mail na adres firmy', () => {
  it('zdarzenie zapisane przed 200, po obsłudze bez kopii', async () => {
    expect((await postMail()).status).toBe(200)
    expect(events()).toMatchObject([{ email_id: 'M1', status: 'processing' }])
    expect(inbox()).toHaveLength(0)
    await flush()
    expect(events()).toMatchObject([{ status: 'done', payload: null }])
    expect(inbox()).toHaveLength(1)
  })

  it('zapis zdarzenia się nie udał → 503 i nic w tle; ponowienie dostawcy przechodzi', async () => {
    let broken = true
    db.failWhen(o => broken && o.table === 'email_inbound_events')
    expect((await postMail()).status).toBe(503)
    expect(bg).toHaveLength(0)
    broken = false
    expect((await postMail()).status).toBe(200)
    await flush()
    expect(inbox()).toHaveLength(1)
  })

  it('funkcja zginęła zaraz po odpowiedzi → cron kończy, a ponowiony webhook nie dubluje', async () => {
    await postMail()
    bg.length = 0
    expect((await postMail()).status).toBe(200)
    expect(bg).toHaveLength(0)
    age('email_inbound_events')
    expect(await resumeEmailEvents(Date.now() + 5000)).toMatchObject({ resumed: 1 })
    expect(inbox()).toHaveLength(1)
    expect(await resumeEmailEvents(Date.now() + 5000)).toMatchObject({ resumed: 0 })
  })

  it.each(['companies', 'email_inbound_log'])(
    'błąd bazy (%s) w obsłudze: bez odrzucenia i bez karania nadawcy, cron ponawia',
    async table => {
      await postMail()
      let broken = true
      db.failWhen(o => broken && o.table === table)
      await flush()
      expect(events()[0].status).toBe('processing')
      expect(db.rows('email_inbound_rejected')).toHaveLength(0)
      expect(h.probing).not.toHaveBeenCalled()
      broken = false
      age('email_inbound_events')
      await resumeEmailEvents(Date.now() + 5000)
      expect(inbox()).toHaveLength(1)
      expect(events()[0].status).toBe('done')
    },
  )

  it('prawdziwy nieznany adres nadal jest odrzucany', async () => {
    await postMail('M2', 'nie-ma-takiej@dokumenty.mojasuperksiegowa.pl')
    await flush()
    expect(db.rows('email_inbound_rejected')).toHaveLength(1)
    expect(h.probing).toHaveBeenCalled()
  })

  it('po 3 próbach „failed”, bez dalszego ponawiania', async () => {
    await postMail()
    bg.length = 0
    events()[0].attempts = 3
    age('email_inbound_events')
    expect(await resumeEmailEvents(Date.now() + 5000)).toMatchObject({ gaveUp: 1 })
    expect(events()[0].status).toBe('failed')
  })
})

describe('wiadomości WhatsApp', () => {
  const claims = () => db.rows('whatsapp_webhook_claims')
  const postMeta = (...ids: string[]) => {
    const body = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: '2', display_phone_number: '48111' },
                messages: ids.map(id => ({
                  id,
                  from: '48500100200',
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: 'text',
                  text: { body: 'Dzień dobry' },
                })),
              },
            },
          ],
        },
      ],
    })
    const sig = createHmac('sha256', 'meta-test').update(body).digest('hex')
    return meta(
      new NextRequest('https://x.test/api/whatsapp/meta-webhook', {
        method: 'POST',
        body,
        headers: { 'x-hub-signature-256': `sha256=${sig}` },
      }),
    )
  }

  it('wszystkie wiadomości z webhooka zajęte przed 200, potem obsłużone raz', async () => {
    expect((await postMeta('A', 'B')).status).toBe(200)
    expect(claims().map(c => [c.message_id, c.status])).toEqual([
      ['A', 'processing'],
      ['B', 'processing'],
    ])
    await postMeta('A', 'B')
    await flush()
    expect(h.route.mock.calls.map(c => c[0].id)).toEqual(['A', 'B'])
    expect(claims().every(c => c.status === 'done' && c.payload === null)).toBe(true)
  })

  it('zapis się nie udał → 503, a ponowienie obsługuje brakującą wiadomość', async () => {
    let n = 0
    db.failWhen(o => o.table === 'whatsapp_webhook_claims' && o.op === 'upsert' && ++n === 2)
    expect((await postMeta('A', 'B')).status).toBe(503)
    await flush()
    expect(h.route.mock.calls.map(c => c[0].id)).toEqual(['A'])
    expect((await postMeta('A', 'B')).status).toBe(200)
    await flush()
    expect(h.route.mock.calls.map(c => c[0].id)).toEqual(['A', 'B'])
  })

  it('błąd bazy przy numerze firmy → wiadomość czeka na crona, nie przepada', async () => {
    h.route.mockRejectedValueOnce(new Error('baza padła'))
    await postMeta('A')
    await flush()
    expect(claims()[0].status).toBe('processing')
    age('whatsapp_webhook_claims')
    expect((await resumeStuckWhatsApp(Date.now() + 5000)).resumed).toBe(1)
    expect(claims()[0].status).toBe('done')
  })
})
