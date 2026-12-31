import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse, after } from 'next/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { buildInvoice, issueInvoice, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import { exemptSellerProblem } from '@/lib/invoicing/exempt-seller'
import { loadInvoice } from '../shared'
import { prepareInvoiceInput } from '@/lib/invoicing/classification-server'
import { isCorrectionKind } from '@/lib/invoicing/kinds'

export const dynamic = 'force-dynamic'

/** POST /api/invoicing/invoices/[id]/issue { vat_confirm? } — wystawia szkic (pełna walidacja + numer). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  after(() => checkCompanyIfClosed(inv.company_id))
  if (inv.status !== 'draft') return NextResponse.json({ error: 'Faktura jest już wystawiona' }, { status: 409 })

  const supabase = createServiceRoleClient()
  const { data: items } = await supabase.from('sales_invoice_items').select('*').eq('invoice_id', id)
  const { vat_confirm } = (await request.json().catch(() => ({}))) as { vat_confirm?: boolean }
  const vat = await exemptSellerProblem(inv.company_id, inv.kind, items, vat_confirm)
  if (vat) return NextResponse.json(vat, { status: 400 })
  const { input, error: prepError } = await prepareInvoiceInput(
    {
      ...(inv as unknown as InvoiceInput),
      advance_refs: (inv.advance_invoices ?? []) as InvoiceInput['advance_refs'],
      items: (items ?? []) as InvoiceInput['items'],
    },
    { stored: inv, userId: g.user.id },
  )
  if (prepError) return NextResponse.json({ error: prepError }, { status: 400 })
  const check = buildInvoice(input, true)
  if ('errors' in check) return NextResponse.json({ error: check.errors[0], errors: check.errors }, { status: 400 })
  // Korekta: stan „przed” z bazy mógł się zmienić od zapisania szkicu (np. wystawiono inną korektę)
  if (isCorrectionKind(inv.kind)) {
    const same = (k: 'net_total' | 'vat_total' | 'gross_total') =>
      Math.abs(Number(check.row[k] ?? 0) - Number(inv[k] ?? 0)) < 0.005
    if (!same('net_total') || !same('vat_total') || !same('gross_total'))
      return NextResponse.json(
        {
          error:
            'Od zapisania tej korekty zmienił się stan faktury korygowanej (np. wystawiono inną korektę). Otwórz korektę, sprawdź pozycje i zapisz ją ponownie.',
        },
        { status: 409 },
      )
  }

  const r = await issueInvoice(id, g.user.id)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 409 })
  return NextResponse.json({ id, number: r.number })
}
