import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { KT, RT } from '@/lib/hr/contracts/register-texts'
import { trialTooLong } from '@/lib/hr/contracts/templates'
import { fieldList, mergeParams } from '@/lib/hr/contracts/register'
import { paramsSchema } from '@/lib/hr/contracts/register-schema'
import {
  approveRow,
  loadRow,
  loadWorker,
  markSigned,
  renderRow,
  terminateRow,
  updateDraftParams,
} from '@/lib/hr/contracts/register-server'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

type Ctx = { params: Promise<{ id: string }> }

/** GET ?companyId=… → PDF umowy / aneksu (projekt z napisem „PROJEKT”). */
export async function GET(request: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const db = createServiceRoleClient()
  const row = await loadRow(db, companyId!, id)
  if (!row) return jsonError(404, RT.errors.notFound)
  try {
    const { bytes, fileName } = await renderRow(db, row, { draft: row.status === 'draft' })
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch {
    return jsonError(500, RT.errors.pdf)
  }
}

const patchSchema = z.object({
  company_id: z.string().min(1),
  action: z.enum(['fill', 'approve', 'sign', 'terminate']),
  params: paramsSchema.optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
})

/**
 * PATCH { company_id, action }:
 *  fill (params) – uzupełnienie projektu, approve – zatwierdzenie projektu (PDF, status „do podpisania”),
 *  sign – ręczne oznaczenie podpisu (bez skanu), terminate (date) – zakończenie umowy.
 * Skan podpisanej umowy wgrywa się jak każdy plik osoby (register_id w /api/hr/attendance/documents).
 */
export async function PATCH(request: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return jsonError(400, RT.errors.save)
  const b = parsed.data
  const auth = await requireHrAccess(b.company_id, { write: true })
  if (auth.error) return auth.error
  const userId = auth.access.user.id
  const db = createServiceRoleClient()
  const row = await loadRow(db, b.company_id, id)
  if (!row) return jsonError(404, RT.errors.notFound)

  if (b.action === 'fill') {
    if (row.status !== 'draft') return jsonError(400, RT.errors.notDraft)
    const worker = await loadWorker(db, row.company_id, row.worker_id)
    const merged = mergeParams(row.params, b.params ?? {})
    if (
      row.kind === 'employment_contract' &&
      merged.employment_kind === 'trial' &&
      merged.start &&
      merged.end &&
      trialTooLong(merged.start, merged.end)
    ) {
      return jsonError(400, KT.trialTooLong)
    }
    const updated = await updateDraftParams(db, row, merged, worker).catch(() => null)
    if (!updated) return jsonError(500, RT.errors.save)
    return NextResponse.json({ row: updated })
  }
  if (b.action === 'approve') {
    if (row.status !== 'draft') return jsonError(400, RT.errors.notDraft)
    try {
      const r = await approveRow(db, row, userId)
      if ('error' in r) {
        return jsonError(
          400,
          r.error === 'template' ? RT.templateNeedsApproval : RT.errors.stillMissing(fieldList(r.missing ?? [])),
        )
      }
      return NextResponse.json({ row: r.row, document_id: r.documentId, file_name: r.fileName })
    } catch {
      return jsonError(500, RT.errors.pdf)
    }
  }
  if (b.action === 'sign') {
    if (row.status !== 'to_sign') return jsonError(400, RT.errors.notToSign)
    const updated = await markSigned(db, row, userId, null)
    if (!updated) return jsonError(500, RT.errors.save)
    return NextResponse.json({ row: updated })
  }
  // terminate
  if (row.doc_type !== 'contract' || !['signed', 'to_sign'].includes(row.status))
    return jsonError(400, RT.errors.notToSign)
  const updated = await terminateRow(db, row, userId, b.date ?? todayInCountry())
  if (!updated) return jsonError(500, RT.errors.save)
  return NextResponse.json({ row: updated })
}

/** DELETE ?companyId=… → usunięcie projektu (zatwierdzonych umów się nie usuwa – zostają w historii). */
export async function DELETE(request: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('hr_contract_register')
    .delete()
    .eq('id', id)
    .eq('company_id', companyId!)
    .eq('status', 'draft')
    .select('id')
  if (error) return jsonError(500, RT.errors.save)
  if (!data?.length) return jsonError(400, RT.errors.notDraft)
  return NextResponse.json({ ok: true })
}
