import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { markCompanyVerified, verifyCompanyNow } from '@/lib/company-verify/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET  /api/nimda/potwierdzenie-firm → niepotwierdzone firmy (z NIP-em, bez demo) i ostatnio potwierdzone.
 * POST { company_id, action: 'check' | 'verify', note? } → „Sprawdź dowody” albo „Potwierdź ręcznie” (superadmin).
 */
export async function GET() {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const db = createServiceRoleClient()
  const cols = 'id, name, nip, created_at, owner_verified_at, owner_verified_method, owner_verified_note'
  const [pending, done] = await Promise.all([
    db
      .from('companies')
      .select(cols)
      .is('owner_verified_at', null)
      .is('deleted_at', null)
      .not('nip', 'is', null)
      .or('is_demo.is.null,is_demo.eq.false')
      .order('created_at', { ascending: false })
      .limit(300),
    db
      .from('companies')
      .select(cols)
      .not('owner_verified_method', 'in', '("legacy")')
      .not('owner_verified_at', 'is', null)
      .order('owner_verified_at', { ascending: false })
      .limit(50),
  ])
  if (pending.error) return jsonError(safeErrorStatus(pending.error.message), safeErrorText(pending.error.message))
  return NextResponse.json(
    { success: true, pending: (pending.data ?? []).filter(c => String(c.nip ?? '').trim()), verified: done.data ?? [] },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { company_id?: string; action?: string; note?: string }
  if (!body.company_id) return apiError(400, 'company_missing')
  try {
    if (body.action === 'verify') {
      const note = `${g.user.name || g.user.email}${body.note ? `: ${String(body.note).slice(0, 300)}` : ''}`
      await markCompanyVerified(body.company_id, 'admin', note)
      return NextResponse.json({ success: true, method: 'admin' })
    }
    const method = await verifyCompanyNow(body.company_id)
    return NextResponse.json({ success: true, method })
  } catch (e) {
    return jsonError(safeErrorStatus((e as Error).message), safeErrorText((e as Error).message))
  }
}
