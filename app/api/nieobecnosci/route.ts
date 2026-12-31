import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { addDaysIso, cleanAbsenceInput, isIso } from '@/lib/absences/core'
import { canManageAll, companyPeople, createAbsence, deleteAbsence, listAbsences, userName } from '@/lib/absences/store'
import { AT } from '@/lib/absences/texts'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'
const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }

/**
 * Planowane nieobecności firmy (panel kalendarza, informacja na starcie). Widzi każdy z dostępem do firmy.
 * GET ?company_id&from&to[&people=1] – wpisy zachodzące na okres (+ osoby firmy do formularza).
 * POST { company_id, user_id? | person_name?, from, to?, note? } – nowy wpis (bez user_id i person_name = ja).
 * DELETE ?company_id&id – usuwa (dodający, nieobecny, właściciel/administrator, Kadry).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const g = await requireCompanyAccess(sp.get('company_id'))
  if (g.error) return g.error
  const companyId = sp.get('company_id')!
  const from = isIso(sp.get('from')) ? sp.get('from')! : todayInCountry()
  let to = isIso(sp.get('to')) ? sp.get('to')! : addDaysIso(from, 41)
  if (to < from || to > addDaysIso(from, 400)) to = addDaysIso(from, 41)
  try {
    const db = createServiceRoleClient()
    const viewer = { userId: g.access.user.id, manageAll: canManageAll(g.access) }
    const [absences, people] = await Promise.all([
      listAbsences(db, companyId, from, to, viewer),
      sp.get('people') === '1' ? companyPeople(db, companyId) : Promise.resolve(undefined),
    ])
    return NextResponse.json({ absences, people, me: g.access.user.id }, NO_STORE)
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const g = await requireCompanyAccess(typeof body?.company_id === 'string' ? body.company_id : null, { write: true })
  if (g.error) return g.error
  if (g.access.previewBy ?? g.access.user.previewBy) return jsonError(403, AT.preview)
  const companyId = String(body!.company_id)
  const db = createServiceRoleClient()
  try {
    let userId: string | null = null
    let personName = typeof body?.person_name === 'string' ? body.person_name : ''
    if (typeof body?.user_id === 'string' && body.user_id) {
      const people = await companyPeople(db, companyId)
      const p = people.find(x => x.id === body.user_id)
      if (!p) return jsonError(400, AT.errName)
      userId = p.id
      personName = p.name
    } else if (!personName.trim()) {
      userId = g.access.user.id
      personName = g.access.user.name || (await userName(db, userId))
    }
    // „Tylko podgląd” planuje tylko swoją nieobecność; wpis za inną osobę wymaga prawa edycji (przegląd 15.12, B-10)
    const roles = g.access.roles ?? (g.access.role ? [g.access.role] : [])
    const onlyViewer = !g.access.isSuperAdmin && roles.length > 0 && roles.every(r => r === 'viewer')
    if (userId !== g.access.user.id && onlyViewer)
      return jsonError(403, 'Z dostępem „Tylko podgląd” dodasz tylko swoją nieobecność')
    const c = cleanAbsenceInput({ personName, from: body?.from, to: body?.to, note: body?.note })
    if (!c.ok)
      return jsonError(
        400,
        c.error === 'name'
          ? AT.errName
          : c.error === 'order'
            ? AT.errOrder
            : c.error === 'long'
              ? AT.errLong
              : AT.errDates,
      )
    const r = await createAbsence(db, {
      companyId,
      userId,
      personName: c.personName,
      from: c.from,
      to: c.to,
      note: c.note,
      source: 'form',
      createdBy: g.access.user.id,
    })
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const g = await requireCompanyAccess(sp.get('company_id'), { write: true })
  if (g.error) return g.error
  if (g.access.previewBy ?? g.access.user.previewBy) return jsonError(403, AT.preview)
  const id = sp.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError(400, AT.badId)
  try {
    const r = await deleteAbsence(createServiceRoleClient(), sp.get('company_id')!, id, {
      userId: g.access.user.id,
      manageAll: canManageAll(g.access),
    })
    if (r === 'not_found') return jsonError(404, AT.notFound)
    if (r === 'forbidden') return jsonError(403, AT.noAccess)
    return NextResponse.json({ ok: true, absence: r })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
