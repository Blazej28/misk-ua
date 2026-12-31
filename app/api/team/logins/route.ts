import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { forbidden, getTeamAccess } from '@/lib/team-server'
import { ACTIVE_WINDOW_MS } from '@/lib/auth/login-history'
import { safeErrorText } from '@/lib/security/safe-error'

const ROLE_ORDER = ['company_owner', 'company_admin', 'accountant', 'hr', 'invoicer', 'viewer', 'employee']

/**
 * GET /api/team/logins?companyId=… → historia logowań osób z dostępem do tej firmy:
 * kto, kiedy, jak długo (do wylogowania albo ostatniej aktywności), z jakiego urządzenia.
 * Widzi ją Właściciel i Administrator firmy (bez głównej księgowej). Ostatnie 300 logowań z 180 dni.
 */
export async function GET(request: NextRequest) {
  const { access, error } = await getTeamAccess(request.nextUrl.searchParams.get('companyId'))
  if (error) return error
  // chiefOnly (główna księgowa) pojawia się w tej wersji razem z udostępnianiem księgowych
  if (!access.canManage || (access as { chiefOnly?: boolean }).chiefOnly)
    return forbidden('Історію входів бачить власник або адміністратор компанії')

  const supabase = createServiceRoleClient()
  const { data: members } = await supabase
    .from('company_users')
    .select('user_id, role, users:user_id (name, email)')
    .eq('company_id', access.company.id)
  const people = new Map<string, { name: string; role: string }>()
  for (const m of (members ?? []) as unknown as {
    user_id: string
    role: string
    users: { name: string | null; email: string | null } | null
  }[]) {
    if (!m.user_id) continue
    const prev = people.get(m.user_id)
    if (prev && ROLE_ORDER.indexOf(prev.role) <= ROLE_ORDER.indexOf(m.role)) continue
    people.set(m.user_id, { name: m.users?.name || m.users?.email || '—', role: m.role })
  }
  const ids = [...people.keys()]
  if (ids.length === 0) return NextResponse.json({ success: true, entries: [] })

  const since = new Date(Date.now() - 180 * 86_400_000).toISOString()
  const { data, error: dbError } = await supabase
    .from('user_login_events')
    .select('id, user_id, logged_in_at, last_seen_at, logged_out_at, device')
    .in('user_id', ids)
    .gte('logged_in_at', since)
    .order('logged_in_at', { ascending: false })
    .limit(300)
  if (dbError) {
    // Tabela jeszcze nie istnieje (migracja scripts/186 nieuruchomiona) – pusta historia zamiast błędu
    if (/user_login_events/.test(safeErrorText(dbError.message)))
      return NextResponse.json({ success: true, entries: [] })
    return NextResponse.json({ success: false, error: 'Не вдалося завантажити історію входів' }, { status: 500 })
  }

  const now = Date.now()
  const entries = (data ?? []).map(e => {
    const start = new Date(e.logged_in_at).getTime()
    const end = new Date(e.logged_out_at ?? e.last_seen_at).getTime()
    const active = !e.logged_out_at && now - new Date(e.last_seen_at).getTime() < ACTIVE_WINDOW_MS
    const person = people.get(e.user_id)
    return {
      id: e.id,
      at: e.logged_in_at,
      who: person?.name ?? '—',
      role: person?.role ?? '',
      seconds: Math.max(0, Math.round((end - start) / 1000)),
      active,
      loggedOut: !!e.logged_out_at,
      device: (e.device as string | null) ?? '',
    }
  })
  return NextResponse.json({ success: true, entries }, { headers: { 'Cache-Control': 'private, no-store' } })
}
