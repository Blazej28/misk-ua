import { NextRequest, NextResponse } from 'next/server'
import { requireDemoOwner } from '@/lib/demo/api'
import { requireUser } from '@/lib/auth/company-access'
import { resetDemoCompany } from '@/lib/demo/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST /api/demo/reset { company_id } — przywraca firmę demo do stanu początkowego. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const u = await requireUser()
  if (u.error) return u.error
  const g = await requireDemoOwner(u.user.id, body.company_id)
  if ('error' in g) return g.error
  try {
    const r = await resetDemoCompany(String(body.company_id), g.userId)
    return NextResponse.json({ success: true, ...r })
  } catch (e) {
    console.error('[demo/reset]', (e as Error).message)
    return NextResponse.json({ error: 'Nie udało się odświeżyć demo. Spróbuj ponownie.' }, { status: 500 })
  }
}
