import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { cleanInspectionInput, isSubjectKind, isSupervision, type QualifiedOperator } from '@/lib/equipment/core'
import {
  createInspection,
  deleteInspection,
  listInspections,
  listSubjects,
  qualifiedOperators,
  updateInspection,
} from '@/lib/equipment/store'
import { ET, TYPICAL_MONTHS } from '@/lib/equipment/texts'

export const dynamic = 'force-dynamic'
const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Badania i dozór sprzętu (Firma → „Badania sprzętu”, karta pojazdu, karta narzędzia). Obszar „Flota” (jak Pojazdy i Leasingi).
 * GET ?company_id[&subject_kind&subject_id] – badania (całej firmy albo jednego sprzętu), sprzęt do wyboru
 *   i uprawnieni operatorzy przy badaniach UDT.
 * POST { company_id, subject_kind, subject_id | subject_name, kind, device_category, registry_number, inspector,
 *   last_date, due_date, notes, document_id? } – nowe badanie. PATCH { …, id } – zmiana. DELETE ?company_id&id.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'fleet' })
  if (g.error) return g.error
  const kind = sp.get('subject_kind')
  const id = sp.get('subject_id')
  const subject = isSubjectKind(kind) && id && UUID.test(id) ? { kind, id } : null
  const db = createServiceRoleClient()
  try {
    const [inspections, subjects] = await Promise.all([
      listInspections(db, companyId!, subject),
      listSubjects(db, companyId!),
    ])
    // uprawnieni operatorzy – raz na rodzaj urządzenia i sprzęt (badania UDT)
    const operators: Record<string, QualifiedOperator[]> = {}
    const cache = new Map<string, QualifiedOperator[]>()
    for (const i of inspections.filter(x => isSupervision(x.kind))) {
      const key = `${i.deviceCategory ?? ''}|${i.subjectName}`
      if (!cache.has(key)) cache.set(key, await qualifiedOperators(db, companyId!, i.deviceCategory, i.subjectName))
      operators[i.id] = cache.get(key)!
    }
    return NextResponse.json({ inspections, subjects, operators }, NO_STORE)
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

async function documentOf(companyId: string, v: unknown): Promise<string | null | 'bad' | undefined> {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  if (typeof v !== 'string' || !UUID.test(v)) return 'bad'
  const { data } = await createServiceRoleClient()
    .from('documents')
    .select('id')
    .eq('id', v)
    .eq('company_id', companyId)
    .maybeSingle()
  return data ? String(data.id) : 'bad'
}

async function guardWrite(body: Record<string, unknown> | null) {
  const companyId = typeof body?.company_id === 'string' ? body.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'fleet', write: true })
  if (g.error) return { error: g.error }
  if (g.access.previewBy ?? g.access.user.previewBy) return { error: jsonError(403, ET.preview) }
  return { companyId: companyId!, userId: g.access.user.id as string }
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const g = await guardWrite(body)
  if (g.error) return g.error
  const c = cleanInspectionInput(body ?? {}, TYPICAL_MONTHS)
  if (!c.ok) return jsonError(400, c.error === 'subject' ? ET.errSubject : ET.errDates)
  const doc = await documentOf(g.companyId, body?.document_id)
  if (doc === 'bad') return jsonError(400, ET.badId)
  try {
    const r = await createInspection(createServiceRoleClient(), {
      companyId: g.companyId,
      input: c.value,
      documentId: doc ?? null,
      createdBy: g.userId,
    })
    if (r === 'bad_subject') return jsonError(400, ET.errSubject)
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const g = await guardWrite(body)
  if (g.error) return g.error
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!UUID.test(id)) return jsonError(400, ET.badId)
  const c = cleanInspectionInput(body ?? {}, TYPICAL_MONTHS)
  if (!c.ok) return jsonError(400, c.error === 'subject' ? ET.errSubject : ET.errDates)
  const doc = await documentOf(g.companyId, body?.document_id)
  if (doc === 'bad') return jsonError(400, ET.badId)
  try {
    const r = await updateInspection(createServiceRoleClient(), g.companyId, id, c.value, {
      documentId: doc,
      userId: g.userId,
    })
    if (r === 'not_found') return jsonError(404, ET.notFound)
    if (r === 'bad_subject') return jsonError(400, ET.errSubject)
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { permission: 'fleet', write: true })
  if (g.error) return g.error
  if (g.access.previewBy ?? g.access.user.previewBy) return jsonError(403, ET.preview)
  const id = sp.get('id') ?? ''
  if (!UUID.test(id)) return jsonError(400, ET.badId)
  try {
    const ok = await deleteInspection(createServiceRoleClient(), companyId!, id)
    if (!ok) return jsonError(404, ET.notFound)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
