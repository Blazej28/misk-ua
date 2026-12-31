import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse, after } from 'next/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { syncCompanyInvoices } from '@/lib/ksef/sync-company'
import { startCronJob } from '@/lib/cron/self-call'
import { startXmlFetch } from '@/lib/ksef/xml-runs'
import { downloadCredentials } from '@/lib/ksef/credentials'
import { NO_CONNECTION_MESSAGE, platformCertEnabled } from '@/lib/ksef/ksef-client'

export const maxDuration = 60

/** Automatyczne pobieranie (wejście w Panel klienta) najwyżej co 15 minut na firmę. */
const AUTO_EVERY_MS = 15 * 60 * 1000

/**
 * POST /api/ksef/inbox/sync
 * { company_id, days_back? }                          — „Pobierz teraz” (ostatnie N dni)
 * { company_id, mode: 'recent', auto? }               — „Pobierz ostatnie”: od ostatnio pobranej faktury
 *                                                       (auto: true — po wejściu w aplikację / Panel klienta, najwyżej co 15 min)
 * { company_id, mode: 'range', date_from, date_to }   — zadany okres (≤ 3 miesiące na wywołanie)
 */
export async function POST(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  if (!companyId) return apiError(400, 'company_missing')
  if (!(await canAccessCompany(user, companyId, { permission: 'ksef', write: true }))) {
    return apiError(403, 'company_forbidden')
  }
  const supabase = createServiceRoleClient()
  const mode = body.mode === 'recent' || body.mode === 'range' ? body.mode : 'days'

  if (body.auto) {
    // Automatycznie najwyżej raz na 15 minut na firmę (niezależnie od urządzenia i osoby)
    const { data: integ } = await supabase
      .from('ksef_integrations')
      .select('connection_status, auto_sync_enabled, last_auto_sync_at')
      .eq('company_id', companyId)
      .maybeSingle()
    if (
      !integ ||
      !['connected', 'permissions_granted'].includes(integ.connection_status) ||
      integ.auto_sync_enabled === false
    ) {
      return NextResponse.json({
        companyId,
        status: 'skipped',
        fetched: 0,
        created: 0,
        message: 'KSeF nie jest połączony',
      })
    }
    if (integ.last_auto_sync_at && Date.now() - new Date(integ.last_auto_sync_at).getTime() < AUTO_EVERY_MS) {
      return NextResponse.json({
        companyId,
        status: 'skipped',
        fetched: 0,
        created: 0,
        message: 'Pobrano przed chwilą',
      })
    }
  }

  if (mode === 'range' && (!body.date_from || !body.date_to)) {
    return NextResponse.json({ error: 'Podaj datę od i do' }, { status: 400 })
  }

  const result = await syncCompanyInvoices(supabase, companyId, {
    trigger: 'manual',
    userId: user.id,
    mode,
    daysBack: Number(body.days_back) || undefined,
    from: body.date_from,
    to: body.date_to,
    subjects: mode === 'days' ? 'auto' : 'both',
  })
  if (result.created > 0) {
    after(() => checkCompanyIfClosed(companyId))
    // Nowe faktury zakupowe: AI przypisze kategorie (tylko firmy z kategoriami dopasowanymi do branży)
    const secret = process.env.CRON_SECRET
    if (secret)
      after(() =>
        startCronJob(`/api/cron/invoice-categories?company_id=${encodeURIComponent(companyId)}`, secret).then(
          () => undefined,
        ),
      )
    // Treść (pozycje) nowych faktur: pobieranie paczkowe w tle (pomija się samo, gdy już trwa)
    after(() => startXmlFetch('sync').then(() => undefined))
  }
  const httpStatus = result.rateLimited ? 429 : result.noPermission ? 403 : result.status === 'error' ? 502 : 200
  return NextResponse.json(result, { status: httpStatus })
}
