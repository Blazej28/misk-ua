import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { RT } from '@/lib/hr/contracts/register-texts'
import { shownStatus } from '@/lib/hr/contracts/register'
import { createAnnex, loadRow, todayLocal, type RegisterRow } from '@/lib/hr/contracts/register-server'
import { paramsSchema } from '@/lib/hr/contracts/register-schema'

export const dynamic = 'force-dynamic'

/**
 * Rejestr umów i aneksów (Kadry → Umowy → „Rejestr umów i aneksów”).
 *  GET ?companyId=… → wszystkie umowy i aneksy firmy ze statusem do pokazania,
 *  POST { company_id, action: 'annex', contract_id, params } → projekt aneksu do podpisanej umowy.
 * Tylko osoby z uprawnieniem „Kadry i płace” w tej firmie; zawsze filtr po company_id.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('hr_contract_register')
    .select('*, worker:attendance_workers(first_name, last_name, active)')
    .eq('company_id', companyId!)
    .order('created_at', { ascending: false })
    .limit(1000)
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

export async function POST(request: NextRequest) {
  const parsed = annexSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return jsonError(400, RT.errors.annexEmpty)
  const b = parsed.data
  const auth = await requireHrAccess(b.company_id)
  if (auth.error) return auth.error
  const db = createServiceRoleClient()
  const contract = await loadRow(db, b.company_id, b.contract_id)
  if (!contract || contract.doc_type !== 'contract') return jsonError(404, RT.errors.notFound)
  if (contract.status !== 'signed') return jsonError(400, RT.errors.notSigned)
  if (!b.params.effective) return jsonError(400, RT.errors.annexEmpty)
  try {
    const row = await createAnnex(db, { companyId: b.company_id, userId: auth.access.user.id, contract, params: b.params, source: 'web' })
    return NextResponse.json({ row })
  } catch {
    return jsonError(500, RT.errors.save)
  }
}
