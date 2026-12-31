import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// limit zapytań (api_rate_hits) przy serii równoległych żądań.
// Licznik w bazie przetrwa restart serwera, ale „policz, potem dopisz” przepuszcza całą równoległą serię.

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

import { keyRateLimited } from '@/lib/security/ip-rate-limit'

beforeEach(() => {
  db = new ChaosDb()
  // Zegar atrapy bazy (created_at) = prawdziwy czas: limit liczy okno od Date.now(). Ze stałym zegarem
  // ChaosDb (16.12.2026 10:00 UTC) test przestawał przechodzić, gdy prawdziwa godzina minęła okno limitu.
  db.clock = Date.now()
})

describe('keyRateLimited', () => {
  it('20 równoległych żądań przy limicie 5 → przechodzi najwyżej 5', async () => {
    const r = await Promise.all(Array.from({ length: 20 }, () => keyRateLimited('ai:test', 'user-1', 5, 60_000)))
    expect(r.filter(limited => !limited).length).toBeLessThanOrEqual(5)
    // po serii odrzucone trafienia znikają: limit liczy tylko przepuszczone żądania
    expect(db.rows('api_rate_hits').length).toBe(r.filter(limited => !limited).length)
  })

  it('po odrzuconej serii kolejne pojedyncze żądania nadal przechodzą do limitu', async () => {
    await Promise.all(Array.from({ length: 20 }, () => keyRateLimited('ai:test', 'user-4', 5, 60_000)))
    const passed = db.rows('api_rate_hits').length
    const out: boolean[] = []
    for (let i = passed; i < 6; i++) out.push(await keyRateLimited('ai:test', 'user-4', 5, 60_000))
    expect(out.at(-1)).toBe(true)
    expect(out.filter(x => !x).length).toBe(5 - passed)
  })

  it('po kolei: 5 przechodzi, 6. dostaje limit (bez zmian)', async () => {
    const out: boolean[] = []
    for (let i = 0; i < 6; i++) out.push(await keyRateLimited('ai:test', 'user-2', 5, 60_000))
    expect(out).toEqual([false, false, false, false, false, true])
  })

  it('restart serwera (nowy proces) nie zeruje limitu – licznik jest w bazie', async () => {
    for (let i = 0; i < 5; i++) await keyRateLimited('ai:test', 'user-3', 5, 60_000)
    vi.resetModules()
    const fresh = await import('@/lib/security/ip-rate-limit')
    expect(await fresh.keyRateLimited('ai:test', 'user-3', 5, 60_000)).toBe(true)
  })
})
