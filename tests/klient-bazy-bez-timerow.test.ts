import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

// (test): klient supabase-js z domyślnymi opcjami auth (autoRefreshToken: true)
// startuje w Node setInterval co 30 s, którego nikt nie zatrzymuje. Timer trzyma klienta w pamięci na zawsze:
// ~11 KB na klienta, a serwer tworzy kilka klientów na każde żądanie (createServiceRoleClient w handlerze).
// W długo żyjącej instancji (Vercel Fluid compute) pamięć i liczba timerów rosną z każdym żądaniem.

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => undefined }),
}))

setFlagsFromString('--expose-gc')
const gc = runInNewContext('gc') as () => void
const heapMB = () => {
  gc()
  gc()
  return process.memoryUsage().heapUsed / 2 ** 20
}

beforeAll(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:9'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key'
})
afterEach(() => vi.restoreAllMocks())

/** Ile timerów setInterval zostaje po utworzeniu klienta i jednym obrocie pętli zdarzeń. */
async function intervalsLeft(make: () => unknown): Promise<number> {
  const started = new Set<unknown>()
  const realSet = globalThis.setInterval
  const realClear = globalThis.clearInterval
  vi.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => {
    const t = realSet(fn, ms)
    started.add(t)
    return t
  }) as typeof setInterval)
  vi.spyOn(globalThis, 'clearInterval').mockImplementation(((t: ReturnType<typeof setInterval>) => {
    started.delete(t)
    return realClear(t)
  }) as typeof clearInterval)
  make()
  await new Promise(r => setTimeout(r, 20))
  const left = started.size
  for (const t of started) realClear(t as ReturnType<typeof setInterval>)
  return left
}

describe('klient bazy po stronie serwera nie zostawia timerów ani pamięci', () => {
  it('createServiceRoleClient: bez timera odświeżania sesji', async () => {
    const { createServiceRoleClient } = await import('@/lib/supabase/server')
    expect(await intervalsLeft(() => createServiceRoleClient())).toBe(0)
  })

  it('glClient (zapisy w księgach): bez timera odświeżania sesji', async () => {
    const { glClient } = await import('@/lib/gl/db')
    expect(await intervalsLeft(() => glClient('u-1', 'test'))).toBe(0)
  })

  it('2000 klientów (jak 2000 żądań) nie zostaje w pamięci', async () => {
    const { createServiceRoleClient } = await import('@/lib/supabase/server')
    for (let i = 0; i < 50; i++) createServiceRoleClient()
    await new Promise(r => setTimeout(r, 20))
    const before = heapMB()
    for (let i = 0; i < 2000; i++) createServiceRoleClient()
    await new Promise(r => setTimeout(r, 50))
    const grown = heapMB() - before
    // przed poprawką: ~21 MB (≈11 KB na klienta); po: ~0
    expect(grown).toBeLessThan(5)
  })

  it('każde createClient z @supabase/supabase-js w kodzie serwera wyłącza odświeżanie sesji', () => {
    const files: string[] = []
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f)
        if (statSync(p).isDirectory()) {
          if (f !== 'node_modules') walk(p)
        } else if (/\.tsx?$/.test(f)) files.push(p)
      }
    }
    walk('lib')
    walk('app')
    const bad = files.filter(f => {
      const src = readFileSync(f, 'utf8')
      if (!/from '@supabase\/supabase-js'/.test(src)) return false
      const m = src.match(/import \{[^}]*\bcreateClient(?: as (\w+))?[^}]*\} from '@supabase\/supabase-js'/)
      if (!m) return false
      const name = m[1] ?? 'createClient'
      const calls = src.split(new RegExp(`\\b${name}\\(`)).slice(1)
      return calls.some(c => !c.slice(0, 400).includes('SERVER_AUTH'))
    })
    expect(bad).toEqual([])
  })
})
