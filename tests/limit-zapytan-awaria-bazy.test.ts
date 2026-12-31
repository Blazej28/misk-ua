import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

/** Audyt SEC-27: awaria bazy nie wyłącza limitu prób, ale też nie blokuje tych, którzy się w nim mieszczą. */
let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

const MIN = 60_000
let keyRateLimited: typeof import('@/lib/security/ip-rate-limit').keyRateLimited
let ipRateLimited: typeof import('@/lib/security/ip-rate-limit').ipRateLimited

beforeEach(async () => {
  vi.useRealTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db = new ChaosDb()
  db.clock = Date.now()
  vi.resetModules()
  ;({ keyRateLimited, ipRateLimited } = await import('@/lib/security/ip-rate-limit'))
})
const times = async (n: number, f: () => Promise<boolean>) => {
  const out: boolean[] = []
  for (let i = 0; i < n; i++) out.push(await f())
  return out
}

describe('limit prób przy awarii bazy', () => {
  for (const [name, op] of [
    ['zapis trafienia', 'insert'],
    ['odczyt licznika', 'select'],
  ] as const)
    it(`nieudany ${name}: do limitu przechodzi, potem blokada`, async () => {
      db.failWhen(o => o.op === op)
      expect(await times(5, () => keyRateLimited('kod', 'ip-1', 3, MIN))).toEqual([false, false, false, true, true])
      // inny adres i inny licznik nie płacą za cudze próby
      expect(await keyRateLimited('kod', 'ip-2', 3, MIN)).toBe(false)
      expect(await keyRateLimited('inny', 'ip-1', 3, MIN)).toBe(false)
    })

  it('wyjątek klienta bazy działa tak samo', async () => {
    db.from = () => {
      throw new Error('brak połączenia')
    }
    const headers = new Headers({ 'x-real-ip': '1.2.3.4' })
    expect(await times(3, () => ipRateLimited('kod', headers, 2, MIN))).toEqual([false, false, true])
  })

  it('po upływie okna próby znów są dozwolone', async () => {
    vi.useFakeTimers()
    db.failWhen(() => true)
    expect(await times(3, () => keyRateLimited('kod', 'ip-1', 2, MIN))).toEqual([false, false, true])
    vi.advanceTimersByTime(MIN + 1)
    expect(await keyRateLimited('kod', 'ip-1', 2, MIN)).toBe(false)
  })

  it('tryb zamknięty (publiczne pytania do AI): błąd bazy = odmowa, sprawna baza = zwykły limit', async () => {
    const ask = () => keyRateLimited('ai-wszyscy', 'wszyscy', 2, MIN, { onDbError: 'block' })
    expect(await times(3, ask)).toEqual([false, false, true])
    db.failWhen(() => true)
    expect(await ask()).toBe(true)
  })
})
