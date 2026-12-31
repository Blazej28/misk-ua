import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { linkPayment, matchTaxPayments, unlinkPayment } from '@/lib/tax/payments'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * POST { company_id } – dopasowuje nierozliczone przelewy do US/ZUS do zobowiązań od księgowej.
 * POST { company_id, transaction_id, obligation_id } – ręczne przypisanie przelewu do zobowiązania.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  try {
    if (body.transaction_id && body.obligation_id) {
      const r = await linkPayment(companyId!, String(body.transaction_id), String(body.obligation_id), g.access.user.id)
      if (r.error) return NextResponse.json({ error: r.error }, { status: 400 })
      return NextResponse.json({ ok: true })
    }
    const r = await matchTaxPayments(companyId!)
    return NextResponse.json({ linked: r.linked.length, missing: r.missing.length })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? safeErrorText(e.message) : 'Błąd dopasowania' },
      { status: 500 },
    )
  }
}

/** DELETE { company_id, transaction_id } – odłącza przelew od zobowiązania. */
export async function DELETE(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  try {
    const r = await unlinkPayment(companyId!, String(body.transaction_id ?? ''))
    if (r.error) return NextResponse.json({ error: r.error }, { status: 400 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText((e as Error).message) }, { status: 500 })
  }
}
