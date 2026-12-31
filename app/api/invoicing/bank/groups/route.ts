import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { bankVisibility } from '@/lib/bank/accountant-visibility'
import { openPurchaseInvoices } from '@/lib/bank/purchase'
import { marketplaceGroups } from '@/lib/bank/purchase-group-server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * GET /api/invoicing/bank/groups?company_id – płatności Allegro (i innych platform) z propozycją kilku faktur
 * zakupowych (Zakupy → „Niezapłacone”). Połączenie: POST /api/invoicing/bank/transactions/[id] { action: 'match' }.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, 'bank', 'bank', undefined, true)
  if (g.error) return g.error
  try {
    const [vis, invoices] = await Promise.all([bankVisibility(companyId!, g.access), openPurchaseInvoices(companyId!)])
    const groups = await marketplaceGroups(companyId!, vis, invoices)
    return NextResponse.json({
      groups: groups.map(({ tx, parts }) => ({
        id: tx.id,
        booking_date: tx.booking_date,
        amount: Math.abs(tx.amount),
        counterparty_name: tx.counterparty_name,
        title: tx.title,
        parts,
      })),
    })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: 500 })
  }
}
