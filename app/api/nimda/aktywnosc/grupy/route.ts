import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { activityPathLabel } from '@/lib/activity/labels'
import { SEGMENT_DIMS, roleGroup, segmentOf, type CompanyKind, type SegmentDim } from '@/lib/activity/segments'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

interface Base {
  user_id: string
  company_id: string | null
}
interface VisitRow extends Base {
  path: string
  tab: string
  visits: number
  seconds: number
}
interface ActionRow extends Base {
  path: string
  action: string
  clicks: number
}
interface NavRow extends Base {
  from_path: string
  to_path: string
  via: string
  device: string
  moves: number
}

type Sb = ReturnType<typeof createServiceRoleClient>

/** Wszystkie wiersze od dnia `since` (po 1000). Brak tabeli (migracja nie weszła) = pusta lista. */
async function loadAll<T>(
  sb: Sb,
  table: string,
  cols: string,
  since: string,
): Promise<{ rows: T[]; missing: boolean }> {
  const rows: T[] = []
  for (let from = 0; from < 200_000; from += 1000) {
    const { data, error } = await sb
      .from(table)
      .select(cols)
      .gte('day', since)
      .order('id')
      .range(from, from + 999)
    if (error) return { rows, missing: error.code === 'PGRST205' || error.code === '42P01' }
    rows.push(...((data ?? []) as T[]))
    if (!data || data.length < 1000) break
  }
  return { rows, missing: false }
}

async function inChunks<T>(ids: string[], fn: (chunk: string[]) => PromiseLike<{ data: unknown }>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await fn(ids.slice(i, i + 200))
    out.push(...((data ?? []) as T[]))
  }
  return out
}

const top = <T>(m: Map<string, T>, score: (v: T) => number, n: number) =>
  [...m.entries()].sort((a, b) => score(b[1]) - score(a[1])).slice(0, n)

interface SegAgg {
  users: Set<string>
  companies: Set<string>
  visits: number
  seconds: number
  panels: Map<
    string,
    { visits: number; seconds: number; users: Set<string>; tabs: Map<string, { visits: number; seconds: number }> }
  >
  actions: Map<string, { path: string; action: string; clicks: number; users: Set<string> }>
  moves: Map<string, { from: string; to: string; moves: number; users: Set<string> }>
  starts: Map<string, number>
  via: Record<string, number>
  device: Record<string, number>
}

const newAgg = (): SegAgg => ({
  users: new Set(),
  companies: new Set(),
  visits: 0,
  seconds: 0,
  panels: new Map(),
  actions: new Map(),
  moves: new Map(),
  starts: new Map(),
  via: {},
  device: {},
})

const pathLabel = (p: string) => (p === '(start)' ? 'Wejście do programu' : activityPathLabel(p))

function render(key: string, a: SegAgg, totalMoves: number, limit = 15) {
  const moveCount = Object.values(a.via).reduce((s, x) => s + x, 0)
  return {
    key,
    users: a.users.size,
    companies: a.companies.size,
    visits: a.visits,
    seconds: a.seconds,
    moves_total: moveCount,
    share: totalMoves ? moveCount / totalMoves : 0,
    via: a.via,
    device: a.device,
    panels: top(a.panels, p => p.seconds * 10 + p.visits, 15).map(([path, p]) => ({
      path,
      label: activityPathLabel(path),
      visits: p.visits,
      seconds: p.seconds,
      users: p.users.size,
      tabs: top(p.tabs, t => t.seconds * 10 + t.visits, 5).map(([tab, t]) => ({ tab, ...t })),
    })),
    actions: top(a.actions, x => x.clicks, 15).map(([, x]) => ({
      path: x.path,
      label: activityPathLabel(x.path),
      action: x.action,
      clicks: x.clicks,
      users: x.users.size,
    })),
    moves: top(a.moves, x => x.moves, limit).map(([, x]) => ({
      from: x.from,
      from_label: pathLabel(x.from),
      to: x.to,
      to_label: pathLabel(x.to),
      moves: x.moves,
      users: x.users.size,
    })),
    starts: top(a.starts, x => x, 6).map(([path, n]) => ({ path, label: activityPathLabel(path), moves: n })),
  }
}

/**
 * GET /api/nimda/aktywnosc/grupy?days=30&dim=rola|forma|ksiegowosc|rola_forma|rola_ksiegowosc&company=&user=
 * Porównanie grup użytkowników: na czym spędzają czas, w co klikają i jak przechodzą między panelami
 * (skąd → dokąd, którędy: menu / przycisk na stronie / nagłówek / wstecz). Tylko superadmin.
 * `segments` – według wybranego podziału (bez filtra firmy i osoby); `scope` – ścieżki dla filtra firmy/osoby.
 */
export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const days = Math.min(365, Math.max(1, Number(sp.get('days')) || 30))
  const dimParam = sp.get('dim') as SegmentDim
  const dim: SegmentDim = SEGMENT_DIMS.some(d => d.id === dimParam) ? dimParam : 'rola'
  const companyFilter = sp.get('company') || ''
  const userFilter = sp.get('user') || ''
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10)
  const sb = createServiceRoleClient()

  const [visitsRes, actionsRes, navRes] = await Promise.all([
    loadAll<VisitRow>(sb, 'user_activity_daily', 'user_id, company_id, path, tab, visits, seconds', since),
    loadAll<ActionRow>(sb, 'user_action_daily', 'user_id, company_id, path, action, clicks', since),
    loadAll<NavRow>(sb, 'user_nav_daily', 'user_id, company_id, from_path, to_path, via, device, moves', since),
  ])

  const all: Base[] = [...visitsRes.rows, ...actionsRes.rows, ...navRes.rows]
  const userIds = [...new Set(all.map(r => r.user_id))]
  const companyIds = [...new Set(all.map(r => r.company_id).filter((x): x is string => !!x))]
  const [users, companies, memberships] = await Promise.all([
    inChunks<{ id: string; role: string | null }>(userIds, ids => sb.from('users').select('id, role').in('id', ids)),
    inChunks<CompanyKind & { id: string }>(companyIds, ids =>
      sb.from('companies').select('id, legal_form, accounting_records, tax_form').in('id', ids),
    ),
    inChunks<{ user_id: string; company_id: string; role: string }>(userIds, ids =>
      sb.from('company_users').select('user_id, company_id, role').in('user_id', ids),
    ),
  ])
  const accountRole = new Map(users.map(u => [u.id, u.role]))
  const companyKind = new Map(companies.map(c => [c.id, c]))
  const memberRole = new Map(memberships.map(m => [`${m.user_id}|${m.company_id}`, m.role]))

  const isHidden = (r: Base) => accountRole.get(r.user_id) === 'super_admin'
  const segKey = (r: Base) => {
    const role = roleGroup(
      r.company_id ? memberRole.get(`${r.user_id}|${r.company_id}`) : null,
      accountRole.get(r.user_id),
    )
    return segmentOf(dim, role, r.company_id ? companyKind.get(r.company_id) : null)
  }

  const segs = new Map<string, SegAgg>()
  const scope = newAgg()
  const inScope = (r: Base) =>
    (!companyFilter || (companyFilter === 'none' ? !r.company_id : r.company_id === companyFilter)) &&
    (!userFilter || r.user_id === userFilter)
  const targets = (r: Base): SegAgg[] => {
    if (isHidden(r)) return []
    const k = segKey(r)
    let s = segs.get(k)
    if (!s) segs.set(k, (s = newAgg()))
    return inScope(r) ? [s, scope] : [s]
  }

  for (const r of visitsRes.rows) {
    for (const a of targets(r)) {
      a.users.add(r.user_id)
      if (r.company_id) a.companies.add(r.company_id)
      if (!r.tab) a.visits += r.visits
      a.seconds += r.seconds
      let p = a.panels.get(r.path)
      if (!p) a.panels.set(r.path, (p = { visits: 0, seconds: 0, users: new Set(), tabs: new Map() }))
      p.users.add(r.user_id)
      if (!r.tab) p.visits += r.visits
      p.seconds += r.seconds
      if (r.tab) {
        const t = p.tabs.get(r.tab) ?? { visits: 0, seconds: 0 }
        t.visits += r.visits
        t.seconds += r.seconds
        p.tabs.set(r.tab, t)
      }
    }
  }
  for (const r of actionsRes.rows) {
    for (const a of targets(r)) {
      a.users.add(r.user_id)
      const k = `${r.path}|${r.action}`
      const x = a.actions.get(k) ?? { path: r.path, action: r.action, clicks: 0, users: new Set<string>() }
      x.clicks += r.clicks
      x.users.add(r.user_id)
      a.actions.set(k, x)
    }
  }
  let totalMoves = 0
  for (const r of navRes.rows) {
    if (!isHidden(r)) totalMoves += r.moves
    for (const a of targets(r)) {
      a.users.add(r.user_id)
      a.via[r.via] = (a.via[r.via] ?? 0) + r.moves
      a.device[r.device] = (a.device[r.device] ?? 0) + r.moves
      if (r.from_path === '(start)') a.starts.set(r.to_path, (a.starts.get(r.to_path) ?? 0) + r.moves)
      const k = `${r.from_path}|${r.to_path}`
      const x = a.moves.get(k) ?? { from: r.from_path, to: r.to_path, moves: 0, users: new Set<string>() }
      x.moves += r.moves
      x.users.add(r.user_id)
      a.moves.set(k, x)
    }
  }

  const segments = [...segs.entries()]
    .map(([k, a]) => render(k, a, totalMoves))
    .sort((a, b) => b.users - a.users || b.seconds - a.seconds)

  return NextResponse.json(
    {
      success: true,
      days,
      dim,
      dims: SEGMENT_DIMS,
      nav_ready: !navRes.missing,
      segments,
      scope: render('scope', scope, totalMoves, 30),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
