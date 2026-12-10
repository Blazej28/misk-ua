import { createHash, randomInt, timingSafeEqual } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail, textToHtml } from '@/lib/email/send'
import { AUTH_T } from '@/lib/auth/auth-texts'

/**
 * Jednorazowe 6-cyfrowe kody wysyłane e-mailem: potwierdzenie adresu przy rejestracji i ustawienie nowego hasła.
 * W bazie (auth_email_codes) tylko skróty adresu i kodu; kod ważny 15 min, najwyżej 5 prób wpisania,
 * najwyżej 5 kodów na adres i 20 na adres IP w godzinie.
 */

export type EmailCodePurpose = 'register' | 'reset'

const TABLE = 'auth_email_codes'
export const CODE_TTL_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 5
const MAX_PER_EMAIL_HOUR = 5
const MAX_PER_IP_HOUR = 20

function salt(): string {
  return process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'misk-email-code'
}
const h = (s: string) => createHash('sha256').update(`${salt()}:${s}`).digest('hex')
export const emailHash = (email: string) => h(`email:${email.trim().toLowerCase()}`).slice(0, 40)
const codeHash = (email: string, code: string) => h(`code:${email.trim().toLowerCase()}:${code}`)
const ipHash = (ip: string) => h(`ip:${ip}`).slice(0, 40)

/** Czy wysyłka e-maili działa (bez niej kod nie dotrze – wtedy rejestracja działa jak dawniej). */
export function emailCodesAvailable(): boolean {
  return emailConfigured()
}

/** Wysyła nowy kod. send=false (np. nie ma konta przy resecie) – nic nie wysyła, ale odpowiedź wygląda tak samo. */
export async function requestEmailCode(
  purpose: EmailCodePurpose,
  email: string,
  ip: string,
  send = true,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const db = createServiceRoleClient()
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const [byEmail, byIp] = await Promise.all([
    db.from(TABLE).select('id', { count: 'exact', head: true }).eq('email_hash', emailHash(email)).gte('created_at', hourAgo),
    db.from(TABLE).select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash(ip)).gte('created_at', hourAgo),
  ])
  if (byEmail.error || byIp.error) {
    console.error('[email-code] count:', byEmail.error?.message || byIp.error?.message)
    return { ok: false, status: 503, error: AUTH_T.codeSendFailed }
  }
  if ((byEmail.count ?? 0) >= MAX_PER_EMAIL_HOUR || (byIp.count ?? 0) >= MAX_PER_IP_HOUR) return { ok: false, status: 429, error: AUTH_T.codeTooMany }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const { error } = await db.from(TABLE).insert({
    purpose,
    email_hash: emailHash(email),
    ip_hash: ipHash(ip),
    code_hash: send ? codeHash(email, code) : 'none',
    expires_at: new Date(Date.now() + CODE_TTL_MS).toISOString(),
  })
  if (error) {
    console.error('[email-code] insert:', error.message)
    return { ok: false, status: 503, error: AUTH_T.codeSendFailed }
  }
  if (!send) return { ok: true }
  const text = AUTH_T.emailBody(code, purpose)
  const res = await sendEmail({ to: [email.trim()], subject: AUTH_T.emailSubject[purpose], text, html: textToHtml(text), authCode: true })
  if ('error' in res) {
    console.error('[email-code] send:', res.error)
    return { ok: false, status: 502, error: AUTH_T.codeSendFailed }
  }
  return { ok: true }
}

/** Sprawdza kod (najnowszy ważny dla adresu i celu). consume=true zużywa go; błędne wpisanie zwiększa licznik prób. */
export async function verifyEmailCode(
  purpose: EmailCodePurpose,
  email: string,
  code: string,
  consume: boolean,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const clean = String(code ?? '').replace(/\D/g, '')
  if (clean.length !== 6) return { ok: false, error: AUTH_T.codeWrong }
  const db = createServiceRoleClient()
  const { data } = await db
    .from(TABLE)
    .select('id, code_hash, attempts, expires_at')
    .eq('purpose', purpose)
    .eq('email_hash', emailHash(email))
    .is('used_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
  const row = (data?.[0] ?? null) as { id: string; code_hash: string; attempts: number } | null
  if (!row) return { ok: false, error: AUTH_T.codeWrong }
  if ((row.attempts ?? 0) >= MAX_ATTEMPTS) return { ok: false, error: AUTH_T.codeTooMany }
  const a = Buffer.from(row.code_hash)
  const b = Buffer.from(codeHash(email, clean))
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    await db.from(TABLE).update({ attempts: (row.attempts ?? 0) + 1 }).eq('id', row.id)
    return { ok: false, error: AUTH_T.codeWrong }
  }
  if (consume) await markEmailCodeUsed(row.id)
  return { ok: true, id: row.id }
}

export async function markEmailCodeUsed(id: string): Promise<void> {
  await createServiceRoleClient().from(TABLE).update({ used_at: new Date().toISOString() }).eq('id', id)
}
