import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { accountTail, checkSupplierAccount, loadPaidAccounts } from '@/lib/bank/account-change'
import { parseFaXml } from '@/lib/ksef/fa-xml'

export const dynamic = 'force-dynamic'

/**
 * GET /api/ksef/inbox/[id]/account-check – okno „Zapłać”: czy rachunki z faktury to te, na które firma już płaciła
 * temu dostawcy. Dostęp jak do XML faktury; poprzednie rachunki tylko jako końcówki numerów.
 * Odpowiedź: { checked, changed: [{ account, previous: ['…1234 5678'] }] }; checked = false – nie udało się sprawdzić.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const { id } = await params
  const sb = createServiceRoleClient()
  const { data: invoice, error } = await sb
    .from('ksef_imported_invoices')
    .select('id, company_id, seller_nip, xml_content')
    .eq('id', id)
    .maybeSingle()
  if (error) return NextResponse.json({ checked: false, changed: [] })
  if (!invoice) return apiError(404, 'invoice_not_found')
  if (!(await canAccessCompany(user, invoice.company_id, { view: 'accounting' }))) return apiError(403, 'forbidden')

  // Bez treści faktury albo NIP nie ma czego porównać (okno samo mówi, że faktura nie podaje rachunku)
  if (!invoice.xml_content || !invoice.seller_nip) return NextResponse.json({ checked: true, changed: [] })
  const paidBefore = await loadPaidAccounts(sb, invoice.company_id, [invoice.seller_nip])
  if (!paidBefore) return NextResponse.json({ checked: false, changed: [] })
  let accounts: string[]
  try {
    accounts = (parseFaXml(invoice.xml_content).payment?.accounts ?? []).flatMap(a => (a.number ? [a.number] : []))
  } catch {
    return NextResponse.json({ checked: false, changed: [] })
  }
  const changed = accounts.flatMap(a => {
    const c = checkSupplierAccount(a, paidBefore[invoice.seller_nip!] ?? [])
    return c.status === 'new' ? [{ account: accountTail(a), previous: c.previous.map(accountTail) }] : []
  })
  return NextResponse.json({ checked: true, changed })
}
