import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { activityPathLabel } from '@/lib/activity/labels'

export const dynamic = 'force-dynamic'

interface Row {
  day: string
  user_id: string
  company_id: string | null
  path: string
  tab: string
  visits: number
  seconds: number
  last_at: string
}

interface Agg {
  visits: number
  seconds: number
}

const add = (a: Agg, r: Agg) => {
  a.visits += r.visits
  a.seconds += r.seconds
}
/** Wejście na zakładkę nie jest osobnym wejściem na panel: liczymy tylko wejścia na panel. */
const addPanel = (a: Agg, r: Row) => {
  if (!r.tab) a.visits += r.visits
  a.seconds += r.seconds
}

/** Ranking paneli (z zakładkami) od najdłuższego czasu. */
function rankPanels(rows: Row[]) {
  const byPanel = new Map<string, Agg & { users: Set<string>; companies: Set<string>; tabs: Map<string, Agg> }>()
  for (const r of rows) {
    let p = byPanel.get(r.path)
    if (!p) {
      p = { visits: 0, seconds: 0, users: new Set(), companies: new Set(), tabs: new Map() }
      byPanel.set(r.path, p)
    }
    p.users.add(r.user_id)
    if (r.company_id) p.companies.add(r.company_id)
    addPanel(p, r)
    if (r.tab) {
      const t = p.tabs.get(r.tab) ?? { visits: 0, seconds: 0 }
      add(t, r)
      p.tabs.set(r.tab, t)
    }
  }
  return [...byPanel.entries()]
    .map(([path, p]) => ({
      path,
      label: activityPathLabel(path),
      visits: p.visits,
      seconds: p.seconds,
      users: p.users.size,
      companies: p.companies.size,
      tabs: [...p.tabs.entries()]
        .map(([tab, a]) => ({ tab, ...a }))
        .sort((a, b) => b.seconds - a.seconds || b.visits - a.visits),
    }))
    .sort((a, b) => b.seconds - a.seconds || b.visits - a.visits)
}

/**
 * GET /api/nimda/aktywnosc?days=30&company=<id>&user=<id>
 * Statystyki aktywności: wejścia i czas na panelach/zakładkach, per firma i osoba (tylko superadmin).
 */
export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const days = Math.min(365, Math.max(1, Number(sp.get('days')) || 30))
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10)
  const companyFilter = sp.get('company') || ''
  const userFilter = sp.get('user') || ''
  const supabase = createServiceRoleClient()

  const rows: Row[] = []
  for (let from = 0; from < 100_000; from += 1000) {
    const { data, error } = await supabase
      .from('user_activity_daily')
      .select('day, user_id, company_id, path, tab, visits, seconds, last_at')
      .gte('day', since)
      .order('id')
      .range(from, from + 999)
    if (error) {
      if (error.code === 'PGRST205' || error.code === '42P01') return jsonError(503, 'Brak tabeli aktywności (migracja 056)')
      return jsonError(500, 'Błąd bazy')
    }
    rows.push(...((data ?? []) as Row[]))
    if (!data || data.length < 1000) break
  }

  const userIds = [...new Set(rows.map(r => r.user_id))]
  const companyIds = [...new Set(rows.map(r => r.company_id).filter((x): x is string => !!x))]
  const [usersRes, companiesRes] = await Promise.all([
    userIds.length ? supabase.from('users').select('id, name, email, role').in('id', userIds) : Promise.resolve({ data: [] }),
    companyIds.length ? supabase.from('companies').select('id, name').in('id', companyIds) : Promise.resolve({ data: [] }),
  ])
  const users = new Map(((usersRes.data ?? []) as { id: string; name: string | null; email: string | null; role: string | null }[]).map(u => [u.id, u]))
  const companies = new Map(((companiesRes.data ?? []) as { id: string; name: string | null }[]).map(c => [c.id, c]))
  // superadmin nie powinien się pojawiać (zapis go pomija), ale na wszelki wypadek odfiltrowujemy
  const visible = rows.filter(r => users.get(r.user_id)?.role !== 'super_admin')

  const companyName = (id: string | null) => (id ? companies.get(id)?.name || 'firma usunięta' : 'Bez firmy')

  // Firmy
  const byCompany = new Map<string, Agg & { users: Set<string>; panels: Map<string, Agg>; last: string }>()
  for (const r of visible) {
    const k = r.company_id ?? ''
    let c = byCompany.get(k)
    if (!c) {
      c = { visits: 0, seconds: 0, users: new Set(), panels: new Map(), last: '' }
      byCompany.set(k, c)
    }
    addPanel(c, r)
    c.users.add(r.user_id)
    if (r.last_at > c.last) c.last = r.last_at
    const p = c.panels.get(r.path) ?? { visits: 0, seconds: 0 }
    addPanel(p, r)
    c.panels.set(r.path, p)
  }
  const companyList = [...byCompany.entries()]
    .map(([id, c]) => ({
      id: id || null,
      name: companyName(id || null),
      visits: c.visits,
      seconds: c.seconds,
      users: c.users.size,
      last_at: c.last,
      top: [...c.panels.entries()]
        .sort((a, b) => b[1].seconds - a[1].seconds || b[1].visits - a[1].visits)
        .slice(0, 3)
        .map(([path, a]) => ({ path, label: activityPathLabel(path), ...a })),
    }))
    .sort((a, b) => b.seconds - a.seconds)

  const inCompany = companyFilter
    ? visible.filter(r => (companyFilter === 'none' ? !r.company_id : r.company_id === companyFilter))
    : visible

  // Osoby (w wybranej firmie)
  const byUser = new Map<string, Agg & { companies: Set<string>; panels: Map<string, Agg>; last: string }>()
  for (const r of inCompany) {
    let u = byUser.get(r.user_id)
    if (!u) {
      u = { visits: 0, seconds: 0, companies: new Set(), panels: new Map(), last: '' }
      byUser.set(r.user_id, u)
    }
    addPanel(u, r)
    u.companies.add(companyName(r.company_id))
    if (r.last_at > u.last) u.last = r.last_at
    const p = u.panels.get(r.path) ?? { visits: 0, seconds: 0 }
    addPanel(p, r)
    u.panels.set(r.path, p)
  }
  const userList = [...byUser.entries()]
    .map(([id, u]) => {
      const top = [...u.panels.entries()].sort((a, b) => b[1].seconds - a[1].seconds)[0]
      const info = users.get(id)
      return {
        id,
        name: info?.name || info?.email || 'użytkownik',
        email: info?.email ?? null,
        role: info?.role ?? null,
        companies: [...u.companies],
        visits: u.visits,
        seconds: u.seconds,
        last_at: u.last,
        top: top ? { path: top[0], label: activityPathLabel(top[0]), ...top[1] } : null,
      }
    })
    .sort((a, b) => b.seconds - a.seconds)

  // Ranking paneli i zakładek (firma + osoba)
  const scope = userFilter ? inCompany.filter(r => r.user_id === userFilter) : inCompany
  const total: Agg = { visits: 0, seconds: 0 }
  const days_: Map<string, Agg> = new Map()
  for (const r of scope) {
    addPanel(total, r)
    const d = days_.get(r.day) ?? { visits: 0, seconds: 0 }
    addPanel(d, r)
    days_.set(r.day, d)
  }
  const panels = rankPanels(scope)

  // Każdy pracownik osobno (gdy wybrana firma): jego ranking paneli i zakładek
  const perUser = companyFilter
    ? userList.map(u => ({ user_id: u.id, panels: rankPanels(inCompany.filter(r => r.user_id === u.id)) }))
    : []

  const totals = {
    visits: total.visits,
    tab_visits: panels.reduce((s, p) => s + p.tabs.reduce((x, t) => x + t.visits, 0), 0),
    seconds: total.seconds,
    users: new Set(scope.map(r => r.user_id)).size,
    companies: new Set(scope.map(r => r.company_id).filter(Boolean)).size,
  }
  const daily = [...days_.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, a]) => ({ day, ...a }))

  return NextResponse.json(
    { success: true, days, totals, daily, companies: companyList, users: userList, panels, perUser },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
