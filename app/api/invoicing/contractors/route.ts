import { NextRequest, NextResponse } from 'next/server'
import { withUserRead } from '@/lib/supabase/user-client'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadContractors } from '@/lib/invoicing/contractors-list'
import { safeErrorText } from '@/lib/security/safe-error'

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
    // Odczyt z tokenem użytkownika: RLS w bazie jako druga linia obrony (J-01)
    const contractors = await withUserRead(g.user, db => loadContractors(db, companyId!))
    return NextResponse.json({ contractors })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
