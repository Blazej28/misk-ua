import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { linkPayment, matchTaxPayments, unlinkPayment } from '@/lib/tax/payments'

export const dynamic = 'force-dynamic'

/**
 * POST { company_id } – dopasowuje nierozliczone przelewy do US/ZUS do zobowiązań od księgowej.
 * POST { company_id, transaction_id, obligation_id } – ręczne przypisanie przelewu do zobowiązania.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (body.transaction_id && body.obligation_id) {
    const r = await linkPayment(companyId!, String(body.transaction_id), String(body.obligation_id), g.access.user.id)
    if (r.error) return NextResponse.json({ error: r.error }, { status: 400 })
    return NextResponse.json({ ok: true })
  }
  try {
    const r = await matchTaxPayments(companyId!)
    return NextResponse.json({ linked: r.linked.length, missing: r.missing.length })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Błąd dopasowania' }, { status: 500 })
  }
}

/** DELETE { company_id, transaction_id } – odłącza przelew od zobowiązania. */
export async function DELETE(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const r = await unlinkPayment(companyId!, String(body.transaction_id ?? ''))
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 })
  return NextResponse.json({ ok: true })
}
