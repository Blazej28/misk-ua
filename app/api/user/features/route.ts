import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { isFeatureFlag } from '@/lib/feature-flags/core'
import { featuresFor } from '@/lib/feature-flags/server'
import { apiError } from '@/lib/http/api-errors'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/** GET – przełączniki nowych widoków zalogowanej osoby (tryb globalny + jej wybór). */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  return NextResponse.json({ features: await featuresFor(u.user) }, { headers: { 'Cache-Control': 'no-store' } })
}

/** POST { flag, enabled } – wybór zalogowanej osoby (tylko własny, tylko gdy przełącznik jest dla niej dostępny). */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  // „Widok jako użytkownik”: superadmin ogląda cudzy panel, nie zmienia cudzych ustawień
  if (u.user.previewBy)
    return NextResponse.json({ error: 'W podglądzie jako inna osoba nie można zmienić układu' }, { status: 403 })
  const body = await request.json().catch(() => ({}))
  const flag: unknown = body?.flag
  if (!isFeatureFlag(flag) || typeof body?.enabled !== 'boolean') return apiError(400, 'invalid_data')
  if (!(await featuresFor(u.user))[flag].canSwitch)
    return NextResponse.json({ error: 'Ten przełącznik nie jest teraz dostępny' }, { status: 403 })
  const { error } = await createServiceRoleClient()
    .from('user_feature_prefs')
    .upsert(
      { user_id: u.user.id, flag, enabled: body.enabled, updated_at: new Date().toISOString() },
      { onConflict: 'user_id,flag' },
    )
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  return NextResponse.json({ features: await featuresFor(u.user) })
}
