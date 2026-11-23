import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadCostItems, loadProjectRevenues } from '@/lib/reports/data'
import { expensesByCategory, overheadForYear, projectProfitability } from '@/lib/reports/cost-spread'

export const dynamic = 'force-dynamic'

const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))

/**
 * GET /api/client/reports?company_id=…&from=YYYY-MM-DD&to=YYYY-MM-DD&year=YYYY
 * Zestawienia panelu klienta (kwoty netto):
 *  - expenses: wydatki według kategorii w okresie from..to (po dacie faktury),
 *  - projects: opłacalność projektów (przychody, koszty, marża; cały czas trwania projektu),
 *  - overhead: koszty ogólne (bez projektu) rozłożone na miesiące roku i średnia miesięczna.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error

  const today = new Date().toISOString().slice(0, 10)
  const thisYear = Number(today.slice(0, 4))
  const year = Math.min(thisYear + 1, Math.max(2000, Math.floor(Number(sp.get('year'))) || thisYear))
  const from = isDate(sp.get('from')) ? sp.get('from')! : `${thisYear}-01-01`
  const to = isDate(sp.get('to')) ? sp.get('to')! : today
  if (from > to) return NextResponse.json({ error: 'Data „od” jest późniejsza niż „do”' }, { status: 400 })

  try {
    const supabase = createServiceRoleClient()
    const [{ items, categories }, projectsRes] = await Promise.all([
      // Wszystkie koszty: marża projektu obejmuje cały projekt, a koszty rozłożone mogą zaczynać się lata wcześniej
      loadCostItems(companyId!, '2000-01-01'),
      supabase
        .from('projects')
        .select('id, name, status, buyer_name, start_date, end_date')
        .eq('company_id', companyId!)
        .order('created_at', { ascending: false }),
    ])
    if (projectsRes.error) return dbError(projectsRes.error.message)
    const projects = projectsRes.data ?? []
    const revenues = await loadProjectRevenues(
      companyId!,
      projects.map(p => p.id),
    )
    const cats = categories.map(c => ({ id: c.id, name: c.name, color: c.color }))
    return NextResponse.json({
      period: { from, to, year },
      categories,
      expenses: expensesByCategory(items, cats, from, to),
      projects: projectProfitability(projects, revenues, items),
      overhead: overheadForYear(items, cats, year, today.slice(0, 7)),
    })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
