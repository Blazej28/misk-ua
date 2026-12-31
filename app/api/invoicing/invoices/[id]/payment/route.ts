import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { markPaid } from '@/lib/invoicing/payments'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'

/** POST /api/invoicing/invoices/[id]/payment — body { paid: boolean }. Działa też dla faktur już w KSeF. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { paid?: boolean }
  try {
    await markPaid({ source: 'app', id }, !!body.paid, g.user.id)
  } catch (e) {
    return dbError((e as Error).message)
  }
  return NextResponse.json({ ok: true })
}
