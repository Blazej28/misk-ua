import { createHash, randomInt, timingSafeEqual } from 'crypto'
import { after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { brandedEmailHtml, brandedFrom, emailAssetBaseUrl } from '@/lib/email/brand-layout'
import { AUTH_T } from '@/lib/auth/auth-texts'
import { emailCodeMessage, resetLink, type EmailCodeMessage } from '@/lib/auth/email-code-texts'
import type { UiLanguage } from '@/lib/i18n/core'

/**
 * Jednorazowe 6-cyfrowe kody wysyłane e-mailem: potwierdzenie adresu przy rejestracji i ustawienie nowego hasła.
 * W bazie (auth_email_codes) tylko skróty adresu i kodu; kod ważny 15 min, najwyżej 5 prób wpisania,
 * najwyżej 5 kodów na adres i 20 na adres IP w godzinie oraz 15 kodów na adres w dobie
 * (najwyżej 75 prób zgadnięcia kodu na konto na dobę).
 */

export type EmailCodePurpose = 'register' | 'reset'

const TABLE = 'auth_email_codes'
export const CODE_TTL_MS = 15 * 60 * 1000
// Liczą się wszystkie sprawdzenia (także udane: rejestracja sprawdza kod 1×, reset 1×)
const MAX_ATTEMPTS = 5
const MAX_PER_EMAIL_HOUR = 5
const MAX_PER_IP_HOUR = 20
export const MAX_PER_EMAIL_DAY = 15

function salt(): string {
  return process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'misk-email-code'
}
const h = (s: string) => createHash('sha256').update(`${salt()}:${s}`).digest('hex')
export const emailHash = (email: string) => h(`email:${email.trim().toLowerCase()}`).slice(0, 40)
const codeHash = (email: string, code: string) => h(`code:${email.trim().toLowerCase()}:${code}`)
const ipHash = (ip: string) => h(`ip:${ip}`).slice(0, 40)

/** Czy wysyłka e-maili działa (bez niej kod nie dotrze – rejestracja bez zaproszenia jest wtedy wstrzymana). */
export function emailCodesAvailable(): boolean {
  return emailConfigured()
}

/**
 * Wysyła nowy kod. send=false (np. nie ma konta przy resecie) – nic nie wysyła, ale odpowiedź wygląda tak samo.
 * lang: język e-maila (język programu wybrany na stronie). Przy resecie e-mail ma też przycisk, który otwiera
 * okno nowego hasła z już wpisanym kodem (gdy strona logowania się zamknęła).
 * message: inna treść e-maila przy tym samym rodzaju kodu (np. „join” – właściciel z zaproszenia).
 */
export async function requestEmailCode(
  purpose: EmailCodePurpose,
  email: string,
  ip: string,
  send = true,
  opts: { background?: boolean; lang?: UiLanguage; message?: EmailCodeMessage } = {},
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const db = createServiceRoleClient()
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const [byEmail, byIp, byEmailDay] = await Promise.all([
    db
      .from(TABLE)
      .select('id', { count: 'exact', head: true })
      .eq('email_hash', emailHash(email))
      .gte('created_at', hourAgo),
    db.from(TABLE).select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash(ip)).gte('created_at', hourAgo),
    db
      .from(TABLE)
      .select('id', { count: 'exact', head: true })
      .eq('email_hash', emailHash(email))
      .gte('created_at', dayAgo),
  ])
  if (byEmail.error || byIp.error || byEmailDay.error) {
    console.error('[email-code] count:', byEmail.error?.message || byIp.error?.message || byEmailDay.error?.message)
    return { ok: false, status: 503, error: AUTH_T.codeSendFailed }
  }
  if (
    (byEmail.count ?? 0) >= MAX_PER_EMAIL_HOUR ||
    (byIp.count ?? 0) >= MAX_PER_IP_HOUR ||
    (byEmailDay.count ?? 0) >= MAX_PER_EMAIL_DAY
  )
    return { ok: false, status: 429, error: AUTH_T.codeTooMany }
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
  const link = purpose === 'reset' ? resetLink(emailAssetBaseUrl(), email, code) : undefined
  const msg = emailCodeMessage(opts.lang ?? 'pl', opts.message ?? purpose, code, link)
  const deliver = () =>
    sendEmail({
      to: [email.trim()],
      subject: msg.subject,
      text: msg.text,
      html: brandedEmailHtml(msg.html),
      from: brandedFrom(msg.sender),
      authCode: true,
    })
  // background: wysyłka po odpowiedzi (after) – czas odpowiedzi nie zdradza, czy konto istnieje (reset hasła)
  if (opts.background) {
    after(async () => {
      const r = await deliver().catch((e: unknown) => ({ error: String(e) }))
      if ('error' in r) console.error('[email-code] send (background):', r.error)
    })
    return { ok: true }
  }
  const res = await deliver()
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
  // Próba „rezerwowana” PRZED porównaniem warunkowym update (attempts = odczytana wartość): z równoległych żądań
  // z tą samą wartością przejdzie tylko jedno, więc wysyłając wiele zapytań naraz nie da się obejść limitu 5 prób.
  const attempts = row.attempts ?? 0
  if (attempts >= MAX_ATTEMPTS) return { ok: false, error: AUTH_T.codeTooMany }
  const { data: claimed } = await db
    .from(TABLE)
    .update({ attempts: attempts + 1 })
    .eq('id', row.id)
    .eq('attempts', attempts)
    .select('id')
  if (!claimed?.length) return { ok: false, error: AUTH_T.codeWrong }
  const a = Buffer.from(row.code_hash)
  const b = Buffer.from(codeHash(email, clean))
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, error: AUTH_T.codeWrong }
  if (consume) {
    // Zużycie warunkowe: z dwóch równoległych żądań z tym samym kodem przechodzi jedno
    const { data: used } = await createServiceRoleClient()
      .from(TABLE)
      .update({ used_at: new Date().toISOString() })
      .eq('id', row.id)
      .is('used_at', null)
      .select('id')
    if (!used?.length) return { ok: false, error: AUTH_T.codeWrong }
    // Zużywamy też starsze, niewykorzystane kody tego adresu i celu: po resecie hasła kodem B
    // wcześniejszy kod A (np. z przekazanego e-maila) nie może zresetować hasła drugi raz.
    await createServiceRoleClient()
      .from(TABLE)
      .update({ used_at: new Date().toISOString() })
      .eq('purpose', purpose)
      .eq('email_hash', emailHash(email))
      .is('used_at', null)
  }
  return { ok: true, id: row.id }
}

export async function markEmailCodeUsed(id: string): Promise<void> {
  await createServiceRoleClient().from(TABLE).update({ used_at: new Date().toISOString() }).eq('id', id)
}

/**
 * Czy ten adres był już potwierdzony kodem z e-maila (rejestracja, nowe hasło albo wejście właściciela do firmy).
 * Konta założone bez kodu (dawne albo dodane w panelu superadmina) nie mają takiego wpisu. Błąd odczytu = wyjątek.
 */
export async function emailConfirmedByCode(email: string): Promise<boolean> {
  const { data, error } = await createServiceRoleClient()
    .from(TABLE)
    .select('id')
    .eq('email_hash', emailHash(email))
    .not('used_at', 'is', null)
    .limit(1)
  if (error) throw new Error(error.message)
  return !!data?.length
}
