import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type pg from 'pg'
import { DB_URL, pool, seedCompany } from './helpers'

// SCL-001 (migracja 538): kolejka zadań firm. Prawdziwy wykonawca (lib/cron/jobs.ts) na prawdziwej bazie.
const h = vi.hoisted(() => ({ db: null as unknown as import('pg').Pool, calls: [] as string[] }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    async rpc(fn: string, args: Record<string, unknown>) {
      const k = Object.keys(args)
      try {
        const { rows } = await h.db.query(
          `select * from public.${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')})`,
          k.map(x => (x === 'p_items' ? JSON.stringify(args[x]) : args[x])),
        )
        return { data: /claim|stats/.test(fn) ? rows : ((rows[0] && Object.values(rows[0])[0]) ?? null), error: null }
      } catch (e) {
        return { data: null, error: { message: (e as Error).message, code: (e as { code?: string }).code } }
      }
    },
  }),
}))
vi.mock('@/lib/cron/self-call', () => ({
  startCronJob: async (path: string) => {
    h.calls.push(path)
    return 'started'
  },
}))
import { runJobs, type JobItem, type JobsOptions } from '@/lib/cron/jobs'

describe.skipIf(!DB_URL)('kolejka zadań firm', () => {
  let db: pg.Pool
  let firma: string
  const opts = (o: Partial<JobsOptions> & Pick<JobsOptions, 'kind' | 'run'>): JobsOptions => ({
    path: '/api/cron/test',
    secret: 's',
    searchParams: new URLSearchParams(),
    due: async () => [],
    deadline: Date.now() + 20_000,
    concurrency: 4,
    minMs: 0,
    ...o,
  })
  const items = (n: number): JobItem[] => Array.from({ length: n }, (_, i) => ({ key: `z${i}`, companyId: firma }))
  const row = async (kind: string, key: string) =>
    (await db.query('select * from misk_jobs where kind = $1 and key = $2', [kind, key])).rows[0]

  beforeAll(async () => {
    db = pool(30)
    h.db = db
    firma = (await seedCompany(db)).companyId
  })
  beforeEach(async () => {
    h.calls.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await db.query('delete from misk_jobs')
  })
  afterAll(async () => {
    await db.query('delete from misk_jobs')
    await db.end()
  })

  it('kilku wykonawców naraz: każde zadanie wykonane dokładnie raz', async () => {
    const seen: string[] = []
    const run = async (j: JobItem) => {
      seen.push(j.key)
      await new Promise(r => setTimeout(r, 2))
    }
    const first = runJobs(opts({ kind: 'a', run, due: async () => items(260) }))
    await vi.waitFor(() => expect(seen.length).toBeGreaterThan(0), 5000)
    const all = await Promise.all([
      first,
      ...[1, 2, 3].map(w => runJobs(opts({ kind: 'a', run, searchParams: new URLSearchParams(`worker=${w}`) }))),
    ])
    expect(seen).toHaveLength(260)
    expect(new Set(seen).size).toBe(260)
    expect(all.reduce((s, r) => s + r!.done, 0)).toBe(260)
    expect(all[0]!.workers).toBe(4)
    expect(h.calls.filter(c => !c.includes('hop'))).toEqual([1, 2, 3].map(w => `/api/cron/test?worker=${w}`))
    expect(all.some(r => r!.drained)).toBe(true)
  })

  it('padająca firma nie zatrzymuje reszty; bez ponowienia czeka na następny planowy przebieg', async () => {
    const run = async (j: JobItem) => {
      if (j.key === 'z0') throw new Error('bank nie odpowiada')
    }
    const r = await runJobs(opts({ kind: 'b', run, due: async () => items(10) }))
    expect(r).toMatchObject({ done: 9, failed: 1, left: 0, drained: true })
    expect(await row('b', 'z0')).toMatchObject({ dead: true, last_error: 'bank nie odpowiada', attempts: 1 })
    const again = await runJobs(opts({ kind: 'b', run: async () => {}, due: async () => items(1) }))
    expect(again).toMatchObject({ added: 1, done: 1 })
    expect(await row('b', 'z0')).toMatchObject({ dead: false, last_error: null })
  })

  it('ponowienie po błędzie ma odstęp i nie traci miejsca przy kolejnym planowym przebiegu', async () => {
    const bad = async () => {
      throw new Error('x')
    }
    await runJobs(opts({ kind: 'c', run: bad, retrySeconds: 900, due: async () => items(1) }))
    const r = await runJobs(opts({ kind: 'c', run: bad, retrySeconds: 900, due: async () => items(1) }))
    expect(r).toMatchObject({ added: 0, done: 0, failed: 0 })
    await db.query("update misk_jobs set due_at = now() - interval '1 s'")
    expect(await runJobs(opts({ kind: 'c', run: async () => {} }))).toMatchObject({ done: 1 })
  })

  it('zadanie przerywające funkcję wraca najwyżej 3 razy, a potem odpada', async () => {
    await db.query("select misk_jobs_enqueue('d', $1)", [JSON.stringify([{ key: 'k', company_id: firma }])])
    const claim = async () => (await db.query("select * from misk_jobs_claim('d', 1, 420, 3)")).rows
    for (let i = 1; i <= 3; i++) {
      expect(await claim()).toHaveLength(1)
      expect(await claim()).toHaveLength(0) // trwa dzierżawa
      await db.query("update misk_jobs set lease_until = now() - interval '1 s'")
    }
    expect(await claim()).toHaveLength(0)
    expect(await row('d', 'k')).toMatchObject({ dead: true, attempts: 3 })
  })

  it('spóźniony wykonawca nie zapisuje końca cudzej dzierżawy', async () => {
    await db.query("select misk_jobs_enqueue('e', $1)", [JSON.stringify([{ key: 'k', company_id: firma }])])
    const claim = async () => (await db.query("select * from misk_jobs_claim('e', 1, 420, 3)")).rows[0]
    const token = async () => (await row('e', 'k')).lease_token as string
    await claim()
    const a = await token()
    await db.query("update misk_jobs set lease_until = now() - interval '1 s'")
    await claim()
    const b = await token()
    expect(b).not.toBe(a)
    const finish = (t: string) => db.query("select misk_jobs_finish('e', 'k', $1, null, null)", [t])
    await finish(a)
    expect(await row('e', 'k')).toMatchObject({ done_at: null, lease_token: b })
    await finish(b)
    expect((await row('e', 'k')).done_at).not.toBeNull()
  })

  it('koniec czasu: reszta zostaje w kolejce i rusza następne wywołanie', async () => {
    const r = await runJobs(
      opts({
        kind: 'f',
        concurrency: 1,
        deadline: Date.now() + 400,
        due: async () => items(20),
        run: () => new Promise(res => setTimeout(res, 100)),
      }),
    )
    expect(r!.done).toBeLessThan(20)
    expect(r!.left).toBe(20 - r!.done)
    expect(h.calls).toEqual(['/api/cron/test?worker=0&hop=1'])
  })

  it('skasowana firma nie wchodzi do kolejki; konta bez firmy wchodzą', async () => {
    const due = async () => [
      { key: 'nie-ma', companyId: 'brak-takiej' },
      { key: 'osoba', companyId: null },
    ]
    expect(await runJobs(opts({ kind: 'g', due, run: async () => {} }))).toMatchObject({ added: 1, done: 1 })
  })

  it('kolejność: najdłużej czekające pierwsze; zalogowani użytkownicy nie mają dostępu', async () => {
    const seen: string[] = []
    const run = async (j: JobItem) => void seen.push(j.key)
    await runJobs(opts({ kind: 'h', run, concurrency: 1, due: async () => items(12) }))
    expect(seen).toEqual(items(12).map(i => i.key))
    const { rows } = await db.query(
      `select has_table_privilege('authenticated', 'misk_jobs', 'select') t,
              has_function_privilege('authenticated', 'misk_jobs_claim(text,integer,integer,integer)', 'execute') f,
              has_function_privilege('anon', 'misk_companies_to_rematch(date)', 'execute') r`,
    )
    expect(rows[0]).toEqual({ t: false, f: false, r: false })
  })

  it('bez migracji oddaje null (trasa idzie dotychczasową drogą)', async () => {
    const spy = vi.spyOn(h.db, 'query').mockRejectedValue(Object.assign(new Error('brak'), { code: '42883' }) as never)
    expect(await runJobs(opts({ kind: 'i', run: async () => {} }))).toBeNull()
    spy.mockRestore()
  })
})
