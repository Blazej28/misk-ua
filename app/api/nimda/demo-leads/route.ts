import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'

export const dynamic = 'force-dynamic'

const STATUSES = ['new', 'contacted', 'converted', 'closed'] as const

/**
 * GET /api/nimda/demo-leads – osoby, które weszły w demo (tylko superadmin), z liczbą wejść
 * i informacją, czy firma demo jeszcze istnieje.
 * PATCH { id, status?, note? } – obsługa leada.
 */
export async function GET() {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('demo_leads')
    .select('*') // także source_user_id, source_role, views (migracja UA 218), gdy już są
    .order('created_at', { ascending: false })
    .limit(1000)
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01')
      return jsonError(503, 'Brak tabeli demo_leads: uruchom w Supabase skrypt 071-konta-demo.sql.')
    return apiError(500, 'database')
  }
  const userIds = [...new Set((data ?? []).map(l => l.user_id).filter(Boolean))] as string[]
  const { data: links } = userIds.length
    ? await supabase
        .from('company_users')
        .select('user_id, companies!inner(demo_kind, is_demo)')
        .in('user_id', userIds)
        .eq('companies.is_demo', true)
    : { data: [] }
  const kinds = new Map<string, string[]>()
  for (const l of (links ?? []) as unknown as { user_id: string; companies: { demo_kind: string } }[]) {
    kinds.set(l.user_id, [...(kinds.get(l.user_id) ?? []), l.companies.demo_kind])
  }
  const leads = (data ?? []).map(({ ip_hash: _ip, user_agent: _ua, ...l }) => ({
    ...l,
    active_demos: l.user_id ? (kinds.get(l.user_id) ?? []) : [],
    account_removed: !l.user_id,
  }))
  return NextResponse.json({ success: true, leads }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PATCH(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  if (typeof body.id !== 'string') return apiError(400, 'missing_id')
  const patch: Record<string, unknown> = {}
  if ('status' in body) {
    if (!STATUSES.includes(body.status as (typeof STATUSES)[number])) return apiError(400, 'unknown_status')
    patch.status = body.status
  }
  if ('note' in body) patch.note = typeof body.note === 'string' ? body.note.slice(0, 2000) : null
  const { error } = await createServiceRoleClient().from('demo_leads').update(patch).eq('id', body.id)
  if (error) return apiError(500, 'database')
  return NextResponse.json({ success: true })
}
