import { envConcurrency } from '@/lib/cron/pool'
import { outOfTime } from '@/lib/cron/partial'
import { startCronJob } from '@/lib/cron/self-call'
import { isMissingFunction } from '@/lib/db-missing'
import { safeErrorText } from '@/lib/security/safe-error'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Kolejka zadań firm (migracja 538, SCL-001). Planowy przebieg dokłada zadania, a kilku wykonawców (osobne wywołania tej
 * samej trasy z ?worker=N) bierze je po kolei. Firma, która trwa długo albo za każdym razem pada, zajmuje jednego
 * wykonawcę na chwilę, a nie całą listę. Czego nie zdąży ten przebieg, robi następne wywołanie (&hop=N).
 *
 * Bez migracji `runJobs` oddaje null i trasa robi to, co dotąd.
 */
export interface JobItem {
  key: string
  companyId: string | null
}
export interface JobsOptions {
  kind: string
  /** Trasa crona, np. /api/cron/bank-rematch (do uruchomienia kolejnych wykonawców). */
  path: string
  secret: string
  searchParams: URLSearchParams
  /** Należne zadania, najdłużej czekające pierwsze. Tylko w planowym przebiegu, wykonawcy biorą z kolejki. */
  due: () => Promise<JobItem[]>
  /** Wyjątek = zadanie nieudane. */
  run: (item: JobItem) => Promise<void>
  /** Koniec czasu tego wywołania (Date.now()). */
  deadline: number
  /** Zadań naraz w jednym wywołaniu. */
  concurrency: number
  /** Nowe zadanie startuje tylko, gdy zostało co najmniej tyle czasu. */
  minMs: number
  /** Ponowienie po błędzie, w sekundach. Brak = dopiero następny planowy przebieg (np. banki: limit PSD2). */
  retrySeconds?: number
}
export interface JobsResult {
  worker: number
  hop: number
  added: number
  done: number
  failed: number
  /** Czeka w kolejce po tym wywołaniu. */
  left: number
  /** Kolejka pusta i nikt już nie pracuje. */
  drained: boolean
  workers: number
  error?: string
}

const MAX_ATTEMPTS = 3
const MAX_HOPS = 60
/** Dzierżawa dłuższa niż limit funkcji Vercela (300 s): żywe zadanie nigdy nie trafi do drugiego wykonawcy. */
const LEASE_SECONDS = 420
const JOBS_PER_WORKER = 50
const ENQUEUE_CHUNK = 5000

const num = (p: URLSearchParams, k: string) => Math.max(0, Math.floor(Number(p.get(k))) || 0)

/** Czy to wywołanie kolejnego wykonawcy, a nie planowy przebieg. */
export const isWorkerCall = (p: URLSearchParams) => p.has('worker')

/** Ilu wykonawców na tyle zadań (razem z tym wywołaniem). */
export function workersFor(waiting: number, max: number): number {
  return Math.min(max, Math.max(1, Math.ceil(waiting / JOBS_PER_WORKER)))
}

export async function runJobs(o: JobsOptions): Promise<JobsResult | null> {
  const db = createServiceRoleClient()
  const rpc = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await db.rpc(name, args)
    if (error) throw Object.assign(new Error(error.message), { code: error.code })
    return data as T
  }
  const stats = async () => {
    const s = (await rpc<{ waiting: number; running: number }[]>('misk_jobs_stats', { p_kind: o.kind }))?.[0]
    return { waiting: Number(s?.waiting ?? 0), running: Number(s?.running ?? 0) }
  }
  const worker = num(o.searchParams, 'worker')
  const hop = num(o.searchParams, 'hop')
  const out: JobsResult = { worker, hop, added: 0, done: 0, failed: 0, left: 0, drained: false, workers: 1 }

  let waiting: number
  try {
    waiting = (await stats()).waiting
  } catch (e) {
    if (isMissingFunction(e as { code?: string; message?: string })) return null
    throw e
  }

  if (!isWorkerCall(o.searchParams)) {
    const items = await o.due()
    for (let i = 0; i < items.length; i += ENQUEUE_CHUNK) {
      out.added += Number(
        await rpc<number>('misk_jobs_enqueue', {
          p_kind: o.kind,
          p_items: items.slice(i, i + ENQUEUE_CHUNK).map(x => ({ key: x.key, company_id: x.companyId })),
        }),
      )
    }
    waiting = (await stats()).waiting
    out.workers = workersFor(waiting, envConcurrency('CRON_WORKERS', 4, 20))
    const extra = await Promise.all(
      Array.from({ length: out.workers - 1 }, (_, i) => startCronJob(`${o.path}?worker=${i + 1}`, o.secret)),
    )
    const down = extra.filter(x => x === 'failed').length
    if (down) console.error(`[kolejka ${o.kind}] nie wystartowało wykonawców: ${down}`)
  }

  let queueError: unknown = null
  const loop = async () => {
    while (!queueError && Date.now() + o.minMs < o.deadline) {
      let job: { key: string; company_id: string | null; token: string } | undefined
      try {
        // Po jednym: dzierżawa liczy się od startu zadania, a przerwane wywołanie trzyma tylko to, co naprawdę robiło
        job = (
          await rpc<{ key: string; company_id: string | null; token: string }[]>('misk_jobs_claim', {
            p_kind: o.kind,
            p_limit: 1,
            p_lease_seconds: LEASE_SECONDS,
            p_max: MAX_ATTEMPTS,
          })
        )?.[0]
      } catch (e) {
        queueError = e
        return
      }
      if (!job) return
      let error: string | null = null
      try {
        await o.run({ key: job.key, companyId: job.company_id })
        out.done++
      } catch (e) {
        error = safeErrorText(e) || 'błąd'
        out.failed++
      }
      try {
        await rpc('misk_jobs_finish', {
          p_kind: o.kind,
          p_key: job.key,
          p_token: job.token,
          p_error: error,
          p_retry_seconds: o.retrySeconds ?? null,
        })
      } catch (e) {
        // Zadanie wykonane, tylko bez zapisu: po dzierżawie pójdzie jeszcze raz (zadania są powtarzalne)
        console.error(`[kolejka ${o.kind}] zapis końca ${job.key}:`, (e as Error).message)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, o.concurrency) }, loop))

  if (queueError) return { ...out, error: safeErrorText(queueError) }
  const end = await stats()
  out.left = end.waiting
  out.drained = end.waiting === 0 && end.running === 0
  if (end.waiting > 0 && out.done + out.failed > 0) {
    if (hop + 1 < MAX_HOPS) {
      const next = await startCronJob(`${o.path}?worker=${worker}&hop=${hop + 1}`, o.secret)
      if (next === 'failed') outOfTime(1, `kolejka ${o.kind}`, end.waiting)
    } else outOfTime(1, `kolejka ${o.kind}`, end.waiting)
  }
  return out
}
