import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'
import { warsawDay } from '@/lib/site-traffic/core'
import { loadTrafficRows } from '@/lib/site-traffic/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

/** GET /api/nimda/ruch?dni=30 – lejek wejść i rejestracji dzień × źródło (superadmin). */
export async function GET(request: NextRequest) {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  try {
    const days = Math.min(365, Math.max(1, Number(request.nextUrl.searchParams.get('dni')) || 30))
    const today = warsawDay()
    const rows = await loadTrafficRows(days)
    // Wszystkie nowe konta w okresie (także z zaproszeń i WhatsAppa), dla porównania z rejestracjami ze strony
    const since = new Date(Date.now() - days * 86400000).toISOString()
    const { data: users } = await createServiceRoleClient()
      .from('users')
      .select('created_at')
      .eq('is_demo', false)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(1000)
    const accountsByDay: Record<string, number> = {}
    for (const u of (users ?? []) as { created_at: string }[]) {
      const d = warsawDay(new Date(u.created_at))
      accountsByDay[d] = (accountsByDay[d] ?? 0) + 1
    }
    return NextResponse.json({ success: true, today, days, rows, accountsByDay }, { headers: NO_STORE })
  } catch (e) {
    return NextResponse.json({ success: false, error: safeErrorText(e) }, { status: 500, headers: NO_STORE })
  }
}
