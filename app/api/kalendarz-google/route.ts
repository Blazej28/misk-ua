import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess, requireUser } from '@/lib/auth/company-access'
import { companyInboxAddress } from '@/lib/email/inbound'
import { whenLabel } from '@/lib/gcal/core'
import { googleConfigured } from '@/lib/gcal/google'
import {
  calendarErrorText,
  eventsBetween,
  getConnection,
  LOCALE,
  removeConnection,
  TZ,
  updateBookingSettings,
} from '@/lib/gcal/store'
import { GT } from '@/lib/gcal/texts'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireMiskInbox } from '@/lib/mail/misk-inbox'

export const dynamic = 'force-dynamic'

const noStore = { headers: { 'Cache-Control': 'no-store' } }
const dayPlus = (days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(Date.now() + days * 86400000),
  )

async function guard() {
  const g = await requireUser()
  if (g.error) return g
  if (g.user.previewBy) return { error: jsonError(403, GT.errPreview) }
  return g
}

/**
 * GET /api/kalendarz-google?company_id= — stan połączenia osoby, najbliższe 7 dni z kalendarza
 * i ustawienie wizyt z maili rezerwacji (z adresem MiSK wybranej firmy).
 */
export async function GET(request: NextRequest) {
  const g = await guard()
  if (g.error) return g.error
  const configured = googleConfigured()
  const c = await getConnection(g.user.id).catch(() => null)
  if (!c) return NextResponse.json({ configured, connected: false }, noStore)
  // karta na liście Integracji: bez pytania Google o wydarzenia
  if (request.nextUrl.searchParams.get('light') === '1')
    return NextResponse.json({ configured, connected: true, email: c.email, error: c.last_error }, noStore)
  const companyId = request.nextUrl.searchParams.get('company_id')
  const bookingCompanyId = c.booking_company_id ? String(c.booking_company_id) : null
  let bookingCompanyName: string | null = null
  if (bookingCompanyId) {
    const { data } = await createServiceRoleClient()
      .from('companies')
      .select('name')
      .eq('id', bookingCompanyId)
      .maybeSingle()
    bookingCompanyName = (data?.name as string | undefined) ?? null
  }
  let inboxAddress: string | null = null
  if (companyId) {
    const a = await requireCompanyAccess(companyId, { write: false })
    if (!a.error) inboxAddress = await companyInboxAddress(companyId).catch(() => null)
  }
  let events: { id: string | null; title: string; when: string; location: string | null; link: string | null }[] = []
  let error: string | null = c.last_error
  let code: string | null = c.last_error ? 'expired' : null
  try {
    const list = await eventsBetween(c, dayPlus(0), dayPlus(6))
    events = list.slice(0, 60).map(e => ({
      id: e.id ?? null,
      title: e.summary || '—',
      when: whenLabel(e, TZ, LOCALE, GT.allDay),
      location: e.location ?? null,
      link: e.htmlLink ?? null,
    }))
    error = null
    code = null
  } catch (e) {
    const t = calendarErrorText(e)
    error = t.error
    code = t.code
  }
  return NextResponse.json(
    {
      configured,
      connected: true,
      email: c.email,
      error,
      code,
      events,
      booking: { companyId: bookingCompanyId, companyName: bookingCompanyName, auto: c.booking_auto },
      inboxAddress,
    },
    noStore,
  )
}

/** PATCH { company_id: string | null, auto: boolean } — maile rezerwacji z tej firmy wpisują się do kalendarza osoby. */
export async function PATCH(request: NextRequest) {
  const g = await guard()
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { company_id?: unknown; auto?: unknown }
  const companyId = typeof body.company_id === 'string' && body.company_id ? body.company_id : null
  if (companyId) {
    // Maile rezerwacji pochodzą ze skrzynki MiSK firmy: tylko osoba z dostępem do tej skrzynki (G-2, przegląd 15.12)
    // Ustawienie własnego kalendarza osoby, nie dane firmy – wystarczy odczyt skrzynki
    const a = await requireMiskInbox(companyId, { write: false })
    if (a.error) return a.error
  }
  const c = await getConnection(g.user.id)
  if (!c) return jsonError(404, GT.notConnected)
  await updateBookingSettings(g.user.id, { companyId, auto: body.auto !== false })
  return NextResponse.json({ ok: true }, noStore)
}

/** DELETE — odłącza Kalendarz Google osoby (cofa zgodę w Google). */
export async function DELETE() {
  const g = await guard()
  if (g.error) return g.error
  await removeConnection(g.user.id)
  return NextResponse.json({ ok: true }, noStore)
}
