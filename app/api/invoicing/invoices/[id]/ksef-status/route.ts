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
  if (!inv) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  const g = await guardCompany(inv.company_id, 'invoices')
  if (g.error) return g.error
  return NextResponse.json(await refreshKsefStatus(id))
}
