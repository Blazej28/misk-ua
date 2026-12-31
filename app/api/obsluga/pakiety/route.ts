import { NextRequest, NextResponse } from 'next/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { getStorageBilling, listPackages, savePackages, saveStorageBilling } from '@/lib/service-panel/packages'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/obsluga/pakiety – cennik pakietów MiSK i dopłata za przestrzeń. */
export async function GET() {
  const g = await requireServiceAccess()
  if (g.error) return g.error
  try {
    const [packages, storage] = await Promise.all([listPackages(), getStorageBilling()])
    return NextResponse.json({ packages, storage }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** PUT /api/obsluga/pakiety { packages: [...], price_month } albo { storage: {...} } – zmiana cennika (cena od miesiąca) albo dopłaty za przestrzeń. */
export async function PUT(request: NextRequest) {
  const g = await requireServiceAccess()
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as {
    packages?: unknown
    price_month?: unknown
    storage?: unknown
  }
  const r = body.storage
    ? await saveStorageBilling(body.storage)
    : await savePackages(body.packages, g.user.id, body.price_month)
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 })
  const [packages, storage] = await Promise.all([listPackages(), getStorageBilling()])
  return NextResponse.json({ packages, storage })
}
