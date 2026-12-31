/**
 * trasy /api/cron/* – błąd zadania = HTTP 500 i ślad przebiegu (cron_heartbeats).
 * Atrapa bazy (bez sieci), syntetyczny CRON_SECRET.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import { NextRequest, NextResponse } from 'next/server'

const beats: Record<string, unknown>[] = []
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (t: string) => ({
      upsert: async (row: Record<string, unknown>) => {
        if (t === 'cron_heartbeats') beats.push(row)
        return { error: null }
      },
    }),
  }),
}))

import { cronErrors, withCronRun } from '@/lib/cron/run'
import { cronState } from '@/lib/cron/heartbeat-core'

const SECRET = 'syntetyczny-sekret-crona'
const req = (url = 'https://example.test/api/cron/daily', auth = `Bearer ${SECRET}`) =>
  new NextRequest(url, { headers: { authorization: auth } })

describe('cronErrors', () => {
  it('wykrywa błąd całej trasy, kroku i części uruchomionej w tle', () => {
    expect(cronErrors({ error: 'x' })).toHaveLength(1)
    expect(cronErrors({ ok: true, reminders: { error: 'baza' }, recurring: { created: 1 } })).toEqual([
      'reminders: baza',
    ])
    expect(cronErrors({ ok: true, parts: { kadry: 'failed', biuro: 'started' } })).toEqual([
      'parts.kadry: nie wystartowało',
    ])
  })
  it('błędy pojedynczych firm w listach i liczniki „failed” nie są błędem zadania', () => {
    expect(cronErrors({ ok: true, results: [{ status: 'error', message: 'token' }], failed: 2 })).toEqual([])
    expect(cronErrors({ skipped: 'not configured' })).toEqual([])
  })
})

describe('withCronRun', () => {
  beforeEach(() => {
    beats.length = 0
    process.env.CRON_SECRET = SECRET
  })

  it('krok z błędem → HTTP 500 i zapis ostatniego błędu', async () => {
    const GET = withCronRun('daily', async () => NextResponse.json({ ok: true, reminders: { error: 'baza padła' } }))
    const res = await GET(req())
    expect(res.status).toBe(500)
    expect((await res.json()).reminders.error).toBe('baza padła')
    expect(beats[0]).toMatchObject({ job: 'daily' })
    expect(beats[0].last_started_at).toBeTruthy()
    expect(beats[1]).toMatchObject({ job: 'daily', last_status: 'error', last_error: 'reminders: baza padła' })
  })

  it('udany przebieg → 200 i last_ok_at; część ?part=kadry zapisuje się osobno', async () => {
    const GET = withCronRun('daily', async () => NextResponse.json({ ok: true, sent: 3 }))
    const res = await GET(req('https://example.test/api/cron/daily?part=kadry'))
    expect(res.status).toBe(200)
    expect(beats[1]).toMatchObject({ job: 'daily:kadry', last_status: 'ok' })
    expect(beats[1].last_ok_at).toBeTruthy()
  })

  it('wyjątek → 500 z treścią błędu', async () => {
    const GET = withCronRun('zdarzenia', async () => {
      throw new Error('nieobsłużony')
    })
    const res = await GET(req())
    expect(res.status).toBe(500)
    expect(beats[1]).toMatchObject({ job: 'zdarzenia', last_status: 'error' })
  })

  it('wywołanie bez sekretu: bez zapisu przebiegu (trasa sama zwraca 401)', async () => {
    const GET = withCronRun('daily', async () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    const res = await GET(req(undefined, 'Bearer zly'))
    expect(res.status).toBe(401)
    expect(beats).toHaveLength(0)
  })
})

describe('cronState (podgląd superadmina)', () => {
  it('start bez końca dłużej niż limit trasy = przerwane', () => {
    const now = Date.parse('2026-12-16T08:00:00Z')
    const base = {
      job: 'x',
      last_duration_ms: null,
      last_status: 'ok' as const,
      last_ok_at: null,
      last_error_at: null,
      last_error: null,
    }
    expect(
      cronState({ ...base, last_started_at: '2026-12-16T07:00:00Z', last_finished_at: '2026-12-15T07:01:00Z' }, now),
    ).toBe('interrupted')
    expect(
      cronState({ ...base, last_started_at: '2026-12-16T07:59:00Z', last_finished_at: '2026-12-15T07:01:00Z' }, now),
    ).toBe('running')
    expect(
      cronState({ ...base, last_started_at: '2026-12-16T07:00:00Z', last_finished_at: '2026-12-16T07:00:30Z' }, now),
    ).toBe('ok')
  })
})

describe('każda trasa /api/cron/* przez withCronRun', () => {
  const dir = path.resolve(__dirname, '../app/api/cron')
  const routes = readdirSync(dir)
  it.each(routes)('%s', name => {
    const src = readFileSync(path.join(dir, name, 'route.ts'), 'utf8')
    expect(src).toMatch(new RegExp(`export const GET = withCronRun\\('${name}', handler\\)`))
    expect(src).not.toMatch(/export async function GET/)
  })
})
