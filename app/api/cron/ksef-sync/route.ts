import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { syncCompanyInvoices, type SyncResult } from '@/lib/ksef/sync-company'
import { runDueDateBackfill } from '@/lib/invoicing/purchase-due'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { startCronJob } from '@/lib/cron/self-call'
import { pendingToday, shouldContinue } from '@/lib/ksef/cron-queue'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'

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

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET as string // sprawdzony w cronAuthorized
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const started = Date.now()
  const hop = Math.max(0, Math.floor(Number(request.nextUrl.searchParams.get('hop')) || 0))
  const catchup = request.nextUrl.searchParams.get('catchup') === '1'
  const supabase = createServiceRoleClient()

  const { data: integrations, error } = await supabase
    .from('ksef_integrations')
    .select('company_id, connection_status, auto_sync_enabled, last_auto_sync_at')
    .eq('auto_sync_enabled', true)
    .in('connection_status', ['connected', 'permissions_granted'])
    .order('last_auto_sync_at', { ascending: true, nullsFirst: true })
    .limit(5000)

  if (error) {
    console.error('[ksef-sync] błąd odczytu firm:', error.message)
    return NextResponse.json({ error: safeErrorText(error?.message), hint: 'Czy uruchomiono scripts/006-etap1-ksef-pobieranie.sql?' }, { status: 500 })
  }

  const pending = pendingToday(integrations ?? [], new Date(started))
  if (catchup && pending.length === 0) {
    return NextResponse.json({ ok: true, catchup, pending: 0 })
  }

  const results: SyncResult[] = []
  for (const row of pending) {
    const remaining = SYNC_BUDGET_MS - (Date.now() - started)
    if (remaining < MIN_COMPANY_MS) break
    let r: SyncResult
    let threw = false
    try {
      r = await syncCompanyInvoices(supabase, row.company_id, {
        trigger: 'cron',
        timeBudgetMs: Math.min(MAX_COMPANY_MS, remaining - 5_000),
      })
    } catch (e: unknown) {
      threw = true
      r = { companyId: row.company_id, status: 'error', fetched: 0, created: 0, message: (e as Error)?.message }
    }
    // Pominięta lub wyjątek: zapisz próbę, żeby firma nie blokowała kolejki (i była widoczna w ustawieniach)
    if (r.status === 'skipped' || threw) {
      await supabase
        .from('ksef_integrations')
        .update({
          last_auto_sync_at: new Date().toISOString(),
          last_auto_sync_status: r.status,
          last_auto_sync_message: (r.message ?? '').slice(0, 900),
        })
        .eq('company_id', row.company_id)
    }
    results.push(r)
  }

  // Nowe faktury w zamkniętych miesiącach: zgłoś księgowej
  for (const r of results) {
    if (r.created > 0) await checkCompanyIfClosed(r.companyId).catch(() => {})
  }

  const left = pending.length - results.length
  const problems = results.filter(r => r.status !== 'ok').map(r => ({ companyId: r.companyId, status: r.status, message: r.message }))
  if (problems.length) console.warn(`[ksef-sync] partia ${hop}: firmy z problemem (${problems.length}):`, JSON.stringify(problems))

  let next: 'started' | 'failed' | null = null
  if (shouldContinue({ left, processed: results.length, hop, maxHops: MAX_HOPS })) {
    next = await startCronJob(`/api/cron/ksef-sync?hop=${hop + 1}`, secret)
    if (next === 'failed') console.error(`[ksef-sync] nie udało się uruchomić partii ${hop + 1}; czeka ${left} firm`)
  }

  const created = results.reduce((s, r) => s + r.created, 0)
  console.log(`[ksef-sync] partia ${hop}: obsłużono ${results.length}, zostało ${left}, nowych faktur ${created}`)

  // Ostatnia partia (albo kolejna się nie uruchomiła): domknij resztę
  let notSynced: string[] = []
  let dueDates: unknown = null
  let xmlBackfill: unknown = null
  if (next !== 'started') {
    notSynced = pending.slice(results.length).map(r => r.company_id)
    if (notSynced.length) {
      console.error(`[ksef-sync] NIEOBSŁUŻONE firmy po partii ${hop} (${notSynced.length}):`, notSynced.join(', '))
    }
    dueDates = await runDueDateBackfill(started + DUE_DATES_UNTIL_MS).catch(e => ({ error: (e as Error).message }))
    // Treść (pozycje) pozostałych faktur zakupowych pobiera osobne wywołanie; nie czekamy na wynik
    xmlBackfill = await startCronJob('/api/cron/ksef-xml', secret)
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
