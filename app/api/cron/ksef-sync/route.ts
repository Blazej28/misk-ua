import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { syncCompanyInvoices, type SyncResult } from '@/lib/ksef/sync-company'
import { runDueDateBackfill } from '@/lib/invoicing/purchase-due'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { startCronJob } from '@/lib/cron/self-call'
import { pendingToday, shouldContinue } from '@/lib/ksef/cron-queue'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { envConcurrency, runPool } from '@/lib/cron/pool'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { withCronRun } from '@/lib/cron/run'
import { isWorkerCall, runJobs } from '@/lib/cron/jobs'

/**
 * GET /api/cron/ksef-sync?hop=N — automatyczne pobieranie faktur z KSeF dla WSZYSTKICH firm.
 * Wywoływane przez Vercel Cron (vercel.json) o 05:00 UTC. Vercel dodaje nagłówek
 * Authorization: Bearer <CRON_SECRET>, gdy w projekcie ustawiono CRON_SECRET.
 *
 * Jedno wywołanie obsługuje firmy, których dziś (czas polski) jeszcze nie pobrano, od najdłużej
 * czekających, przez ~4 min. Gdy zostają kolejne, wywołuje samo siebie (?hop=N+1), aż obsłuży wszystkie
 * (najwyżej MAX_HOPS partii). Dopiero ostatnia partia uzupełnia terminy płatności i treść faktur zakupowych.
 * Firmy, których nie udało się obsłużyć, trafiają do logów Vercel ([ksef-sync]) i do odpowiedzi (notSynced).
 * ?catchup=1 (z crona dziennego) — dobiera firmy pominięte rano; gdy nie ma takich, nic nie robi.
 */

export const maxDuration = 300
export const dynamic = 'force-dynamic'

// Pobieranie firm w jednej partii, potem kolejna partia
const SYNC_BUDGET_MS = 230_000
// Najmniej czasu, przy którym zaczynamy kolejną firmę
const MIN_COMPANY_MS = 15_000
// Najwięcej czasu na jedną firmę
const MAX_COMPANY_MS = 50_000
// Ostatnia partia: terminy płatności nowych faktur zakupowych (XML z KSeF), do ~270 s
const DUE_DATES_UNTIL_MS = 270_000
const MAX_HOPS = 30

async function handler(request: NextRequest) {
  const secret = process.env.CRON_SECRET as string // sprawdzony w cronAuthorized
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }

  const started = Date.now()
  const hop = Math.max(0, Math.floor(Number(request.nextUrl.searchParams.get('hop')) || 0))
  const catchup = request.nextUrl.searchParams.get('catchup') === '1'
  const supabase = createServiceRoleClient()

  // Pobranie jednej firmy; pominięta albo wyjątek = zapisana próba, żeby firma nie blokowała kolejki
  // (i była widoczna w ustawieniach)
  const syncOne = async (companyId: string): Promise<SyncResult> => {
    const remaining = SYNC_BUDGET_MS - (Date.now() - started)
    let r: SyncResult
    let threw = false
    try {
      r = await syncCompanyInvoices(supabase, companyId, {
        trigger: 'cron',
        timeBudgetMs: Math.max(5_000, Math.min(MAX_COMPANY_MS, remaining - 5_000)),
      })
    } catch (e: unknown) {
      threw = true
      r = { companyId, status: 'error', fetched: 0, created: 0, message: (e as Error)?.message }
    }
    if (r.status === 'skipped' || threw) {
      await supabase
        .from('ksef_integrations')
        .update({
          last_auto_sync_at: new Date().toISOString(),
          last_auto_sync_status: r.status,
          last_auto_sync_message: (r.message ?? '').slice(0, 900),
        })
        .eq('company_id', companyId)
    }
    return r
  }
  const concurrency = envConcurrency('KSEF_SYNC_CONCURRENCY', 4)
  // Po ostatniej firmie: terminy płatności nowych faktur zakupowych i (osobne wywołanie) brakująca treść faktur
  const finish = async () => ({
    dueDates: await runDueDateBackfill(started + DUE_DATES_UNTIL_MS).catch(e => ({ error: safeErrorText(e) })),
    xmlBackfill: await startCronJob('/api/cron/ksef-xml', secret),
  })

  let integrations: {
    company_id: string
    connection_status: string
    auto_sync_enabled: boolean
    last_auto_sync_at: string | null
  }[] = []
  let error: { message: string } | null = null
  // Kolejny wykonawca kolejki bierze firmy z misk_jobs, nie z tej listy
  if (!isWorkerCall(request.nextUrl.searchParams))
    try {
      integrations = await fetchAll((from, to) =>
        supabase
          .from('ksef_integrations')
          // firmy usunięte (miękko) nie łączą się z KSeF w tle
          .select('company_id, connection_status, auto_sync_enabled, last_auto_sync_at, companies!inner(deleted_at)')
          .eq('auto_sync_enabled', true)
          .is('companies.deleted_at', null)
          .in('connection_status', ['connected', 'permissions_granted'])
          .order('last_auto_sync_at', { ascending: true, nullsFirst: true })
          .order('company_id', { ascending: true })
          .range(from, to),
      )
    } catch (e) {
      error = { message: (e as Error).message }
    }

  if (error) {
    console.error('[ksef-sync] błąd odczytu firm:', error.message)
    return NextResponse.json(
      { error: safeErrorText(error?.message), hint: 'Czy uruchomiono scripts/006-etap1-ksef-pobieranie.sql?' },
      { status: safeErrorStatus(error?.message) },
    )
  }

  const pending = pendingToday(integrations ?? [], new Date(started))
  if (catchup && pending.length === 0) {
    return NextResponse.json({ ok: true, catchup, pending: 0 })
  }

  let created = 0
  const queue = await runJobs({
    kind: 'ksef-sync',
    path: '/api/cron/ksef-sync',
    secret,
    searchParams: request.nextUrl.searchParams,
    due: async () => pending.map(p => ({ key: p.company_id, companyId: p.company_id })),
    run: async job => {
      const r = await syncOne(job.key)
      created += r.created
      // Nowe faktury w zamkniętych miesiącach: zgłoś księgowej
      if (r.created > 0) await checkCompanyIfClosed(r.companyId).catch(() => {})
      if (r.status !== 'ok') console.warn('[ksef-sync]', r.companyId, r.status, r.message)
      if (r.status === 'error') throw new Error(r.message || 'Nieudane pobranie z KSeF')
    },
    deadline: started + SYNC_BUDGET_MS,
    concurrency,
    minMs: MIN_COMPANY_MS,
  })
  if (queue) return NextResponse.json({ catchup, queue, created, ...(queue.drained ? await finish() : {}) })

  // Kilka firm naraz (limity KSeF liczą się osobno dla każdego NIP); nowa firma startuje,
  // dopóki w partii zostaje co najmniej MIN_COMPANY_MS
  const done = new Set<string>()
  const pooled = await runPool(
    pending,
    concurrency,
    async row => {
      const r = await syncOne(row.company_id)
      done.add(row.company_id)
      return r
    },
    () => SYNC_BUDGET_MS - (Date.now() - started) >= MIN_COMPANY_MS,
  )
  const results: SyncResult[] = pooled.map(
    p =>
      p.value ?? {
        companyId: p.item.company_id,
        status: 'error',
        fetched: 0,
        created: 0,
        message: (p.error as Error)?.message,
      },
  )
  for (const p of pooled) done.add(p.item.company_id)

  // Nowe faktury w zamkniętych miesiącach: zgłoś księgowej
  for (const r of results) {
    if (r.created > 0) await checkCompanyIfClosed(r.companyId).catch(() => {})
  }

  const left = pending.length - results.length
  const problems = results
    .filter(r => r.status !== 'ok')
    .map(r => ({ companyId: r.companyId, status: r.status, message: r.message }))
  if (problems.length)
    console.warn(`[ksef-sync] partia ${hop}: firmy z problemem (${problems.length}):`, JSON.stringify(problems))

  let next: 'started' | 'failed' | null = null
  if (shouldContinue({ left, processed: results.length, hop, maxHops: MAX_HOPS })) {
    next = await startCronJob(`/api/cron/ksef-sync?hop=${hop + 1}`, secret)
    if (next === 'failed') console.error(`[ksef-sync] nie udało się uruchomić partii ${hop + 1}; czeka ${left} firm`)
  }

  created = results.reduce((s, r) => s + r.created, 0)
  console.info(`[ksef-sync] partia ${hop}: obsłużono ${results.length}, zostało ${left}, nowych faktur ${created}`)

  // Ostatnia partia (albo kolejna się nie uruchomiła): domknij resztę
  let notSynced: string[] = []
  let dueDates: unknown = null
  let xmlBackfill: unknown = null
  if (next !== 'started') {
    notSynced = pending.filter(r => !done.has(r.company_id)).map(r => r.company_id)
    if (notSynced.length) {
      console.error(`[ksef-sync] NIEOBSŁUŻONE firmy po partii ${hop} (${notSynced.length}):`, notSynced.join(', '))
    }
    ;({ dueDates, xmlBackfill } = await finish())
  }

  return NextResponse.json({
    hop,
    catchup,
    next,
    processed: results.length,
    waiting: left,
    created,
    problems,
    notSynced,
    dueDates,
    xmlBackfill,
    results,
  })
}

export const GET = withCronRun('ksef-sync', handler)
