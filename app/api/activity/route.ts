import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { companyIdsForUser, requireUser } from '@/lib/auth/company-access'
import { normalizeActivityPath, normalizeTabLabel } from '@/lib/activity/path'

export const dynamic = 'force-dynamic'

/** Dzień w czasie polskim (statystyki dzienne). */
function warsawDay(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(new Date())
}

/**
 * POST /api/activity { rows: [{ company_id, path, tab, visits, seconds }] }
 * Dopisuje wejścia i czas na panelach do dziennych sum. Superadmin jest pomijany.
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  if (u.user.role === 'super_admin') return new NextResponse(null, { status: 204 })

  const body = await request.json().catch(() => null)
  const input: unknown[] = Array.isArray(body?.rows) ? body.rows.slice(0, 50) : []
  if (!input.length) return new NextResponse(null, { status: 204 })

  const allowed = new Set((await companyIdsForUser(u.user)) ?? [])
  const merged = new Map<string, { company: string | null; path: string; tab: string; visits: number; seconds: number }>()
  for (const raw of input) {
    const r = raw as Record<string, unknown>
    const path = normalizeActivityPath(typeof r?.path === 'string' ? r.path : '')
    if (!path || path.length > 200) continue
    const tab = normalizeTabLabel(typeof r.tab === 'string' ? r.tab : '')
    const company = typeof r.company_id === 'string' && allowed.has(r.company_id) ? r.company_id : null
    const visits = Math.min(100, Math.max(0, Math.floor(Number(r.visits) || 0)))
    const seconds = Math.min(3600, Math.max(0, Math.floor(Number(r.seconds) || 0)))
    if (!visits && !seconds) continue
    const key = `${company ?? ''}|${path}|${tab}`
    const m = merged.get(key) ?? { company, path, tab, visits: 0, seconds: 0 }
    m.visits += visits
    m.seconds = Math.min(3600, m.seconds + seconds)
    merged.set(key, m)
  }
  if (!merged.size) return new NextResponse(null, { status: 204 })

  const supabase = createServiceRoleClient()
  const day = warsawDay()
  await Promise.all(
    [...merged.values()].map(m =>
      supabase.rpc('user_activity_add', {
        p_day: day,
        p_user: u.user.id,
        p_company: m.company,
        p_path: m.path,
        p_tab: m.tab,
        p_visits: m.visits,
        p_seconds: m.seconds,
      }),
    ),
  )
  return new NextResponse(null, { status: 204 })
}
