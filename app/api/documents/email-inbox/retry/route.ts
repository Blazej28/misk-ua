import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { retryInboundEmail } from '@/lib/email/inbound'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * POST /api/documents/email-inbox/retry { companyId, logId } – „Spróbuj ponownie” przy mailu, którego załączników nie udało się odczytać.
 * { password } – hasło do PDF chronionego hasłem (używane tylko do otwarcia pliku, nigdzie nie zapisywane).
 * Dla osób z dostępem do dokumentów albo faktur.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; logId?: string; password?: string }
  const g = await requireCompanyAccess(body.companyId ?? null, { view: 'documents' })
  if (g.error) return g.error
  if (!g.access.isSuperAdmin && !g.access.permissions.some(p => p === 'invoices' || p === 'documents')) {
    return NextResponse.json({ error: 'Brak uprawnień do dokumentów w tej firmie.' }, { status: 403 })
  }
  const r = await retryInboundEmail(body.companyId!, String(body.logId ?? ''), typeof body.password === 'string' ? body.password.slice(0, 200) : undefined)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json(r)
}
