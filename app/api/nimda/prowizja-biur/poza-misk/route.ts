import { NextRequest, NextResponse } from 'next/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import {
  outsideAccountingOverview,
  scanOutsideAccountingInvoices,
  setOutsideAccountingStatus,
} from '@/lib/office-commission/outside-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET ?status=new|all – faktury zakupu firm w MiSK za usługi księgowe wystawione poza programem (od 17.12.2026). */
export async function GET(request: NextRequest) {
  const a = await requireServiceAccess()
  if (a.error) return a.error
  try {
    const status = request.nextUrl.searchParams.get('status') === 'all' ? 'all' : 'new'
    return NextResponse.json(
      { rows: await outsideAccountingOverview(status) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** POST – sprawdź teraz wszystkie zakupy od 17.12.2026 (cron codziennie sprawdza ostatnie dni). */
export async function POST() {
  const a = await requireServiceAccess()
  if (a.error) return a.error
  const r = await scanOutsideAccountingInvoices({ deadline: Date.now() + 45_000 })
  return NextResponse.json(r, { status: r.error ? 500 : 200 })
}

/** PATCH { id, status: new|explained|ignored, note? } – wyjaśnione z biurem / pomiń. */
export async function PATCH(request: NextRequest) {
  const a = await requireServiceAccess()
  if (a.error) return a.error
  const b = await request.json().catch(() => ({}))
  if (typeof b.id !== 'string' || typeof b.status !== 'string')
    return NextResponse.json({ error: 'Brak wpisu' }, { status: 400 })
  const err = await setOutsideAccountingStatus(b.id, b.status, typeof b.note === 'string' ? b.note : null)
  if (err) return NextResponse.json({ error: err }, { status: 400 })
  return NextResponse.json({ ok: true })
}
