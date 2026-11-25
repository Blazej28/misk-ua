import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { syncCompanyInvoices, type SyncResult } from '@/lib/ksef/sync-company'
import { runDueDateBackfill } from '@/lib/invoicing/purchase-due'
import { checkCompanyIfClosed } from '@/lib/closing/check'

/**
 * GET /api/cron/ksef-sync — automatyczne pobieranie faktur z KSeF (etap 1).
 * Wywoływane przez Vercel Cron (vercel.json). Vercel dodaje nagłówek
 * Authorization: Bearer <CRON_SECRET>, gdy w projekcie ustawiono CRON_SECRET.
 *
 * W jednym wywołaniu obsługujemy firmy najdłużej czekające na pobranie,
 * aż do ~38 s, a potem do ~52 s uzupełniamy terminy płatności faktur zakupowych (limit funkcji 60 s). Reszta przejdzie przy kolejnym uruchomieniu.
 */

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const TIME_BUDGET_MS = 38_000
// Po pobraniu: terminy płatności nowych faktur zakupowych (XML z KSeF), do ~52 s
const DUE_DATES_UNTIL_MS = 52_000

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const started = Date.now()
  const supabase = createServiceRoleClient()

  const { data: integrations, error } = await supabase
    .from('ksef_integrations')
    .select('company_id, connection_status, auto_sync_enabled, last_auto_sync_at')
    .eq('auto_sync_enabled', true)
    .in('connection_status', ['connected', 'permissions_granted'])
    .order('last_auto_sync_at', { ascending: true, nullsFirst: true })
    .limit(50)

  if (error) {
    return NextResponse.json({ error: error.message, hint: 'Czy uruchomiono scripts/006-etap1-ksef-pobieranie.sql?' }, { status: 500 })
  }

  const results: SyncResult[] = []
  for (const row of integrations ?? []) {
    if (Date.now() - started > TIME_BUDGET_MS) break
    try {
      results.push(await syncCompanyInvoices(supabase, row.company_id, { trigger: 'cron' }))
    } catch (e: unknown) {
      results.push({ companyId: row.company_id, status: 'error', fetched: 0, created: 0, message: (e as Error)?.message })
    }
  }

  // Nowe faktury w zamkniętych miesiącach: zgłoś księgowej
  for (const r of results) {
    if (r.created > 0 && Date.now() - started < TIME_BUDGET_MS + 10_000) await checkCompanyIfClosed(r.companyId)
  }

  const dueDates = await runDueDateBackfill(started + DUE_DATES_UNTIL_MS).catch(e => ({ error: (e as Error).message }))
  // Treść (pozycje) pozostałych faktur zakupowych pobiera osobne wywołanie z dłuższym limitem; nie czekamy na wynik
  const xmlBackfill = await fetch(new URL('/api/cron/ksef-xml', request.nextUrl.origin), {
    headers: { authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(3_000),
  })
    .then(() => 'started')
    .catch(() => 'started')

  return NextResponse.json({
    dueDates,
    xmlBackfill,
    processed: results.length,
    waiting: (integrations?.length ?? 0) - results.length,
    created: results.reduce((s, r) => s + r.created, 0),
    results,
  })
}
