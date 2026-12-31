import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'
import { isInvoiceSource, sourceIds } from '@/lib/modules/invoice-source'
import { INVOICE_SOURCE_HANDLERS } from '@/lib/modules/invoice-source-server'

export const dynamic = 'force-dynamic'

/** GET ?company_id=&modul=&ids= — nabywca i pozycje faktury z modułu branżowego (np. ze zlecenia serwisowego). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const source = sp.get('modul')
  if (!isInvoiceSource(source)) return NextResponse.json({ error: 'Nieznany moduł' }, { status: 400 })
  const h = INVOICE_SOURCE_HANDLERS[source]
  const g = await requireCompanyAccess(companyId, { view: 'invoices', module: h.module })
  if (g.error) return g.error
  const r = await h.prefill(companyId!, sourceIds(sp.get('ids')))
  if ('error' in r) return NextResponse.json({ error: safeErrorText(r.error) }, { status: 400 })
  return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } })
}
