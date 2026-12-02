import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { startCronJob } from '@/lib/cron/self-call'

export const dynamic = 'force-dynamic'

/**
 * POST /api/tenders/refresh { company_id } — „Pobierz nowe przetargi”: uruchamia pobieranie w tle,
 * najwyżej raz na 3 godziny (lista jest wspólna, więc i tak odświeża się codziennie rano).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'Pobieranie nie jest skonfigurowane' }, { status: 500 })
  const db = createServiceRoleClient()
  const { data } = await db.from('public_tender_sync').select('last_run_at').order('last_run_at', { ascending: false }).limit(1).maybeSingle()
  const last = data?.last_run_at ? Date.parse(data.last_run_at as string) : 0
  if (Date.now() - last < 3 * 3_600_000) return NextResponse.json({ started: false, lastSyncAt: data?.last_run_at ?? null })
  // Znacznik startu: drugi klik nie uruchomi drugiego pobierania
  await db.from('public_tender_sync').upsert({ source: 'manual', last_run_at: new Date().toISOString() }, { onConflict: 'source' })
  const res = await startCronJob('/api/cron/tenders', secret)
  return NextResponse.json({ started: res === 'started' })
}
