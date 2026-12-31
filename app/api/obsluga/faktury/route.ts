import { NextRequest, NextResponse } from 'next/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { preparePackageInvoices } from '@/lib/service-panel/packages'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** POST /api/obsluga/faktury { month } – szkice faktur Goldfish za pakiety w miesiącu. */
export async function POST(request: NextRequest) {
  const g = await requireServiceAccess()
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { month?: string }
  try {
    const r = await preparePackageInvoices(String(body.month ?? ''), g.user.id)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
    return NextResponse.json(r)
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
