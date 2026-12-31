import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { buildInvoice, saveItems, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import { loadInvoice } from '../shared'
import { addDaysIso } from '@/lib/utils'
import { todayWarsaw } from '@/lib/hr/contract-period'

export const dynamic = 'force-dynamic'

const diffDays = (a: string, b: string) =>
  Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000)

/**
 * POST /api/invoicing/invoices/[id]/convert — zamienia wystawioną proformę w szkic faktury VAT
 * (dzisiejsze daty, ten sam termin płatności w dniach, te same pozycje). Powtórne wywołanie
 * zwraca ten sam szkic. Proforma zostaje w ewidencji i wskazuje fakturę.
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const pro = await loadInvoice(id)
  if (!pro) return apiError(404, 'document_not_found')
  const g = await guardCompany(pro.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  if (pro.kind !== 'PRO') return NextResponse.json({ error: 'To nie jest proforma' }, { status: 400 })
  if (pro.status === 'cancelled') return NextResponse.json({ error: 'Proforma jest anulowana' }, { status: 400 })
  const supabase = createServiceRoleClient()

  if (pro.converted_invoice_id) {
    const { data: existing } = await supabase
      .from('sales_invoices')
      .select('id')
      .eq('id', String(pro.converted_invoice_id))
      .maybeSingle()
    if (existing) return NextResponse.json({ id: existing.id, existing: true })
  }

  const { data: items } = await supabase
    .from('sales_invoice_items')
    .select('*')
    .eq('invoice_id', id)
    .eq('is_before', false)
    .order('position')
  // Dzień w Polsce: o 00:30 1 stycznia UTC ma jeszcze 31 grudnia (zły okres VAT i numeracja) – test
  const today = todayWarsaw()
  const termDays =
    pro.due_date && pro.issue_date ? Math.max(0, diffDays(String(pro.issue_date), String(pro.due_date))) : 14
  const input: InvoiceInput = {
    ...(pro as unknown as InvoiceInput),
    kind: 'VAT',
    issue_date: today,
    sale_date: today,
    due_date: addDaysIso(today, termDays),
    payment_status: 'unpaid',
    paid_amount: 0,
    corrected_invoice_id: null,
    items: (items ?? []).map(i => ({
      product_id: i.product_id,
      name: i.name,
      pkwiu: i.pkwiu,
      gtu: i.gtu,
      unit: i.unit,
      quantity: i.quantity,
      unit_price: i.unit_price,
      discount_pct: i.discount_pct,
      vat_rate: i.vat_rate,
    })),
  }
  const built = buildInvoice(input, false)
  if ('errors' in built) return NextResponse.json({ error: built.errors.join('. ') }, { status: 400 })
  const { data: created, error } = await supabase
    .from('sales_invoices')
    .insert({ ...built.row, status: 'draft', proforma_id: id, created_by: g.user.id, created_via: 'proforma' })
    .select('id')
    .single()
  if (error) return dbError(error.message)
  const itemsErr = await saveItems(created.id, built.items)
  if (itemsErr) {
    await supabase.from('sales_invoices').delete().eq('id', created.id)
    return dbError(itemsErr)
  }
  await supabase.from('sales_invoices').update({ converted_invoice_id: created.id }).eq('id', id)
  return NextResponse.json({ id: created.id })
}
