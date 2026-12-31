import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { listOverlaps, scanCompany, setOverlapStatus } from '@/lib/hr/person-overlap/server'
import type { PersonKind } from '@/lib/hr/person-overlap/core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const UUID = /^[0-9a-f-]{36}$/i
const canHr = (perms: string[], superAdmin: boolean) => superAdmin || perms.includes('hr')
const canDecide = (perms: string[], superAdmin: boolean) =>
  superAdmin || perms.includes('hr') || perms.includes('invoices')

/**
 * GET /api/hr/person-overlaps?companyId=…  – ta sama osoba w Kadrach i na fakturach (strona w Kadrach, uprawnienie Kadry);
 *   &includeOk=1 – także oznaczone „to w porządku”
 *   &invoiceId=… – ostrzeżenie przy jednej fakturze (Zakupy, „Zapłać”): tylko osoba i rodzaj umowy, bez kwot z Kadr
 *   &personKind=attendance|employee&personId=… – przy karcie osoby w Kadrach
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const invoiceId = sp.get('invoiceId')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  const { access } = g
  try {
    if (invoiceId) {
      if (!UUID.test(invoiceId)) return NextResponse.json({ error: 'Zła faktura' }, { status: 400 })
      const rows = await listOverlaps(companyId!, { invoiceId })
      return NextResponse.json({
        overlaps: rows.map(r => ({
          id: r.id,
          person_label: r.person_label,
          contract_type: r.contract_type,
          match_kinds: r.match_kinds,
          strength: r.strength,
          person_kind: r.person_kind,
          person_id: r.person_id,
        })),
        canDecide: canDecide(access.permissions, access.isSuperAdmin),
      })
    }
    if (!canHr(access.permissions, access.isSuperAdmin))
      return NextResponse.json({ error: 'Brak uprawnienia Kadry' }, { status: 403 })
    const personKind = sp.get('personKind') as PersonKind | null
    const personId = sp.get('personId')
    if (personId && (!UUID.test(personId) || (personKind !== 'attendance' && personKind !== 'employee')))
      return NextResponse.json({ error: 'Zła osoba' }, { status: 400 })
    const overlaps = await listOverlaps(companyId!, {
      includeOk: sp.get('includeOk') === '1',
      ...(personId && { person: { kind: personKind!, id: personId } }),
    })
    return NextResponse.json({ overlaps, canDecide: true })
  } catch (e) {
    const msg = (e as Error).message
    // Przed migracją 281 tabeli jeszcze nie ma – bez ostrzeżeń, bez błędu na ekranie
    if (/person_overlaps|does not exist|schema cache/i.test(msg))
      return NextResponse.json({ overlaps: [], canDecide: false })
    return NextResponse.json({ error: safeErrorText(msg) }, { status: safeErrorStatus(msg) })
  }
}

/**
 * POST /api/hr/person-overlaps
 *   { companyId, action: 'ok', id, note } – „To w porządku – inna usługa” (nie ostrzegaj ponownie)
 *   { companyId, action: 'reopen', id }  – przywróć ostrzeżenie
 *   { companyId, action: 'scan' }        – „Sprawdź teraz”: pełne sprawdzenie wszystkich faktur i Kadr
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    companyId?: string
    action?: string
    id?: string
    note?: string
  }
  // Zapis (skan, „to w porządku”): bez roli „Tylko podgląd” i zawieszonego biura (audyt C2-04, B-03)
  const g = await requireCompanyAccess(body.companyId, { write: true })
  if (g.error) return g.error
  const { access } = g
  if (!canDecide(access.permissions, access.isSuperAdmin))
    return NextResponse.json({ error: 'Brak uprawnienia' }, { status: 403 })
  try {
    if (body.action === 'scan') {
      const r = await scanCompany(body.companyId!, { full: true, deadline: Date.now() + 45_000 })
      return NextResponse.json({ ok: true, ...r })
    }
    if ((body.action === 'ok' || body.action === 'reopen') && body.id && UUID.test(body.id)) {
      const by = access.previewBy ?? access.user
      const done = await setOverlapStatus(
        body.companyId!,
        body.id,
        body.action === 'ok' ? 'ok' : 'open',
        { id: by.id, name: by.name || by.email },
        body.note,
      )
      return done ? NextResponse.json({ ok: true }) : apiError(404, 'not_found')
    }
    return apiError(400, 'unknown_action')
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
