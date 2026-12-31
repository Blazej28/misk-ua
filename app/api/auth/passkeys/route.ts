import { revokeOtherSessions, setRenewedSessionCookie } from '@/lib/auth/revoke-sessions'
import { NextRequest, NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import type { RegistrationResponseJSON } from '@simplewebauthn/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRealSessionUser, getSession } from '@/lib/session'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'
import {
  deviceLabel,
  finishRegistration,
  listPasskeys,
  MAX_PASSKEYS,
  refreshPasskeyFlag,
  registrationOptions,
  relyingParty,
  type PasskeyUser,
} from '@/lib/auth/passkeys'
import { PASSKEY_T } from '@/lib/auth/passkeys-texts'

export const dynamic = 'force-dynamic'

/**
 * Klucze dostępu własnego konta (Ustawienia → Zmiana hasła → „Klucze dostępu”): odcisk palca, Windows Hello, telefon.
 * GET                                            → { keys: [{ id, name, created_at, last_used_at, backed_up }] }
 * POST { action: 'options', password }           → opcje dla przeglądarki (navigator.credentials.create), wymaga hasła
 * POST { action: 'register', response, name? }   → zapis klucza publicznego; inne urządzenia logują się od nowa
 * POST { action: 'delete', id, password }        → usuwa klucz; inne urządzenia logują się od nowa
 * W „Widoku jako” superadmin zmienia tylko swoje konto (getRealSessionUser).
 */

type Row = PasskeyUser & { email: string; password_hash?: string | null; is_demo?: boolean | null }

const NO_STORE = { 'Cache-Control': 'no-store' }
const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: NO_STORE })

async function loadRow(id: string): Promise<Row | null> {
  const { data } = await createServiceRoleClient().from('users').select('*').eq('id', id).maybeSingle()
  return (data as Row | null) ?? null
}

async function passwordOk(u: Row, password: unknown): Promise<boolean> {
  return (
    typeof password === 'string' &&
    !!password &&
    !!u.password_hash &&
    (await bcrypt.compare(password, u.password_hash).catch(() => false))
  )
}

export async function GET() {
  const me = await getRealSessionUser()
  if (!me) return fail(401, PASSKEY_T.login)
  const keys = (await listPasskeys(me.id)).map(k => ({
    id: k.id,
    name: k.name,
    created_at: k.created_at,
    last_used_at: k.last_used_at,
    backed_up: k.backed_up,
  }))
  return NextResponse.json({ keys }, { headers: NO_STORE })
}

export async function POST(request: NextRequest) {
  const me = await getRealSessionUser()
  if (!me) return fail(401, PASSKEY_T.login)
  let body: { action?: unknown; password?: unknown; response?: unknown; name?: unknown; id?: unknown }
  try {
    body = await request.json()
  } catch {
    return fail(400, PASSKEY_T.badRequest)
  }
  const action = typeof body.action === 'string' ? body.action : ''
  // Zgadywanie hasła: najwyżej 20 prób na godzinę na konto (wspólnie z 2FA nie liczymy – osobny licznik)
  if (await ipRateLimited(`passkey:${me.id}`, request.headers, 20, 60 * 60 * 1000)) return fail(429, PASSKEY_T.tooMany)
  const u = await loadRow(me.id)
  if (!u) return fail(401, PASSKEY_T.login)
  const rp = relyingParty(request.headers)
  if (!rp) return fail(400, PASSKEY_T.badRequest)

  if (action === 'options') {
    if (u.is_demo) return fail(400, PASSKEY_T.demo)
    // Dodanie klucza wymaga obecnego hasła: sama sesja nie wystarcza (jak przy włączaniu 2FA)
    if (!(await passwordOk(u, body.password))) return fail(400, PASSKEY_T.passwordWrong)
    const existing = await listPasskeys(u.id)
    if (existing.length >= MAX_PASSKEYS) return fail(400, PASSKEY_T.limit)
    const options = await registrationOptions(u, rp, existing)
    if (!options) return fail(500, PASSKEY_T.failed)
    const d = deviceLabel(request.headers.get('user-agent'))
    return NextResponse.json({ options, suggested_name: PASSKEY_T.defaultName(d.os, d.browser) }, { headers: NO_STORE })
  }

  if (action === 'register') {
    if (u.is_demo) return fail(400, PASSKEY_T.demo)
    if (!body.response || typeof body.response !== 'object') return fail(400, PASSKEY_T.badRequest)
    const d = deviceLabel(request.headers.get('user-agent'))
    const name = (typeof body.name === 'string' ? body.name.trim() : '') || PASSKEY_T.defaultName(d.os, d.browser)
    const r = await finishRegistration(u, body.response as RegistrationResponseJSON, rp, name)
    if (r === 'expired') return fail(400, PASSKEY_T.expired)
    if (r === 'invalid') return fail(400, PASSKEY_T.verifyFailed)
    if (r === 'duplicate') return fail(400, PASSKEY_T.already)
    if (r !== 'ok') return fail(500, PASSKEY_T.failed)
    // Inne urządzenia logują się od nowa (już z kluczem) – jak przy włączaniu 2FA
    const s = await revokeOtherSessions(u.id, await getSession())
    const res = NextResponse.json({ success: true }, { headers: NO_STORE })
    setRenewedSessionCookie(res, s.token, s.exp)
    return res
  }

  if (action === 'delete') {
    const id = typeof body.id === 'string' ? body.id : ''
    if (!id) return fail(400, PASSKEY_T.badRequest)
    if (!(await passwordOk(u, body.password))) return fail(400, PASSKEY_T.passwordWrong)
    const { data, error } = await createServiceRoleClient()
      .from('user_passkeys')
      .delete()
      .eq('id', id)
      .eq('user_id', u.id)
      .select('id')
    if (error) return fail(500, PASSKEY_T.failed)
    if (!data?.length) return fail(404, PASSKEY_T.notFound)
    await refreshPasskeyFlag(u.id)
    const s = await revokeOtherSessions(u.id, await getSession())
    const res = NextResponse.json({ success: true }, { headers: NO_STORE })
    setRenewedSessionCookie(res, s.token, s.exp)
    return res
  }

  return fail(400, PASSKEY_T.badRequest)
}
