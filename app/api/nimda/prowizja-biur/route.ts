import { NextRequest, NextResponse } from 'next/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { cleanOfficeCommissionSettings } from '@/lib/office-commission/core'
import {
  adminSetOffice,
  adminSuspendOffice,
  getOfficeCommissionSettings,
  OFFICE_STATUSES,
  officeCommissionOverview,
  saveOfficeCommissionSettings,
  syncOfficeCommissions,
} from '@/lib/office-commission/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET – panel superadmina „Prowizja od biur”: ustawienia, biura, ostatnie prowizje. */
export async function GET() {
  const a = await requireServiceAccess()
  if (a.error) return a.error
  try {
    return NextResponse.json(await officeCommissionOverview(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** PUT – ustawienia ogólne (włączone, procent, data startu, stawka VAT faktury prowizyjnej). */
export async function PUT(request: NextRequest) {
  const a = await requireServiceAccess()
  if (a.error) return a.error
  const b = await request.json().catch(() => ({}))
  const current = await getOfficeCommissionSettings()
  const s = cleanOfficeCommissionSettings({ vatRate: current.vatRate, ...b }, current)
  if ('error' in s) return NextResponse.json({ error: s.error }, { status: 400 })
  const err = await saveOfficeCommissionSettings(s)
  if (err) return NextResponse.json({ error: err }, { status: 500 })
  return NextResponse.json({ ok: true, settings: s })
}

/**
 * PATCH { companyId | nip, enabled, pct } – biuro objęte prowizją i jego procent (puste = ogólny).
 * PATCH { companyId, suspend: true|false, reason? } – zawieszenie biura (podgląd bez zmian danych) i przywrócenie.
 */
export async function PATCH(request: NextRequest) {
  const a = await requireServiceAccess()
  if (a.error) return a.error
  const b = await request.json().catch(() => ({}))
  if (typeof b.suspend === 'boolean') {
    if (typeof b.companyId !== 'string' || !b.companyId)
      return NextResponse.json({ error: 'Brak biura' }, { status: 400 })
    const err = await adminSuspendOffice({
      companyId: b.companyId,
      suspend: b.suspend,
      reason: typeof b.reason === 'string' ? b.reason.slice(0, 300) : null,
      userId: a.user.id,
    })
    if (err) return NextResponse.json({ error: err }, { status: 400 })
    return NextResponse.json({ ok: true })
  }
  let pct: number | null | undefined
  if ('pct' in b) {
    if (b.pct === null || b.pct === '') pct = null
    else {
      const n = Number(String(b.pct).replace(',', '.'))
      if (!Number.isFinite(n) || n < 0 || n > 100)
        return NextResponse.json({ error: 'Procent musi być liczbą od 0 do 100' }, { status: 400 })
      pct = Math.round(n * 100) / 100
    }
  }
  if (b.status !== undefined && !OFFICE_STATUSES.includes(b.status))
    return NextResponse.json({ error: 'Zły status biura' }, { status: 400 })
  const err = await adminSetOffice({
    status: b.status,
    statusNote: typeof b.statusNote === 'string' ? b.statusNote.slice(0, 300) : undefined,
    userId: a.user.id,
    companyId: typeof b.companyId === 'string' ? b.companyId : undefined,
    nip: typeof b.nip === 'string' ? b.nip : undefined,
    enabled: typeof b.enabled === 'boolean' ? b.enabled : undefined,
    pct,
  })
  if (err) return NextResponse.json({ error: err }, { status: 400 })
  return NextResponse.json({ ok: true })
}

/** POST – przelicz teraz (to samo robi codzienny cron): zaległe faktury biur, ponowienia, anulowane. */
export async function POST() {
  const a = await requireServiceAccess()
  if (a.error) return a.error
  return NextResponse.json(await syncOfficeCommissions(Date.now() + 45_000))
}
