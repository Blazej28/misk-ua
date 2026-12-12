import { NextRequest, NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import QRCode from 'qrcode'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRealSessionUser } from '@/lib/session'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'
import { generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, otpauthUrl, totpSealer, verifyTotp } from '@/lib/auth/totp'
import { checkSecondFactor, twoFactorEnabled, type TwoFactorUser } from '@/lib/auth/two-factor'
import { TFA_T } from '@/lib/auth/two-factor-texts'

export const dynamic = 'force-dynamic'

/**
 * Weryfikacja dwuetapowa własnego konta (Ustawienia → Zmiana hasła → „Weryfikacja dwuetapowa (2FA)”).
 * GET  → { enabled, enabled_at, recovery_left }
 * POST { action: 'start' }                      → nowy sekret (zapisany zaszyfrowany jako oczekujący), QR i klucz do wpisania
 * POST { action: 'enable', code }               → włącza 2FA, zwraca jednorazowo 10 kodów zapasowych
 * POST { action: 'disable', password, code }    → wyłącza (hasło + kod z aplikacji albo zapasowy)
 * POST { action: 'recovery', code }             → nowe kody zapasowe (stare przestają działać)
 * W „Widoku jako” superadmin zmienia tylko swoje konto (getRealSessionUser).
 */

type Row = TwoFactorUser & { email: string; password_hash?: string | null; is_demo?: boolean | null; totp_pending_enc?: string | null }

const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })

async function loadRow(id: string): Promise<Row | null> {
  const { data } = await createServiceRoleClient().from('users').select('*').eq('id', id).maybeSingle()
  return (data as Row | null) ?? null
}

export async function GET() {
  const me = await getRealSessionUser()
  if (!me) return fail(401, TFA_T.login)
  const u = await loadRow(me.id)
  if (!u) return fail(401, TFA_T.login)
  return NextResponse.json(
    { enabled: twoFactorEnabled(u), enabled_at: u.totp_enabled_at ?? null, recovery_left: (u.totp_recovery_hashes ?? []).length },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(request: NextRequest) {
  const me = await getRealSessionUser()
  if (!me) return fail(401, TFA_T.login)
  let body: { action?: unknown; code?: unknown; password?: unknown }
  try {
    body = await request.json()
  } catch {
    return fail(400, TFA_T.badRequest)
  }
  const action = typeof body.action === 'string' ? body.action : ''
  const code = typeof body.code === 'string' ? body.code.trim() : ''
  // Zgadywanie kodów: najwyżej 20 prób na godzinę na konto
  if (action !== 'start' && (await ipRateLimited(`2fa:${me.id}`, request.headers, 20, 60 * 60 * 1000))) return fail(429, TFA_T.tooMany)

  const u = await loadRow(me.id)
  if (!u) return fail(401, TFA_T.login)
  const supabase = createServiceRoleClient()

  if (action === 'start') {
    if (u.is_demo) return fail(400, TFA_T.demo)
    if (twoFactorEnabled(u)) return fail(400, TFA_T.alreadyOn)
    const secret = generateTotpSecret()
    const { error } = await supabase.from('users').update({ totp_pending_enc: totpSealer.seal(secret) }).eq('id', u.id)
    if (error) return fail(500, TFA_T.failed)
    const url = otpauthUrl(secret, u.email)
    const qr = await QRCode.toDataURL(url, { margin: 1, width: 220 })
    return NextResponse.json({ secret, otpauth: url, qr }, { headers: { 'Cache-Control': 'no-store' } })
  }

  if (action === 'enable') {
    if (twoFactorEnabled(u)) return fail(400, TFA_T.alreadyOn)
    if (!u.totp_pending_enc) return fail(400, TFA_T.notStarted)
    let secret: string
    try {
      secret = totpSealer.open(u.totp_pending_enc)
    } catch {
      return fail(400, TFA_T.notStarted)
    }
    const step = verifyTotp(secret, code)
    if (step === null) return fail(400, TFA_T.codeWrong)
    const recovery = generateRecoveryCodes()
    const { error } = await supabase
      .from('users')
      .update({
        totp_secret_enc: u.totp_pending_enc,
        totp_pending_enc: null,
        totp_enabled_at: new Date().toISOString(),
        totp_last_step: step,
        totp_recovery_hashes: recovery.map(hashRecoveryCode),
      })
      .eq('id', u.id)
    if (error) return fail(500, TFA_T.failed)
    return NextResponse.json({ success: true, recovery_codes: recovery }, { headers: { 'Cache-Control': 'no-store' } })
  }

  if (action === 'disable') {
    if (!twoFactorEnabled(u)) return fail(400, TFA_T.notOn)
    const password = typeof body.password === 'string' ? body.password : ''
    const okPass = !!u.password_hash && !!password && (await bcrypt.compare(password, u.password_hash).catch(() => false))
    if (!okPass) return fail(400, TFA_T.passwordWrong)
    if ((await checkSecondFactor(u, code)) !== 'ok') return fail(400, TFA_T.codeWrong)
    const { error } = await supabase
      .from('users')
      .update({ totp_secret_enc: null, totp_pending_enc: null, totp_enabled_at: null, totp_last_step: null, totp_recovery_hashes: null })
      .eq('id', u.id)
    if (error) return fail(500, TFA_T.failed)
    return NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } })
  }

  if (action === 'recovery') {
    if (!twoFactorEnabled(u)) return fail(400, TFA_T.notOn)
    if ((await checkSecondFactor(u, code)) !== 'ok') return fail(400, TFA_T.codeWrong)
    const recovery = generateRecoveryCodes()
    const { error } = await supabase.from('users').update({ totp_recovery_hashes: recovery.map(hashRecoveryCode) }).eq('id', u.id)
    if (error) return fail(500, TFA_T.failed)
    return NextResponse.json({ success: true, recovery_codes: recovery }, { headers: { 'Cache-Control': 'no-store' } })
  }

  return fail(400, TFA_T.badRequest)
}
