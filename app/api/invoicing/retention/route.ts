import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadTarget, parseRef, recalcPayments, tableFor } from '@/lib/invoicing/payments'
import { assignInvoiceToProject, type Project } from '@/lib/invoicing/projects'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * POST /api/invoicing/retention — kaucja i projekt faktury sprzedaży.
 * body { source, id, retention_amount? | retention_percent?, retention_due_date?, project_id? (null = odepnij) }
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const ref = parseRef(body.source, body.id)
  if (!ref) return apiError(400, 'invoice_missing')
  const t = await loadTarget(ref)
  if (!t) return apiError(404, 'sales_invoice_not_found')
  const g = await guardCompany(t.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const setsRetention = ['retention_percent', 'retention_amount', 'retention_due_date'].some(k => k in body)
  if (setsRetention) {
    const off = await moduleDisabledMessage(t.company_id, 'retention')
    if (off) return NextResponse.json({ error: off }, { status: 403 })
  }

  try {
    if ('project_id' in body && ref.source !== 'archive') {
      let project: Project | null = null
      if (body.project_id) {
        const { data } = await supabase.from('projects').select('*').eq('id', String(body.project_id)).maybeSingle()
        if (!data || data.company_id !== t.company_id) return apiError(404, 'project_not_found')
        project = data as Project
      }
      await assignInvoiceToProject(ref, project)
    }

    const update: Record<string, unknown> = {}
    if (body.retention_percent !== undefined && body.retention_percent !== null && body.retention_percent !== '') {
      const pct = Number(String(body.retention_percent).replace(',', '.'))
      if (!Number.isFinite(pct) || pct < 0 || pct > 100)
        return NextResponse.json({ error: 'Procent kaucji 0–100' }, { status: 400 })
      update.retention_amount = Math.round(t.gross * pct) / 100
    } else if (body.retention_amount !== undefined) {
      const amt = Math.round(Number(String(body.retention_amount ?? 0).replace(',', '.')) * 100) / 100
      if (!Number.isFinite(amt) || amt < 0 || amt > t.gross) {
        return NextResponse.json({ error: 'Kaucja musi być między 0 a kwotą brutto faktury' }, { status: 400 })
      }
      update.retention_amount = amt
    }
    if ('retention_due_date' in body) {
      const d = body.retention_due_date
      update.retention_due_date = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null
    }
    if (Object.keys(update).length) {
      const { error } = await supabase.from(tableFor(ref.source)).update(update).eq('id', ref.id)
      if (error) return dbError(error.message)
    }
    const updated = await recalcPayments(ref)
    return NextResponse.json({ ok: true, invoice: updated })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
