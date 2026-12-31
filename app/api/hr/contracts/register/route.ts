import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { KT, RT } from '@/lib/hr/contracts/register-texts'
import { nextContractParams, rowEmploymentKind, shownStatus } from '@/lib/hr/contracts/register'
import {
  createAnnex,
  createDraft,
  loadRow,
  loadWorker,
  todayLocal,
  type RegisterRow,
} from '@/lib/hr/contracts/register-server'
import { paramsSchema } from '@/lib/hr/contracts/register-schema'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

/**
 * Rejestr umów i aneksów (Kadry → Umowy → „Rejestr umów i aneksów”).
 *  GET ?companyId=… → wszystkie umowy i aneksy firmy ze statusem do pokazania,
 *  POST { company_id, action: 'annex', contract_id, params } → projekt aneksu do podpisanej umowy,
 *  POST { company_id, action: 'next', contract_id, employment_kind } → projekt następnej umowy o pracę
 *       (po okresie próbnym / umowie na czas określony; warunki z obecnej, start dzień po jej końcu).
 * Tylko osoby z uprawnieniem „Kadry i płace” w tej firmie; zawsze filtr po company_id.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const db = createServiceRoleClient()
  const { data, error } = await allRows(
    db
      .from('hr_contract_register')
      .select('*, worker:attendance_workers(first_name, last_name, active)')
      .eq('company_id', companyId!)
      .order('created_at', { ascending: false }),
  )
  // bez migracji tabeli jeszcze nie ma – strona działa jak dotąd
  if (error) return NextResponse.json({ rows: [], missingTable: true })
  const today = todayLocal()
  const rows = (data ?? []).map(r => ({ ...r, shown: shownStatus(r as RegisterRow, today) }))
  return NextResponse.json({ rows, today })
}

const annexSchema = z.object({
  company_id: z.string().min(1),
  action: z.literal('annex'),
  contract_id: z.string().uuid(),
  params: paramsSchema,
})

const nextSchema = z.object({
  company_id: z.string().min(1),
  action: z.literal('next'),
  contract_id: z.string().uuid(),
  employment_kind: z.enum(['fixed', 'indefinite']),
})

async function nextContract(body: unknown) {
  const parsed = nextSchema.safeParse(body)
  if (!parsed.success) return jsonError(400, RT.errors.save)
  const b = parsed.data
  const auth = await requireHrAccess(b.company_id)
  if (auth.error) return auth.error
  const db = createServiceRoleClient()
  const prev = await loadRow(db, b.company_id, b.contract_id)
  if (!prev || !rowEmploymentKind(prev) || !prev.end_date) return jsonError(404, RT.errors.notFound)
  const worker = await loadWorker(db, b.company_id, prev.worker_id)
  if (!worker) return jsonError(404, RT.errors.noWorker)
  const start = new Date(Date.parse(`${prev.end_date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  try {
    const row = await createDraft(db, {
      companyId: b.company_id,
      userId: auth.access.user.id,
      worker,
      kind: 'employment_contract',
      params: nextContractParams(prev.params, start, b.employment_kind),
      source: 'web',
    })
    return NextResponse.json({ row, message: KT.next.created })
  } catch {
    return jsonError(500, RT.errors.save)
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  if ((body as { action?: string })?.action === 'next') return nextContract(body)
  const parsed = annexSchema.safeParse(body)
  if (!parsed.success) return jsonError(400, RT.errors.annexEmpty)
  const b = parsed.data
  const auth = await requireHrAccess(b.company_id, { write: true })
  if (auth.error) return auth.error
  const db = createServiceRoleClient()
  const contract = await loadRow(db, b.company_id, b.contract_id)
  if (!contract || contract.doc_type !== 'contract') return jsonError(404, RT.errors.notFound)
  if (contract.status !== 'signed') return jsonError(400, RT.errors.notSigned)
  if (!b.params.effective) return jsonError(400, RT.errors.annexEmpty)
  try {
    const row = await createAnnex(db, {
      companyId: b.company_id,
      userId: auth.access.user.id,
      contract,
      params: b.params,
      source: 'web',
    })
    return NextResponse.json({ row })
  } catch {
    return jsonError(500, RT.errors.save)
  }
}
