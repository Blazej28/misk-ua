import { NextResponse } from 'next/server'
import { getSession, getSessionUser } from '@/lib/session'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { accountantCompanyIds, hasClientCompanies } from '@/lib/auth/company-access'
import { touchDemoUser } from '@/lib/demo/server'
import { isProtocolWriter } from '@/lib/invoicing/site-protocols-server'
import { isInvestor } from '@/lib/investor/access'

export const dynamic = 'force-dynamic'

/** GET /api/auth/session — zwraca zalogowanego użytkownika albo 401. */
export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ user: null }, { status: 401 })
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ user: null }, { status: 401 })
  const db = createServiceRoleClient()
  // Wydajność: wszystkie sprawdzenia naraz (wcześniej 6 zapytań po kolei, każde przez ocean do bazy)
  const [{ data: access }, accountantIn, { data: personal }, , protocolWriter, clientCompanies, investor] = await Promise.all([
    db
      .from('company_users')
      .select('id, companies!inner(deleted_at)')
      .eq('user_id', user.id)
      .is('companies.deleted_at', null)
      .limit(1),
    // Księgowa przypisana do firmy (rola w company_users), choć jej konto ma rolę „client”: też ma tryb księgowej
    accountantCompanyIds(user.id),
    // Konto prywatne (rozliczanie własnych podatków): osoba bez firmy, ale z kontem prywatnym, nie musi dołączać do firmy
    db.from('personal_accounts').select('user_id').eq('user_id', user.id).maybeSingle(),
    // Konto demo: odnotowujemy wejście (firmy demo nieużywane przez 14 dni są kasowane)
    session.demo ? touchDemoUser(user.id).catch(() => undefined) : Promise.resolve(undefined),
    // Protokolant (sporządza protokoły dla innej firmy, bez dostępu do jej danych)
    isProtocolWriter(user.id, user.email).catch(() => false),
    hasClientCompanies(user.id),
    // Udziałowiec z dostępem do Panelu inwestora
    isInvestor(user.id, user.email).catch(() => false),
  ])
  return NextResponse.json({
    user: { ...user, has_companies: !!access && access.length > 0, company_accountant: accountantIn.length > 0, accountant_company_ids: accountantIn, client_companies: clientCompanies, has_personal: !!personal, is_demo: session.demo === true, protocol_writer: protocolWriter, investor, preview_by: user.previewBy ?? null },
    expiresAt: session.exp,
  })
}
