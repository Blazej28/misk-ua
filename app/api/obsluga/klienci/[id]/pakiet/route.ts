import { NextRequest, NextResponse } from 'next/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { packageHistory, setCompanyPackage } from '@/lib/service-panel/packages'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/obsluga/klienci/:id/pakiet – historia zmian pakietu i faktury Goldfish za pakiet. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireServiceAccess()
  if (g.error) return g.error
  const { id } = await params
  try {
    return NextResponse.json(await packageHistory(id), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** PUT /api/obsluga/klienci/:id/pakiet – „Zmień pakiet” (pakiet, od kiedy, cena, rabat, okres, biuro płaci). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireServiceAccess()
  if (g.error) return g.error
  const { id } = await params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const r = await setCompanyPackage(id, body, g.user.id)
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 })
  return NextResponse.json({ ok: true })
}
