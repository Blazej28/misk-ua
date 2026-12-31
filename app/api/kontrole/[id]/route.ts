import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { cleanItemState } from '@/lib/inspections/core'
import {
  TABLE,
  buildView,
  getInspection,
  inspectionSourcesFor,
  updateInspection,
  updateItemState,
} from '@/lib/inspections/store'
import { hiddenHrDocumentIds } from '@/lib/documents/hr-only'
import { IS } from '@/lib/inspections/texts'
import { rowsIn } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/kontrole/[id] – kontrola z pozycjami: co jest w programie (linki), co dołączono, czego brakuje. */
export async function GET(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const db = createServiceRoleClient()
  const row = await getInspection(db, id)
  if (!row) return jsonError(404, IS.notFound)
  const g = await requireCompanyAccess(row.company_id, { view: 'documents' })
  if (g.error) return g.error
  const hidden = await hiddenHrDocumentIds(g.access, row.company_id)
  const view = await buildView(db, row, { allowed: inspectionSourcesFor(g.access), hidden })
  let notice: { id: string; name: string; url: string | null } | null = null
  if (row.notice_document_id && !hidden.has(row.notice_document_id)) {
    const { data } = await db
      .from('documents')
      .select('id, original_file_name, file_name, description, file_url')
      .eq('id', row.notice_document_id)
      .maybeSingle()
    if (data)
      notice = {
        id: String(data.id),
        name: String(data.description || data.original_file_name || data.file_name || ''),
        url: (data.file_url as string | null) ?? null,
      }
  }
  const canEdit = g.access.isSuperAdmin || g.access.permissions.includes('documents')
  return NextResponse.json({ inspection: view, notice, canEdit })
}

/**
 * PATCH /api/kontrole/[id] { status?, title?, deadline?, authority?, item?: { key, state }, add_docs?: { key, ids } }
 * – zmiana kontroli albo stanu pozycji („nie dotyczy”, dołączone dokumenty, notatka).
 */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const db = createServiceRoleClient()
  const row = await getInspection(db, id)
  if (!row) return jsonError(404, IS.notFound)
  const g = await requireCompanyAccess(row.company_id, { permission: 'documents', write: true })
  if (g.error) return g.error
  if (g.access.previewBy) return jsonError(403, IS.noAccess)
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const item = b.item as { key?: unknown; state?: unknown } | undefined
  const itemState = item && typeof item.key === 'string' ? cleanItemState(item.state) : null
  const add = b.add_docs as { key?: unknown; ids?: unknown } | undefined
  let addKey: string | null = null
  let addIds: string[] = []
  if (add && typeof add.key === 'string' && Array.isArray(add.ids)) {
    const ids = add.ids.filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x))
    const { data } = await rowsIn(ids.length ? ids : ['00000000-0000-0000-0000-000000000000'], part =>
      db.from('documents').select('id').eq('company_id', row.company_id).in('id', part),
    )
    const hidden = await hiddenHrDocumentIds(g.access, row.company_id)
    addKey = add.key
    addIds = (data ?? []).map(d => String(d.id)).filter(d => !hidden.has(d))
  }
  if (itemState || addKey) {
    const st = await updateItemState(db, id, state => {
      if (itemState && item && typeof item.key === 'string') state[item.key.slice(0, 40)] = itemState
      if (addKey) {
        const cur = state[addKey] ?? {}
        state[addKey] = { ...cur, na: undefined, docs: [...new Set([...(cur.docs ?? []), ...addIds])].slice(0, 200) }
      }
      return state
    })
    if ('error' in st) return jsonError(safeErrorStatus(st.error), safeErrorText(st.error))
  }
  const r = await updateInspection(db, id, {
    status: typeof b.status === 'string' ? (b.status as never) : undefined,
    title: typeof b.title === 'string' ? b.title : undefined,
    authority: typeof b.authority === 'string' ? b.authority : undefined,
    deadline: b.deadline === null ? null : typeof b.deadline === 'string' ? b.deadline : undefined,
  })
  if (r.error) return jsonError(safeErrorStatus(r.error), safeErrorText(r.error))
  return NextResponse.json({ ok: true })
}

/** DELETE /api/kontrole/[id] – usuwa kontrolę (dokumenty zostają w programie). */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const db = createServiceRoleClient()
  const row = await getInspection(db, id)
  if (!row) return jsonError(404, IS.notFound)
  const g = await requireCompanyAccess(row.company_id, { permission: 'documents', write: true })
  if (g.error) return g.error
  if (g.access.previewBy) return jsonError(403, IS.noAccess)
  const { error } = await db.from(TABLE).delete().eq('id', id)
  if (error) return jsonError(safeErrorStatus(error.message), safeErrorText(error.message))
  return NextResponse.json({ ok: true })
}
