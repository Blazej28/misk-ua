/** Audyt 360, etap 4: wspólne pobrania panelu klienta (PERF-23) i błędy, które udawały pusty wynik (PERF-18..21). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

const h = vi.hoisted(() => ({
  db: null as unknown as ChaosDb,
  mails: [] as { to: string[]; idempotencyKey?: string }[],
  mailResult: (() => ({ id: 'm' })) as () => { id: string } | { error: string },
  asked: [] as string[],
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => h.db }))
vi.mock('@/lib/email/send', () => ({
  emailConfigured: () => true,
  sendEmail: async (m: { to: string[]; idempotencyKey?: string }) => {
    h.mails.push(m)
    return h.mailResult()
  },
}))
vi.mock('@/lib/mf/gateway', async original => ({
  ...(await original<typeof import('@/lib/mf/gateway')>()),
  checkStatus: async (_env: string, ref: string) => {
    h.asked.push(ref)
    if (ref.startsWith('ZLE')) throw new Error('bramka nie odpowiada')
    return { code: 200, description: 'OK', upo: '<UPO/>' }
  },
}))

import { settleAllPrepaid } from '@/lib/bank/prepaid'
import { sharedGet } from '@/lib/client/shared-get'
import { cronErrors } from '@/lib/cron/run'
import { syncAllConnections } from '@/lib/enable-banking/server'
import { processPendingEvents } from '@/lib/events/outbox'
import { ensureKsefExchangeRates } from '@/lib/ksef/exchange-rates'

const soon = () => Date.now() + 5000
const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()

beforeEach(() => {
  h.db = new ChaosDb()
  h.db.clock = Date.now()
  h.mails = []
  h.asked = []
  h.mailResult = () => ({ id: 'm' })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('sharedGet', () => {
  it('kilka kart naraz = jedno zapytanie; po zapisie i po błędzie pytamy od nowa', async () => {
    vi.useFakeTimers()
    let n = 0
    const get = vi.fn(async () => Response.json({ n: ++n }))
    vi.stubGlobal('fetch', get)
    const [a, b] = await Promise.all([sharedGet('/x'), sharedGet('/x')])
    expect([a.json, b.json, get.mock.calls.length]).toEqual([{ n: 1 }, { n: 1 }, 1])
    expect((await sharedGet('/x', { fresh: true })).json).toEqual({ n: 2 })
    expect((await sharedGet('/x')).json).toEqual({ n: 2 })
    await vi.advanceTimersByTimeAsync(2500)
    expect((await sharedGet('/x')).json).toEqual({ n: 3 })

    get.mockImplementation(async () => new Response('', { status: 500 }))
    expect(await sharedGet('/y')).toEqual({ ok: false, status: 500, json: null })
    await sharedGet('/y')
    expect(get).toHaveBeenCalledTimes(5)
  })
})

describe('zadanie w tle: błąd odczytu listy to nie pusty wynik', () => {
  const jobs: [string, string, () => Promise<unknown>][] = [
    ['zdarzenia', 'domain_events', () => processPendingEvents(soon())],
    ['bank', 'bank_connections', () => syncAllConnections(soon())],
    ['przedpłaty', 'supplier_prepaid_accounts', () => settleAllPrepaid(soon())],
    ['kursy', 'ksef_imported_invoices', () => ensureKsefExchangeRates(null)],
  ]
  it.each(jobs)('%s', async (_n, table, run) => {
    expect(cronErrors(await run())).toEqual([])
    h.db.failWhen(o => o.op === 'select' && o.table === table)
    expect(cronErrors(await run())).toHaveLength(1)
  })

  it('zdarzenie porzucone po wszystkich próbach jest błędem zadania', async () => {
    h.db
      .rows('domain_events')
      .push({ id: 'e', processed_at: null, attempts: 99, created_at: ago(5), locked_until: ago(9) })
    expect(cronErrors(await processPendingEvents(soon()))[0]).toMatch(/porzucone.*1/)
  })
})
