import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { getCompanyModules } from '@/lib/modules/server'
import { loadCostItems, loadProjectRevenues } from '@/lib/reports/data'
import {
  expensesByCategory,
  expensesByScope,
  filterByScope,
  overheadForYear,
  projectProfitability,
} from '@/lib/reports/cost-spread'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))

/**
 * GET /api/client/reports?company_id=…&from=YYYY-MM-DD&to=YYYY-MM-DD&year=YYYY&scope=all|none|<id>
 * Zestawienia panelu klienta (kwoty netto):
 *  - expenses / expensesByScope: wydatki według kategorii / zakresu w okresie from..to (po dacie faktury),
 *    scope zawęża wydatki i koszty ogólne do jednego zakresu (opłacalność projektów zawsze liczy całość),
 *  - projects: opłacalność projektów (przychody, koszty, marża; cały czas trwania projektu),
 *  - overhead: koszty ogólne (bez projektu) rozłożone na miesiące roku i średnia miesięczna.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  // Zestawienia tylko z uprawnieniem „Zestawienia” (domyślnie Właściciel)
  const g = await guardCompany(companyId, undefined, 'reports', 'reports')
  if (g.error) return g.error

  const today = todayInCountry()
  const thisYear = Number(today.slice(0, 4))
  const year = Math.min(thisYear + 1, Math.max(2000, Math.floor(Number(sp.get('year'))) || thisYear))
  const from = isDate(sp.get('from')) ? sp.get('from')! : `${thisYear}-01-01`
  const to = isDate(sp.get('to')) ? sp.get('to')! : today
  if (from > to) return NextResponse.json({ error: 'Data „od” jest późniejsza niż „do”' }, { status: 400 })

  try {
    const supabase = createServiceRoleClient()
    const [{ items, categories, scopes }, projectsRes] = await Promise.all([
      // Wszystkie koszty: marża projektu obejmuje cały projekt, a koszty rozłożone mogą zaczynać się lata wcześniej
      loadCostItems(companyId!, '2000-01-01'),
      allRows(
        supabase
          .from('projects')
          .select('id, name, status, buyer_name, start_date, end_date')
          .eq('company_id', companyId!)
          .order('created_at', { ascending: false }),
      ),
    ])
    if (projectsRes.error) return dbError(projectsRes.error.message)
    const projects = projectsRes.data ?? []
    const revenues = await loadProjectRevenues(
      companyId!,
      projects.map(p => p.id),
    )
    const cats = categories.map(c => ({ id: c.id, name: c.name, color: c.color }))
    // Moduł „Projekty i zakresy” wyłączony: bez opłacalności projektów i filtra zakresów
    const projectsOn = (await getCompanyModules(companyId!)).projects
    const scope = projectsOn ? sp.get('scope') || 'all' : 'all'
    const scoped = filterByScope(items, scope)
    return NextResponse.json({
      period: { from, to, year, scope },
      categories,
      scopes: projectsOn ? scopes : [],
      expenses: expensesByCategory(scoped, cats, from, to),
      expensesByScope: projectsOn ? expensesByScope(scoped, scopes, from, to) : null,
      // Bez modułu projektów: pusta opłacalność w tym samym kształcie (strona czyta projects.totals)
      projects: projectsOn ? projectProfitability(projects, revenues, items) : projectProfitability([], [], []),
      overhead: overheadForYear(scoped, cats, year, today.slice(0, 7)),
    })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
