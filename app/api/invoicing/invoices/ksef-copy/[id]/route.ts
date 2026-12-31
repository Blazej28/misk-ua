import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { ensureInvoiceXml } from '@/lib/ksef/invoice-xml'
import { ksefXmlToCopy, KsefCopyError } from '@/lib/invoicing/ksef-copy'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/invoicing/invoices/ksef-copy/[id] — dane do „Wystaw ponownie” z faktury sprzedaży
 * pobranej z KSeF (nabywca, pozycje, płatność). Niczego nie zapisuje: edytor robi z nich nowy szkic.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase
    .from('ksef_imported_invoices')
    .select('id, company_id, ksef_number, xml_content, due_date, subject_type, project_id')
    .eq('id', id)
    .maybeSingle()
  if (!inv || inv.subject_type !== 'Subject1') return apiError(404, 'sales_invoice_not_found')
  const g = await guardCompany(inv.company_id)
  if (g.error) return g.error

  let xml: string
  try {
    xml = await ensureInvoiceXml(inv)
  } catch (e) {
    return NextResponse.json(
      { error: `Nie udało się pobrać treści faktury z KSeF: ${safeErrorText((e as Error).message)}` },
      { status: 502 },
    )
  }
  try {
    const copy = ksefXmlToCopy(xml, { dueDate: inv.due_date })
    return NextResponse.json({ copy: { ...copy, project_id: inv.project_id ?? null } })
  } catch (e) {
    if (e instanceof KsefCopyError) return NextResponse.json({ error: safeErrorText(e?.message) }, { status: 400 })
    return NextResponse.json({ error: 'Nie udało się odczytać faktury z KSeF' }, { status: 500 })
  }
}
