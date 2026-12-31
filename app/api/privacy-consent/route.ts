import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import type { ConsentStatus } from '@/lib/privacy/consent-state'
import { pendingRealSession } from '@/lib/demo/return-session'
import { PRIVACY_POLICY_VERSION } from '@/lib/privacy/policy'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

/**
 * GET /api/privacy-consent → czy zalogowany użytkownik zaakceptował bieżącą wersję polityki:
 * status 'accepted' | 'not_accepted' | 'unknown' (nie udało się sprawdzić). `accepted` ma przy 'unknown' wartość null.
 */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  // Superadministrator to operator serwisu, nie klient: nie pokazujemy mu okna zgody (także w jego testowych panelach)
  if (u.user.role === 'super_admin' || (u.user.is_demo && (await pendingRealSession())?.superAdmin)) {
    return NextResponse.json(
      { success: true, version: PRIVACY_POLICY_VERSION, status: 'accepted' satisfies ConsentStatus, accepted: true },
      { headers: NO_STORE },
    )
  }
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('privacy_consents')
    .select('accepted_at')
    .eq('user_id', u.user.id)
    .eq('policy_version', PRIVACY_POLICY_VERSION)
    .maybeSingle()
  if (error) {
    // Chwilowy błąd bazy nie blokuje pracy, ale nie udaje też zgody: okno sprawdzi ponownie (audyt 22.12.2026, S03)
    console.error('[privacy-consent] read failed:', error.message)
    return NextResponse.json(
      { success: false, version: PRIVACY_POLICY_VERSION, status: 'unknown' satisfies ConsentStatus, accepted: null },
      { headers: NO_STORE },
    )
  }
  return NextResponse.json(
    {
      success: true,
      version: PRIVACY_POLICY_VERSION,
      status: (data ? 'accepted' : 'not_accepted') satisfies ConsentStatus,
      accepted: !!data,
      acceptedAt: data?.accepted_at ?? null,
    },
    { headers: NO_STORE },
  )
}

/** POST /api/privacy-consent { version } → zapisuje akceptację w bazie (data, IP, przeglądarka). */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = await request.json().catch(() => null)
  if (body?.version !== PRIVACY_POLICY_VERSION) {
    return NextResponse.json(
      { success: false, error: 'Odśwież stronę, polityka prywatności została zmieniona' },
      { status: 409, headers: NO_STORE },
    )
  }
  const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || null
  const userAgent = (request.headers.get('user-agent') ?? '').slice(0, 400) || null
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('privacy_consents')
    .upsert(
      { user_id: u.user.id, policy_version: PRIVACY_POLICY_VERSION, ip, user_agent: userAgent },
      { onConflict: 'user_id,policy_version', ignoreDuplicates: true },
    )
  if (error) {
    console.error('[privacy-consent] save failed:', error.message)
    return NextResponse.json(
      { success: false, error: 'Nie udało się zapisać zgody, spróbuj ponownie' },
      { status: 500, headers: NO_STORE },
    )
  }
  return NextResponse.json({ success: true }, { headers: NO_STORE })
}
