import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { refreshKsefStatus } from '@/lib/ksef/send-invoices'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST /api/invoicing/invoices/[id]/ksef-status — sprawdza status w KSeF i pobiera UPO. */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  return NextResponse.json(await refreshKsefStatus(id))
}
