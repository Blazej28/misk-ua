import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { getCompanyModules } from '@/lib/modules/server'
import { loadCostItems } from '@/lib/reports/data'
import { filterByScope, invoicesInGroup, type CostPart, type GroupField } from '@/lib/reports/cost-spread'

export const dynamic = 'force-dynamic'

const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))

/**
 * GET /api/client/reports/invoices?company_id=…&from=…&to=…&scope=all|none|<id>&group=category|scope&key=<id>|none&part=all|project|overhead
 * Faktury zakupowe jednego wiersza zestawienia wydatków (np. kategorii), z tymi samymi filtrami co zestawienie.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, undefined, 'reports', 'reports')
  if (g.error) return g.error

  const from = sp.get('from')
  const to = sp.get('to')
  const key = sp.get('key')
  if (!isDate(from) || !isDate(to) || !key)
    return NextResponse.json({ error: 'Brak okresu albo grupy' }, { status: 400 })
  const field: GroupField = sp.get('group') === 'scope' ? 'scope' : 'category'
  const partParam = sp.get('part')
  const part: CostPart = partParam === 'project' || partParam === 'overhead' ? partParam : 'all'

  try {
    const projectsOn = (await getCompanyModules(companyId!)).projects
    const { items } = await loadCostItems(companyId!, from)
    const scoped = filterByScope(items, projectsOn ? sp.get('scope') || 'all' : 'all')
    const { rows, total } = invoicesInGroup(scoped, { field, key, from, to, part })
    const projectIds = [...new Set(rows.flatMap(r => r.project_ids))]
    const names = new Map<string, string>()
    if (projectIds.length) {
      const { data } = await createServiceRoleClient().from('projects').select('id, name').in('id', projectIds)
      for (const p of data ?? []) names.set(String(p.id), String(p.name))
    }
    return NextResponse.json({
      total,
      projectsOn,
      count: rows.length,
      invoices: rows.map(r => ({ ...r, projects: r.project_ids.map(id => names.get(id) ?? 'Projekt') })),
    })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
