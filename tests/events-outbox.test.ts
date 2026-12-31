import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// Przegląd architektury A1-01: zdarzenie „faktura wystawiona” – kroki od razu, ponowienie tylko nieudanych,
// a jedno zdarzenie obsługuje naraz jeden proces.
const h = vi.hoisted(() => ({ db: null as unknown as ChaosDb, calls: [] as string[], fail: 'b', slow: false }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => h.db }))
vi.mock('@/lib/events/handlers', () => {
  const step = (name: string) => async () => {
    h.calls.push(name)
    if (h.slow) await new Promise(r => setTimeout(r, 5))
    if (h.fail === name) throw new Error('nie działa')
  }
  return { EVENT_HANDLERS: { 'invoice.issued': { a: step('a'), b: step('b'), c: step('c') } } }
})

import { dispatch, emitEvent, processPendingEvents, RETRY_AFTER_MS } from '@/lib/events/outbox'

const EPOCH = new Date(0).toISOString()
const seed = (over: object = {}) => {
  const row = {
    id: 'e1',
    type: 'invoice.issued' as const,
    payload: { invoiceId: 'f1' },
    done_handlers: [] as string[],
    attempts: 0,
    processed_at: null,
    locked_until: EPOCH,
    created_at: new Date(Date.now() - RETRY_AFTER_MS - 1000).toISOString(),
    ...over,
  }
  h.db.tables.domain_events = [row]
  return { ...row }
}
const saved = () => h.db.rows('domain_events')[0]
const cron = () => processPendingEvents(Date.now() + 5000)

beforeEach(() => {
  h.db = new ChaosDb()
  h.calls = []
  h.fail = 'b'
  h.slow = false
})

describe('zdarzenia (outbox)', () => {
  it('wszystkie kroki, błąd jednego nie zatrzymuje reszty, wynik zapisany, zdarzenie wolne do ponowienia', async () => {
    expect((await dispatch(seed())).ok).toBe(false)
    expect(h.calls).toEqual(['a', 'b', 'c'])
    expect(saved()).toMatchObject({ done_handlers: ['a', 'c'], attempts: 1, processed_at: null, locked_until: EPOCH })
  })

  it('ponowienie: tylko kroki, które nie przeszły', async () => {
    h.fail = ''
    seed({ done_handlers: ['a', 'c'], attempts: 1 })
    expect(await cron()).toMatchObject({ processed: 1, failed: 0 })
    expect(h.calls).toEqual(['b'])
    expect(saved()).toMatchObject({ attempts: 2, last_error: null })
    expect(saved().processed_at).toBeTruthy()
  })

  it('dwadzieścia procesów naraz: każdy krok biegnie raz', async () => {
    h.fail = ''
    h.slow = true
    const row = seed()
    const r = await Promise.all(Array.from({ length: 20 }, () => dispatch({ ...row })))
    expect(h.calls).toEqual(['a', 'b', 'c'])
    expect(r.filter(x => !x.busy)).toHaveLength(1)
    expect(saved().attempts).toBe(1)
  })

  it('zajęte zdarzenie cron omija, a po upływie zajęcia (proces padł) dokańcza', async () => {
    h.fail = ''
    seed({ attempts: 1, done_handlers: ['a'], locked_until: new Date(Date.now() + 60_000).toISOString() })
    expect(await cron()).toMatchObject({ processed: 0 })
    expect(h.calls).toEqual([])
    saved().locked_until = new Date(Date.now() - 1000).toISOString()
    expect(await cron()).toMatchObject({ processed: 1, failed: 0 })
    expect(h.calls).toEqual(['b', 'c'])
  })

  it('proces, któremu zdarzenie przejął inny, nie nadpisuje wyniku', async () => {
    h.fail = ''
    const row = seed()
    h.db.before(o => {
      // W trakcie pierwszego kroku ktoś inny zajął zdarzenie i je skończył
      if (o.op === 'update' && h.calls.length === 1)
        Object.assign(saved(), { attempts: 2, done_handlers: ['a', 'b', 'c'], processed_at: 'x' })
    })
    expect(await dispatch(row)).toMatchObject({ busy: true })
    expect(h.calls).toEqual(['a'])
    expect(saved()).toMatchObject({ attempts: 2, processed_at: 'x' })
  })

  it('nie da się zająć zdarzenia (błąd bazy): kroki czekają na cron', async () => {
    h.db.failWhen(o => o.op === 'update')
    expect((await dispatch(seed())).ok).toBe(false)
    expect(h.calls).toEqual([])
  })

  it('to samo zdarzenie drugi raz: nic się nie dzieje', async () => {
    h.db.unique('domain_events', ['type', 'key'])
    seed({ key: 'f1' })
    expect((await emitEvent('invoice.issued', 'f1', { invoiceId: 'f1' })).ok).toBe(true)
    expect(h.calls).toEqual([])
  })

  it('przed migracją (brak tabeli): kroki od razu, bez zapisu', async () => {
    h.db.failWhen(() => ({ code: 'PGRST205', message: 'domain_events' }))
    await emitEvent('invoice.issued', 'f2', { invoiceId: 'f2' })
    expect(h.calls).toEqual(['a', 'b', 'c'])
  })
})
