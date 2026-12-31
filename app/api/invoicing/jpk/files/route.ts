import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { generateJpk, loadJpkSettings, suggestedCarryOver } from '@/lib/jpk/jpk-service'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/jpk/files?company_id[&year&month] — historia plików + podpowiedź P_39. */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const companyId = p.get('company_id')
  const g = await guardCompany(companyId, undefined, 'finance')
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient()
    .from('jpk_files')
    .select(
      'id, variant, year, month, purpose, has_declaration, tax_due, tax_deductible, to_pay, excess, carry_over, refund, sales_count, purchase_count, created_at',
    )
    .eq('company_id', companyId!)
    .order('created_at', { ascending: false })
    .limit(60)
  if (error) return dbError(error.message)
  const year = Number(p.get('year'))
  const month = Number(p.get('month'))
  let carryOver = 0
  if (year && month) {
    const s = await loadJpkSettings(companyId!)
    carryOver = await suggestedCarryOver(companyId!, s.jpk_period, year, month)
  }
  return NextResponse.json({ files: data ?? [], suggestedCarryOver: carryOver })
}

/** POST /api/invoicing/jpk/files { company_id, year, month, purpose, carry_over?, refund? } — generuje plik JPK_V7. */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = b.company_id as string | undefined
  const g = await guardCompany(companyId, 'finance', undefined, undefined, true)
  if (g.error) return g.error
  const year = Number(b.year)
  const month = Number(b.month)
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12)
    return apiError(400, 'invalid_period')
  const co =
    b.carry_over === '' || b.carry_over === null || b.carry_over === undefined
      ? null
      : Math.max(0, Math.round(Number(b.carry_over)))
  try {
    const r = await generateJpk({
      companyId: companyId!,
      year,
      month,
      purpose: Number(b.purpose) === 2 ? 2 : 1,
      carryOver: co !== null && Number.isFinite(co) ? co : null,
      refund: !!b.refund,
      userId: g.user.id,
    })
    if (r.errors) return NextResponse.json({ error: r.errors.join('. ') }, { status: 400 })
    return NextResponse.json(r)
  } catch (e) {
    return dbError((e as Error).message)
  }
}
