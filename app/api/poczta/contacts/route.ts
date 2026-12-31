import { NextRequest, NextResponse } from 'next/server'
import { noStore, requireMailUser } from '@/lib/mail/api'
import { companyInboundSenders, loadContacts } from '@/lib/mail/contacts'
import { mergeSuggestions } from '@/lib/mail/contacts-core'
import { requireMiskInbox } from '@/lib/mail/misk-inbox'

export const dynamic = 'force-dynamic'

/**
 * GET /api/poczta/contacts?q=&companyId= – podpowiedzi adresów przy pisaniu maila: adresy, na które osoba pisała,
 * nadawcy z jej skrzynek oraz (gdy ma dostęp) nadawcy maili na adres MiSK wybranej firmy.
 */
export async function GET(request: NextRequest) {
  const g = await requireMailUser()
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const q = (sp.get('q') ?? '').slice(0, 100)
  const companyId = sp.get('companyId')
  const [own, company] = await Promise.all([
    loadContacts(g.user.id),
    companyId
      ? requireMiskInbox(companyId).then(m => (m.error ? [] : companyInboundSenders(companyId)))
      : Promise.resolve([]),
  ])
  return NextResponse.json({ contacts: mergeSuggestions([own, company], q, 8) }, noStore)
}
