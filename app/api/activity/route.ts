import { APP_TIME_ZONE } from '@/lib/country'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { companyIdsForUser, requireUser } from '@/lib/auth/company-access'
import { activityOptedOut } from '@/lib/activity/opt-out'
import { normalizeActionLabel, normalizeActivityPath, normalizeTabLabel } from '@/lib/activity/path'

export const dynamic = 'force-dynamic'

/** Dzień w czasie polskim (statystyki dzienne). */
function warsawDay(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: APP_TIME_ZONE }).format(new Date())
}

const NAV_VIA = new Set(['menu', 'naglowek', 'strona', 'wstecz', 'inne'])

const arr = (v: unknown, max: number): Record<string, unknown>[] =>
  Array.isArray(v) ? (v.slice(0, max).filter(x => x && typeof x === 'object') as Record<string, unknown>[]) : []

/**
 * POST /api/activity
 * { rows: [{ company_id, path, tab, visits, seconds }], actions: [{ company_id, path, action, clicks }], catalog: [{ path, tabs: [] }],
 *   moves: [{ company_id, from, to, via, moves }], device: 'telefon' | 'komputer' }
 * Dopisuje wejścia, czas, kliknięcia i przejścia między panelami do dziennych sum oraz zakładki do katalogu.
 * Wejścia i kliknięcia superadmina są pomijane; od niego bierzemy tylko katalog zakładek.
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  // „Widok jako użytkownik”: to superadmin klika za tę osobę – nie zapisujemy tego jako jej aktywności
  if (u.user.previewBy) return new NextResponse(null, { status: 204 })
  // Sprzeciw wobec statystyk (RODO art. 21)
  if (await activityOptedOut(u.user.id)) return new NextResponse(null, { status: 204 })
  const body = await request.json().catch(() => null)
  const supabase = createServiceRoleClient()
  const jobs: PromiseLike<unknown>[] = []

  // Katalog zakładek (bez danych osobowych: adres panelu i napis zakładki)
  const catalog: { path: string; tab: string; last_seen: string }[] = []
  // Katalog zapisuje tylko superadmin – inni użytkownicy nie dopiszą tam własnych napisów (przegląd 15.12, D-L12)
  for (const c of u.user.role === 'super_admin' ? arr(body?.catalog, 10) : []) {
    const path = normalizeActivityPath(typeof c.path === 'string' ? c.path : '')
    if (!path || path.length > 200 || !Array.isArray(c.tabs)) continue
    for (const t of c.tabs.slice(0, 30)) {
      const tab = normalizeTabLabel(typeof t === 'string' ? t : '')
      if (tab) catalog.push({ path, tab, last_seen: new Date().toISOString() })
    }
  }
  if (catalog.length) jobs.push(supabase.from('activity_tab_catalog').upsert(catalog, { onConflict: 'path,tab' }))

  if (u.user.role !== 'super_admin') {
    const allowed = new Set((await companyIdsForUser(u.user, { write: false })) ?? [])
    const day = warsawDay()
    const companyOf = (v: unknown) => (typeof v === 'string' && allowed.has(v) ? v : null)

    const merged = new Map<
      string,
      { company: string | null; path: string; tab: string; visits: number; seconds: number }
    >()
    for (const r of arr(body?.rows, 50)) {
      const path = normalizeActivityPath(typeof r.path === 'string' ? r.path : '')
      if (!path || path.length > 200) continue
      const tab = normalizeTabLabel(typeof r.tab === 'string' ? r.tab : '')
      const company = companyOf(r.company_id)
      const visits = Math.min(100, Math.max(0, Math.floor(Number(r.visits) || 0)))
      const seconds = Math.min(3600, Math.max(0, Math.floor(Number(r.seconds) || 0)))
      if (!visits && !seconds) continue
      const key = `${company ?? ''}|${path}|${tab}`
      const m = merged.get(key) ?? { company, path, tab, visits: 0, seconds: 0 }
      m.visits += visits
      m.seconds = Math.min(3600, m.seconds + seconds)
      merged.set(key, m)
    }
    for (const m of merged.values()) {
      jobs.push(
        supabase.rpc('user_activity_add', {
          p_day: day,
          p_user: u.user.id,
          p_company: m.company,
          p_path: m.path,
          p_tab: m.tab,
          p_visits: m.visits,
          p_seconds: m.seconds,
        }),
      )
    }

    const acts = new Map<string, { company: string | null; path: string; action: string; clicks: number }>()
    for (const a of arr(body?.actions, 50)) {
      const path = normalizeActivityPath(typeof a.path === 'string' ? a.path : '')
      const action = normalizeActionLabel(typeof a.action === 'string' ? a.action : '')
      const clicks = Math.min(200, Math.max(0, Math.floor(Number(a.clicks) || 0)))
      if (!path || path.length > 200 || !action || !clicks) continue
      const company = companyOf(a.company_id)
      const key = `${company ?? ''}|${path}|${action}`
      const m = acts.get(key) ?? { company, path, action, clicks: 0 }
      m.clicks += clicks
      acts.set(key, m)
    }
    for (const m of acts.values()) {
      jobs.push(
        supabase.rpc('user_action_add', {
          p_day: day,
          p_user: u.user.id,
          p_company: m.company,
          p_path: m.path,
          p_action: m.action,
          p_clicks: m.clicks,
        }),
      )
    }

    // Przejścia między panelami (migracja 338): skąd → dokąd, którędy, telefon/komputer
    const device = body?.device === 'telefon' ? 'telefon' : 'komputer'
    const navs = new Map<string, { company: string | null; from: string; to: string; via: string; moves: number }>()
    for (const n of arr(body?.moves, 80)) {
      const from = n.from === '(start)' ? '(start)' : normalizeActivityPath(typeof n.from === 'string' ? n.from : '')
      const to = normalizeActivityPath(typeof n.to === 'string' ? n.to : '')
      const via = typeof n.via === 'string' && NAV_VIA.has(n.via) ? n.via : 'inne'
      const count = Math.min(200, Math.max(0, Math.floor(Number(n.moves) || 0)))
      if (!from || !to || from === to || from.length > 200 || to.length > 200 || !count) continue
      const company = companyOf(n.company_id)
      const key = `${company ?? ''}|${from}|${to}|${via}`
      const m = navs.get(key) ?? { company, from, to, via, moves: 0 }
      m.moves += count
      navs.set(key, m)
    }
    for (const m of navs.values()) {
      jobs.push(
        supabase.rpc('user_nav_add', {
          p_day: day,
          p_user: u.user.id,
          p_company: m.company,
          p_from: m.from,
          p_to: m.to,
          p_via: m.via,
          p_device: device,
          p_moves: m.moves,
        }),
      )
    }
  }

  await Promise.all(jobs)
  return new NextResponse(null, { status: 204 })
}
