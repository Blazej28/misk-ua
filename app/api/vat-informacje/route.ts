import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { buildVatRegister } from '@/lib/jpk/vat-register'
import { loadJpkSettings } from '@/lib/jpk/jpk-service'
import { vat27, vatUe } from '@/lib/vat/informacje'
import { approveBadDebt, loadBadDebts, undoBadDebt, type DebtRef } from '@/lib/vat/bad-debts-server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

/**
 * GET /api/vat-informacje?company_id&month=YYYY-MM[&earlier=1]
 * VAT-UE (miesięcznie), VAT-27 (za okres rozliczeniowy VAT), złe długi: sprzedaż (art. 89a) i zakupy niezapłacone
 * 90 dni po terminie (art. 89b – obowiązek korekty odliczenia).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const ym = /^\d{4}-\d{2}$/.test(sp.get('month') ?? '') ? sp.get('month')! : todayInCountry().slice(0, 7)
  const [y, m] = ym.split('-').map(Number)
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  try {
    const settings = await loadJpkSettings(companyId!)
    const quarterly = settings.jpk_period === 'K'
    const months = quarterly ? [0, 1, 2].map(i => Math.floor((m - 1) / 3) * 3 + 1 + i) : [m]
    const regs = await Promise.all(months.map(mm => buildVatRegister(companyId!, y, mm, settings.jpk_tax_basis)))
    const monthReg = regs.find(r => r.month === m)!
    const ue = vatUe([monthReg])

    const debts = await loadBadDebts(companyId!, ym, { quarterly, earlier: sp.get('earlier') === '1' })
    return NextResponse.json({
      month: ym,
      quarterly,
      vatPayerPeriod: quarterly ? `${Math.ceil(m / 3)} kw. ${y}` : ym,
      vatUe: ue,
      vat27: { rows: vat27(regs), periodEnd: !quarterly || m % 3 === 0 },
      badDebtsSales: debts.sales,
      badDebtsPurchases: debts.purchases,
    })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Czy za ten miesiąc zapisano już plik JPK – wtedy trzeba utworzyć nowy (po wysłaniu: korektę). */
async function jpkExists(companyId: string, period: string) {
  const [year, month] = period.split('-').map(Number)
  const { data } = await createServiceRoleClient()
    .from('jpk_files')
    .select('id')
    .eq('company_id', companyId)
    .eq('year', year)
    .eq('month', month)
    .limit(1)
  return !!data?.length
}

/**
 * POST /api/vat-informacje { company_id, side, source, invoice_id, stage, period } – zatwierdza korektę złych długów:
 * od tej chwili jest wierszem ewidencji VAT i pliku JPK_V7 za ten miesiąc.
 */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const companyId = typeof b?.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  const ref = b as unknown as DebtRef
  if (
    !['sale', 'purchase'].includes(ref.side) ||
    !['app', 'ksef'].includes(ref.source) ||
    !['relief', 'return'].includes(ref.stage) ||
    !UUID.test(String(ref.invoice_id)) ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(ref.period))
  )
    return NextResponse.json({ error: 'Nieprawidłowe dane korekty' }, { status: 400 })
  try {
    const quarterly = (await loadJpkSettings(companyId!)).jpk_period === 'K'
    const r = await approveBadDebt(companyId!, ref, { quarterly, userId: g.access.user.id })
    if (r.error) return NextResponse.json({ error: r.error }, { status: r.status ?? 400 })
    return NextResponse.json({ ok: true, jpkExists: await jpkExists(companyId!, ref.period) })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** DELETE /api/vat-informacje?company_id&id – cofa zatwierdzenie korekty złych długów. */
export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const id = sp.get('id') ?? ''
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!UUID.test(id)) return NextResponse.json({ error: 'Nieprawidłowe dane korekty' }, { status: 400 })
  try {
    const r = await undoBadDebt(companyId!, id)
    if (r.error) return NextResponse.json({ error: r.error }, { status: r.status ?? 400 })
    return NextResponse.json({ ok: true, jpkExists: await jpkExists(companyId!, r.period!) })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
