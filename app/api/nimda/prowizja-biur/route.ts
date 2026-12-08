import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { cleanOfficeCommissionSettings } from '@/lib/office-commission/core'
import {
  adminSetOffice,
  getOfficeCommissionSettings,
  officeCommissionOverview,
  saveOfficeCommissionSettings,
  syncOfficeCommissions,
} from '@/lib/office-commission/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET – panel superadmina „Prowizja od biur”: ustawienia, biura, ostatnie prowizje. */
export async function GET() {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  try {
    return NextResponse.json(await officeCommissionOverview(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

/** PUT – ustawienia ogólne (włączone, procent, data startu, stawka VAT faktury prowizyjnej). */
export async function PUT(request: NextRequest) {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  const b = await request.json().catch(() => ({}))
  const current = await getOfficeCommissionSettings()
  const s = cleanOfficeCommissionSettings({ vatRate: current.vatRate, ...b }, current)
  if ('error' in s) return NextResponse.json({ error: s.error }, { status: 400 })
  const err = await saveOfficeCommissionSettings(s)
  if (err) return NextResponse.json({ error: err }, { status: 500 })
  return NextResponse.json({ ok: true, settings: s })
}

/** PATCH { companyId | nip, enabled, pct } – biuro objęte prowizją i jego procent (puste = ogólny). */
export async function PATCH(request: NextRequest) {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  const b = await request.json().catch(() => ({}))
  let pct: number | null | undefined
  if ('pct' in b) {
    if (b.pct === null || b.pct === '') pct = null
    else {
      const n = Number(String(b.pct).replace(',', '.'))
      if (!Number.isFinite(n) || n < 0 || n > 100) return NextResponse.json({ error: 'Procent musi być liczbą od 0 do 100' }, { status: 400 })
      pct = Math.round(n * 100) / 100
    }
  }
  const err = await adminSetOffice({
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
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  return NextResponse.json(await syncOfficeCommissions(Date.now() + 45_000))
}
