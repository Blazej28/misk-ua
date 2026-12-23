import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { cleanNip } from '@/lib/invoicing/validators'
import { billsForNip } from '@/lib/contracts/server'

export const dynamic = 'force-dynamic'

/** GET /api/contracts/bills?company_id&nip — rachunki (faktury zakupowe) od kontrahenta umowy, najnowsze pierwsze. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  const nip = cleanNip(sp.get('nip'))
  if (!hasTaxIdLength(nip)) return NextResponse.json({ bills: [] })
  return NextResponse.json({ bills: await billsForNip(companyId!, nip) })
}
