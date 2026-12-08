import { NextRequest, NextResponse, after } from 'next/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { buildInvoice, issueInvoice, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import { loadInvoice } from '../shared'
import { prepareInvoiceInput } from '@/lib/invoicing/classification-server'

export const dynamic = 'force-dynamic'

/** POST /api/invoicing/invoices/[id]/issue — wystawia szkic (pełna walidacja + numer). */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  const g = await guardCompany(inv.company_id, 'invoices')
  if (g.error) return g.error
  after(() => checkCompanyIfClosed(inv.company_id))
  if (inv.status !== 'draft') return NextResponse.json({ error: 'Faktura jest już wystawiona' }, { status: 409 })

  const supabase = createServiceRoleClient()
  const { data: items } = await supabase.from('sales_invoice_items').select('*').eq('invoice_id', id)
  const { input } = await prepareInvoiceInput(
    {
      ...(inv as unknown as InvoiceInput),
      advance_refs: (inv.advance_invoices ?? []) as InvoiceInput['advance_refs'],
      items: (items ?? []) as InvoiceInput['items'],
    },
    { stored: inv, userId: g.user.id },
  )
  const check = buildInvoice(input, true)
  if ('errors' in check) return NextResponse.json({ error: check.errors[0], errors: check.errors }, { status: 400 })

  const r = await issueInvoice(id, g.user.id)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 409 })
  return NextResponse.json({ id, number: r.number })
}
