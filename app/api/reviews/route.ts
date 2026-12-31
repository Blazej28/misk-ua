import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isCompanyAccountant } from '@/lib/braki/server'
import { officeStaff } from '@/lib/office/server'
import { REVIEW_SOURCES } from '@/lib/reviews/core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const COLS =
  'id, company_id, source, source_id, label, requested_by, reviewer_id, status, request_note, note, created_at, decided_at'

/** GET /api/reviews?company_id&source – prośby o sprawdzenie plików firmy + osoby z biura do wyboru. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const source = sp.get('source') ?? ''
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!(await isCompanyAccountant(g.access.user, companyId!)))
    return NextResponse.json({ reviews: [], staff: [], me: g.access.user.id })
  const db = createServiceRoleClient()
  let q = db.from('doc_reviews').select(COLS).eq('company_id', companyId!).order('created_at').limit(500)
  if (source) q = q.eq('source', source)
  const [{ data, error }, staff] = await Promise.all([q, officeStaff([companyId!])])
  if (error) return NextResponse.json({ reviews: [], staff, me: g.access.user.id, ready: false })
  return NextResponse.json({ reviews: data ?? [], staff, me: g.access.user.id })
}

/**
 * POST { action: 'request', company_id, source, source_id, label, reviewer_id, note? }
 * POST { action: 'decide', company_id, id, status: 'approved' | 'changes', note? }
 * POST { action: 'cancel', company_id, id }
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(body.company_id ?? '')
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  const me = g.access.user.id
  if (!(await isCompanyAccountant(g.access.user, companyId)))
    return NextResponse.json({ error: 'Sprawdzanie plików jest dla biura' }, { status: 403 })
  const db = createServiceRoleClient()

  if (body.action === 'request') {
    const source = String(body.source ?? '')
    if (!(REVIEW_SOURCES as readonly string[]).includes(source))
      return NextResponse.json({ error: 'Nieznany rodzaj pliku' }, { status: 400 })
    const reviewer = String(body.reviewer_id ?? '')
    if (!reviewer || reviewer === me)
      return NextResponse.json({ error: 'Wybierz inną osobę do sprawdzenia' }, { status: 400 })
    const staff = await officeStaff([companyId])
    if (!staff.some(s => s.id === reviewer))
      return NextResponse.json({ error: 'Ta osoba nie ma dostępu do firmy' }, { status: 400 })
    const { error } = await db.from('doc_reviews').insert({
      company_id: companyId,
      source,
      source_id: String(body.source_id ?? ''),
      label: String(body.label ?? '').slice(0, 200) || source,
      requested_by: me,
      reviewer_id: reviewer,
      request_note: body.note ? String(body.note).slice(0, 1000) : null,
    })
    if (error)
      return NextResponse.json(
        {
          error: /duplicate|unique/i.test(error.message)
            ? 'Ten plik już czeka na sprawdzenie'
            : safeErrorText(error.message),
        },
        { status: /duplicate|unique/i.test(error.message) ? 409 : 500 },
      )
    return NextResponse.json({ ok: true })
  }

  const id = String(body.id ?? '')
  const { data: r } = await db
    .from('doc_reviews')
    .select('id, requested_by, reviewer_id, status')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!r) return apiError(404, 'request_not_found')

  if (body.action === 'decide') {
    const status = String(body.status ?? '')
    if (status !== 'approved' && status !== 'changes')
      return NextResponse.json({ error: 'Nieznana decyzja' }, { status: 400 })
    if (r.reviewer_id !== me) return NextResponse.json({ error: 'Plik sprawdza wskazana osoba' }, { status: 403 })
    if (r.status !== 'requested') return NextResponse.json({ error: 'Ta prośba jest już zamknięta' }, { status: 409 })
    const note = body.note ? String(body.note).slice(0, 1000) : null
    if (status === 'changes' && !note) return NextResponse.json({ error: 'Napisz, co poprawić' }, { status: 400 })
    const { error } = await db
      .from('doc_reviews')
      .update({ status, note, decided_at: new Date().toISOString() })
      .eq('id', id)
    if (error)
      return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'cancel') {
    if (r.requested_by !== me) return NextResponse.json({ error: 'Odwołać może osoba, która prosiła' }, { status: 403 })
    const { error } = await db.from('doc_reviews').update({ status: 'cancelled' }).eq('id', id)
    if (error)
      return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
    return NextResponse.json({ ok: true })
  }
  return apiError(400, 'unknown_action')
}
