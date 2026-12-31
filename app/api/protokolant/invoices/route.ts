import { NextRequest, NextResponse } from 'next/server'
import { requireWriter } from '@/lib/invoicing/site-protocols-server'
import { clientInvoicesFor } from '@/lib/invoicing/writer-invoices'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET /api/protokolant/invoices?company_id=… — faktury wystawione zleceniodawcy protokolanta (gdy firma to włączyła). */
export async function GET(request: NextRequest) {
  const w = await requireWriter(request.nextUrl.searchParams.get('company_id'))
  if ('error' in w) return w.error
  try {
    return NextResponse.json(
      { invoices: await clientInvoicesFor(w.writer) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    const m = (e as Error).message
    return NextResponse.json({ error: safeErrorText(m) }, { status: safeErrorStatus(m) })
  }
}
