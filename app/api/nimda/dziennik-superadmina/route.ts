import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdmin } from '@/lib/company-lifecycle'
import { mergeJournal } from '@/lib/nimda/superadmin-journal'

export const dynamic = 'force-dynamic'

const ID = /^[A-Za-z0-9_-]{1,64}$/
const LIMIT = 1000

/**
 * GET ?days=7&actor=&company= → „Dziennik superadmina”: wejścia do firm (z powodem) i zmiany (metoda, ścieżka,
 * firma, „Widok jako”) – najnowsze najpierw, najwyżej 1000 każdego rodzaju (truncated = jest więcej, zawęź).
 * Bez treści dokumentów. Tylko superadmin.
 */
export async function GET(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const sp = request.nextUrl.searchParams
  const days = Math.min(90, Math.max(1, Number(sp.get('days')) || 7))
  const actor = ID.test(sp.get('actor') ?? '') ? sp.get('actor')! : null
  const company = ID.test(sp.get('company') ?? '') ? sp.get('company')! : null
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const db = createServiceRoleClient()

  let qa = db
    .from('company_admin_events')
    .select('created_at, actor_id, actor_name, company_id, company_name, details')
    .eq('action', 'superadmin_access')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(LIMIT)
  let qb = db
    .from('superadmin_action_log')
    .select('created_at, actor_id, preview_user_id, company_id, method, path')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(LIMIT)
  if (actor) {
    qa = qa.eq('actor_id', actor)
    qb = qb.eq('actor_id', actor)
  }
  if (company) {
    qa = qa.eq('company_id', company)
    qb = qb.eq('company_id', company)
  }
  const [a, b] = await Promise.all([qa, qb])
  if (a.error) return NextResponse.json({ success: false, error: 'Nie udało się odczytać wejść' }, { status: 500 })
  // Brak tabeli (migracja 428 jeszcze nie wykonana) = same wejścia, z informacją
  const actionsMissing = !!b.error
  const actions = (b.data ?? []) as {
    created_at: string
    actor_id: string
    preview_user_id: string | null
    company_id: string | null
    method: string
    path: string
  }[]
  const userIds = [...new Set(actions.flatMap(x => [x.actor_id, x.preview_user_id]).filter(Boolean) as string[])]
  const companyIds = [...new Set(actions.map(x => x.company_id).filter(Boolean) as string[])]
  const [u, c] = await Promise.all([
    userIds.length ? db.from('users').select('id, name, email').in('id', userIds.slice(0, 200)) : { data: [] },
    companyIds.length ? db.from('companies').select('id, name').in('id', companyIds.slice(0, 200)) : { data: [] },
  ])
  const names = {
    users: new Map(
      ((u.data ?? []) as { id: string; name: string | null; email: string | null }[]).map(x => [
        String(x.id),
        x.name || x.email || x.id,
      ]),
    ),
    companies: new Map(
      ((c.data ?? []) as { id: string; name: string | null }[]).map(x => [String(x.id), x.name || x.id]),
    ),
  }
  const entries = mergeJournal((a.data ?? []) as Parameters<typeof mergeJournal>[0], actions, names)
  return NextResponse.json(
    {
      success: true,
      days,
      entries,
      actionsMissing,
      truncated: (a.data ?? []).length >= LIMIT || actions.length >= LIMIT,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
