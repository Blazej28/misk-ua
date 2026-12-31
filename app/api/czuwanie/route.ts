import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { accountantCompanyIds, canAccessCompany, requireUser } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { askClientText, shiftMonth, type CzuwanieKind } from '@/lib/czuwanie/core'
import { czuwanieAlerts, defaultCzuwanieMonth, todayPl } from '@/lib/czuwanie/server'
import { proposalsOffFor, setProposalsOff } from '@/lib/modules/server'
import { sendBroadcast } from '@/lib/office/broadcast-server'
import { DEFAULT_BROADCAST_ROLES } from '@/lib/office/broadcast-core'
import { monthLabelPl } from '@/lib/ksef/booking-month'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * GET /api/czuwanie?company_id=…&month=RRRR-MM – „MiSKa czuwa”: brakujące albo wyraźnie rzadsze faktury
 * dla stałych odbiorców (lib/czuwanie/core.ts; od 19.12.2026 tylko sprzedaż). Bez month: do 20. dnia poprzedni miesiąc,
 * a z for=client (Panel klienta) najpierw bieżący miesiąc („już 10., a faktury dla stałego odbiorcy nie ma”),
 * a gdy w nim nic nie umknęło – do 20. dnia jeszcze poprzedni.
 * GET ?company_id=…&settings=1 – tylko { off }: czy ta osoba schowała propozycje u siebie (Ustawienia programu → „Mój program”).
 */
export async function GET(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id') ?? ''
  if (!(await canAccessCompany(u.user, companyId, { view: 'accounting' }))) return apiError(403, 'company_forbidden')
  const off = (await proposalsOffFor(u.user.id)).has(companyId)
  if (sp.get('settings')) return NextResponse.json({ off })
  const today = todayPl()
  const fixed = MONTH_RE.test(sp.get('month') ?? '') ? sp.get('month')! : null
  const forClient = sp.get('for') === 'client'
  let month = fixed ?? (forClient ? today.slice(0, 7) : defaultCzuwanieMonth(today))
  try {
    if (off) return NextResponse.json({ month, alerts: [], accountant: false })
    const db = createServiceRoleClient()
    let all = await czuwanieAlerts(db, [companyId], month, today)
    if (!fixed && forClient && !all.get(companyId)?.length && Number(today.slice(8, 10)) <= 20) {
      month = shiftMonth(month, -1)
      all = await czuwanieAlerts(db, [companyId], month, today)
    }
    const accountant = (await accountantCompanyIds(u.user.id)).includes(companyId)
    return NextResponse.json({ month, alerts: all.get(companyId) ?? [], accountant })
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}

/**
 * POST /api/czuwanie
 *  { action: 'dismiss', company_id, kind, key, name, month, always } – „To w porządku” (ten miesiąc)
 *    albo „Nie pokazuj więcej” (always: true, np. koniec współpracy),
 *  { action: 'restore', company_id, kind, key, month, always } – cofa powyższe („Cofnij”),
 *  { action: 'settings', company_id, off } – chowa albo pokazuje propozycje tylko tej osobie,
 *  { action: 'ask', company_id, month } – księgowa pyta klienta w Wiadomościach (i e-mailem), czy coś się zmieniło.
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(body.company_id ?? '')
  const month = String(body.month ?? '')
  if (body.action !== 'settings' && !MONTH_RE.test(month)) return apiError(400, 'invalid_month')
  const db = createServiceRoleClient()
  // Własny widok może zmienić każdy, kto widzi propozycje (także rola „Tylko podgląd”)
  if (body.action === 'settings' && !(await canAccessCompany(u.user, companyId, { view: 'accounting' })))
    return apiError(403, 'company_forbidden')
  if (body.action === 'settings') {
    if (typeof body.off !== 'boolean') return apiError(400, 'unknown_action')
    if (u.user.previewBy) return apiError(403, 'company_forbidden')
    const r = await setProposalsOff(companyId, u.user.id, body.off)
    if (r.error) return NextResponse.json({ error: safeErrorText(r.error) }, { status: safeErrorStatus(r.error) })
    // Superadmin spoza firmy nie ma w niej swoich ustawień
    if (!r.found) return apiError(403, 'company_forbidden')
    return NextResponse.json({ ok: true, off: body.off })
  }

  if (!(await canAccessCompany(u.user, companyId, { view: 'accounting', write: true })))
    return apiError(403, 'company_forbidden')

  if (body.action === 'dismiss' || body.action === 'restore') {
    const kind = body.kind === 'sale' || body.kind === 'cost' ? (body.kind as CzuwanieKind) : null
    const name = String(body.name ?? '').slice(0, 300)
    const key = String(body.key ?? '')
    if (!kind || !/^(nip:\d{8,14}|nazwa:.{1,200})$/.test(key))
      return NextResponse.json({ error: 'Nieprawidłowy alert' }, { status: 400 })
    if (body.action === 'restore') {
      const { error } = await db
        .from('czuwanie_dismissed')
        .delete()
        .match({
          company_id: companyId,
          kind,
          counterparty_key: key.slice(0, 300),
          month: body.always ? '*' : month,
        })
      if (error)
        return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
      return NextResponse.json({ ok: true })
    }
    const { error } = await db.from('czuwanie_dismissed').upsert(
      {
        company_id: companyId,
        kind,
        counterparty_key: key.slice(0, 300),
        counterparty_name: name || null,
        month: body.always ? '*' : month,
        reason: body.always ? 'nie pokazuj więcej' : 'w porządku',
        created_by: u.user.id,
      },
      { onConflict: 'company_id,kind,counterparty_key,month' },
    )
    if (error)
      return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'ask') {
    if (!(await accountantCompanyIds(u.user.id)).includes(companyId))
      return NextResponse.json({ error: 'Pytanie do klienta wysyła księgowa firmy' }, { status: 403 })
    const alerts = (await czuwanieAlerts(db, [companyId], month, todayPl())).get(companyId) ?? []
    if (!alerts.length) return NextResponse.json({ error: 'Nie ma o co pytać – brak alertów' }, { status: 400 })
    const { subject, body: text } = askClientText(alerts, monthLabelPl(`${month}-01`))
    try {
      const res = await sendBroadcast(
        u.user,
        { subject, body: text, companyIds: [companyId], roles: DEFAULT_BROADCAST_ROLES, sendEmail: true },
        [],
      )
      if (res.skippedDuplicate.length)
        return NextResponse.json({ error: 'To pytanie wysłano już w ciągu ostatnich 7 dni' }, { status: 409 })
      if (res.noRecipients.length)
        return NextResponse.json({ error: 'Firma nie ma właściciela ani administratora w aplikacji' }, { status: 400 })
      if (!res.sent) return NextResponse.json({ error: 'Nie udało się wysłać pytania' }, { status: 500 })
      return NextResponse.json({ ok: true, emails: res.emails })
    } catch (e) {
      return NextResponse.json(
        { error: safeErrorText((e as Error).message) },
        { status: safeErrorStatus((e as Error).message) },
      )
    }
  }
  return apiError(400, 'unknown_action')
}
