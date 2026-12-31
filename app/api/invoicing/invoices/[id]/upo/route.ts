import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/invoices/[id]/upo — urzędowe poświadczenie odbioru (XML). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id)
  if (g.error) return g.error
  const upo = inv.ksef_upo as string | null
  if (!upo) return NextResponse.json({ error: 'UPO nie jest jeszcze dostępne' }, { status: 404 })
  const name = `UPO_${String(inv.ksef_number ?? inv.number ?? id).replace(/[^\w.-]+/g, '_')}.xml`
  return new NextResponse(upo, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
    },
  })
}
