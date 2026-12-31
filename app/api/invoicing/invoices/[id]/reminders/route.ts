import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'

/** POST /api/invoicing/invoices/[id]/reminders — body { disabled: boolean }: automatyczne przypomnienia dla tej faktury. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { disabled?: boolean }
  const { error } = await createServiceRoleClient()
    .from('sales_invoices')
    .update({ reminders_disabled: !!body.disabled })
    .eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}
