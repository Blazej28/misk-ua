import { NextResponse } from 'next/server'
import { getSession, getSessionUser } from '@/lib/session'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { accountantCompanyIds, hasClientCompanies } from '@/lib/auth/company-access'
import { touchDemoUser } from '@/lib/demo/server'
import { isProtocolWriter } from '@/lib/invoicing/site-protocols-server'

export const dynamic = 'force-dynamic'

/** GET /api/auth/session — zwraca zalogowanego użytkownika albo 401. */
export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ user: null }, { status: 401 })
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ user: null }, { status: 401 })
  const { data: access } = await createServiceRoleClient()
    .from('company_users')
    .select('id, companies!inner(deleted_at)')
    .eq('user_id', user.id)
    .is('companies.deleted_at', null)
    .limit(1)
  // Księgowa przypisana do firmy (rola w company_users), choć jej konto ma rolę „client”: też ma tryb księgowej
  const accountantIn = await accountantCompanyIds(user.id)
  // Konto prywatne (rozliczanie własnych podatków): osoba bez firmy, ale z kontem prywatnym, nie musi dołączać do firmy
  const { data: personal } = await createServiceRoleClient().from('personal_accounts').select('user_id').eq('user_id', user.id).maybeSingle()
  // Konto demo: odnotowujemy wejście (firmy demo nieużywane przez 14 dni są kasowane)
  if (session.demo) await touchDemoUser(user.id).catch(() => undefined)
  // Protokolant (sporządza protokoły dla innej firmy, bez dostępu do jej danych)
  const protocolWriter = await isProtocolWriter(user.id, user.email).catch(() => false)
  return NextResponse.json({
    user: { ...user, has_companies: !!access && access.length > 0, company_accountant: accountantIn.length > 0, client_companies: await hasClientCompanies(user.id), has_personal: !!personal, is_demo: session.demo === true, protocol_writer: protocolWriter, preview_by: user.previewBy ?? null },
    expiresAt: session.exp,
  })
}
