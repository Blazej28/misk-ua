import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadContractors } from '@/lib/invoicing/contractors-list'

export const dynamic = 'force-dynamic'

export type { ContractorRow } from '@/lib/invoicing/contractors-list'

/**
 * GET /api/invoicing/contractors?company_id=…
 * Kontrahenci firmy z prawdziwych dokumentów: odbiorcy (faktury sprzedaży z aplikacji i z KSeF),
 * dostawcy (faktury zakupu z KSeF / zdjęć) i kontrahenci zaimportowani z innego programu.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  try {
    return NextResponse.json({ contractors: await loadContractors(createServiceRoleClient(), companyId!) })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
