import { NextRequest, NextResponse, after } from 'next/server'
import { requireCompanyAccess, jsonError } from '@/lib/auth/company-access'
import { approvePhotoDocuments } from '@/lib/documents/photo-review'
import { checkCompanyIfClosed } from '@/lib/closing/check'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST /api/documents/photo-invoices/approve { companyId, kind: 'sales'|'cost', ids: string[] }
 * „Sprawdzone, zatwierdź”: dokumenty ze zdjęć trafiają do miesiąca (sprzedaż: wystawienie bez KSeF,
 * zakup: koszt i VAT wg daty wystawienia). Za okres już rozliczony powstaje alarm dla księgowej i klienta.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    companyId?: string
    kind?: string
    ids?: unknown
    exemptionBasis?: unknown
  }
  const kind = body.kind === 'cost' ? 'cost' : 'sales'
  // Koszty zatwierdza osoba z „Dokumentami”; same „Faktury” (np. Fakturzysta) wystarczą tylko do sprzedaży (audyt P5-02)
  const g = await requireCompanyAccess(body.companyId, {
    permission: kind === 'sales' ? 'invoices' : 'documents',
    write: true,
  })
  if (g.error) return g.error
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 100) : []
  if (!ids.length) return jsonError(400, 'Zaznacz dokumenty do zatwierdzenia')
  const exemptionBasis = typeof body.exemptionBasis === 'string' ? body.exemptionBasis.slice(0, 256) : null
  const results = await approvePhotoDocuments(body.companyId!, kind, ids, g.access.user.id, { exemptionBasis })
  after(() => checkCompanyIfClosed(body.companyId))
  return NextResponse.json({ results })
}
