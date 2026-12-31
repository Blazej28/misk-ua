import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import type { Project } from '@/lib/invoicing/projects'
import { budgetLines } from '@/lib/invoicing/project-budget'
import { copyLines } from '@/lib/invoicing/project-budget-core'

export const dynamic = 'force-dynamic'

/**
 * POST /api/projects/[id]/duplicate — { name, start_date, with_budget } nowy projekt na wzór tego:
 * te same dane zamawiającego, rodzaj, kaucja, adres i uwagi; bez faktur, kosztów i wpłat.
 * Z budżetem: pozycje z planem, terminy przesunięte na nową datę startu, wykonanie od zera.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: p } = await supabase.from('projects').select('*').eq('id', id).maybeSingle()
  if (!p) return apiError(404, 'project_not_found')
  const src = p as Project & Record<string, unknown>
  const g = await guardCompany(src.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const name =
    typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 200) : `${src.name} (kopia)`
  const startDate =
    typeof body.start_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.start_date) ? body.start_date : null
  // Długość projektu zostaje ta sama, gdy znamy obie daty
  let endDate: string | null = null
  if (startDate && src.start_date && src.end_date) {
    const len = Math.round((Date.parse(src.end_date) - Date.parse(src.start_date)) / 86400000)
    endDate = new Date(Date.parse(startDate + 'T00:00:00Z') + len * 86400000).toISOString().slice(0, 10)
  }
  const copy: Record<string, unknown> = {
    company_id: src.company_id,
    name,
    buyer_name: src.buyer_name,
    buyer_nip: src.buyer_nip,
    contract_number: null,
    start_date: startDate ?? src.start_date,
    end_date: startDate ? endDate : src.end_date,
    retention_percent: src.retention_percent,
    reminder_years: src.reminder_years,
    reminder_months: src.reminder_months,
    status: 'active',
    notes: src.notes,
    off_books: src.off_books ?? false,
    created_by: g.user.id,
  }
  for (const k of ['kind', 'parent_id', 'site_address', 'budget_revenue']) if (k in src) copy[k] = src[k]
  const { data: created, error } = await supabase.from('projects').insert(copy).select('*').single()
  if (error) return dbError(error.message)
  let added = 0
  if (body.with_budget !== false) {
    try {
      const lines = copyLines(await budgetLines(id), { startDate })
      if (lines.length) {
        const { error: e2 } = await supabase
          .from('project_budget_lines')
          .insert(lines.map(l => ({ ...l, project_id: created.id, company_id: src.company_id, created_by: g.user.id })))
        if (e2) return dbError(e2.message)
        added = lines.length
      }
    } catch {
      /* brak tabeli budżetu – projekt bez budżetu */
    }
  }
  return NextResponse.json({ project: created, added })
}
