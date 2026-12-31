import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'
import { createInspection, isMissingTable, listInspections, templateOf, validPeriod } from '@/lib/inspections/store'
import { IS, TEMPLATES } from '@/lib/inspections/texts'

export const dynamic = 'force-dynamic'

/** GET /api/kontrole?company_id – kontrole firmy (Moje dokumenty → „Kontrola z urzędu”) i lista szablonów. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  const r = await listInspections(createServiceRoleClient(), companyId!)
  const canEdit = g.access.isSuperAdmin || g.access.permissions.includes('documents')
  if (r.error)
    return NextResponse.json({
      inspections: [],
      templates: TEMPLATES,
      canEdit,
      ready: false,
      message: isMissingTable(r.error) ? IS.missingTable : safeErrorText(r.error),
    })
  return NextResponse.json({ inspections: r.rows, templates: TEMPLATES, canEdit, ready: true })
}

/**
 * POST /api/kontrole { company_id, kind, from, to, title?, authority?, deadline?, notice_document_id?,
 * notice_summary?, extra?, only_items? } – zakłada kontrolę (ta sama niezakończona → zwraca istniejącą).
 */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'documents', write: true })
  if (g.error) return g.error
  if (g.access.previewBy) return jsonError(403, IS.noAccess)
  const kind = typeof b.kind === 'string' ? b.kind : ''
  if (!templateOf(kind)) return jsonError(400, IS.badKind)
  const period = validPeriod(b.from, b.to)
  if (!period) return jsonError(400, IS.badPeriod)
  const db = createServiceRoleClient()
  let noticeId =
    typeof b.notice_document_id === 'string' && /^[0-9a-f-]{36}$/i.test(b.notice_document_id)
      ? b.notice_document_id
      : null
  if (noticeId) {
    const { data } = await db
      .from('documents')
      .select('id')
      .eq('id', noticeId)
      .eq('company_id', companyId!)
      .maybeSingle()
    if (!data) noticeId = null
  }
  const r = await createInspection(db, {
    companyId: companyId!,
    kind,
    title: typeof b.title === 'string' ? b.title : null,
    authority: typeof b.authority === 'string' ? b.authority : null,
    from: period.from,
    to: period.to,
    deadline: typeof b.deadline === 'string' ? b.deadline : null,
    noticeDocumentId: noticeId,
    noticeSummary: typeof b.notice_summary === 'string' ? b.notice_summary : null,
    extra: b.extra,
    onlyItems: Array.isArray(b.only_items) ? b.only_items.filter((x): x is string => typeof x === 'string') : null,
    source: noticeId || b.notice_summary ? 'notice' : 'form',
    createdBy: g.access.user.id,
  })
  if (r.error)
    return jsonError(
      isMissingTable(r.error) ? 503 : 500,
      isMissingTable(r.error) ? IS.missingTable : safeErrorText(r.error),
    )
  return NextResponse.json({ inspection: r.row, duplicate: !!r.duplicate })
}
