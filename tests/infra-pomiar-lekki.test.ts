import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// misk_infra_db_stats to najdroższe zapytanie w bazie (śr. 219 ms); pomiar co 15 minut ma go używać raz na godzinę
let rpc = 0
let prev: Record<string, unknown> | null = null
let inserted: Record<string, unknown>[] = []
const client = () => ({
  rpc: async () => {
    rpc++
    return { data: { db_bytes: 111, connections: 5, max_connections: 60, tables: [], indexes: [] }, error: null }
  },
  from: (table: string) => {
    const q: Record<string, unknown> = {
      insert: async (r: Record<string, unknown>) => {
        if (table === 'misk_infra_samples') inserted.push(r)
        return { error: null }
      },
      maybeSingle: async () => ({ data: prev, error: null }),
      then: (res: (v: unknown) => void) => res({ data: [], error: null }),
    }
    for (const op of ['select', 'eq', 'gte', 'lt', 'order', 'limit', 'delete', 'not']) q[op] = () => q
    return q
  },
})
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => client() }))
vi.mock('@/lib/kompendium/db', () => ({ knowledgeDbConfigured: () => false, knowledgeClient: () => client() }))

const METRICS = `node_memory_MemTotal_bytes 1000
node_cpu_seconds_total{cpu="0",mode="idle"} 10
pg_database_size_bytes{datname="postgres"} 222
pg_stat_database_num_backends{datname="postgres"} 7
`
beforeEach(() => {
  rpc = 0
  inserted = []
  prev = { max_connections: 60 }
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abc.supabase.co')
  vi.stubEnv('SUPABASE_SECRET_KEY', 'x')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.stubGlobal('fetch', async () => new Response(METRICS))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
const at = async (time: string) => {
  vi.setSystemTime(new Date(`2026-12-30T${time}Z`))
  const { sampleInfrastructure } = await import('@/lib/infra/server')
  return sampleInfrastructure()
}

describe('pomiar baz co 15 minut', () => {
  it('ciężka funkcja raz na godzinę, a zapis ma komplet pól', async () => {
    for (const m of ['10:00:05', '10:15:05', '10:30:05', '10:45:05']) await at(m)
    expect(rpc).toBe(1)
    expect(inserted).toHaveLength(4)
    expect(inserted[0]).toMatchObject({ db_bytes: 111, connections: 5, max_connections: 60, error: null })
    expect(inserted[1]).toMatchObject({ db_bytes: 222, connections: 7, max_connections: 60, error: null })
    expect(inserted[1].ping_ms).toEqual(expect.any(Number))
  })
  it('bez metryk serwera albo bez wcześniejszego pomiaru dane idą z bazy jak dotąd', async () => {
    prev = null
    await at('10:15:05')
    expect(rpc).toBe(1)
    prev = { max_connections: 60 }
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 }))
    await at('10:30:05')
    expect(rpc).toBe(2)
    expect(inserted[1]).toMatchObject({ db_bytes: 111, max_connections: 60, metrics_ok: false })
  })
})
