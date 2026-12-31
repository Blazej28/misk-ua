import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { buildVatRegister } from '@/lib/jpk/vat-register'
import { loadJpkSettings, registerCsv } from '@/lib/jpk/jpk-service'
import { loadPurchaseReconciliation } from '@/lib/jpk/reconcile'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/jpk/register?company_id&year&month[&format=csv&kind=sales|purchases] — rejestr VAT za miesiąc. */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const companyId = p.get('company_id')
  const g = await guardCompany(companyId, undefined, 'finance')
  if (g.error) return g.error
  const year = Number(p.get('year'))
  const month = Number(p.get('month'))
  if (!Number.isInteger(year) || year < 2000 || !Number.isInteger(month) || month < 1 || month > 12)
    return apiError(400, 'invalid_period')
  try {
    const s = await loadJpkSettings(companyId!)
    const basis = p.get('basis') === 'issue' ? 'issue' : p.get('basis') === 'sale' ? 'sale' : s.jpk_tax_basis
    const reg = await buildVatRegister(companyId!, year, month, basis)
    if (p.get('format') === 'csv') {
      const kind = p.get('kind') === 'purchases' ? 'purchases' : 'sales'
      const name = `rejestr_${kind === 'sales' ? 'sprzedazy' : 'zakupow'}_${year}-${String(month).padStart(2, '0')}.csv`
      return new NextResponse(registerCsv(reg, kind), {
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` },
      })
    }
    // Porównanie z JPK: zakupy z miesiąca, których nie ma w JPK, bo nie są zaksięgowane
    const reconcile = await loadPurchaseReconciliation(companyId!, year, month).catch(() => null)
    return NextResponse.json({ register: reg, basis, reconcile })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
