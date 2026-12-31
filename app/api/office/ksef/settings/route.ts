import { NextRequest, NextResponse } from 'next/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getEffectiveKsefOfficeFeatures, getMyKsefOfficeFeatures } from '@/lib/ksef/office-features-server'
import { KSEF_OFFICE_FEATURE_LABELS, type KsefOfficeFeatures } from '@/lib/ksef/office-features'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/office/ksef/settings – przełączniki funkcji KSeF tej księgowej i wyłączniki superadmina. */
export async function GET() {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  return NextResponse.json(await getEffectiveKsefOfficeFeatures(createServiceRoleClient(), u.user.id))
}

/**
 * POST /api/office/ksef/settings { key: 'status'|'askClient'|'unbooked', value: boolean } – Panel biura → KSeF klientów →
 * „Ustawienia”: księgowa włącza albo wyłącza funkcję tylko u siebie.
 */
export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const key = String(body.key ?? '') as keyof KsefOfficeFeatures
  if (!(key in KSEF_OFFICE_FEATURE_LABELS) || typeof body.value !== 'boolean')
    return NextResponse.json({ error: 'Nieznane ustawienie' }, { status: 400 })
  const db = createServiceRoleClient()
  const mine = { ...(await getMyKsefOfficeFeatures(db, u.user.id)), [key]: body.value }
  const { error } = await db
    .from('ksef_office_user_prefs')
    .upsert({ user_id: u.user.id, prefs: mine, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  return NextResponse.json(await getEffectiveKsefOfficeFeatures(db, u.user.id))
}
