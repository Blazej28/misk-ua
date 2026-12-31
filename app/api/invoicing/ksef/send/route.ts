import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { sendInvoicesToKsef } from '@/lib/ksef/send-invoices'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST /api/invoicing/ksef/send — body: { company_id, invoice_ids: string[] } (do 25 naraz). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { company_id?: string; invoice_ids?: string[] }
  const g = await guardCompany(body.company_id, 'ksef', undefined, undefined, true)
  if (g.error) return g.error
  const ids = Array.isArray(body.invoice_ids) ? [...new Set(body.invoice_ids.map(String))] : []
  if (!ids.length) return NextResponse.json({ error: 'Nie wybrano faktur' }, { status: 400 })
  if (ids.length > 25) return NextResponse.json({ error: 'Naraz można wysłać do 25 faktur' }, { status: 400 })
  try {
    const results = await sendInvoicesToKsef(body.company_id!, ids, { actorUserId: g.user.id })
    return NextResponse.json({ results })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
