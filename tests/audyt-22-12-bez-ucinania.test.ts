import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { MaxRowsDb } from './helpers/max-rows-supabase'

/**
 * Audyt 360° (A04): listy nie ucinają się po cichu na 1000 wierszy (max-rows bazy), a zadanie automatyczne przerwane
 * z braku czasu mówi, ile zostało.
 */
const h = vi.hoisted(() => ({ db: null as unknown as MaxRowsDb, beats: [] as Record<string, unknown>[] }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (t: string) =>
      t === 'cron_heartbeats'
        ? { upsert: async (row: Record<string, unknown>) => (h.beats.push(row), { error: null }) }
        : h.db.from(t),
  }),
}))
vi.mock('@/lib/auth/company-access', () => ({ requireUser: async () => ({ user: { id: 'u1', role: 'client' } }) }))
vi.mock('@/lib/security/cron-auth', () => ({ cronAuthorized: () => true }))
vi.mock('@/lib/modules/server', () => ({ companiesWithModuleDisabled: async () => new Set() }))
vi.mock('@/lib/email/send', () => ({ emailConfigured: () => false, sendEmail: vi.fn(), textToHtml: vi.fn() }))

import { collectPartial, outOfTime, partialText } from '@/lib/cron/partial'
import { withCronRun } from '@/lib/cron/run'
import { runVehicleReminders } from '@/lib/vehicles/reminders'

const id = (n: number) => String(n).padStart(6, '0')
const many = (n: number, row: (i: number) => Record<string, unknown>) =>
  Array.from({ length: n }, (_, i) => ({ id: id(i), ...row(i) }))
const get = (q: string) => new NextRequest(`https://pl.misk.work/api/x?${q}`)

beforeEach(() => {
  h.db = new MaxRowsDb()
  h.beats = []
})

describe('listy bez cichego ucinania', () => {
  it('cron o autach sprawdza wszystkie auta, nie pierwsze 1000', async () => {
    h.db.tables.vehicles = many(2500, i => ({ company_id: `c${i}`, archived_at: null, reminders_enabled: true }))
    expect(await runVehicleReminders(undefined, '2026-12-22')).toMatchObject({ checked: 2500 })
  })
})

describe('niedokończone zadania automatyczne', () => {
  it('przerwany krok zapisuje liczbę pozostałych i nie zmienia stanu OK', async () => {
    h.db.tables.vehicles = many(30, i => ({ company_id: `c${i}`, archived_at: null, reminders_enabled: true }))
    const run = withCronRun('test', async () => NextResponse.json(await runVehicleReminders(Date.now() - 1)))
    expect((await run(get(''))).status).toBe(200)
    expect(h.beats.at(-1)).toMatchObject({
      last_status: 'ok',
      last_error: 'Zabrakło czasu, na następny przebieg zostało: przypomnienia o autach 30',
    })
  })

  it('pełny przebieg nie zostawia komunikatu; równoległe zadania nie mieszają kroków', async () => {
    const run = withCronRun('test', async () => NextResponse.json(await runVehicleReminders(Date.now() + 60_000)))
    await run(get(''))
    expect(h.beats.at(-1)).not.toHaveProperty('last_error')

    const [a, b] = await Promise.all([
      collectPartial(async () => {
        await Promise.resolve()
        return outOfTime(1, 'a', 2)
      }),
      collectPartial(async () => outOfTime(undefined, 'b', 5)),
    ])
    expect([a.value, a.partial, b.value, b.partial]).toEqual([true, { a: 2 }, false, {}])
    expect(partialText({})).toBeNull()
  })
})
