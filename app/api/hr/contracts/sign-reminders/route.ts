import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { remindNow, signReminderOverview } from '@/lib/hr/contracts/sign-reminders'

export const dynamic = 'force-dynamic'

/**
 * Brakujące podpisane umowy (Kadry → Umowy → karta „Brakujące podpisane umowy”).
 *  GET ?companyId=… → liczba, ostatnie i następne przypomnienie, osoby, historia przypomnień,
 *  POST { company_id, worker_ids? } → „Przypomnij teraz” (bez worker_ids: wszystkie czekające).
 * Tylko osoby z uprawnieniem „Kadry i płace” w tej firmie; zawsze filtr po company_id.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  return NextResponse.json(await signReminderOverview(companyId!))
}

const schema = z.object({ company_id: z.string().min(1), worker_ids: z.array(z.string().uuid()).max(500).optional() })

export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return apiError(400, 'invalid_data')
  const auth = await requireHrAccess(parsed.data.company_id, { write: true })
  if (auth.error) return auth.error
  try {
    const r = await remindNow(parsed.data.company_id, parsed.data.worker_ids ?? null, auth.access.user.id)
    return NextResponse.json(r)
  } catch (e) {
    console.error('[sign-reminders] POST:', (e as Error).message)
    return jsonError(500, 'Nie udało się wysłać przypomnienia')
  }
}
