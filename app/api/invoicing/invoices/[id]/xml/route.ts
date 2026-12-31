import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { getInvoiceXml } from '@/lib/invoicing/invoice-xml'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'

/**
 * GET /api/invoicing/invoices/[id]/xml — plik XML FA(3).
 * ?check=1 zwraca tylko wynik sprawdzenia (JSON), bez pliku.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id)
  if (g.error) return g.error

  const r = await getInvoiceXml(id)
  const check = request.nextUrl.searchParams.get('check') === '1'
  if ('errors' in r) {
    return NextResponse.json({ ok: false, error: r.errors[0], errors: r.errors }, { status: check ? 200 : 400 })
  }
  if (check) return NextResponse.json({ ok: true, errors: [] })
  const name = `${(r.number ?? 'faktura').replace(/[^\w.-]+/g, '_')}.xml`
  return new NextResponse(r.xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
    },
  })
}
