import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { billsForContract } from '@/lib/contracts/server'
import { apiError } from '@/lib/http/api-errors'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * GET /api/contracts/bills?company_id&contract_id — rachunki (faktury zakupowe) przypięte do umowy i osobno
 * nieprzypisane faktury tego kontrahenta, najnowsze pierwsze.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  const contractId = sp.get('contract_id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(contractId)) return NextResponse.json({ error: 'Podaj umowę' }, { status: 400 })
  try {
    const r = await billsForContract(companyId!, contractId)
    if (!r) return apiError(404, 'contract_not_found')
    return NextResponse.json(r)
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
