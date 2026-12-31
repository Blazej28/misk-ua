import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Tryb spokojny powiadomień: push tylko dla pilnych spraw, reszta czeka w aplikacji. */

const sent: { endpoint: string; body: Record<string, unknown> }[] = []
let quietRow: { quiet_mode: boolean } | null = null
let prefsError: { message: string } | null = null
let prefsReads = 0

vi.mock('web-push', () => ({
  default: {
    setVapidDetails: () => {},
    sendNotification: async (sub: { endpoint: string }, body: string) => {
      sent.push({ endpoint: sub.endpoint, body: JSON.parse(body) })
    },
  },
}))

function query(table: string) {
  const q = {
    select: () => q,
    eq: () => q,
    update: () => q,
    delete: () => q,
    maybeSingle: async () => {
      prefsReads++
      return { data: quietRow, error: prefsError }
    },
    then: (res: (v: unknown) => unknown) =>
      Promise.resolve(
        table === 'push_subscriptions'
          ? { data: [{ id: 's1', endpoint: 'https://push.example.test/1', p256dh: 'k', auth: 'a' }], error: null }
          : { data: null, error: null },
      ).then(res),
  }
  return q
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: query }) }))

process.env.VAPID_PUBLIC_KEY = 'pub'
process.env.VAPID_PRIVATE_KEY = 'priv'

import { sendPushToUser } from '@/lib/push/send'
import { isNightHours, shouldSendPush } from '@/lib/push/quiet'

const base = { title: 'T', body: 'B', url: '/' }

beforeEach(() => {
  // południe w Warszawie – poza ciszą nocną
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-18T11:00:00Z'))
  sent.length = 0
  quietRow = null
  prefsError = null
  prefsReads = 0
})

describe('tryb spokojny – decyzja', () => {
  it('zwykły tryb: wszystko idzie; spokojny: tylko pilne', () => {
    expect(shouldSendPush({ quiet: false })).toBe(true)
    expect(shouldSendPush({ quiet: false, urgent: true })).toBe(true)
    expect(shouldSendPush({ quiet: true })).toBe(false)
    expect(shouldSendPush({ quiet: true, urgent: false })).toBe(false)
    expect(shouldSendPush({ quiet: true, urgent: true })).toBe(true)
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('cisza nocna (21:00–7:00 czasu polskiego)', () => {
  it('rozpoznaje noc w czasie polskim, także zimą i latem', () => {
    expect(isNightHours(new Date('2026-12-18T02:15:00Z'))).toBe(true) // 4:15 zimą
    expect(isNightHours(new Date('2026-12-18T04:59:00Z'))).toBe(true) // 6:59
    expect(isNightHours(new Date('2026-12-18T05:00:00Z'))).toBe(false) // 7:00
    expect(isNightHours(new Date('2026-12-18T18:59:00Z'))).toBe(false) // 20:59
    expect(isNightHours(new Date('2026-12-18T19:00:00Z'))).toBe(true) // 21:00
    expect(isNightHours(new Date('2026-07-01T04:00:00Z'))).toBe(false) // 7:00 latem
  })

  it('w nocy automatyczne czeka, pilne i wiadomości od ludzi idą', () => {
    expect(shouldSendPush({ quiet: false, night: true })).toBe(false)
    expect(shouldSendPush({ quiet: false, night: true, urgent: true })).toBe(true)
    expect(shouldSendPush({ quiet: false, night: true, direct: true })).toBe(true)
    expect(shouldSendPush({ quiet: true, night: false, direct: true })).toBe(false)
  })

  it('nocny push o nowym dokumencie nie wychodzi, wiadomość od człowieka – tak', async () => {
    vi.setSystemTime(new Date('2026-12-18T03:15:00Z'))
    expect(await sendPushToUser('u1', base)).toBe(0)
    expect(await sendPushToUser('u1', { ...base, direct: true })).toBe(1)
    expect(sent[0].body).not.toHaveProperty('direct')
  })
})

describe('tryb spokojny – wysyłka push', () => {
  it('bez ustawienia (brak wiersza) push idzie jak dotąd', async () => {
    expect(await sendPushToUser('u1', base)).toBe(1)
    expect(sent).toHaveLength(1)
  })

  it('tryb spokojny wstrzymuje zwykłe powiadomienie', async () => {
    quietRow = { quiet_mode: true }
    expect(await sendPushToUser('u1', base)).toBe(0)
    expect(sent).toHaveLength(0)
  })

  it('pilne idzie mimo trybu spokojnego, bez czytania ustawienia i bez pola „urgent” w dymku', async () => {
    quietRow = { quiet_mode: true }
    expect(await sendPushToUser('u1', { ...base, urgent: true })).toBe(1)
    expect(prefsReads).toBe(0)
    expect(sent[0].body).not.toHaveProperty('urgent')
    expect(sent[0].body.title).toBe('T')
  })

  it('błąd odczytu ustawienia (np. przed migracją) nie gubi powiadomień', async () => {
    prefsError = { message: 'column miska_user_prefs.quiet_mode does not exist' }
    expect(await sendPushToUser('u1', base)).toBe(1)
  })
})

describe('tryb spokojny – pilne powiadomienia są oznaczone', () => {
  const src = (p: string) => readFileSync(p, 'utf8')
  it.each([
    ['lib/auth/login-alert.ts', 'alert logowania'],
    ['lib/email/inbound-guard.ts', 'ochrona poczty'],
    ['lib/si-msk/reminders.ts', 'przypomnienia MiSKi'],
    ['lib/si-msk/brief.ts', 'poranny brief'],
    ['lib/messages/cases.ts', 'przeterminowana sprawa'],
    ['lib/approvals/server.ts', 'zatwierdzenie płatności'],
    ['app/api/push/test/route.ts', 'próbne powiadomienie'],
  ])('%s (%s) wysyła push z urgent: true', file => {
    expect(src(file)).toMatch(/urgent: true/)
  })
  it('prośba o podpis w Wiadomościach jest pilna', () => {
    expect(src('lib/push/send.ts')).toMatch(/urgent: input\.needsSignature/)
  })
})
