import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

interface Row {
  id: number
  user_id: string
  source: string | null
  details: string | null
  known_referrer_id: string | null
  program_code: string | null
  account_type: string | null
  created_at: string
}

/** GET /api/nimda/skad-klienci – odpowiedzi „Skąd się o nas dowiedziałeś?” z rejestracji (superadmin). */
export async function GET() {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  try {
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase
      .from('signup_sources')
      .select('id, user_id, source, details, known_referrer_id, program_code, account_type, created_at')
      .order('created_at', { ascending: false })
      .limit(1000)
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as Row[]
    const ids = [...new Set(rows.flatMap(r => [r.user_id, r.known_referrer_id]).filter(Boolean))] as string[]
    const people = new Map<string, { name: string; email: string }>()
    for (let i = 0; i < ids.length; i += 200) {
      const { data: us } = await supabase
        .from('users')
        .select('id, name, email')
        .in('id', ids.slice(i, i + 200))
      for (const u of (us ?? []) as { id: string; name: string; email: string }[])
        people.set(u.id, { name: u.name, email: u.email })
    }
    return NextResponse.json(
      {
        success: true,
        rows: rows.map(r => ({
          ...r,
          user: people.get(r.user_id) ?? null,
          known_referrer: r.known_referrer_id ? (people.get(r.known_referrer_id) ?? null) : null,
        })),
      },
      { headers: NO_STORE },
    )
  } catch (e) {
    return NextResponse.json({ success: false, error: safeErrorText(e) }, { status: 500, headers: NO_STORE })
  }
}
