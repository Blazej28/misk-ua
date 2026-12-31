import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { activityPathLabel, knownPanels, panelGroup } from '@/lib/activity/labels'
import { allRows } from '@/lib/supabase/fetch-all'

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

interface ActionRow {
  user_id: string
  company_id: string | null
  path: string
  action: string
  clicks: number
}

/** Ranking kliknięć w przyciski (panel + napis). */
function rankActions(rows: ActionRow[], limit: number) {
  const m = new Map<string, { path: string; action: string; clicks: number; users: Set<string> }>()
  for (const r of rows) {
    const k = `${r.path}|${r.action}`
    const a = m.get(k) ?? { path: r.path, action: r.action, clicks: 0, users: new Set<string>() }
    a.clicks += r.clicks
    a.users.add(r.user_id)
    m.set(k, a)
  }
  return [...m.values()]
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, limit)
    .map(a => ({
      path: a.path,
      label: activityPathLabel(a.path),
      action: a.action,
      clicks: a.clicks,
      users: a.users.size,
    }))
}

interface NavRow {
  user_id: string
  company_id: string | null
  from_path: string
  to_path: string
  via: string
  moves: number
}
/** Przejście osoby między panelami: skąd → dokąd, ile razy i którędy (menu, przycisk na stronie…). */
interface NavItem {
  from: string
  from_label: string
  to: string
  to_label: string
  moves: number
  via: Record<string, number>
}
const navLabel = (p: string) => (p === '(start)' ? 'Wejście do programu' : activityPathLabel(p))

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
      if (error.code === 'PGRST205' || error.code === '42P01')
        return jsonError(503, 'Brak tabeli aktywności (migracja 056)')
      return apiError(500, 'database')
    }
    rows.push(...((data ?? []) as Row[]))
    if (!data || data.length < 1000) break
  }

  // Kliknięcia (migracja 059) i katalog zakładek – brak tabel nie blokuje reszty statystyk
  const actionRows: ActionRow[] = []
  for (let from = 0; from < 100_000; from += 1000) {
    const { data, error } = await supabase
      .from('user_action_daily')
      .select('user_id, company_id, path, action, clicks')
      .gte('day', since)
      .order('id')
      .range(from, from + 999)
    if (error) break
    actionRows.push(...((data ?? []) as ActionRow[]))
    if (!data || data.length < 1000) break
  }
  const catalogTabs: Record<string, string[]> = {}
  {
    const { data } = await allRows(supabase.from('activity_tab_catalog').select('path, tab'), { key: ['path', 'tab'] })
    for (const c of (data ?? []) as { path: string; tab: string }[]) (catalogTabs[c.path] ??= []).push(c.tab)
  }

  const userIds = [...new Set([...rows.map(r => r.user_id), ...actionRows.map(r => r.user_id)])]
  const companyIds = [...new Set([...rows, ...actionRows].map(r => r.company_id).filter((x): x is string => !!x))]
  const [usersRes, companiesRes] = await Promise.all([
    userIds.length
      ? supabase.from('users').select('id, name, email, role').in('id', userIds)
      : Promise.resolve({ data: [] }),
    companyIds.length
      ? supabase.from('companies').select('id, name').in('id', companyIds)
      : Promise.resolve({ data: [] }),
  ])
  const users = new Map(
    ((usersRes.data ?? []) as { id: string; name: string | null; email: string | null; role: string | null }[]).map(
      u => [u.id, u],
    ),
  )
  const companies = new Map(((companiesRes.data ?? []) as { id: string; name: string | null }[]).map(c => [c.id, c]))
  // superadmin nie powinien się pojawiać (zapis go pomija), ale na wszelki wypadek odfiltrowujemy
  const visible = rows.filter(r => users.get(r.user_id)?.role !== 'super_admin')
  const visibleActions = actionRows.filter(r => users.get(r.user_id)?.role !== 'super_admin')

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
  const inCompanyFilter = <T extends { company_id: string | null }>(r: T) =>
    !companyFilter || (companyFilter === 'none' ? !r.company_id : r.company_id === companyFilter)
  const actionsInCompany = visibleActions.filter(inCompanyFilter)
  const actionScope = userFilter ? actionsInCompany.filter(r => r.user_id === userFilter) : actionsInCompany
  const actions = rankActions(actionScope, 150)

  // Przejścia między panelami (migracja 338) – ścieżki każdej osoby; brak tabeli nie blokuje reszty
  const navByUser = new Map<string, Map<string, NavItem>>()
  for (let from = 0; from < 100_000; from += 1000) {
    const { data, error } = await supabase
      .from('user_nav_daily')
      .select('user_id, company_id, from_path, to_path, via, moves')
      .gte('day', since)
      .order('id')
      .range(from, from + 999)
    if (error) break
    for (const r of (data ?? []) as NavRow[]) {
      if (!inCompanyFilter(r) || users.get(r.user_id)?.role === 'super_admin') continue
      const m = navByUser.get(r.user_id) ?? new Map<string, NavItem>()
      const k = `${r.from_path}|${r.to_path}`
      const x = m.get(k) ?? {
        from: r.from_path,
        from_label: navLabel(r.from_path),
        to: r.to_path,
        to_label: navLabel(r.to_path),
        moves: 0,
        via: {},
      }
      x.moves += r.moves
      x.via[r.via] = (x.via[r.via] ?? 0) + r.moves
      m.set(k, x)
      navByUser.set(r.user_id, m)
    }
    if (!data || data.length < 1000) break
  }

  // Szczegóły każdej osoby (rozwijane po kliknięciu w tabeli i karty pracowników firmy)
  const perUser = userList.map(u => ({
    user_id: u.id,
    panels: rankPanels(inCompany.filter(r => r.user_id === u.id)),
    actions: rankActions(
      actionsInCompany.filter(r => r.user_id === u.id),
      30,
    ),
    moves: [...(navByUser.get(u.id)?.values() ?? [])].sort((a, b) => b.moves - a.moves).slice(0, 20),
  }))

  // Katalog: wszystkie znane panele i zakładki (także nigdy nieużywane)
  const allPaths = [...new Set([...knownPanels(), ...Object.keys(catalogTabs), ...visible.map(r => r.path)])]
  const catalog = {
    panels: allPaths.map(path => ({ path, label: activityPathLabel(path), group: panelGroup(path) })),
    tabs: catalogTabs,
  }

  const totals = {
    visits: total.visits,
    tab_visits: panels.reduce((s, p) => s + p.tabs.reduce((x, t) => x + t.visits, 0), 0),
    seconds: total.seconds,
    users: new Set(scope.map(r => r.user_id)).size,
    companies: new Set(scope.map(r => r.company_id).filter(Boolean)).size,
  }
  const daily = [...days_.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, a]) => ({ day, ...a }))

  return NextResponse.json(
    { success: true, days, totals, daily, companies: companyList, users: userList, panels, perUser, actions, catalog },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
