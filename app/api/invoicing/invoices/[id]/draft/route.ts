import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse, after } from 'next/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { buildInvoice, saveItems, type InvoiceInput, type ItemInput } from '@/lib/invoicing/invoice-service'
import { canLiveEdit } from '@/lib/invoicing/live-draft'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'

const DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * PATCH /api/invoicing/invoices/[id]/draft — autozapis szkicu edytowanego na podglądzie A4:
 * pozycje, daty, termin płatności, miejsce wystawienia i uwagi. Reszta faktury zostaje bez zmian
 * (nabywca, płatność, waluta, podmioty trzecie). Sumy liczy serwer tak samo jak przy zapisie formularza.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  if (!canLiveEdit({ status: inv.status as 'draft', kind: inv.kind })) {
    return NextResponse.json(
      { error: 'Na podglądzie można zmieniać tylko szkic zwykłej faktury. Użyj „Edytuj”.' },
      { status: 409 },
    )
  }
  after(() => checkCompanyIfClosed(inv.company_id))

  const raw = (await request.json().catch(() => ({}))) as {
    issue_date?: string
    sale_date?: string | null
    due_date?: string | null
    place_of_issue?: string | null
    notes?: string | null
    items?: ItemInput[]
    /** Podstawa zwolnienia z VAT (stawka „zw”) – pole w ramce szkicu ze zdjęcia */
    exemption_basis?: string | null
  }
  if (!Array.isArray(raw.items)) return NextResponse.json({ error: 'Brak pozycji' }, { status: 400 })
  if (raw.items.length > 500) return NextResponse.json({ error: 'Za dużo pozycji' }, { status: 400 })
  const date = (v: unknown, fallback: unknown) =>
    v === undefined ? fallback : typeof v === 'string' && DATE.test(v) ? v : null
  const issueDate = date(raw.issue_date, inv.issue_date) ?? (inv.issue_date as string)

  // Zapisana faktura + zmiany z podglądu → ta sama funkcja co formularz (sumy, stawki, pozycje)
  const input = {
    ...(inv as unknown as InvoiceInput),
    company_id: inv.company_id,
    issue_date: issueDate,
    sale_date: date(raw.sale_date, inv.sale_date) as string | null,
    due_date: date(raw.due_date, inv.due_date) as string | null,
    place_of_issue:
      raw.place_of_issue === undefined
        ? (inv.place_of_issue as string | null)
        : String(raw.place_of_issue ?? '').slice(0, 120) || null,
    notes: raw.notes === undefined ? (inv.notes as string | null) : String(raw.notes ?? '').slice(0, 3500) || null,
    items: raw.items.map(it => ({ ...it, is_before: false })),
    ...(raw.exemption_basis === undefined
      ? {}
      : {
          exemption_basis:
            String(raw.exemption_basis ?? '')
              .trim()
              .slice(0, 256) || null,
          exemption_type: /dyrektyw/i.test(String(raw.exemption_basis ?? ''))
            ? 'dyrektywa'
            : ((inv.exemption_type as string | null) ?? 'ustawa'),
        }),
  } as InvoiceInput
  const built = buildInvoice(input, false)
  if ('errors' in built) return NextResponse.json({ error: built.errors[0], errors: built.errors }, { status: 400 })

  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('sales_invoices')
    .update({
      issue_date: built.row.issue_date,
      sale_date: built.row.sale_date,
      due_date: built.row.due_date,
      place_of_issue: built.row.place_of_issue,
      notes: built.row.notes,
      net_total: built.row.net_total,
      vat_total: built.row.vat_total,
      gross_total: built.row.gross_total,
      vat_total_pln: built.row.vat_total_pln,
      vat_breakdown: built.row.vat_breakdown,
      reverse_charge: built.row.reverse_charge,
      exemption_type: built.row.exemption_type,
      exemption_basis: built.row.exemption_basis,
      updated_at: new Date().toISOString(),
      // Zaakceptowany albo odrzucony szkic po zmianie wymaga nowej akceptacji
      ...(inv.approval_status === 'approved' || inv.approval_status === 'rejected'
        ? { approval_status: null, approval_step: null, approval_path_id: null }
        : {}),
    })
    .eq('id', id)
    .eq('status', 'draft')
  if (error) return dbError(error.message)
  const itemsErr = await saveItems(id, built.items)
  if (itemsErr) return dbError(itemsErr)
  return NextResponse.json({
    id,
    net_total: built.row.net_total,
    vat_total: built.row.vat_total,
    gross_total: built.row.gross_total,
  })
}
