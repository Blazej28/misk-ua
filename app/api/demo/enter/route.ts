import { NextRequest, NextResponse, after } from 'next/server'
import { cookies } from 'next/headers'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { DEMO_RETURN_COOKIE, SESSION_COOKIE, signSession, verifySession } from '@/lib/auth/session-token'
import { getRealSessionUser } from '@/lib/session'
import { rememberToMs } from '@/lib/session'
import { clientIp, hashIp } from '@/lib/visitor-chat/core'
import { isDemoKind, type DemoKind } from '@/lib/demo/kinds'
import { createDemoCompany, createDemoOffice, demoOfficeCompanyId } from '@/lib/demo/server'
import { isMiskPlatformCompany } from '@/lib/platform/misk-company'
import { ensureLinkedDemoUser } from '@/lib/demo/linked'
import { enableAllModulesForSuperAdminDemo } from '@/lib/demo/all-modules'
import { notifyDemoLead } from '@/lib/demo/notify'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'no-store' }
const err = (status: number, error: string) =>
  NextResponse.json({ success: false, error }, { status, headers: NO_STORE })

/** Firma demo danego rodzaju na koncie demo: istniejąca albo nowa. */
async function demoCompanyFor(demoUserId: string, kind: DemoKind): Promise<{ companyId: string; accountant: boolean }> {
  if (kind === 'biuro') {
    const existing = await demoOfficeCompanyId(demoUserId)
    return { companyId: existing ?? (await createDemoOffice(demoUserId)).companyId, accountant: true }
  }
  const { data: own } = await createServiceRoleClient()
    .from('company_users')
    .select('company_id, companies!inner(id, is_demo, demo_kind)')
    .eq('user_id', demoUserId)
    .eq('companies.is_demo', true)
    .eq('companies.demo_kind', kind)
    .eq('role', 'company_owner')
    .limit(1)
  if (own && own.length) return { companyId: own[0].company_id as string, accountant: false }
  return { companyId: (await createDemoCompany(demoUserId, kind)).companyId, accountant: false }
}

/** Czy osoba ma własny wpis w tej (nieusuniętej) firmie. */
async function isOwnCompany(userId: string, companyId: string): Promise<boolean> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('id, companies!inner(deleted_at)')
    .eq('user_id', userId)
    .eq('company_id', companyId)
    .is('companies.deleted_at', null)
    .limit(1)
  return !!data?.length
}

/**
 * POST /api/demo/enter { kind } — demo jednym kliknięciem dla osoby już zalogowanej.
 * Bez formularza: dane bierzemy z konta. Prawdziwe konto zostaje bez zmian, jego sesja czeka
 * w osobnym ciasteczku i wraca przez POST /api/demo/return („Wróć do swojego konta”).
 * Wejście zapisuje się w historii leadów demo (panel superadmina → Leady z demo), poza superadminem („Testowa firma”).
 * Z { unlessMemberOf: id firmy } zwraca { own: true } bez zmiany sesji, gdy to własna firma osoby albo firma „MiSK”.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  if (!isDemoKind(body.kind)) return err(400, 'Оберіть демо')
  const kind = body.kind
  const store = await cookies()
  const realToken = store.get(SESSION_COOKIE)?.value
  const session = verifySession(realToken)
  if (!session || !realToken) return err(401, 'Увійдіть знову')
  if (session.demo) return err(400, 'Ви вже в демо. Оберіть галузь і натисніть «Увійти в демо».')
  const real = await getRealSessionUser()
  if (!real) return err(401, 'Увійдіть знову')

  if (typeof body.unlessMemberOf === 'string' && body.unlessMemberOf) {
    if (isMiskPlatformCompany(body.unlessMemberOf) || (await isOwnCompany(real.id, body.unlessMemberOf)))
      return NextResponse.json({ success: true, own: true }, { headers: NO_STORE })
  }

  let demoUserId: string
  let role: string
  let created: boolean
  let target: { companyId: string; accountant: boolean }
  try {
    const r = await ensureLinkedDemoUser(real, kind, {
      ipHash: hashIp(clientIp(request.headers)),
      userAgent: request.headers.get('user-agent') ?? '',
      skipLead: real.role === 'super_admin',
    })
    demoUserId = r.demoUserId
    role = r.role
    created = r.created
    target = await demoCompanyFor(demoUserId, kind)
    // „Testowa księgowa” / „Testowa firma” superadmina: wszystkie moduły włączone
    if (real.role === 'super_admin') await enableAllModulesForSuperAdminDemo(demoUserId)
  } catch (e) {
    console.error('[demo/enter]', (e as Error).message)
    return err(500, 'Не вдалося підготувати демо. Спробуйте ще раз.')
  }

  // Superadmin testujący program to nie lead: bez powiadomienia o nowym demo
  if (created && real.role !== 'super_admin') {
    after(() =>
      notifyDemoLead({
        name: real.name || real.email,
        email: real.email,
        phone: real.phone ?? null,
        companyName: null,
        kind,
        loggedRole: role,
      }).catch(e => console.error('[demo/enter] notify:', (e as Error).message)),
    )
  }

  // Sesja demo trwa najwyżej tyle, co prawdziwa (po jej wygaśnięciu i tak trzeba się zalogować)
  const exp = Math.min(session.exp, Date.now() + rememberToMs('30d'))
  const maxAge = Math.max(60, Math.floor((exp - Date.now()) / 1000))
  const res = NextResponse.json(
    { success: true, companyId: target.companyId, accountant: target.accountant, demoUserId },
    { headers: NO_STORE },
  )
  const opts = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  }
  res.cookies.set(SESSION_COOKIE, signSession({ uid: demoUserId, role: 'company_owner', exp, demo: true }), opts)
  res.cookies.set(DEMO_RETURN_COOKIE, realToken, opts)
  return res
}
